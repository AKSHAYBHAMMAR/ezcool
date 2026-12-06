import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyBookingsAdminAccess } from '@/lib/admin-auth';
import {
  sendBookingConfirmationEmail,
  sendBookingStatusConfirmedEmail,
  sendTechnicianAssignedEmail,
  sendServiceDayReminderEmail,
  sendBookingCompletedEmail,
  sendBookingCancellationEmail,
  isDeliverableCustomerEmail,
  isAmbiguousProviderError,
  EmailDispatchResult,
} from '@/lib/email';
import {
  claimNotificationAttempt,
  finalizeNotificationDispatch,
} from '@/lib/notification-dispatch';
import { BookingStatus, NotificationType } from '@/types/database';
import { getKolkataDateTime } from '@/lib/timezone';

const RETRYABLE_NOTIFICATION_TYPES: NotificationType[] = [
  'booking_created',
  'status_confirmed',
  'technician_assigned',
  'service_day_reminder',
  'status_completed',
  'status_cancelled',
];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_STATUSES: BookingStatus[] = [
  'queued',
  'confirmed',
  'technician_assigned',
  'completed',
  'cancelled',
  'in_progress', // Historical backwards compatibility
];

const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  queued: ['confirmed', 'cancelled', 'queued'],
  confirmed: ['technician_assigned', 'cancelled', 'confirmed'],
  technician_assigned: ['completed', 'cancelled', 'technician_assigned'],
  completed: ['completed'], // Terminal
  cancelled: ['cancelled'], // Terminal
  in_progress: ['completed', 'cancelled', 'in_progress'], // Legacy terminal or completion
};

