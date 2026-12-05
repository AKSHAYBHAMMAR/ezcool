'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Eye,
  MailWarning,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BookingNotification } from '@/types/database';
import ReconcileNotificationModal from '@/components/admin/ReconcileNotificationModal';

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export default function NotificationsManager({
  initialNotifications,
  initialStatusFilter,
  loadError,
}: {
  initialNotifications: BookingNotification[];
  initialStatusFilter?: string;
  loadError?: string | null;
}) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<BookingNotification[]>(initialNotifications);
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailItem, setDetailItem] = useState<BookingNotification | null>(null);
  const [confirmRetry, setConfirmRetry] = useState<BookingNotification | null>(null);
  const [reconcileItem, setReconcileItem] = useState<BookingNotification | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    loadError ? { type: 'error', message: loadError } : null
  );

  const counts = useMemo(() => {
    return {
      all: notifications.length,
      sent: notifications.filter((n) => n.notification_status === 'sent').length,
      pending: notifications.filter((n) => n.notification_status === 'pending').length,
      uncertain: notifications.filter((n) => n.notification_status === 'uncertain').length,
      failed: notifications.filter((n) => n.notification_status === 'failed').length,
    };
  }, [notifications]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (statusFilter !== 'all' && n.notification_status !== statusFilter) return false;
      if (q) {
        const hay = `${n.booking_ref} ${n.recipient_email} ${n.notification_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, statusFilter, searchQuery]);

  async function handleRetry(notif: BookingNotification) {
    setRetrying(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/notifications/${encodeURIComponent(notif.id)}/retry`, {
        method: 'POST',
      });
      const data = await res.json();

      if (data.notification) {
        setNotifications((prev) =>
          prev.map((item) => (item.id === notif.id ? data.notification : item))
        );
        if (detailItem?.id === notif.id) {
          setDetailItem(data.notification);
        }
      }

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Email delivery failed.');
      }

      setFeedback({
        type: 'success',
        message: `Notification '${notif.notification_type}' for ${notif.booking_ref} delivered successfully.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to retry notification.',
      });
    } finally {
      setRetrying(false);
      setConfirmRetry(null);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="alert"
          className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss message">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#dcecf7] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['all', `All (${counts.all})`],
              ['sent', `Sent (${counts.sent})`],
              ['pending', `Pending (${counts.pending})`],
              ['uncertain', `Uncertain (${counts.uncertain})`],
              ['failed', `Failed (${counts.failed})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                statusFilter === key
                  ? 'bg-[#0284c7] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by booking ref or email..."
            aria-label="Search notifications"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-sky-400 focus:bg-white"
          />
        </div>
      </div>

      {/* Notifications Table */}
      <div className="overflow-hidden rounded-2xl border border-[#dcecf7] bg-white shadow-sm">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <MailWarning className="mx-auto text-slate-300" size={30} />
            <p className="mt-3 text-sm font-semibold text-slate-700">No notifications found</p>
            <p className="mt-1 text-xs text-slate-400">
              Email delivery events appear here as customer notifications are dispatched.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Booking Ref</th>
                  <th className="px-5 py-3.5 font-semibold">Recipient Email</th>
                  <th className="px-5 py-3.5 font-semibold">Type</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold">Sent Time</th>
                  <th className="px-5 py-3.5 font-semibold">Provider ID / Error</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((n) => (
                  <tr key={n.id} className="hover:bg-sky-50/40">
                    <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-semibold text-sky-700">
                      <Link
                        href={`/admin/bookings?ref=${encodeURIComponent(n.booking_ref)}`}
                        className="hover:underline"
                      >
                        {n.booking_ref}
                      </Link>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-700">{n.recipient_email}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-medium text-slate-700">
                      {n.notification_type}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          n.notification_status === 'sent'
                            ? 'bg-emerald-50 text-emerald-700'
                            : n.notification_status === 'failed'
                              ? 'bg-rose-50 text-rose-700'
                              : n.notification_status === 'uncertain'
                                ? 'bg-orange-50 text-orange-800 border border-orange-200'
                                : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {n.notification_status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                      {formatDateTime(n.sent_at)}
                    </td>
                    <td className="max-w-xs truncate px-5 py-4 text-xs">
                      {n.notification_status === 'sent' ? (
                        <span className="font-mono text-slate-500">
                          {n.provider_message_id || '—'}
                        </span>
                      ) : n.notification_status === 'uncertain' ? (
                        <span className="text-orange-800">
                          {n.error_message || 'Unconfirmed delivery — inspect Resend logs'}
                        </span>
                      ) : (
                        <span className="text-rose-700">{n.error_message || 'Pending dispatch'}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailItem(n)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          title="View notification details"
                          aria-label={`Inspect ${n.booking_ref} ${n.notification_type}`}
                        >
                          <Eye size={14} />
                        </button>
                        {n.notification_status === 'uncertain' && (
                          <button
                            type="button"
                            onClick={() => setReconcileItem(n)}
                            className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                          >
                            <ShieldAlert size={12} /> Reconcile
                          </button>
                        )}
                        {(n.notification_status === 'failed' || n.notification_status === 'pending') && (
                          <button
                            type="button"
                            onClick={() => setConfirmRetry(n)}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                          >
                            <RefreshCw size={12} /> {n.notification_status === 'pending' ? 'Check / Retry' : 'Retry'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-sky-700">{detailItem.booking_ref}</p>
                <h3 className="text-base font-bold text-[#0f2744]">{detailItem.notification_type}</h3>
              </div>
              <button type="button" onClick={() => setDetailItem(null)} aria-label="Close modal">
                <X size={18} className="text-slate-400" />
              </button>
            </div>
            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Recipient</dt>
                <dd className="font-semibold text-slate-800">{detailItem.recipient_email}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Status</dt>
                <dd className="font-semibold text-slate-800">{detailItem.notification_status}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Attempts</dt>
                <dd className="text-slate-700">{detailItem.attempt_count ?? 1}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Claimed At</dt>
                <dd className="text-slate-700">{formatDateTime(detailItem.claimed_at)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Created At</dt>
                <dd className="text-slate-700">{formatDateTime(detailItem.created_at)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Sent At</dt>
                <dd className="text-slate-700">{formatDateTime(detailItem.sent_at)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Provider Message ID</dt>
                <dd className="font-mono text-slate-700">{detailItem.provider_message_id || '—'}</dd>
              </div>
              {detailItem.error_message && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800">
                  <strong>Details / Reason:</strong> {detailItem.error_message}
                </div>
              )}
            </dl>
            <div className="mt-6 flex justify-end gap-2">
              {detailItem.notification_status === 'uncertain' && (
                <button
                  type="button"
                  onClick={() => setReconcileItem(detailItem)}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  Reconcile
                </button>
              )}
              {(detailItem.notification_status === 'failed' || detailItem.notification_status === 'pending') && (
                <button
                  type="button"
                  onClick={() => setConfirmRetry(detailItem)}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  {detailItem.notification_status === 'pending' ? 'Check / Retry' : 'Retry Delivery'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Retry Confirmation Dialog */}
      {confirmRetry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-sky-50 p-2.5 text-sky-600">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h4 className="text-base font-bold text-[#0f2744]">Retry customer notification?</h4>
                <p className="mt-1.5 text-sm text-slate-600">
                  Attempt to dispatch <strong>{confirmRetry.notification_type}</strong> for booking{' '}
                  <strong>{confirmRetry.booking_ref}</strong> to {confirmRetry.recipient_email}?
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={retrying}
                onClick={() => setConfirmRetry(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={retrying}
                onClick={() => handleRetry(confirmRetry)}
                className="rounded-lg bg-[#0284c7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369a1] disabled:opacity-50"
              >
                {retrying ? 'Sending…' : 'Send Notification'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner Reconciliation Modal */}
      {reconcileItem && (
        <ReconcileNotificationModal
          notification={reconcileItem}
          onClose={() => setReconcileItem(null)}
          onReconciled={({ notification: updated, message }) => {
            setNotifications((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            );
            if (detailItem?.id === updated.id) {
              setDetailItem(updated);
            }
            setReconcileItem(null);
            setFeedback({ type: 'success', message });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
