import React, { Suspense } from 'react';
import Link from 'next/link';
import Footer from '@/components/Footer';
import TrackServiceClient from '@/components/TrackServiceClient';

export const metadata = {
  title: 'Track Your Service | EZCOOL AC Servicing',
  description:
    'Track your live EZCOOL AC service reservation, technician assignment, and dispatch updates using your Booking ID and registered mobile number.',
};

export default function TrackServicePage() {
  return (
    <div className="min-h-screen bg-[#f4f9fd] text-[#0f2744] flex flex-col justify-between overflow-x-hidden">
      {/* Top Header Bar */}
      <header className="w-full bg-white/90 backdrop-blur-xl border-b border-[#d0e6f7] sticky top-0 z-50 py-3 sm:py-4 px-3.5 xs:px-4 sm:px-12">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2 xs:gap-2.5 group">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0284c7] shadow-[0_0_10px_#38bdf8] flex-shrink-0" />
            <div className="flex flex-col">
              <span className="font-headline text-lg sm:text-xl tracking-wider text-[#0f2744] uppercase font-bold leading-none group-hover:text-[#0284c7] transition-colors">
                EZCOOL
              </span>
              <span className="font-mono text-[8px] sm:text-[9px] tracking-widest text-[#0284c7] uppercase font-semibold mt-0.5">
                AC SERVICING
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/#booking"
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0284c7] text-white hover:bg-[#0369a1] font-mono text-xs font-semibold transition-colors min-h-[38px]"
            >
              <span>Book Service</span>
              <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 xs:px-4 py-1.5 sm:py-2 rounded-full bg-[#e0f2fe] text-[#0284c7] hover:bg-[#bae6fd] font-mono text-[11px] sm:text-xs font-semibold transition-colors min-h-[38px]"
            >
              <span className="material-symbols-outlined text-[15px] sm:text-[16px]">arrow_back</span>
              <span>Back to Home</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative flex-1 max-w-4xl mx-auto px-3.5 xs:px-4 sm:px-8 py-10 sm:py-16 w-full">
        <div className="mb-8 sm:mb-10 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#e0f2fe] border border-[#bae6fd] mb-3">
            <span className="w-2 h-2 rounded-full bg-[#0284c7] animate-pulse" />
            <span className="font-mono text-[10px] xs:text-xs text-[#0284c7] tracking-widest uppercase font-semibold">
              LIVE RESERVATION TRACKER
            </span>
          </div>
          <h1 className="font-headline text-2xl xs:text-3xl sm:text-4xl md:text-5xl text-[#0f2744] font-light tracking-tight">
            Track Your Service
          </h1>
          <p className="font-sans text-xs xs:text-sm sm:text-base text-[#486581] max-w-xl mx-auto mt-2.5 leading-relaxed">
            Enter your EZCOOL Booking ID and the 10-digit mobile number used at booking to check your real-time service status and technician assignment.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="glass-card rounded-2xl sm:rounded-3xl p-6 sm:p-10 border border-[#d0e6f7] bg-white/95 max-w-2xl mx-auto text-center font-mono text-xs text-[#627d98]">
              Loading reservation tracker...
            </div>
          }
        >
          <TrackServiceClient />
        </Suspense>
      </main>

      <Footer />
    </div>
  );
}
