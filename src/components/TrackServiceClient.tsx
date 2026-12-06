'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { BookingStatus } from '@/types/database';

interface TrackedBooking {
  booking_ref: string;
  customer_name: string;
  service_type: string;
  system_type: string;
  preferred_date: string;
  scheduled_service_date?: string | null;
  arrival_window?: string | null;
  status: BookingStatus;
  technician_name?: string | null;
  technician_phone?: string | null;
  cancellation_reason?: string | null;
  created_at: string;
  updated_at?: string;
}

const BOOKING_REF_REGEX = /^[A-Z0-9-]{4,32}$/;

const STATUS_META: Record<
  BookingStatus,
  {
    label: string;
    badgeClass: string;
    description: string;
    stepIndex: number;
  }
> = {
  queued: {
    label: 'Queued',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    description: 'Your service request is queued and awaiting confirmation from our dispatch team.',
    stepIndex: 0,
  },
  confirmed: {
    label: 'Confirmed',
    badgeClass: 'bg-sky-50 text-[#0369a1] border-[#bae6fd]',
    description: 'Your appointment is confirmed. A certified technician will be assigned shortly.',
    stepIndex: 1,
  },
  technician_assigned: {
    label: 'Technician Assigned',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
    description: 'A specialist has been assigned to your service visit.',
    stepIndex: 2,
  },
  in_progress: {
    label: 'In Progress',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    description: 'Your AC service visit is currently underway.',
    stepIndex: 2,
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    description: 'Your AC service appointment has been completed.',
    stepIndex: 3,
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    description: 'This service reservation has been cancelled.',
    stepIndex: -1,
  },
};

const LIFECYCLE_STEPS = [
  { key: 'queued', label: 'Queued' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'technician_assigned', label: 'Technician Assigned' },
  { key: 'completed', label: 'Completed' },
] as const;

function formatDate(dateStr?: string | null) {
  if (!dateStr) return null;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateStr;
  }
}

