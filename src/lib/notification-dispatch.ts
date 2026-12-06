import type { BookingNotificationInsert, NotificationStatus } from '@/types/database';
import type { EmailDispatchResult } from '@/lib/email';

export const STALE_CLAIM_THRESHOLD_MS = 5 * 60 * 1000;

export const STALE_CLAIM_ERROR_MESSAGE =
  'Previous dispatch attempt abandoned while pending (>5 minutes without provider confirmation). Verify delivery in Resend logs before reconciling.';

export interface ClaimAttemptResult {
  claimed: boolean;
  reason?:
    | 'already_sent'
    | 'already_pending'
    | 'uncertain_requires_reconciliation'
    | 'stale_recovered_uncertain'
    | 'concurrent_claim'
    | 'db_error';
  notification?: any;
  error?: string;
}

/**
 * Returns true if a 'pending' notification has exceeded the 5-minute claim lease
 * (or lacks both claimed_at and created_at).
 */
export function isPendingClaimStale(
  notification: { notification_status?: string; claimed_at?: string | null; created_at?: string | null },
  nowMs: number = Date.now()
): boolean {
  if (notification.notification_status !== 'pending') {
    return false;
  }

  const ts = notification.claimed_at || notification.created_at;
  if (!ts) {
    return true;
  }

  const parsedMs = Date.parse(ts);
  if (Number.isNaN(parsedMs)) {
    return true;
  }

  return nowMs - parsedMs >= STALE_CLAIM_THRESHOLD_MS;
}

/**
 * Atomically transitions an abandoned 'pending' notification (>5 minutes) to 'uncertain'
 * without auto-resending, so an operator must reconcile against Resend logs first.
 */
export async function recoverStalePendingClaim(
  adminClient: any,
  notification: any,
  options?: { syncBookingEmailStatus?: boolean; nowMs?: number }
): Promise<{ recovered: boolean; notification: any }> {
  if (!isPendingClaimStale(notification, options?.nowMs)) {
    return { recovered: false, notification };
  }

  let query = adminClient
    .from('booking_notifications')
    .update({
      notification_status: 'uncertain',
      claimed_at: null,
      error_message: STALE_CLAIM_ERROR_MESSAGE,
    })
    .eq('id', notification.id)
    .eq('notification_status', 'pending');

  if (notification.claimed_at) {
    query = query.eq('claimed_at', notification.claimed_at);
  } else {
    query = query.is('claimed_at', null);
  }

  const { data: recoveredRow, error: recoverErr } = await query.select().maybeSingle();

  if (recoverErr) {
    console.error('[Notification Recovery] Stale pending transition error:', recoverErr.message);
    return { recovered: false, notification };
  }

  if (recoveredRow) {
    if (options?.syncBookingEmailStatus && notification.booking_id) {
      await adminClient
        .from('bookings')
        .update({
          email_status: 'uncertain',
          email_error: STALE_CLAIM_ERROR_MESSAGE,
        })
        .eq('id', notification.booking_id);
    }
    return { recovered: true, notification: recoveredRow };
  }

  // Concurrent transition happened first; fetch latest state to classify accurately.
  const { data: latestRow } = await adminClient
    .from('booking_notifications')
    .select('*')
    .eq('id', notification.id)
    .maybeSingle();

  return { recovered: false, notification: latestRow || notification };
}

/**
 * Shared atomic notification claim helper across retry, booking status updates,
 * immediate reminders, and scheduled reminders.
 */
