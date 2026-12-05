import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyBookingsAdminAccess } from '@/lib/admin-auth';
import {
  sendBookingConfirmationEmail,
  isAmbiguousProviderError,
  EmailDispatchResult,
} from '@/lib/email';
import { finalizeNotificationDispatch } from '@/lib/notification-dispatch';
import { getKolkataDateTime } from '@/lib/timezone';
import { ServiceType, SystemConfiguration, BookingStatus } from '@/types/database';
import { mapToLegacyServiceEnum, resolveServiceType } from '@/lib/service-types';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_SERVICES: string[] = [
  'General AC Servicing',
  'Deep AC Cleaning',
  'AC Not Cooling / Poor Cooling',
  'AC Gas Refilling',
  'Gas Leakage Inspection',
  'Water Leakage Problem',
  'AC Installation',
  'AC Uninstallation',
  'AC Repair',
  'Unusual Noise or Vibration',
  'Electrical / Wiring Issue',
  'PCB / Compressor Problem',
  'Other Service',
  "Not Sure – I Don't Know What's Wrong With My AC",
  'General Inspection / Problem Diagnosis',
  'AC Servicing',
  'Gas Refill & Clean',
];

const VALID_SYSTEMS: SystemConfiguration[] = [
  'Ducted Central / VRF',
  'High-Wall Split',
  'Multi-Zone Split',
  'Concealed Cassette',
  'Chiller System',
  'Other / Not Sure',
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const {
      name,
      email,
      phone,
      address,
      service_type,
      system_type,
      preferred_date,
      arrival_window,
      notes,
    } = body;

    // 1. Validate mandatory fields
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      return NextResponse.json(
        { error: 'Please provide a valid full name (minimum 2 characters).' },
        { status: 400 }
      );
    }

    const cleanPhone = String(phone || '').replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      return NextResponse.json(
        { error: 'Please enter a valid 10-digit mobile number.' },
        { status: 400 }
      );
    }

    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return NextResponse.json(
        { error: 'Please provide a valid email address for booking confirmation.' },
        { status: 400 }
      );
    }

    if (!address || typeof address !== 'string' || address.trim().length < 5) {
      return NextResponse.json(
        { error: 'Please provide a complete room / property address.' },
        { status: 400 }
      );
    }

    if (
      !preferred_date ||
      typeof preferred_date !== 'string' ||
      !ISO_DATE_REGEX.test(preferred_date.trim()) ||
      isNaN(Date.parse(preferred_date.trim()))
    ) {
      return NextResponse.json(
        { error: 'Please select a valid preferred service date (YYYY-MM-DD).' },
        { status: 400 }
      );
    }

    const normalizedDate = preferred_date.trim();
    const { dateStr: kolkataToday } = getKolkataDateTime();
    if (normalizedDate < kolkataToday) {
      return NextResponse.json(
        { error: 'Preferred service date cannot be in the past.' },
        { status: 400 }
      );
    }

    // 2. Validate and resolve service_type
    if (!service_type || typeof service_type !== 'string' || !service_type.trim()) {
      return NextResponse.json(
        { error: 'Please select the AC service type you require.' },
        { status: 400 }
      );
    }

    const resolvedServiceType: string = resolveServiceType(
      service_type,
      body.other_service_description
    );

    const resolvedSystemType: SystemConfiguration =
      system_type && VALID_SYSTEMS.includes(system_type) ? system_type : 'High-Wall Split';
    const resolvedArrivalWindow: string =
      arrival_window && typeof arrival_window === 'string'
        ? arrival_window
        : 'Scheduled by Dispatch';

    const sanitizedName = name.trim();
    const sanitizedEmail = email.trim().toLowerCase();
    const sanitizedAddress = address.trim();

    // 3. Resolve Server-side Supabase Service-Role Client
    const adminClient = createAdminClient();

    if (!adminClient) {
      console.error(
        'Supabase configuration error: SUPABASE_SERVICE_ROLE_KEY is not configured.'
      );
      return NextResponse.json(
        {
          error:
            'Service reservation system is temporarily unconfigured. Please configure database credentials.',
        },
        { status: 503 }
      );
    }

    // 4. Duplicate booking prevention for active reservations (phone + date + service)
    const fallbackServiceEnum = mapToLegacyServiceEnum(resolvedServiceType);
    const { data: activeMatches, error: dupCheckErr } = await (adminClient as any)
      .from('bookings')
      .select('id, booking_ref, service_type, preferred_date, status')
      .eq('customer_phone', cleanPhone)
      .eq('preferred_date', normalizedDate)
      .in('status', ['queued', 'confirmed', 'technician_assigned']);

    if (!dupCheckErr && Array.isArray(activeMatches)) {
      const duplicate = activeMatches.find(
        (existing: any) =>
          existing.service_type === resolvedServiceType ||
          (resolvedServiceType !== fallbackServiceEnum &&
            existing.service_type === fallbackServiceEnum &&
            String(existing.booking_ref || '').length > 0)
      );

      if (duplicate) {
        return NextResponse.json(
          {
            error: `An active reservation (${duplicate.booking_ref}) is already scheduled for this mobile number, service, and date.`,
            duplicate: true,
            existing_booking_ref: duplicate.booking_ref,
          },
          { status: 409 }
        );
      }
    }

    // 5. Insert into Supabase with automatic enum-fallback resilience
    // Attempts direct insert with the customer's selected service_type. If the database
    // table still enforces the legacy PostgreSQL enum, automatically retries with the
    // compatible base enum category and preserves the exact service requested in notes.
    const initialPayload: Record<string, any> = {
      customer_name: sanitizedName,
      customer_email: sanitizedEmail,
      customer_phone: cleanPhone,
      service_address: sanitizedAddress,
      service_type: resolvedServiceType,
      system_type: resolvedSystemType,
      preferred_date: normalizedDate,
      arrival_window: resolvedArrivalWindow,
      status: 'queued',
      email_status: 'pending',
      notes: notes ? String(notes).trim() : null,
    };

    let savedBooking: any = null;
    let insertError: any = null;

    const firstAttempt = await (adminClient as any)
      .from('bookings')
      .insert(initialPayload)
      .select()
      .single();

    savedBooking = firstAttempt.data;
    insertError = firstAttempt.error;

    // Check if Postgres rejected the insert due to an enum constraint on service_type
    const isEnumError =
      insertError &&
      (insertError.code === '22P02' ||
        insertError.code === '22023' ||
        String(insertError.message).toLowerCase().includes('enum') ||
        String(insertError.message).toLowerCase().includes('service_type'));

    if (isEnumError) {
      const fallbackEnum = mapToLegacyServiceEnum(resolvedServiceType);
      const detailedServiceNote = `Service Requested: ${resolvedServiceType}`;
      const combinedNotes = notes
        ? `${detailedServiceNote}\n${String(notes).trim()}`
        : detailedServiceNote;

      console.warn(
        `[Supabase] Enum constraint on service_type detected (${insertError.message}). Retrying with fallback '${fallbackEnum}' and notes.`
      );

      const fallbackAttempt = await (adminClient as any)
        .from('bookings')
        .insert({
          ...initialPayload,
          service_type: fallbackEnum,
          notes: combinedNotes,
        })
        .select()
        .single();

      if (fallbackAttempt.data && !fallbackAttempt.error) {
        savedBooking = fallbackAttempt.data;
        insertError = null;
        // Keep resolvedServiceType in savedBooking for client response and confirmation emails
        savedBooking.service_type = resolvedServiceType;
      } else {
        insertError = fallbackAttempt.error;
      }
    }

    if (insertError || !savedBooking) {
      console.error('Supabase booking insert error:', {
        message: insertError?.message,
        code: insertError?.code,
        details: insertError?.details,
        hint: insertError?.hint,
      });
      return NextResponse.json(
        {
          error:
            'Unable to schedule booking in database. Please verify details and try again.',
          diagnostic: process.env.NODE_ENV !== 'production' ? insertError?.message : undefined,
        },
        { status: 500 }
      );
    }

    // 4. Claim initial audit notification before attempting provider dispatch
    let initialNotificationId: string | null = null;
    try {
      const { data: notifPending } = await (adminClient as any)
        .from('booking_notifications')
        .insert({
          booking_id: savedBooking.id,
          booking_ref: savedBooking.booking_ref,
          notification_type: 'booking_created',
          recipient_email: savedBooking.customer_email,
          notification_status: 'pending',
          claimed_at: new Date().toISOString(),
          attempt_count: 1,
        })
        .select()
        .single();
      initialNotificationId = notifPending?.id ?? null;
    } catch {
      // Non-fatal if notification audit table has not been migrated yet
    }

    // Attempt confirmation email delivery only AFTER database insert succeeds
    let emailResult: EmailDispatchResult;
    try {
      emailResult = await sendBookingConfirmationEmail({
        bookingRef: savedBooking.booking_ref,
        customerName: savedBooking.customer_name,
        customerEmail: savedBooking.customer_email,
        customerPhone: savedBooking.customer_phone,
        serviceType: savedBooking.service_type,
        systemType: savedBooking.system_type,
        preferredDate: savedBooking.preferred_date,
        arrivalWindow: savedBooking.arrival_window,
        serviceAddress: savedBooking.service_address,
        status: 'CONFIRMED',
      });
    } catch (emailErr) {
      emailResult = {
        success: false,
        uncertain: isAmbiguousProviderError(emailErr),
        error: emailErr instanceof Error ? emailErr.message : 'Unexpected failure during email dispatch.',
      };
    }

    // 5. Record final email delivery status ('sent' | 'uncertain' | 'failed') in Supabase
    const finalized = await finalizeNotificationDispatch(adminClient, {
      recordId: initialNotificationId,
      bookingId: savedBooking.id,
      dispatchRes: emailResult,
      syncBookingEmailStatus: true,
    });

    savedBooking.email_status = finalized.status;
    if (finalized.status === 'sent') {
      savedBooking.email_sent_at = finalized.notification?.sent_at || new Date().toISOString();
      savedBooking.email_message_id = emailResult.messageId;
    } else {
      savedBooking.email_error = finalized.errorMessage;
    }

    const emailSent = finalized.status === 'sent';
    const emailMessage = emailSent
      ? 'Confirmation receipt emailed successfully.'
      : finalized.status === 'uncertain'
        ? 'Email delivery status is uncertain due to a provider timeout; our dispatch team will verify delivery.'
        : (finalized.errorMessage?.includes('verify a domain') || finalized.errorMessage?.includes('testing email')
          ? 'Email delivery restricted: Resend testing domain (onboarding@resend.dev) can only deliver to the verified account email. Verify a custom domain at resend.com/domains for universal delivery.'
          : (finalized.errorMessage || 'Confirmation email could not be sent.'));

    // 6. Return response containing persisted booking and email delivery status
    return NextResponse.json(
      {
        success: true,
        booking: {
          id: savedBooking.id,
          booking_ref: savedBooking.booking_ref,
          customer_name: savedBooking.customer_name,
          customer_email: savedBooking.customer_email,
          customer_phone: savedBooking.customer_phone,
          service_address: savedBooking.service_address,
          service_type: savedBooking.service_type,
          system_type: savedBooking.system_type,
          preferred_date: savedBooking.preferred_date,
          arrival_window: savedBooking.arrival_window,
          status: savedBooking.status,
          email_status: savedBooking.email_status,
          created_at: savedBooking.created_at,
        },
        emailDelivery: {
          sent: emailSent,
          status: savedBooking.email_status,
          message: emailMessage,
          error: finalized.errorMessage || null,
        },
        message: 'Service reservation queued successfully.',
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error('API /api/bookings exception:', err);
    return NextResponse.json(
      { error: 'Internal server error processing booking reservation.' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyBookingsAdminAccess(request);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.error || 'Unauthorized. Public access to customer booking records is restricted.' },
        { status: auth.status }
      );
    }

    const adminClient = createAdminClient();
    if (!adminClient) {
      return NextResponse.json(
        { error: 'Database service is currently unconfigured.' },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(request.url);
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '100', 10) || 100, 1), 250);
    const status = searchParams.get('status');
    const serviceType = searchParams.get('service_type');
    const date = searchParams.get('date');
    const sort = searchParams.get('sort') === 'oldest' ? 'oldest' : 'newest';
    const q = searchParams.get('q')?.trim().toLowerCase() || '';
    const includeNotifications = searchParams.get('include_notifications') === 'true';

    let query = (adminClient as any)
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: sort === 'oldest' })
      .limit(limit);

    if (status && status !== 'all') {
      query = query.eq('status', status as BookingStatus);
    }
    if (serviceType && serviceType !== 'all') {
      query = query.eq('service_type', serviceType);
    }
    if (date) {
      query = query.or(`preferred_date.eq.${date},scheduled_service_date.eq.${date}`);
    }

    const { data: rawBookings, error } = await query;

    if (error) {
      console.error('Failed to fetch bookings:', error);
      return NextResponse.json(
        { error: 'Failed to retrieve bookings.' },
        { status: 500 }
      );
    }

    const bookingsData = q
      ? (rawBookings || []).filter((b: any) =>
          String(b.booking_ref || '').toLowerCase().includes(q) ||
          String(b.customer_name || '').toLowerCase().includes(q) ||
          String(b.customer_phone || '').toLowerCase().includes(q) ||
          String(b.customer_email || '').toLowerCase().includes(q)
        )
      : (rawBookings || []);

    let notificationsMap: Record<string, any[]> = {};
    if (includeNotifications && bookingsData && bookingsData.length > 0) {
      try {
        const bookingIds = bookingsData.map((b: any) => b.id);
        const { data: notifications } = await (adminClient as any)
          .from('booking_notifications')
          .select('*')
          .in('booking_id', bookingIds)
          .order('created_at', { ascending: false });

        if (notifications) {
          notifications.forEach((n: any) => {
            if (!notificationsMap[n.booking_id]) notificationsMap[n.booking_id] = [];
            notificationsMap[n.booking_id].push(n);
          });
        }
      } catch {}
    }

    const enrichedBookings = bookingsData.map((b: any) => ({
      ...b,
      notifications: notificationsMap[b.id] || [],
    }));

    return NextResponse.json({
      success: true,
      count: enrichedBookings.length,
      bookings: enrichedBookings,
    });
  } catch (err: unknown) {
    console.error('API GET /api/bookings exception:', err);
    return NextResponse.json(
      { error: 'Internal server error retrieving bookings.' },
      { status: 500 }
    );
  }
}
