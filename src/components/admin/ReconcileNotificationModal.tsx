'use client';

import { useState } from 'react';
import { ShieldAlert, CheckCircle2, RotateCcw } from 'lucide-react';
import type { BookingNotification } from '@/types/database';

export default function ReconcileNotificationModal({
  notification,
  onClose,
  onReconciled,
}: {
  notification: BookingNotification;
  onClose: () => void;
  onReconciled: (result: { notification: BookingNotification; message: string }) => void;
}) {
  const [providerMessageId, setProviderMessageId] = useState(
    notification.provider_message_id || ''
  );
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitResolution(resolution: 'confirm_sent' | 'confirm_not_sent') {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/notifications/${encodeURIComponent(notification.id)}/reconcile`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resolution,
            provider_message_id: providerMessageId.trim() || undefined,
            note: note.trim() || undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to reconcile notification.');
      }
      onReconciled({
        notification: data.notification,
        message: data.message || 'Notification reconciled.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-orange-50 p-2.5 text-orange-700">
            <ShieldAlert size={20} />
          </div>
          <div>
            <h4 className="text-base font-bold text-[#0f2744]">
              Reconcile Uncertain Notification
            </h4>
            <p className="mt-1 text-xs text-slate-600">
              Booking <strong>{notification.booking_ref}</strong> ({notification.notification_type})
              to <strong>{notification.recipient_email}</strong> timed out or abandoned while pending.
              Check your Resend dashboard logs before selecting an action so you do not send duplicate emails.
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="mt-4 space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700" htmlFor="reconcile-msg-id">
              Resend Message ID (optional, if delivered)
            </label>
            <input
              id="reconcile-msg-id"
              type="text"
              value={providerMessageId}
              onChange={(e) => setProviderMessageId(e.target.value)}
              placeholder="e.g. re_abc123..."
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700" htmlFor="reconcile-note">
              Audit Note (optional)
            </label>
            <input
              id="reconcile-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Verified in Resend activity log..."
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-400"
            />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitResolution('confirm_not_sent')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
          >
            <RotateCcw size={13} /> Not Sent — Unlock Retry
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitResolution('confirm_sent')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 size={13} /> Confirm Delivered
          </button>
        </div>
      </div>
    </div>
  );
}