export async function claimNotificationAttempt(
  adminClient: any,
  options: {
    existingNotification?: any | null;
    insertPayload?: BookingNotificationInsert;
    syncBookingEmailStatus?: boolean;
    nowMs?: number;
  }
): Promise<ClaimAttemptResult> {
  const nowIso = new Date(options.nowMs ?? Date.now()).toISOString();
  const existing = options.existingNotification;

  if (existing) {
    if (existing.notification_status === 'sent') {
      return { claimed: false, reason: 'already_sent', notification: existing };
    }

    if (existing.notification_status === 'uncertain') {
      return { claimed: false, reason: 'uncertain_requires_reconciliation', notification: existing };
    }

    if (existing.notification_status === 'pending') {
      const recovery = await recoverStalePendingClaim(adminClient, existing, {
        syncBookingEmailStatus: options.syncBookingEmailStatus,
        nowMs: options.nowMs,
      });

      if (recovery.recovered) {
        return {
          claimed: false,
          reason: 'stale_recovered_uncertain',
          notification: recovery.notification,
        };
      }

      const currentStatus = recovery.notification?.notification_status;
      if (currentStatus === 'sent') {
        return { claimed: false, reason: 'already_sent', notification: recovery.notification };
      }
      if (currentStatus === 'uncertain') {
        return {
          claimed: false,
          reason: 'uncertain_requires_reconciliation',
          notification: recovery.notification,
        };
      }
      if (currentStatus === 'pending') {
        return { claimed: false, reason: 'already_pending', notification: recovery.notification };
      }
      return { claimed: false, reason: 'concurrent_claim', notification: recovery.notification };
    }

    // Atomically transition 'failed' -> 'pending' with claim lease timestamp
    const nextAttempt = Number(existing.attempt_count ?? 0) + 1;
    const { data: claimedRow, error: claimErr } = await adminClient
      .from('booking_notifications')
      .update({
        notification_status: 'pending',
        claimed_at: nowIso,
        attempt_count: nextAttempt,
        error_message: null,
      })
      .eq('id', existing.id)
      .eq('notification_status', 'failed')
      .select()
      .maybeSingle();

    if (claimErr) {
      return { claimed: false, reason: 'db_error', error: claimErr.message };
    }

    if (!claimedRow) {
      return { claimed: false, reason: 'concurrent_claim' };
    }

    return { claimed: true, notification: claimedRow };
  }

  if (!options.insertPayload) {
    return { claimed: false, reason: 'db_error', error: 'Missing notification insert payload.' };
  }

  const { data: insertedRow, error: insertErr } = await adminClient
    .from('booking_notifications')
    .insert({
      ...options.insertPayload,
      notification_status: 'pending',
      claimed_at: nowIso,
      attempt_count: 1,
    })
    .select()
    .single();

  if (insertErr) {
    if (insertErr.code === '23505') {
      return { claimed: false, reason: 'concurrent_claim' };
    }
    return { claimed: false, reason: 'db_error', error: insertErr.message };
  }

  return { claimed: true, notification: insertedRow };
}

/**
 * Finalizes a claimed notification attempt based on Resend outcome:
 * - Confirmed acceptance with provider message ID -> 'sent'
 * - Ambiguous timeout/network failure or missing message ID -> 'uncertain'
 * - Definite provider rejection -> 'failed'
 */
export async function finalizeNotificationDispatch(
  adminClient: any,
  params: {
    recordId?: string | null;
    bookingId?: string | null;
    dispatchRes: EmailDispatchResult;
    syncBookingEmailStatus?: boolean;
  }
): Promise<{
  status: Exclude<NotificationStatus, 'pending'>;
  notification: any | null;
  errorMessage: string | null;
}> {
  const { recordId, bookingId, dispatchRes, syncBookingEmailStatus } = params;
  const confirmedMessageId =
    typeof dispatchRes.messageId === 'string' && dispatchRes.messageId.trim() !== ''
      ? dispatchRes.messageId.trim()
      : null;

  const isConfirmedSent = Boolean(dispatchRes.success && confirmedMessageId);
  const isUncertain = !isConfirmedSent && Boolean(dispatchRes.uncertain || dispatchRes.success);

  if (isConfirmedSent && confirmedMessageId) {
    const sentAt = new Date().toISOString();
    let updatedNotif: any = null;
    if (recordId) {
      const { data } = await adminClient
        .from('booking_notifications')
        .update({
          notification_status: 'sent',
          sent_at: sentAt,
          provider_message_id: confirmedMessageId,
          error_message: null,
          claimed_at: null,
        })
        .eq('id', recordId)
        .select()
        .single();
      updatedNotif = data;
    }

    if (syncBookingEmailStatus && bookingId) {
      await adminClient
        .from('bookings')
        .update({
          email_status: 'sent',
          email_sent_at: sentAt,
          email_message_id: confirmedMessageId,
          email_error: null,
        })
        .eq('id', bookingId);
    }

    return { status: 'sent', notification: updatedNotif, errorMessage: null };
  }

  const finalStatus: 'uncertain' | 'failed' = isUncertain ? 'uncertain' : 'failed';
  const errorMessage =
    dispatchRes.error ||
    (isUncertain
      ? 'Ambiguous provider response or timeout without message ID; verify Resend logs before resending.'
      : 'Provider rejected or failed to confirm email dispatch.');

  let updatedNotif: any = null;
  if (recordId) {
    const { data } = await adminClient
      .from('booking_notifications')
      .update({
        notification_status: finalStatus,
        error_message: errorMessage,
        claimed_at: null,
      })
      .eq('id', recordId)
      .select()
      .single();
    updatedNotif = data;
  }

  if (syncBookingEmailStatus && bookingId) {
    await adminClient
      .from('bookings')
      .update({
        email_status: finalStatus,
        email_error: errorMessage,
      })
      .eq('id', bookingId);
  }

  return { status: finalStatus, notification: updatedNotif, errorMessage };
}

