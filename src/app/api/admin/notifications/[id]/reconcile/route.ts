import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyAdminApiRequest } from '@/lib/admin-auth';
import {
  reconcileUncertainNotification,
  recoverStalePendingClaim,
} from '@/lib/notification-dispatch';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: NextRequest,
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

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const resolution = body?.resolution;
  if (resolution !== 'confirm_sent' && resolution !== 'confirm_not_sent') {
    return NextResponse.json(
      { error: "Reconciliation resolution must be 'confirm_sent' or 'confirm_not_sent'." },
      { status: 400 }
    );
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
    console.error('[Admin Notification Reconcile] Lookup error:', notifErr.message);
    return NextResponse.json({ error: 'Failed to load notification record.' }, { status: 500 });
  }

  if (!notification) {
    return NextResponse.json({ error: 'Notification record not found.' }, { status: 404 });
  }

  // If the record is abandoned in 'pending' (>5 minutes), recover it to 'uncertain' first
  let targetNotification = notification;
  if (targetNotification.notification_status === 'pending') {
    const recovery = await recoverStalePendingClaim(adminClient, targetNotification, {
      syncBookingEmailStatus: true,
    });
    targetNotification = recovery.notification;
  }

  const result = await reconcileUncertainNotification(adminClient, {
    notification: targetNotification,
    resolution,
    providerMessageId: typeof body.provider_message_id === 'string' ? body.provider_message_id : undefined,
    note: typeof body.note === 'string' ? body.note : undefined,
    syncBookingEmailStatus: true,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, notification: targetNotification },
      { status: result.statusCode || 409 }
    );
  }

  return NextResponse.json({
    success: true,
    notification: result.notification,
    message:
      resolution === 'confirm_sent'
        ? 'Notification reconciled as confirmed sent.'
        : 'Notification reconciled as not sent and unlocked for manual retry.',
  });
}
