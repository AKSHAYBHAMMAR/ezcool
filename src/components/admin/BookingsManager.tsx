'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  User,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type { Booking, BookingNotification, BookingStatus, Technician } from '@/types/database';
import ReconcileNotificationModal from '@/components/admin/ReconcileNotificationModal';

export interface BookingWithNotifications extends Booking {
  notifications?: BookingNotification[];
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function statusStyle(status: string) {
  const styles: Record<string, string> = {
    queued: 'bg-amber-50 text-amber-700 border-amber-200',
    confirmed: 'bg-sky-50 text-sky-700 border-sky-200',
    technician_assigned: 'bg-violet-50 text-violet-700 border-violet-200',
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
    in_progress: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  };
  return styles[status] || 'bg-slate-100 text-slate-600 border-slate-200';
}

export default function BookingsManager({
  initialBookings,
  technicians,
  initialRef,
  initialStatusFilter,
  loadError,
}: {
  initialBookings: BookingWithNotifications[];
  technicians: Technician[];
  initialRef?: string;
  initialStatusFilter?: string;
  loadError?: string | null;
}) {
  const router = useRouter();
  const [bookings, setBookings] = useState<BookingWithNotifications[]>(initialBookings);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    loadError ? { type: 'error', message: loadError } : null
  );

  // Selected booking drawer state
  const [selectedRef, setSelectedRef] = useState<string | null>(() => {
    if (!initialRef) return null;
    const match = initialBookings.find(
      (b) => b.booking_ref.toUpperCase() === initialRef.trim().toUpperCase()
    );
    return match ? match.booking_ref : null;
  });

  const selectedBooking = useMemo(
    () => bookings.find((b) => b.booking_ref === selectedRef) || null,
    [bookings, selectedRef]
  );

