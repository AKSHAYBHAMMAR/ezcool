'use client';

import React, { useState } from 'react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function BookingSection() {
  const [mode, setMode] = useState<'create' | 'lookup'>('create');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [serviceType, setServiceType] = useState('');
  const [otherServiceDescription, setOtherServiceDescription] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [date, setDate] = useState('');
  const [bookingSuccess, setBookingSuccess] = useState(false);
  const [bookingRef, setBookingRef] = useState('');
  const [bookingStatus, setBookingStatus] = useState('queued');
  const [emailDeliveryStatus, setEmailDeliveryStatus] = useState<{
    sent: boolean;
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Lookup state
  const [lookupRef, setLookupRef] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<{
    booking_ref: string;
    customer_name: string;
    service_type: string;
    preferred_date: string;
    scheduled_service_date?: string | null;
    arrival_window?: string | null;
    status: string;
    technician_name?: string | null;
    technician_phone?: string | null;
    assigned_technician?: string | null;
    cancellation_reason?: string | null;
  } | null>(null);

  // Minimum selectable date: today in local browser calendar
  const todayStr = new Intl.DateTimeFormat('en-CA').format(new Date());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSubmitError(null);

    // 1. Full Name validation
    if (!name.trim() || name.trim().length < 2) {
      setSubmitError('Please enter your full name (minimum 2 characters).');
      setIsSubmitting(false);
      return;
    }

    // 2. Contact Number validation (10 digits)
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setSubmitError('Please enter a valid 10-digit mobile number.');
      setIsSubmitting(false);
      return;
    }

    // 3. Service Type validation
    if (!serviceType) {
      setSubmitError('Please select the AC service you need.');
      setIsSubmitting(false);
      return;
    }

    if (serviceType === 'Other Service' && (!otherServiceDescription.trim() || otherServiceDescription.trim().length < 3)) {
      setSubmitError('Please describe the service you require (minimum 3 characters).');
      setIsSubmitting(false);
      return;
    }

    // 4. Email validation
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setSubmitError('Please enter a valid email address for confirmation.');
      setIsSubmitting(false);
      return;
    }

    // 5. Room Address validation
    if (!address.trim() || address.trim().length < 5) {
      setSubmitError('Please enter a complete room / property address.');
      setIsSubmitting(false);
      return;
    }

    // 6. Preferred Service Date validation
    if (!date || isNaN(Date.parse(date))) {
      setSubmitError('Please select a valid preferred service date.');
      setIsSubmitting(false);
      return;
    }

    const resolvedServiceType =
      serviceType === "Not Sure – I Don't Know What's Wrong With My AC"
        ? 'General Inspection / Problem Diagnosis'
        : (serviceType === 'Other Service'
            ? `Other Service: ${otherServiceDescription.trim()}`
            : serviceType);

    try {
      const response = await fetch('/api/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: name.trim(),
          phone: cleanPhone,
          service_type: resolvedServiceType,
          other_service_description: serviceType === 'Other Service' ? otherServiceDescription.trim() : undefined,
          email: trimmedEmail,
          address: address.trim(),
          preferred_date: date,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409 && data.existing_booking_ref) {
          setLookupRef(data.existing_booking_ref);
          setLookupPhone(cleanPhone);
        }
        throw new Error(data.error || 'Failed to schedule reservation. Please try again.');
      }

      // Display actual database-persisted booking reference returned by API
      const confirmedRef = data.booking?.booking_ref;
      if (!confirmedRef) {
        throw new Error('Service did not return an authorized booking reference. Please contact concierge support.');
      }

      setBookingRef(confirmedRef);
      setBookingStatus(String(data.booking?.status || 'queued'));
      setLookupRef(confirmedRef);
      setLookupPhone(cleanPhone);
      setEmailDeliveryStatus({
        sent: Boolean(data.emailDelivery?.sent),
        message: data.emailDelivery?.message || (data.emailDelivery?.sent ? 'Confirmation email sent.' : 'Confirmation notification recorded.'),
      });
      setBookingSuccess(true);
    } catch (err: unknown) {
      console.error('Booking submission error:', err);
      const message = err instanceof Error ? err.message : 'An unexpected error occurred while booking. Please try again.';
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedRef = lookupRef.trim().toUpperCase();
    const cleanedPhone = lookupPhone.replace(/\D/g, '');

    if (!cleanedRef) {
      setLookupError('Please enter your booking reference (e.g. EZCOOL-100001).');
      return;
    }
    if (cleanedPhone.length !== 10) {
      setLookupError('Please enter the registered 10-digit mobile number.');
      return;
    }

    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);

    try {
      const response = await fetch(
        `/api/bookings/${encodeURIComponent(cleanedRef)}?phone=${encodeURIComponent(cleanedPhone)}`,
        { cache: 'no-store' }
      );
      const data = await response.json();
      if (!response.ok || !data.booking) {
        throw new Error(data.error || 'No booking matched that reference and mobile number.');
      }
      setLookupResult(data.booking);
    } catch (err: unknown) {
      setLookupError(
        err instanceof Error ? err.message : 'Unable to retrieve booking status right now.'
      );
    } finally {
      setLookupLoading(false);
    }
  };

  const handleReset = () => {
    setBookingSuccess(false);
    setName('');
    setPhone('');
    setServiceType('');
    setOtherServiceDescription('');
    setEmail('');
    setAddress('');
    setDate('');
    setBookingRef('');
    setBookingStatus('queued');
    setEmailDeliveryStatus(null);
    setSubmitError(null);
    setIsSubmitting(false);
  };

  return (
    <section
      id="contact"
      className="py-16 sm:py-28 relative bg-gradient-to-b from-[#f4f9fd] via-[#eaf4fc] to-[#f4f9fd] border-t border-[#d0e6f7] overflow-hidden scroll-mt-24 sm:scroll-mt-28"
    >
      <div id="booking" className="scroll-mt-24 sm:scroll-mt-28 absolute -top-20 sm:-top-24 pointer-events-none" />
      {/* Spotlight Cyan Radial Aura */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden">
        <div className="w-[90vw] max-w-[700px] h-[350px] sm:h-[400px] bg-[#38bdf8]/15 rounded-full blur-[130px]" />
      </div>

      <div className="relative z-10 max-w-5xl mx-auto px-3.5 xs:px-4 sm:px-8 lg:px-16 text-center">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#e0f2fe] border border-[#bae6fd] mb-4 sm:mb-6">
          <span className="w-2 h-2 rounded-full bg-[#0284c7] animate-pulse" />
          <span className="font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0284c7] tracking-widest uppercase font-semibold">
            CONCIERGE DISPATCH ACTIVE
          </span>
        </div>

        <h2 className="font-headline text-2xl xs:text-3xl sm:text-5xl md:text-[64px] text-[#0f2744] font-light tracking-tight mb-4 sm:mb-6 leading-tight">
          Your Comfort Starts Here.
        </h2>

        <p className="font-sans text-xs xs:text-sm sm:text-base md:text-lg text-[#486581] max-w-2xl mx-auto mb-8 sm:mb-12 font-normal leading-relaxed px-1">
          Schedule your service appointment online. Select your preferred date, and our concierge team will confirm your reservation and assign a certified master technician.
        </p>

        {/* Quick CTA Options */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 sm:gap-4 mb-10 sm:mb-16">
          <a
            className="inline-flex items-center justify-center gap-2.5 px-5 xs:px-6 sm:px-8 py-3.5 sm:py-4 rounded-full bg-[#0284c7] text-white font-headline text-xs xs:text-sm tracking-tight font-semibold hover:bg-[#0369a1] hover:shadow-[0_6px_22px_rgba(2,132,199,0.35)] transition-all duration-300 active:scale-95 min-h-[48px]"
            href="#booking-form"
          >
            <span>Schedule Online Now</span>
            <span className="material-symbols-outlined text-[18px]">
              calendar_today
            </span>
          </a>
          <a
            className="inline-flex items-center justify-center gap-2.5 px-5 xs:px-6 sm:px-8 py-3.5 sm:py-4 rounded-full bg-white/95 hover:bg-white text-[#0f2744] border border-[#d0e6f7] font-headline text-xs xs:text-sm tracking-tight transition-all duration-300 shadow-sm hover:border-[#0284c7] hover:shadow-md active:scale-95 min-h-[48px]"
            href="tel:+18005553926"
          >
            <span className="material-symbols-outlined text-[#0284c7] text-[18px]">
              call
            </span>
            <span className="font-semibold">Call Us</span>
          </a>
        </div>

        {/* Interactive Booking Console */}
        <div
          id="booking-form"
          className="glass-card rounded-2xl sm:rounded-3xl p-3.5 xs:p-5 sm:p-8 md:p-10 border border-[#d0e6f7] bg-white/95 max-w-2xl mx-auto text-left relative shadow-[0_20px_50px_-10px_rgba(2,132,199,0.14)]"
        >
          {/* Mode Toggle: Schedule Visit vs Track Booking */}
          <div className="mb-5 flex rounded-xl border border-[#d0e6f7] bg-[#f4f9fd] p-1">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={`flex-1 rounded-lg px-3 py-2 font-mono text-[11px] sm:text-xs font-semibold transition-all ${
                mode === 'create'
                  ? 'bg-[#0284c7] text-white shadow-sm'
                  : 'text-[#486581] hover:text-[#0f2744]'
              }`}
            >
              Book Service
            </button>
            <button
              type="button"
              onClick={() => setMode('lookup')}
              className={`flex-1 rounded-lg px-3 py-2 font-mono text-[11px] sm:text-xs font-semibold transition-all ${
                mode === 'lookup'
                  ? 'bg-[#0284c7] text-white shadow-sm'
                  : 'text-[#486581] hover:text-[#0f2744]'
              }`}
            >
              Track Booking Status
            </button>
          </div>

          {mode === 'lookup' ? (
            <form onSubmit={handleLookupSubmit} className="space-y-4 sm:space-y-5">
              <div className="pb-3 border-b border-[#e2eef8]">
                <h3 className="font-headline text-lg sm:text-2xl text-[#0f2744] font-medium">
                  Track Your Reservation
                </h3>
                <p className="font-sans text-xs sm:text-sm text-[#486581] font-normal">
                  Enter your booking reference and registered 10-digit phone number.
                </p>
              </div>

              {lookupError && (
                <div className="p-3.5 rounded-xl bg-red-50/90 border border-red-200 text-red-700 text-xs flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-[20px] text-red-600 flex-shrink-0">
                    error
                  </span>
                  <span className="font-sans leading-normal">{lookupError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                <div>
                  <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                    Booking Reference <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. EZCOOL-100001"
                    value={lookupRef}
                    onChange={(e) => setLookupRef(e.target.value.toUpperCase())}
                    className="w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-mono text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                    Registered Phone <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{10}"
                    maxLength={10}
                    required
                    placeholder="10-digit mobile number"
                    value={lookupPhone}
                    onChange={(e) => {
                      const digitsOnly = e.target.value.replace(/\D/g, '');
                      if (digitsOnly.length <= 10) setLookupPhone(digitsOnly);
                    }}
                    className="w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={lookupLoading}
                className={`w-full min-h-[48px] py-3 rounded-full bg-gradient-to-r from-[#0284c7] to-[#0ea5e9] text-white font-headline text-xs xs:text-sm font-semibold hover:from-[#0369a1] hover:to-[#0284c7] transition-all flex items-center justify-center gap-2 ${
                  lookupLoading ? 'opacity-70 cursor-not-allowed' : ''
                }`}
              >
                <span>{lookupLoading ? 'Checking Booking...' : 'Check Booking Status'}</span>
                <span className="material-symbols-outlined text-[18px]">search</span>
              </button>

              {lookupResult && (
                <div className="p-4 rounded-xl bg-[#f4f9fd] border border-[#d0e6f7] font-mono text-[11px] sm:text-xs space-y-2 text-left">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#627d98]">REFERENCE:</span>
                    <span className="text-[#0284c7] font-semibold">{lookupResult.booking_ref}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#627d98]">STATUS:</span>
                    <span className="text-[#0f2744] font-semibold uppercase">
                      {lookupResult.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#627d98]">SERVICE:</span>
                    <span className="text-[#0f2744] text-right">{lookupResult.service_type}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#627d98]">SERVICE DATE:</span>
                    <span className="text-[#0f2744] text-right">
                      {lookupResult.scheduled_service_date || lookupResult.preferred_date}
                    </span>
                  </div>
                  {(lookupResult.technician_name || lookupResult.assigned_technician) && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#627d98]">TECHNICIAN:</span>
                      <span className="text-[#0284c7] font-semibold text-right">
                        {lookupResult.technician_name || lookupResult.assigned_technician}
                        {lookupResult.technician_phone ? ` (${lookupResult.technician_phone})` : ''}
                      </span>
                    </div>
                  )}
                  {lookupResult.status === 'cancelled' && lookupResult.cancellation_reason && (
                    <div className="pt-2 border-t border-[#d0e6f7] text-rose-700 font-sans">
                      Reason: {lookupResult.cancellation_reason}
                    </div>
                  )}
                </div>
              )}
            </form>
          ) : bookingSuccess ? (
            <div className="py-6 sm:py-8 text-center space-y-5 sm:space-y-6">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#e0f2fe] border-2 border-[#0284c7] flex items-center justify-center mx-auto text-[#0284c7]">
                <span className="material-symbols-outlined text-2xl sm:text-3xl">
                  check_circle
                </span>
              </div>
              <div>
                <span className="font-mono text-[10px] sm:text-xs text-[#0284c7] tracking-widest uppercase font-semibold">
                  DISPATCH CONFIRMATION
                </span>
                <h3 className="font-headline text-xl xs:text-2xl sm:text-3xl text-[#0f2744] font-medium mt-1">
                  Service Request Received
                </h3>
                <p className="font-sans text-xs sm:text-sm text-[#486581] max-w-md mx-auto mt-2 font-normal">
                  Your reservation is confirmed. Our concierge team will coordinate your service visit.
                </p>
              </div>

              {/* Booking Summary Card */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-[#f4f9fd] border border-[#d0e6f7] max-w-md mx-auto font-mono text-[10px] xs:text-[11px] sm:text-xs space-y-2 text-left">
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">DISPATCH REF:</span>
                  <span className="text-[#0284c7] font-semibold">{bookingRef}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">CUSTOMER:</span>
                  <span className="text-[#0f2744] font-medium text-right">{name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">CONTACT:</span>
                  <span className="text-[#0f2744] font-medium text-right">{phone}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">SERVICE TYPE:</span>
                  <span className="text-[#0284c7] font-semibold text-right">
                    {serviceType === "Not Sure – I Don't Know What's Wrong With My AC"
                      ? 'General Inspection / Problem Diagnosis'
                      : (serviceType === 'Other Service' ? `Other Service: ${otherServiceDescription.trim()}` : serviceType)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">EMAIL:</span>
                  <span className="text-[#0f2744] font-medium text-right">{email}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">ROOM ADDRESS:</span>
                  <span className="text-[#0f2744] font-medium text-right">{address}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">SERVICE DATE:</span>
                  <span className="text-[#0f2744] font-medium text-right">{date}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#627d98]">STATUS:</span>
                  <span className="text-[#0284c7] font-semibold text-right uppercase">
                    {bookingStatus.replaceAll('_', ' ')}
                  </span>
                </div>
              </div>

              {/* Booking Confirmation Notification */}
              <div className="max-w-md mx-auto">
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs flex items-start sm:items-center gap-2.5 text-left shadow-sm">
                  <span className="material-symbols-outlined text-[20px] text-[#0284c7] flex-shrink-0 mt-0.5 sm:mt-0">
                    info
                  </span>
                  <span className="font-sans leading-relaxed">
                    Your service reservation has been queued! Your booking reference is{' '}
                    <strong className="font-semibold text-[#0f2744]">{bookingRef}</strong>. Our EZCOOL team has received your details and will contact you shortly to confirm your visit.
                    {emailDeliveryStatus?.sent && (
                      <span className="block mt-1.5 text-[#0369a1] font-medium">
                        A confirmation receipt has also been emailed to <strong>{email}</strong>.
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMode('lookup');
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#e0f2fe] hover:bg-[#bae6fd] text-[#0369a1] font-mono text-xs font-semibold transition-colors"
                >
                  Track Booking Status
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="min-h-[44px] px-6 py-2.5 rounded-full bg-white hover:bg-[#e0f2fe] text-[#0284c7] border border-[#d0e6f7] font-mono text-xs font-semibold transition-colors shadow-sm"
                >
                  Schedule Another Visit
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 xs:space-y-5 sm:space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 sm:pb-4 border-b border-[#e2eef8] gap-2">
                <div>
                  <h3 className="font-headline text-lg sm:text-2xl text-[#0f2744] font-medium">
                    Priority Service Reservation
                  </h3>
                  <p className="font-sans text-xs sm:text-sm text-[#486581] font-normal">
                    Schedule with our master thermodynamic engineers.
                  </p>
                </div>
                <span className="font-mono text-[9px] xs:text-[10px] text-[#0284c7] bg-[#e0f2fe] px-2.5 xs:px-3 py-1 rounded-full border border-[#bae6fd] font-semibold self-start sm:self-auto">
                  EST. RESPONSE &lt; 90 MIN
                </span>
              </div>

              {/* Error Notice */}
              {submitError && (
                <div className="p-3.5 rounded-xl bg-red-50/90 border border-red-200 text-red-700 text-xs flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-[20px] text-red-600 flex-shrink-0">
                    error
                  </span>
                  <span className="font-sans leading-normal">{submitError}</span>
                </div>
              )}

              {/* Field 1 & 2: Full Name & Contact Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                <div>
                  <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                    1. Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                    2. Contact Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{10}"
                    maxLength={10}
                    required
                    placeholder="10-digit mobile number"
                    value={phone}
                    onChange={(e) => {
                      const digitsOnly = e.target.value.replace(/\D/g, '');
                      if (digitsOnly.length <= 10) {
                        setPhone(digitsOnly);
                      }
                    }}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {/* Field 3: Select Service Type */}
              <div>
                <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                  3. SELECT SERVICE TYPE <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <select
                    required
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value)}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 pr-10 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors appearance-none cursor-pointer"
                  >
                    <option value="" disabled className="text-[#87929a]">
                      Select the AC service you need
                    </option>
                    <option value="General AC Servicing">General AC Servicing</option>
                    <option value="Deep AC Cleaning">Deep AC Cleaning</option>
                    <option value="AC Not Cooling / Poor Cooling">AC Not Cooling / Poor Cooling</option>
                    <option value="AC Gas Refilling">AC Gas Refilling</option>
                    <option value="Gas Leakage Inspection">Gas Leakage Inspection</option>
                    <option value="Water Leakage Problem">Water Leakage Problem</option>
                    <option value="AC Installation">AC Installation</option>
                    <option value="AC Uninstallation">AC Uninstallation</option>
                    <option value="AC Repair">AC Repair</option>
                    <option value="Unusual Noise or Vibration">Unusual Noise or Vibration</option>
                    <option value="Electrical / Wiring Issue">Electrical / Wiring Issue</option>
                    <option value="PCB / Compressor Problem">PCB / Compressor Problem</option>
                    <option value="Other Service">Other Service</option>
                    <option value="Not Sure – I Don't Know What's Wrong With My AC">
                      Not Sure – I Don&apos;t Know What&apos;s Wrong With My AC
                    </option>
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-[#0284c7]">
                    <span className="material-symbols-outlined text-[20px]">expand_more</span>
                  </div>
                </div>

                {/* Informational Message: Customer Doesn't Know Problem */}
                {serviceType === "Not Sure – I Don't Know What's Wrong With My AC" && (
                  <div className="mt-2.5 p-3 rounded-xl bg-[#e0f2fe]/70 border border-[#bae6fd] text-[#0369a1] text-xs flex items-center gap-2.5">
                    <span className="material-symbols-outlined text-[20px] text-[#0284c7] flex-shrink-0">
                      info
                    </span>
                    <span className="font-sans leading-normal">
                      No worries! Our technician will inspect your AC and identify the issue during the service visit.
                    </span>
                  </div>
                )}

                {/* Conditional Field: Other Service Description */}
                {serviceType === 'Other Service' && (
                  <div className="mt-3">
                    <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                      Describe the service you need <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Briefly tell us what service you require..."
                      value={otherServiceDescription}
                      onChange={(e) => setOtherServiceDescription(e.target.value)}
                      className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                    />
                  </div>
                )}
              </div>

              {/* Field 4: Email Address */}
              <div>
                <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                  4. Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                />
              </div>

              {/* Field 5: Room Address */}
              <div>
                <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                  5. Room Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Room / Flat / Villa No., Building, Street, City"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] placeholder-[#87929a] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                />
              </div>

              {/* Field 6: Preferred Service Date */}
              <div>
                <label className="block font-mono text-[10px] xs:text-[11px] sm:text-xs text-[#0369a1] uppercase tracking-wider mb-1.5 sm:mb-2 font-semibold">
                  6. Preferred Service Date <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  min={todayStr}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-w-0 max-w-full min-h-[44px] px-3 xs:px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-[#f8fbfe] border border-[#d0e6f7] text-[#0f2744] font-sans text-xs xs:text-sm focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] focus:bg-white transition-colors"
                />
                <p className="mt-1 text-[11px] text-[#627d98] font-sans">
                  Technician dispatch schedule will be confirmed by concierge management.
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full min-h-[50px] py-3.5 sm:py-4 rounded-full bg-gradient-to-r from-[#0284c7] to-[#0ea5e9] text-white font-headline text-xs xs:text-sm tracking-tight font-semibold hover:from-[#0369a1] hover:to-[#0284c7] hover:shadow-[0_6px_22px_rgba(2,132,199,0.35)] transition-all duration-300 active:scale-[0.98] flex items-center justify-center gap-2 ${
                  isSubmitting ? 'opacity-70 cursor-not-allowed' : ''
                }`}
              >
                <span>
                  {isSubmitting ? 'Confirming Your Booking...' : 'Confirm Service Reservation'}
                </span>
                <span className={`material-symbols-outlined text-[18px] ${isSubmitting ? 'animate-spin' : ''}`}>
                  {isSubmitting ? 'progress_activity' : 'arrow_forward'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