export async function GET(
  request: NextRequest,
  { params }: { params: { ref: string } }
) {
  try {
    const bookingRef = params.ref?.trim().toUpperCase();

    if (!bookingRef) {
      return NextResponse.json(
        { error: 'Valid booking reference is required.' },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(request.url);
    const phone = searchParams.get('phone')?.replace(/\D/g, '');

    const adminAuth = await verifyBookingsAdminAccess(request);
    const isAdmin = adminAuth.authorized;

    // If not authenticated as admin, require customer phone verification
    if (!isAdmin && (!phone || phone.length !== 10)) {
      return NextResponse.json(
        { error: 'Valid 10-digit registered phone number is required to verify booking details.' },
        { status: 400 }
      );
    }

    const adminClient = createAdminClient();

    if (!adminClient) {
      return NextResponse.json(
        { error: 'Database service is currently unconfigured.' },
        { status: 503 }
      );
    }

    let query = (adminClient as any)
      .from('bookings')
      .select('*')
      .eq('booking_ref', bookingRef);

    if (!isAdmin && phone) {
      query = query.eq('customer_phone', phone);
    }

    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error('Error querying booking by ref:', error);
      return NextResponse.json(
        { error: 'Failed to look up booking reference.' },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: 'No matching booking found for this reference.' },
        { status: 404 }
      );
    }

    if (!isAdmin) {
      return NextResponse.json({
        success: true,
        booking: {
          booking_ref: data.booking_ref,
          customer_name: data.customer_name,
          service_type: data.service_type,
          system_type: data.system_type,
          preferred_date: data.preferred_date,
          scheduled_service_date: data.scheduled_service_date ?? null,
          arrival_window: data.arrival_window ?? null,
          status: data.status,
          technician_name: data.technician_name || data.assigned_technician || null,
          technician_phone: data.technician_phone ?? null,
          cancellation_reason: data.status === 'cancelled' ? (data.cancellation_reason ?? null) : null,
          created_at: data.created_at,
          updated_at: data.updated_at,
        },
      });
    }

    return NextResponse.json({ success: true, booking: data });
  } catch (err: unknown) {
    console.error('API GET /api/bookings/[ref] exception:', err);
    return NextResponse.json(
      { error: 'Internal server error retrieving booking details.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/bookings/[ref]
 * Secure Administrative endpoint to update booking status, technician, scheduling, or notes.
 * Idempotently triggers lifecycle customer emails and immediate service-day reminders.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: { ref: string } }
) {
  try {
    const bookingRef = params.ref?.trim().toUpperCase();

    if (!bookingRef) {
      return NextResponse.json(
        { error: 'Valid booking reference is required.' },
        { status: 400 }
      );
    }

    // 1. Authenticate administrative request via owner Supabase session (or isolated script key)
    const auth = await verifyBookingsAdminAccess(request);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: auth.error || 'Unauthorized. Administrative credentials are required to modify booking records.' },
        { status: auth.status }
      );
    }

    // 2. Resolve Privileged Supabase Admin Client
    const adminClient = createAdminClient();
    if (!adminClient) {
      return NextResponse.json(
        { error: 'Database service is currently unconfigured.' },
        { status: 503 }
      );
    }

    // 3. Parse and validate payload (strict field allowlist to prevent mass assignment)
    const body = await request.json().catch(() => ({}));
    const {
      status,
      notes,
      service_type,
      technician_id,
      technician_name,
      technician_phone,
      assigned_technician,
      scheduled_service_date,
      service_date,
      cancellation_reason,
      retry_notification,
      retry_notification_type,
    } = body;

    if (status !== undefined && !VALID_STATUSES.includes(status)) {
      return NextResponse.json(
        { error: `Invalid booking status. Allowed: ${VALID_STATUSES.join(', ')}` },
        { status: 400 }
      );
    }

    if (
      retry_notification_type !== undefined &&
      !RETRYABLE_NOTIFICATION_TYPES.includes(retry_notification_type)
    ) {
      return NextResponse.json(
        { error: 'Invalid notification type for retry.' },
        { status: 400 }
      );
    }

    const resolvedServiceDateInput =
      scheduled_service_date !== undefined ? scheduled_service_date : service_date;
    if (
      resolvedServiceDateInput !== undefined &&
      resolvedServiceDateInput !== null &&
      String(resolvedServiceDateInput).trim() !== ''
    ) {
      const dateText = String(resolvedServiceDateInput).trim();
      if (!ISO_DATE_REGEX.test(dateText) || isNaN(Date.parse(dateText))) {
        return NextResponse.json(
          { error: 'Scheduled service date must be a valid date (YYYY-MM-DD).' },
          { status: 400 }
        );
      }
    }

    let cleanedTechPhone: string | null | undefined = undefined;
    if (technician_phone !== undefined) {
      const rawPhone = technician_phone ? String(technician_phone).trim() : '';
      if (!rawPhone) {
        cleanedTechPhone = null;
      } else {
        const digits = rawPhone.replace(/\D/g, '');
        if (digits.length !== 10) {
          return NextResponse.json(
            { error: 'Technician phone number must be a valid 10-digit mobile number.' },
            { status: 400 }
          );
        }
        cleanedTechPhone = digits;
      }
    }

    // 4. Fetch existing booking
    const { data: currentBooking, error: fetchError } = await (adminClient as any)
      .from('bookings')
      .select('*')
      .eq('booking_ref', bookingRef)
      .maybeSingle();

    if (fetchError || !currentBooking) {
      return NextResponse.json(
        { error: 'No matching booking found for this reference.' },
        { status: 404 }
      );
    }

    const currentStatus: BookingStatus = currentBooking.status;
    const nextStatus: BookingStatus = status || currentStatus;

    // 5. Validate allowed status transition
    const allowedNext = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowedNext.includes(nextStatus)) {
      return NextResponse.json(
        {
          error: `Invalid status transition: cannot change status from '${currentStatus}' to '${nextStatus}'.`,
          current_status: currentStatus,
          allowed_transitions: allowedNext.filter((s) => s !== currentStatus),
        },
        { status: 400 }
      );
    }

    if (nextStatus === 'cancelled' && currentStatus !== 'cancelled') {
      const reasonText =
        cancellation_reason !== undefined
          ? String(cancellation_reason || '').trim()
          : String(currentBooking.cancellation_reason || '').trim();
      if (reasonText.length < 3) {
        return NextResponse.json(
          { error: 'Please provide a cancellation reason (minimum 3 characters).' },
          { status: 400 }
        );
      }
    }

    // 6. Build sanitized update payload
    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (status) updatePayload.status = status;
    if (notes !== undefined) {
      const cleanNotes = notes ? String(notes).trim() : '';
      updatePayload.notes = cleanNotes ? cleanNotes.slice(0, 1000) : null;
    }

    let resolvedTechName =
      technician_name !== undefined
        ? (technician_name ? String(technician_name).trim().slice(0, 120) : null)
        : (assigned_technician !== undefined
            ? (assigned_technician ? String(assigned_technician).trim().slice(0, 120) : null)
            : undefined);

    if (technician_id !== undefined) {
      if (!technician_id) {
        updatePayload.technician_id = null;
      } else {
        const { data: techRecord, error: techErr } = await (adminClient as any)
          .from('technicians')
          .select('id, name, phone, is_active')
          .eq('id', String(technician_id).trim())
          .maybeSingle();

        if (techErr) {
          return NextResponse.json(
            { error: 'Unable to look up technician record.' },
            { status: 500 }
          );
        }
        if (!techRecord) {
          return NextResponse.json(
            { error: 'Selected technician does not exist.' },
            { status: 404 }
          );
        }
        if (!techRecord.is_active) {
          return NextResponse.json(
            { error: 'Selected technician is currently inactive and cannot be assigned.' },
            { status: 400 }
          );
        }
        if (
          resolvedTechName !== undefined &&
          resolvedTechName !== null &&
          resolvedTechName.toLowerCase() !== String(techRecord.name).trim().toLowerCase()
        ) {
          return NextResponse.json(
            { error: 'Provided technician name conflicts with the selected technician record.' },
            { status: 400 }
          );
        }
        if (
          cleanedTechPhone !== undefined &&
          cleanedTechPhone !== null &&
          cleanedTechPhone !== String(techRecord.phone).replace(/\D/g, '')
        ) {
          return NextResponse.json(
            { error: 'Provided technician phone conflicts with the selected technician record.' },
            { status: 400 }
          );
        }

        updatePayload.technician_id = techRecord.id;
        resolvedTechName = techRecord.name;
        cleanedTechPhone = techRecord.phone;
      }
    }

    if (
      nextStatus === 'technician_assigned' &&
      !(resolvedTechName ?? currentBooking.technician_name ?? currentBooking.assigned_technician)
    ) {
      return NextResponse.json(
        { error: 'Please provide or select a technician before assigning.' },
        { status: 400 }
      );
    }

    if (resolvedTechName !== undefined) {
      updatePayload.technician_name = resolvedTechName;
      updatePayload.assigned_technician = resolvedTechName;
    }

    if (cleanedTechPhone !== undefined) {
      updatePayload.technician_phone = cleanedTechPhone;
    }

    if (resolvedServiceDateInput !== undefined) {
      updatePayload.scheduled_service_date = resolvedServiceDateInput
        ? String(resolvedServiceDateInput).trim()
        : null;
    }

    if (cancellation_reason !== undefined) {
      updatePayload.cancellation_reason = cancellation_reason
        ? String(cancellation_reason).trim().slice(0, 500)
        : null;
    }

    if (service_type !== undefined) {
      const cleanService = String(service_type).trim();
      if (!cleanService || cleanService.length > 150) {
        return NextResponse.json(
          { error: 'Service type must be between 1 and 150 characters.' },
          { status: 400 }
        );
      }
      updatePayload.service_type = cleanService;
    }

    const { data: updatedBooking, error: updateError } = await (adminClient as any)
      .from('bookings')
      .update(updatePayload)
      .eq('id', currentBooking.id)
      .select()
      .single();

    if (updateError || !updatedBooking) {
      console.error('Failed to update booking in Supabase:', updateError);
      return NextResponse.json(
        { error: 'Failed to update booking record in database.' },
        { status: 500 }
      );
    }

    // 7. Determine primary lifecycle notification
    let notificationType: NotificationType | null = null;
    const isTransition = currentStatus !== nextStatus;
    const isTechAssignmentUpdate =
      nextStatus === 'technician_assigned' &&
      resolvedTechName &&
      resolvedTechName !== currentBooking.technician_name;

    if (isTransition) {
      if (nextStatus === 'confirmed') {
        notificationType = 'status_confirmed';
      } else if (nextStatus === 'technician_assigned') {
        notificationType = 'technician_assigned';
      } else if (nextStatus === 'completed') {
        notificationType = 'status_completed';
      } else if (nextStatus === 'cancelled') {
        notificationType = 'status_cancelled';
      }
    } else if (isTechAssignmentUpdate) {
      notificationType = 'technician_assigned';
    } else if (retry_notification === true) {
      if (retry_notification_type) {
        notificationType = retry_notification_type;
      } else if (nextStatus === 'queued') notificationType = 'booking_created';
      else if (nextStatus === 'confirmed') notificationType = 'status_confirmed';
      else if (nextStatus === 'technician_assigned') notificationType = 'technician_assigned';
      else if (nextStatus === 'completed') notificationType = 'status_completed';
      else if (nextStatus === 'cancelled') notificationType = 'status_cancelled';
    }

    // 8. Dispatch Primary Notification with Idempotency Constraints
    let notificationResult: {
      sent: boolean;
      skipped: boolean;
      notification_type: NotificationType | null;
      notification_status?: string;
      message: string;
    } = {
      sent: false,
      skipped: true,
      notification_type: notificationType,
      message: isTransition
        ? 'No customer email configured for this transition.'
        : 'Booking updated (no status transition; notification skipped).',
    };

    if (notificationType) {
      let existingNotification: any = null;
      try {
        const { data: existing } = await (adminClient as any)
          .from('booking_notifications')
          .select('*')
          .eq('booking_id', updatedBooking.id)
          .eq('notification_type', notificationType)
          .maybeSingle();
        existingNotification = existing;
      } catch (checkErr) {
        console.warn('Could not query booking_notifications table:', checkErr);
      }

      if (!isDeliverableCustomerEmail(updatedBooking.customer_email)) {
        notificationResult = {
          sent: false,
          skipped: true,
          notification_type: notificationType,
          message: 'Customer email is invalid or a legacy placeholder (@ezcool.local). Notification skipped.',
        };

        try {
          if (!existingNotification) {
            await (adminClient as any).from('booking_notifications').insert({
              booking_id: updatedBooking.id,
              booking_ref: updatedBooking.booking_ref,
              notification_type: notificationType,
              recipient_email: updatedBooking.customer_email || 'missing@ezcool.local',
              notification_status: 'failed',
              error_message: 'Legacy or placeholder email skipped',
              claimed_at: null,
              attempt_count: 1,
            });
          }
        } catch {
          // Ignore table insert error if migration pending
        }
      } else {
        const claim = await claimNotificationAttempt(adminClient, {
          existingNotification,
          insertPayload: {
            booking_id: updatedBooking.id,
            booking_ref: updatedBooking.booking_ref,
            notification_type: notificationType,
            recipient_email: updatedBooking.customer_email,
          },
          syncBookingEmailStatus: true,
        });

        if (!claim.claimed) {
          const skipMessages: Record<string, string> = {
            already_sent: `Notification '${notificationType}' was already sent on ${claim.notification?.sent_at || 'earlier attempt'}. Duplicate dispatch prevented.`,
            stale_recovered_uncertain: `Previous '${notificationType}' pending claim expired (>5 minutes) and is now 'uncertain'. Reconcile against Resend logs before resending.`,
            uncertain_requires_reconciliation: `Notification '${notificationType}' has status 'uncertain'. Reconcile against Resend logs before resending.`,
            already_pending: `Notification '${notificationType}' is currently in progress. Concurrent dispatch prevented.`,
            concurrent_claim: `Concurrent '${notificationType}' dispatch already claimed by another request.`,
            db_error: `Unable to claim '${notificationType}' notification lock: ${claim.error || 'database error'}.`,
          };

          notificationResult = {
            sent: false,
            skipped: true,
            notification_type: notificationType,
            ...(claim.notification?.notification_status
              ? { notification_status: claim.notification.notification_status }
              : {}),
            message: skipMessages[claim.reason || 'concurrent_claim'],
          };
        } else {
          const notificationRecordId = claim.notification?.id;

          // Dispatch email via Resend
          let dispatchRes: EmailDispatchResult;
          const activeServiceDate =
            updatedBooking.scheduled_service_date || updatedBooking.preferred_date;

          try {
            switch (notificationType) {
              case 'booking_created':
                dispatchRes = await sendBookingConfirmationEmail({
                  bookingRef: updatedBooking.booking_ref,
                  customerName: updatedBooking.customer_name,
                  customerEmail: updatedBooking.customer_email,
                  customerPhone: updatedBooking.customer_phone,
                  serviceType: updatedBooking.service_type,
                  systemType: updatedBooking.system_type,
                  preferredDate: activeServiceDate,
                  arrivalWindow: updatedBooking.arrival_window,
                  serviceAddress: updatedBooking.service_address,
                  status: 'CONFIRMED',
                });
                break;

              case 'status_confirmed':
                dispatchRes = await sendBookingStatusConfirmedEmail({
                  bookingRef: updatedBooking.booking_ref,
                  customerName: updatedBooking.customer_name,
                  customerEmail: updatedBooking.customer_email,
                  serviceType: updatedBooking.service_type,
                  systemType: updatedBooking.system_type,
                  preferredDate: activeServiceDate,
                  arrivalWindow: updatedBooking.arrival_window,
                  serviceAddress: updatedBooking.service_address,
                  assignedTechnician: updatedBooking.technician_name || updatedBooking.assigned_technician,
                  notes: updatedBooking.notes,
                });
                break;

              case 'technician_assigned':
                dispatchRes = await sendTechnicianAssignedEmail({
                  bookingRef: updatedBooking.booking_ref,
                  customerName: updatedBooking.customer_name,
                  customerEmail: updatedBooking.customer_email,
                  serviceType: updatedBooking.service_type,
                  systemType: updatedBooking.system_type,
                  serviceDate: activeServiceDate,
                  serviceAddress: updatedBooking.service_address,
                  technicianName: updatedBooking.technician_name || updatedBooking.assigned_technician || 'Certified EZCOOL Specialist',
                  technicianPhone: updatedBooking.technician_phone,
                  arrivalWindow: updatedBooking.arrival_window,
                  notes: updatedBooking.notes,
                });
                break;

              case 'status_completed':
                dispatchRes = await sendBookingCompletedEmail({
                  bookingRef: updatedBooking.booking_ref,
                  customerName: updatedBooking.customer_name,
                  customerEmail: updatedBooking.customer_email,
                  serviceType: updatedBooking.service_type,
                  systemType: updatedBooking.system_type,
                  serviceDate: activeServiceDate,
                  serviceAddress: updatedBooking.service_address,
                  technicianName: updatedBooking.technician_name || updatedBooking.assigned_technician,
                  notes: updatedBooking.notes,
                });
                break;

              case 'status_cancelled':
              default:
                dispatchRes = await sendBookingCancellationEmail({
                  bookingRef: updatedBooking.booking_ref,
                  customerName: updatedBooking.customer_name,
                  customerEmail: updatedBooking.customer_email,
                  serviceType: updatedBooking.service_type,
                  systemType: updatedBooking.system_type,
                  preferredDate: activeServiceDate,
                  arrivalWindow: updatedBooking.arrival_window,
                  cancellationReason: updatedBooking.cancellation_reason,
                });
                break;
            }
          } catch (dispatchErr) {
            dispatchRes = {
              success: false,
              uncertain: isAmbiguousProviderError(dispatchErr),
              error: dispatchErr instanceof Error ? dispatchErr.message : 'Unexpected provider error.',
            };
          }

          const finalized = await finalizeNotificationDispatch(adminClient, {
            recordId: notificationRecordId,
            bookingId: updatedBooking.id,
            dispatchRes,
            syncBookingEmailStatus: true,
          });

          if (finalized.status === 'sent') {
            notificationResult = {
              sent: true,
              skipped: false,
              notification_type: notificationType,
              notification_status: 'sent',
              message: 'Status notification email dispatched successfully.',
            };
          } else if (finalized.status === 'uncertain') {
            notificationResult = {
              sent: false,
              skipped: false,
              notification_type: notificationType,
              notification_status: 'uncertain',
              message: `Email delivery uncertain (verify Resend logs before retrying): ${finalized.errorMessage}`,
            };
          } else {
            notificationResult = {
              sent: false,
              skipped: false,
              notification_type: notificationType,
              notification_status: 'failed',
              message: `Email dispatch failed: ${finalized.errorMessage}`,
            };
          }
        }
      }
    }

    // 9. Immediate Service-Day Reminder Rule:
    // If technician assigned/active on the service date after 8:00 AM IST, dispatch reminder immediately.
    let reminderResult: any = null;
    const effectiveServiceDate =
      updatedBooking.scheduled_service_date || updatedBooking.preferred_date;

    if (
      nextStatus === 'technician_assigned' &&
      isDeliverableCustomerEmail(updatedBooking.customer_email)
    ) {
      const { dateStr: kolkataToday, hour: kolkataHour } = getKolkataDateTime();

      if (effectiveServiceDate === kolkataToday && kolkataHour >= 8) {
        // Check if reminder was already sent for today
        let existingReminder: any = null;
        try {
          const { data: remCheck } = await (adminClient as any)
            .from('booking_notifications')
            .select('*')
            .eq('booking_id', updatedBooking.id)
            .eq('notification_type', 'service_day_reminder')
            .eq('service_date', kolkataToday)
            .maybeSingle();
          existingReminder = remCheck;
        } catch {
          // Table check
        }

        const remClaim = await claimNotificationAttempt(adminClient, {
          existingNotification: existingReminder,
          insertPayload: {
            booking_id: updatedBooking.id,
            booking_ref: updatedBooking.booking_ref,
            notification_type: 'service_day_reminder',
            recipient_email: updatedBooking.customer_email,
            service_date: kolkataToday,
          },
          syncBookingEmailStatus: false,
        });

        if (!remClaim.claimed) {
          reminderResult = {
            sent: false,
            skipped: true,
            notification_status: remClaim.notification?.notification_status,
            message:
              remClaim.reason === 'already_sent'
                ? 'Service-day reminder was already sent for today.'
                : remClaim.reason === 'stale_recovered_uncertain' ||
                    remClaim.reason === 'uncertain_requires_reconciliation'
                  ? "Service-day reminder status is 'uncertain' and requires owner reconciliation."
                  : 'Concurrent service-day reminder dispatch prevented.',
          };
        } else {
          let remDispatch: EmailDispatchResult;
          try {
            remDispatch = await sendServiceDayReminderEmail({
              bookingRef: updatedBooking.booking_ref,
              customerName: updatedBooking.customer_name,
              customerEmail: updatedBooking.customer_email,
              serviceType: updatedBooking.service_type,
              systemType: updatedBooking.system_type,
              serviceDate: kolkataToday,
              serviceAddress: updatedBooking.service_address,
              technicianName: updatedBooking.technician_name || updatedBooking.assigned_technician,
              technicianPhone: updatedBooking.technician_phone,
              arrivalWindow: updatedBooking.arrival_window,
            });
          } catch (remErr) {
            remDispatch = {
              success: false,
              uncertain: isAmbiguousProviderError(remErr),
              error: remErr instanceof Error ? remErr.message : 'Unexpected provider error.',
            };
          }

          const remFinalized = await finalizeNotificationDispatch(adminClient, {
            recordId: remClaim.notification?.id,
            bookingId: updatedBooking.id,
            dispatchRes: remDispatch,
            syncBookingEmailStatus: false,
          });

          if (remFinalized.status === 'sent') {
            reminderResult = {
              sent: true,
              skipped: false,
              notification_status: 'sent',
              message: 'Immediate service-day reminder sent successfully (assigned after 8:00 AM IST on service date).',
            };
          } else if (remFinalized.status === 'uncertain') {
            reminderResult = {
              sent: false,
              skipped: false,
              notification_status: 'uncertain',
              message: `Immediate service-day reminder delivery uncertain: ${remFinalized.errorMessage}`,
            };
          } else {
            reminderResult = {
              sent: false,
              skipped: false,
              notification_status: 'failed',
              message: `Immediate service-day reminder failed: ${remFinalized.errorMessage}`,
            };
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      booking: updatedBooking,
      notification: notificationResult,
      ...(reminderResult ? { reminder_notification: reminderResult } : {}),
      message: 'Booking status updated successfully.',
    });
  } catch (err: unknown) {
    console.error('API PATCH /api/bookings/[ref] exception:', err);
    return NextResponse.json(
      { error: 'Internal server error processing booking update.' },
      { status: 500 }
    );
  }
}