  // Action form state inside drawer
  const [techSelectId, setTechSelectId] = useState('');
  const [techName, setTechName] = useState('');
  const [techPhone, setTechPhone] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reconcileNotification, setReconcileNotification] = useState<BookingNotification | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    onConfirm: () => Promise<void>;
  } | null>(null);

  const uniqueServices = useMemo(() => {
    const set = new Set<string>();
    bookings.forEach((b) => {
      if (b.service_type) set.add(String(b.service_type));
    });
    return Array.from(set).sort();
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (serviceFilter !== 'all' && b.service_type !== serviceFilter) return false;
      if (dateFilter && b.preferred_date !== dateFilter && b.scheduled_service_date !== dateFilter) {
        return false;
      }
      if (q) {
        const hay = `${b.booking_ref} ${b.customer_name} ${b.customer_phone} ${b.customer_email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const tA = new Date(a.created_at).getTime();
      const tB = new Date(b.created_at).getTime();
      return sortOrder === 'newest' ? tB - tA : tA - tB;
    });
  }, [bookings, searchQuery, statusFilter, serviceFilter, dateFilter, sortOrder]);

  function openBooking(booking: BookingWithNotifications) {
    setSelectedRef(booking.booking_ref);
    setTechSelectId(booking.technician_id || '');
    setTechName(booking.technician_name || booking.assigned_technician || '');
    setTechPhone(booking.technician_phone || '');
    setScheduledDate(booking.scheduled_service_date || booking.preferred_date || '');
    setNotesInput(booking.notes || '');
    setCancelReason(booking.cancellation_reason || '');
    setFeedback(null);
  }

  async function refreshBookings() {
    setIsRefreshing(true);
    try {
      const res = await fetch('/api/bookings?include_notifications=true&limit=250', {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to refresh bookings.');
      }
      setBookings(data.bookings || []);
      router.refresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to refresh bookings.',
      });
    } finally {
      setIsRefreshing(false);
    }
  }

  async function patchBooking(payload: Record<string, unknown>, successPrefix: string) {
    if (!selectedBooking) return;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(selectedBooking.booking_ref)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update booking.');
      }

      const notifMsg = data.notification?.message ? ` (${data.notification.message})` : '';
      setFeedback({
        type: 'success',
        message: `${successPrefix}${notifMsg}`,
      });
      await refreshBookings();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update booking.',
      });
    } finally {
      setIsSubmitting(false);
      setConfirmAction(null);
    }
  }

  async function retryNotificationById(notificationId: string) {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/notifications/${encodeURIComponent(notificationId)}/retry`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to retry customer notification.');
      }
      setFeedback({
        type: 'success',
        message: data.message || 'Notification dispatched successfully.',
      });
      await refreshBookings();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Retry failed.',
      });
    } finally {
      setIsSubmitting(false);
      setConfirmAction(null);
    }
  }

  const activeTechs = technicians.filter((t) => t.is_active);
  const currentStatus = selectedBooking?.status as BookingStatus | undefined;

  return (
    <div className="space-y-6">
      {/* Feedback Banner */}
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
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 hover:bg-black/5"
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Search & Filters Bar */}
      <div className="rounded-2xl border border-[#dcecf7] bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="relative xl:col-span-2">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ref, customer name, or phone..."
              aria-label="Search bookings"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-sky-400 focus:bg-white"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-sky-400 focus:bg-white"
          >
            <option value="all">All statuses</option>
            <option value="queued">Queued</option>
            <option value="confirmed">Confirmed</option>
            <option value="technician_assigned">Technician Assigned</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            aria-label="Filter by service type"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-sky-400 focus:bg-white"
          >
            <option value="all">All services</option>
            {uniqueServices.map((srv) => (
              <option key={srv} value={srv}>
                {srv}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by service date"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-sky-400 focus:bg-white"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-500 hover:bg-slate-100"
                title="Clear date filter"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
              aria-label="Sort bookings"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-sky-400 focus:bg-white"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
            <button
              type="button"
              onClick={refreshBookings}
              disabled={isRefreshing}
              className="inline-flex h-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              title="Refresh bookings"
              aria-label="Refresh bookings"
            >
              <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Showing {filteredBookings.length} of {bookings.length} reservations
        </p>
      </div>

      {/* Bookings Table */}
      <div className="overflow-hidden rounded-2xl border border-[#dcecf7] bg-white shadow-sm">
        {filteredBookings.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <CalendarDays className="mx-auto text-slate-300" size={30} />
            <p className="mt-3 text-sm font-semibold text-slate-700">No matching bookings found</p>
            <p className="mt-1 text-xs text-slate-400">Try clearing or adjusting your search or filter criteria.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Reference</th>
                  <th className="px-5 py-3.5 font-semibold">Customer</th>
                  <th className="px-5 py-3.5 font-semibold">Service</th>
                  <th className="px-5 py-3.5 font-semibold">Service Date</th>
                  <th className="px-5 py-3.5 font-semibold">Technician</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold">Email</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBookings.map((b) => (
                  <tr
                    key={b.id}
                    onClick={() => openBooking(b)}
                    className={`cursor-pointer transition hover:bg-sky-50/40 ${
                      selectedRef === b.booking_ref ? 'bg-sky-50/70' : ''
                    }`}
                  >
                    <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-semibold text-sky-700">
                      {b.booking_ref}
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-800">{b.customer_name}</p>
                      <p className="text-xs text-slate-500">{b.customer_phone}</p>
                    </td>
                    <td className="px-5 py-4 text-slate-700">{b.service_type}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                      <span>{formatDate(b.scheduled_service_date || b.preferred_date)}</span>
                      {b.scheduled_service_date && b.scheduled_service_date !== b.preferred_date && (
                        <span className="block text-[11px] text-sky-600">
                          Pref: {formatDate(b.preferred_date)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600">
                      {b.technician_name || b.assigned_technician || <span className="text-slate-400">Unassigned</span>}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusStyle(
                          b.status
                        )}`}
                      >
                        {String(b.status).replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold">
                      <span
                        className={
                          b.email_status === 'sent'
                            ? 'text-emerald-700'
                            : b.email_status === 'failed'
                              ? 'text-rose-700'
                              : b.email_status === 'uncertain'
                                ? 'text-orange-700'
                                : 'text-amber-700'
                        }
                      >
                        {b.email_status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openBooking(b);
                        }}
                        className="rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Booking Detail & Actions Slide-over Modal */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Booking ${selectedBooking.booking_ref} details`}
        >
          <div className="flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
              <div>
                <p className="font-mono text-xs font-semibold text-sky-700">{selectedBooking.booking_ref}</p>
                <h3 className="text-lg font-bold text-[#0f2744]">{selectedBooking.customer_name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRef(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Close booking details"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-6 p-6">
              {/* Status Badge & Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f4f9fd] p-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Current Status
                  </span>
                  <div className="mt-1">
                    <span
                      className={`inline-block rounded-full border px-3 py-1 text-xs font-semibold ${statusStyle(
                        selectedBooking.status
                      )}`}
                    >
                      {String(selectedBooking.status).replaceAll('_', ' ').toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <p>Created: {formatDate(selectedBooking.created_at)}</p>
                  <p>Preferred Date: {formatDate(selectedBooking.preferred_date)}</p>
                </div>
              </div>

              {/* Customer & Service Details */}
              <div className="grid gap-3 rounded-xl border border-slate-200 p-4 text-sm">
                <div className="flex items-start gap-2.5">
                  <Phone size={16} className="mt-0.5 text-sky-600" />
                  <div>
                    <p className="text-xs text-slate-400">Phone</p>
                    <p className="font-semibold text-slate-800">{selectedBooking.customer_phone}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Mail size={16} className="mt-0.5 text-sky-600" />
                  <div>
                    <p className="text-xs text-slate-400">Email</p>
                    <p className="font-semibold text-slate-800">{selectedBooking.customer_email}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin size={16} className="mt-0.5 text-sky-600" />
                  <div>
                    <p className="text-xs text-slate-400">Service Address</p>
                    <p className="font-medium text-slate-800">{selectedBooking.service_address}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Wrench size={16} className="mt-0.5 text-sky-600" />
                  <div>
                    <p className="text-xs text-slate-400">Requested Service & AC System</p>
                    <p className="font-semibold text-slate-800">{selectedBooking.service_type}</p>
                    <p className="text-xs text-slate-500">{selectedBooking.system_type}</p>
                  </div>
                </div>
                {selectedBooking.cancellation_reason && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <strong>Cancellation reason:</strong> {selectedBooking.cancellation_reason}
                  </div>
                )}
              </div>

              {/* Admin Update & Dispatch Form */}
              <div className="space-y-4 rounded-xl border border-slate-200 p-4">
                <h4 className="text-sm font-bold text-[#0f2744]">Manage Dispatch & Details</h4>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Scheduled Service Date
                  </label>
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    disabled={currentStatus === 'completed' || currentStatus === 'cancelled'}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 disabled:bg-slate-100"
                  />
                </div>

                {activeTechs.length > 0 && currentStatus !== 'completed' && currentStatus !== 'cancelled' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Select Registered Technician
                    </label>
                    <select
                      value={techSelectId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setTechSelectId(id);
                        const found = activeTechs.find((t) => t.id === id);
                        if (found) {
                          setTechName(found.name);
                          setTechPhone(found.phone);
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800"
                    >
                      <option value="">Custom / Manual Entry</option>
                      {activeTechs.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.phone}){t.specialization ? ` — ${t.specialization}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Technician Name
                    </label>
                    <input
                      type="text"
                      value={techName}
                      onChange={(e) => {
                        setTechName(e.target.value);
                        setTechSelectId('');
                      }}
                      disabled={currentStatus === 'completed' || currentStatus === 'cancelled'}
                      placeholder="e.g. Rajesh Patel"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Technician Phone (10 digits)
                    </label>
                    <input
                      type="tel"
                      maxLength={10}
                      value={techPhone}
                      onChange={(e) => setTechPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      disabled={currentStatus === 'completed' || currentStatus === 'cancelled'}
                      placeholder="10-digit number"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Admin Notes</label>
                  <textarea
                    rows={2}
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Internal or customer-visible dispatch notes..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                {/* Action Buttons respecting ALLOWED_TRANSITIONS */}
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      patchBooking(
                        {
                          notes: notesInput,
                          ...(currentStatus !== 'completed' && currentStatus !== 'cancelled'
                            ? {
                                scheduled_service_date: scheduledDate || null,
                                ...(techSelectId ? { technician_id: techSelectId } : {}),
                                technician_name: techName || null,
                                technician_phone: techPhone || null,
                              }
                            : {}),
                        },
                        'Booking details saved.'
                      )
                    }
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save Details
                  </button>

                  {currentStatus === 'queued' && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() =>
                        patchBooking(
                          {
                            status: 'confirmed',
                            scheduled_service_date: scheduledDate || null,
                            notes: notesInput,
                          },
                          'Booking confirmed.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284c7] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0369a1] disabled:opacity-50"
                    >
                      <CheckCircle2 size={14} /> Confirm Booking
                    </button>
                  )}

                  {(currentStatus === 'confirmed' || currentStatus === 'technician_assigned') && (
                    <button
                      type="button"
                      disabled={isSubmitting || !techName.trim()}
                      onClick={() =>
                        patchBooking(
                          {
                            status: 'technician_assigned',
                            ...(techSelectId ? { technician_id: techSelectId } : {}),
                            technician_name: techName.trim(),
                            technician_phone: techPhone || null,
                            scheduled_service_date: scheduledDate || null,
                            notes: notesInput,
                          },
                          currentStatus === 'confirmed'
                            ? 'Technician assigned.'
                            : 'Technician details updated.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
                    >
                      <User size={14} />{' '}
                      {currentStatus === 'confirmed' ? 'Assign Technician' : 'Update Technician'}
                    </button>
                  )}

                  {(currentStatus === 'technician_assigned' || currentStatus === 'in_progress') && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() =>
                        setConfirmAction({
                          title: 'Mark booking completed?',
                          description: `Marking ${selectedBooking.booking_ref} as completed is final and sends the completion email to ${selectedBooking.customer_email}.`,
                          confirmLabel: 'Mark Completed',
                          tone: 'primary',
                          onConfirm: () =>
                            patchBooking(
                              {
                                status: 'completed',
                                notes: notesInput,
                              },
                              'Booking marked completed.'
                            ),
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 size={14} /> Mark Completed
                    </button>
                  )}
                </div>

                {/* Cancel Section (Non-terminal statuses only) */}
                {currentStatus !== 'completed' && currentStatus !== 'cancelled' && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <label className="mb-1 block text-xs font-semibold text-rose-700">
                      Cancellation Reason (required to cancel)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Reason for cancelling reservation..."
                        className="w-full rounded-lg border border-rose-200 bg-rose-50/40 px-3 py-2 text-xs text-slate-800"
                      />
                      <button
                        type="button"
                        disabled={isSubmitting || cancelReason.trim().length < 3}
                        onClick={() =>
                          setConfirmAction({
                            title: 'Cancel this booking?',
                            description: `Cancelling ${selectedBooking.booking_ref} cannot be undone and will notify ${selectedBooking.customer_email}.`,
                            confirmLabel: 'Confirm Cancellation',
                            tone: 'danger',
                            onConfirm: () =>
                              patchBooking(
                                {
                                  status: 'cancelled',
                                  cancellation_reason: cancelReason.trim(),
                                  notes: notesInput,
                                },
                                'Booking cancelled.'
                              ),
                          })
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        <XCircle size={14} /> Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Notification Audit History */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-[#0f2744]">Notification History</h4>
                  <span className="text-xs text-slate-400">
                    Booking email status: <strong>{selectedBooking.email_status}</strong>
                  </span>
                </div>

                {selectedBooking.email_error && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                    Last error: {selectedBooking.email_error}
                  </p>
                )}

                {selectedBooking.notifications && selectedBooking.notifications.length > 0 ? (
                  <div className="space-y-2">
                    {selectedBooking.notifications.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-800">{n.notification_type}</p>
                          <p className="text-slate-500">
                            Status: <strong>{n.notification_status}</strong>
                            {n.sent_at ? ` · ${formatDate(n.sent_at)}` : ''}
                          </p>
                          {n.error_message && (
                            <p className="mt-1 text-rose-600">{n.error_message}</p>
                          )}
                        </div>
                        {n.notification_status === 'uncertain' && (
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => setReconcileNotification(n)}
                            className="shrink-0 rounded-lg bg-orange-600 px-3 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                          >
                            Reconcile
                          </button>
                        )}
                        {(n.notification_status === 'failed' || n.notification_status === 'pending') && (
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() =>
                              setConfirmAction({
                                title:
                                  n.notification_status === 'pending'
                                    ? 'Check or retry pending notification?'
                                    : 'Retry failed notification?',
                                description: `Check/re-send '${n.notification_type}' email to ${n.recipient_email}?`,
                                confirmLabel: n.notification_status === 'pending' ? 'Check / Retry' : 'Retry Email',
                                tone: 'primary',
                                onConfirm: () => retryNotificationById(n.id),
                              })
                            }
                            className="shrink-0 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            {n.notification_status === 'pending' ? 'Check / Retry' : 'Retry'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2 text-xs text-slate-500">
                    <p>No detailed notification audit rows recorded yet.</p>
                    {selectedBooking.email_status === 'failed' && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() =>
                          setConfirmAction({
                            title: 'Retry customer email?',
                            description: `Attempt to re-send confirmation email for ${selectedBooking.booking_ref} to ${selectedBooking.customer_email}?`,
                            confirmLabel: 'Retry Email',
                            tone: 'primary',
                            onConfirm: () =>
                              patchBooking(
                                { retry_notification: true },
                                'Notification retry attempted.'
                              ),
                          })
                        }
                        className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        Retry Notification
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div
                className={`rounded-xl p-2.5 ${
                  confirmAction.tone === 'danger' ? 'bg-rose-50 text-rose-600' : 'bg-sky-50 text-sky-600'
                }`}
              >
                <AlertTriangle size={20} />
              </div>
              <div>
                <h4 id="confirm-dialog-title" className="text-base font-bold text-[#0f2744]">
                  {confirmAction.title}
                </h4>
                <p className="mt-1.5 text-sm text-slate-600">{confirmAction.description}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Keep Editing
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => confirmAction.onConfirm()}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  confirmAction.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {isSubmitting ? 'Processing…' : confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
      {reconcileNotification && (
        <ReconcileNotificationModal
          notification={reconcileNotification}
          onClose={() => setReconcileNotification(null)}
          onReconciled={async ({ message }) => {
            setReconcileNotification(null);
            setFeedback({ type: 'success', message });
            await refreshBookings();
          }}
        />
      )}
    </div>
  );
}