export default function TrackServiceClient() {
  const searchParams = useSearchParams();
  const [bookingId, setBookingId] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [booking, setBooking] = useState<TrackedBooking | null>(null);

  useEffect(() => {
    const refParam = searchParams.get('ref');
    if (refParam && !bookingId) {
      setBookingId(refParam.trim().toUpperCase());
    }
  }, [searchParams, bookingId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedRef = bookingId.trim().toUpperCase();
    const cleanPhone = mobileNumber.replace(/\D/g, '');

    setErrorMessage(null);
    setBooking(null);

    if (!normalizedRef || !BOOKING_REF_REGEX.test(normalizedRef)) {
      setErrorMessage('Please enter a valid Booking ID (for example: EZCOOL-304565).');
      return;
    }

    if (cleanPhone.length !== 10) {
      setErrorMessage('Please enter the 10-digit mobile number registered with this booking.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(
        `/api/bookings/${encodeURIComponent(normalizedRef)}?phone=${encodeURIComponent(cleanPhone)}`,
        { cache: 'no-store' }
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data?.booking) {
        throw new Error(
          data?.error || 'No booking matched that Booking ID and mobile number.'
        );
      }

      setBooking(data.booking as TrackedBooking);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to check booking status right now. Please try again.';
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  const statusInfo = booking
    ? STATUS_META[booking.status] || {
        label: String(booking.status).replaceAll('_', ' '),
        badgeClass: 'bg-slate-100 text-slate-800 border-slate-200',
        description: 'Current status retrieved from EZCOOL dispatch.',
        stepIndex: 0,
      }
    : null;

  const activeScheduleDate =
    booking?.scheduled_service_date || booking?.preferred_date || null;

  return (
    <div className="space-y-6 sm:space-y-8 max-w-2xl mx-auto">
      {/* Lookup Card */}
      <div className="glass-card rounded-2xl sm:rounded-3xl p-4 xs:p-6 sm:p-8 md:p-10 border border-[#d0e6f7] bg-white/95 shadow-[0_20px_50px_-10px_rgba(2,132,199,0.14)]">
        <form onSubmit={handleSubmit} noValidate className="space-y-4 xs:space-y-5 sm:space-y-6">
          <div className="pb-3 sm:pb-4 border-b border-[#e2eef8]">
            <h2 className="font-headline text-lg sm:text-2xl text-[#0f2744] font-medium">
              Verify Your Booking
            </h2>
            <p className="font-sans text-xs sm:text-sm text-[#486581] mt-1">
              For privacy, both your Booking ID and registered 10-digit mobile number are required.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50/90 border border-red-200 text-red-700 text-xs flex items-center gap-2.5"
            >
              <span className="material-symbols-outlined text-[20px] text-red-600 flex-shrink-0">
                error
              </span>
              <span className="font-sans leading-normal">{errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
            <div>
              <label
                htmlFor="track-booking-id"
                className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold"
              >
                Booking ID <span className="text-red-500">*</span>
              </label>
              <input
                id="track-booking-id"
                name="booking_id"
                type="text"
                required
                autoComplete="off"
                placeholder="e.g. EZCOOL-304565"
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value.toUpperCase())}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-mono text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="track-mobile-number"
                className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold"
              >
                Registered Mobile Number <span className="text-red-500">*</span>
              </label>
              <input
                id="track-mobile-number"
                name="mobile_number"
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
                required
                placeholder="10-digit mobile number"
                value={mobileNumber}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/\D/g, '');
                  if (digitsOnly.length <= 10) setMobileNumber(digitsOnly);
                }}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className={`w-full min-h-[50px] py-3.5 sm:py-4 rounded-full bg-gradient-to-r from-[#0284c7] to-[#0ea5e9] text-white font-headline text-xs xs:text-sm tracking-tight font-semibold hover:from-[#0369a1] hover:to-[#0284c7] hover:shadow-[0_6px_22px_rgba(2,132,199,0.35)] transition-all duration-300 active:scale-[0.98] flex items-center justify-center gap-2 ${
              loading ? 'opacity-70 cursor-not-allowed' : ''
            }`}
          >
            <span>{loading ? 'Checking Booking Status...' : 'Track Service'}</span>
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              {loading ? 'progress_activity' : 'search'}
            </span>
          </button>
        </form>
      </div>

      {/* Verified Booking Results */}
      {booking && statusInfo && (
        <section
          aria-live="polite"
          className="glass-card rounded-2xl sm:rounded-3xl p-4 xs:p-6 sm:p-8 md:p-10 border border-[#d0e6f7] bg-white/95 shadow-[0_20px_50px_-10px_rgba(2,132,199,0.14)] space-y-6"
        >
          {/* Header Status Row */}
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#e2eef8]">
            <div>
              <span className="font-mono text-[10px] sm:text-xs text-[#0284c7] tracking-widest uppercase font-semibold">
                BOOKING REFERENCE
              </span>
              <h3 className="font-mono text-lg sm:text-2xl text-[#0f2744] font-bold mt-0.5">
                {booking.booking_ref}
              </h3>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono text-xs font-semibold ${statusInfo.badgeClass}`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              <span>{statusInfo.label}</span>
            </span>
          </div>

          <p className="font-sans text-xs sm:text-sm text-[#486581] leading-relaxed">
            {statusInfo.description}
          </p>

          {/* Lifecycle Progress Stepper */}
          {booking.status === 'cancelled' ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 space-y-1.5">
              <p className="font-mono text-xs font-semibold text-rose-800 uppercase">
                Reservation Cancelled
              </p>
              <p className="font-sans text-xs sm:text-sm text-rose-700">
                {booking.cancellation_reason
                  ? booking.cancellation_reason
                  : 'This reservation was cancelled. Please schedule a new visit if you still need service.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {LIFECYCLE_STEPS.map((step, index) => {
                const isDone = statusInfo.stepIndex >= index;
                const isCurrent = statusInfo.stepIndex === index;
                return (
                  <div
                    key={step.key}
                    className={`rounded-xl border p-3 transition-colors ${
                      isCurrent
                        ? 'border-[#0284c7] bg-[#e0f2fe]/70'
                        : isDone
                          ? 'border-[#bae6fd] bg-[#f4f9fd]'
                          : 'border-slate-200 bg-slate-50/70 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="font-mono text-[10px] font-semibold text-[#627d98]">
                        0{index + 1}
                      </span>
                      <span
                        className={`material-symbols-outlined text-[16px] ${
                          isDone ? 'text-[#0284c7]' : 'text-slate-400'
                        }`}
                      >
                        {isDone ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </div>
                    <p
                      className={`font-sans text-xs font-semibold leading-snug ${
                        isDone ? 'text-[#0f2744]' : 'text-slate-500'
                      }`}
                    >
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Verified Booking Details Grid */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4 rounded-xl bg-[#f4f9fd] border border-[#d0e6f7] p-4 sm:p-5 text-xs sm:text-sm">
            <div>
              <dt className="font-mono text-[10px] text-[#627d98] uppercase tracking-wider">
                Customer Name
              </dt>
              <dd className="mt-1 font-sans font-semibold text-[#0f2744]">
                {booking.customer_name}
              </dd>
            </div>

            <div>
              <dt className="font-mono text-[10px] text-[#627d98] uppercase tracking-wider">
                Requested Service
              </dt>
              <dd className="mt-1 font-sans font-semibold text-[#0284c7]">
                {booking.service_type}
              </dd>
            </div>

            <div>
              <dt className="font-mono text-[10px] text-[#627d98] uppercase tracking-wider">
                {booking.scheduled_service_date ? 'Scheduled Service Date' : 'Preferred Service Date'}
              </dt>
              <dd className="mt-1 font-sans font-medium text-[#0f2744]">
                {formatDate(activeScheduleDate) || 'Not scheduled yet'}
              </dd>
            </div>

            {booking.arrival_window && (
              <div>
                <dt className="font-mono text-[10px] text-[#627d98] uppercase tracking-wider">
                  Dispatch Window
                </dt>
                <dd className="mt-1 font-sans font-medium text-[#0f2744]">
                  {booking.arrival_window}
                </dd>
              </div>
            )}

            <div>
              <dt className="font-mono text-[10px] text-[#627d98] uppercase tracking-wider">
                System Type
              </dt>
              <dd className="mt-1 font-sans font-medium text-[#0f2744]">
                {booking.system_type}
              </dd>
            </div>

            <div>
              <dt className="font-mono text-[10px] text-[#627d98] uppercase tracking-wider">
                Assigned Technician
              </dt>
              <dd className="mt-1 font-sans font-medium text-[#0f2744]">
                {booking.technician_name ? (
                  <span>
                    {booking.technician_name}
                    {booking.technician_phone ? ` · ${booking.technician_phone}` : ''}
                  </span>
                ) : (
                  <span className="text-[#627d98]">Not assigned yet</span>
                )}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e2eef8]">
            <p className="font-sans text-xs text-[#627d98]">
              Need help? Call concierge at{' '}
              <a href="tel:+18005553926" className="text-[#0284c7] font-semibold hover:underline">
                +1 800 555 3926
              </a>
            </p>
            <Link
              href="/#booking"
              className="font-mono text-xs font-semibold text-[#0284c7] hover:text-[#0369a1] hover:underline"
            >
              Book another service
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
