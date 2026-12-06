import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyAdminApiRequest } from '@/lib/admin-auth';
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await verifyAdminApiRequest();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const id = params.id?.trim();
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid notification ID.' }, { status: 400 });
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return NextResponse.json({ error: 'Database service is currently unconfigured.' }, { status: 503 });
  }

  const { data: notification, error: notifErr } = await (adminClient as any)
    .from('booking_notifications')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (notifErr) {
    console.error('[Admin Notification Retry] Lookup error:', notifErr.message);
    return NextResponse.json({ error: 'Failed to load notification record.' }, { status: 500 });
  }

  if (!notification) {
    return NextResponse.json({ error: 'Notification record not found.' }, { status: 404 });
  }

  const { data: booking, error: bookingErr } = await (adminClient as any)
    .from('bookings')
    .select('*')
    .eq('id', notification.booking_id)
    .maybeSingle();

  if (bookingErr || !booking) {
    return NextResponse.json({ error: 'Associated booking record not found.' }, { status: 404 });
  }

  if (!isDeliverableCustomerEmail(booking.customer_email)) {
    return NextResponse.json(
      { error: 'Customer email is invalid or a legacy placeholder (@ezcool.local).' },
      { status: 400 }
    );
  }

  // Atomic database-backed claim with 5-minute stale-pending recovery -> 'uncertain'
  const claim = await claimNotificationAttempt(adminClient, {
    existingNotification: notification,
    syncBookingEmailStatus: true,
  });

  if (!claim.claimed) {
    if (claim.reason === 'db_error') {
      console.error('[Admin Notification Retry] Atomic claim error:', claim.error);
      return NextResponse.json(
        { error: 'Unable to claim notification for retry.' },
        { status: 500 }
      );
    }

    if (claim.reason === 'already_sent') {
      return NextResponse.json(
        { error: 'This notification has already been sent. Duplicate dispatch prevented.', notification: claim.notification },
        { status: 409 }
      );
    }

    if (claim.reason === 'stale_recovered_uncertain') {
      return NextResponse.json(
        {
          error:
            "Previous pending attempt expired (>5 minutes) and has been marked 'uncertain'. Check Resend logs and reconcile manually before retrying.",
          notification: claim.notification,
        },
        { status: 409 }
      );
    }

    if (claim.reason === 'uncertain_requires_reconciliation') {
      return NextResponse.json(
        {
          error:
            "Notification status is 'uncertain' (provider delivery unconfirmed). Check Resend logs and use owner reconciliation before retrying.",
          notification: claim.notification,
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: 'Notification retry is already claimed or in progress. Concurrent dispatch prevented.' },
      { status: 409 }
    );
  }

  const activeServiceDate = booking.scheduled_service_date || booking.preferred_date;
  let dispatchRes: EmailDispatchResult;

  try {
    switch (notification.notification_type) {
      case 'booking_created':
        dispatchRes = await sendBookingConfirmationEmail({
          bookingRef: booking.booking_ref,
          customerName: booking.customer_name,
          customerEmail: booking.customer_email,
          customerPhone: booking.customer_phone,
          serviceType: booking.service_type,
          systemType: booking.system_type,
          preferredDate: activeServiceDate,
          arrivalWindow: booking.arrival_window,
          serviceAddress: booking.service_address,
          status: 'CONFIRMED',
        });
        break;

      case 'status_confirmed':
        dispatchRes = await sendBookingStatusConfirmedEmail({
          bookingRef: booking.booking_ref,
          customerName: booking.customer_name,
          customerEmail: booking.customer_email,
          serviceType: booking.service_type,
          systemType: booking.system_type,
          preferredDate: activeServiceDate,
          arrivalWindow: booking.arrival_window,
          serviceAddress: booking.service_address,
          assignedTechnician: booking.technician_name || booking.assigned_technician,
          notes: booking.notes,
        });
        break;

      case 'technician_assigned':
        dispatchRes = await sendTechnicianAssignedEmail({
          bookingRef: booking.booking_ref,
          customerName: booking.customer_name,
          customerEmail: booking.customer_email,
          serviceType: booking.service_type,
          systemType: booking.system_type,
          serviceDate: activeServiceDate,
          serviceAddress: booking.service_address,
          technicianName: booking.technician_name || booking.assigned_technician || 'Certified EZCOOL Specialist',
          technicianPhone: booking.technician_phone,
          arrivalWindow: booking.arrival_window,
          notes: booking.notes,
        });
        break;

      case 'service_day_reminder':
        dispatchRes = await sendServiceDayReminderEmail({
          bookingRef: booking.booking_ref,
          customerName: booking.customer_name,
          customerEmail: booking.customer_email,
          serviceType: booking.service_type,
          systemType: booking.system_type,
          serviceDate: notification.service_date || activeServiceDate,
          serviceAddress: booking.service_address,
          technicianName: booking.technician_name || booking.assigned_technician,
          technicianPhone: booking.technician_phone,
          arrivalWindow: booking.arrival_window,
        });
        break;

      case 'status_completed':
        dispatchRes = await sendBookingCompletedEmail({
          bookingRef: booking.booking_ref,
          customerName: booking.customer_name,
          customerEmail: booking.customer_email,
          serviceType: booking.service_type,
          systemType: booking.system_type,
          serviceDate: activeServiceDate,
          serviceAddress: booking.service_address,
          technicianName: booking.technician_name || booking.assigned_technician,
          notes: booking.notes,
        });
        break;

      case 'status_cancelled':
        dispatchRes = await sendBookingCancellationEmail({
          bookingRef: booking.booking_ref,
          customerName: booking.customer_name,
          customerEmail: booking.customer_email,
          serviceType: booking.service_type,
          systemType: booking.system_type,
          preferredDate: activeServiceDate,
          arrivalWindow: booking.arrival_window,
          cancellationReason: booking.cancellation_reason,
        });
        break;

      default: {
        const unsupportedMsg = `Unsupported notification type: ${notification.notification_type}`;
        await (adminClient as any)
          .from('booking_notifications')
          .update({
            notification_status: 'failed',
            claimed_at: null,
            error_message: unsupportedMsg,
          })
          .eq('id', notification.id);
        return NextResponse.json({ error: unsupportedMsg }, { status: 400 });
      }
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unexpected provider error.';
    dispatchRes = {
      success: false,
      uncertain: isAmbiguousProviderError(err),
      error: rawMsg,
    };
  }

  const finalized = await finalizeNotificationDispatch(adminClient, {
    recordId: notification.id,
    bookingId: booking.id,
    dispatchRes,
    syncBookingEmailStatus: true,
  });

  if (finalized.status === 'sent') {
    return NextResponse.json({
      success: true,
      status: 'sent',
      notification: finalized.notification,
      message: 'Notification dispatched successfully.',
    });
  }

  return NextResponse.json(
    {
      success: false,
      status: finalized.status,
      error: finalized.errorMessage,
      notification: finalized.notification,
    },
    { status: 502 }
  );
}