/**
 * Owner-controlled reconciliation for 'uncertain' notifications after checking Resend logs:
 * - 'confirm_sent': records owner verification that Resend delivered the message
 * - 'confirm_not_sent': transitions back to 'failed' so the owner may explicitly retry
 */
export async function reconcileUncertainNotification(
  adminClient: any,
  params: {
    notification: any;
    resolution: 'confirm_sent' | 'confirm_not_sent';
    providerMessageId?: string | null;
    note?: string | null;
    syncBookingEmailStatus?: boolean;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; notification?: any }> {
  const { notification, resolution, providerMessageId, note, syncBookingEmailStatus } = params;

  if (notification.notification_status !== 'uncertain') {
    return {
      ok: false,
      statusCode: 409,
      error: `Only 'uncertain' notifications can be reconciled (current status: '${notification.notification_status}').`,
    };
  }

  if (resolution === 'confirm_sent') {
    const sentAt = new Date().toISOString();
    const cleanedMsgId =
      typeof providerMessageId === 'string' && providerMessageId.trim() !== ''
        ? providerMessageId.trim().slice(0, 120)
        : notification.provider_message_id || 'owner_verified_sent';

    const { data: updatedNotif, error } = await adminClient
      .from('booking_notifications')
      .update({
        notification_status: 'sent',
        sent_at: sentAt,
        provider_message_id: cleanedMsgId,
        error_message: null,
        claimed_at: null,
      })
      .eq('id', notification.id)
      .eq('notification_status', 'uncertain')
      .select()
      .maybeSingle();

    if (error) {
      return { ok: false, statusCode: 500, error: error.message };
    }
    if (!updatedNotif) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Notification status changed concurrently before reconciliation completed.',
      };
    }

    if (syncBookingEmailStatus && notification.booking_id) {
      await adminClient
        .from('bookings')
        .update({
          email_status: 'sent',
          email_sent_at: sentAt,
          email_message_id: cleanedMsgId,
          email_error: null,
        })
        .eq('id', notification.booking_id);
    }

    return { ok: true, notification: updatedNotif };
  }

  const unlockReason =
    (typeof note === 'string' && note.trim()) ||
    'Owner verified non-delivery in Resend logs; unlocked for manual retry.';

  const { data: updatedNotif, error } = await adminClient
    .from('booking_notifications')
    .update({
      notification_status: 'failed',
      error_message: unlockReason.slice(0, 500),
      claimed_at: null,
    })
    .eq('id', notification.id)
    .eq('notification_status', 'uncertain')
    .select()
    .maybeSingle();

  if (error) {
    return { ok: false, statusCode: 500, error: error.message };
  }
  if (!updatedNotif) {
    return {
      ok: false,
      statusCode: 409,
      error: 'Notification status changed concurrently before reconciliation completed.',
    };
  }

  if (syncBookingEmailStatus && notification.booking_id) {
    await adminClient
      .from('bookings')
      .update({
        email_status: 'failed',
        email_error: unlockReason.slice(0, 500),
      })
      .eq('id', notification.booking_id);
  }

  return { ok: true, notification: updatedNotif };
}
