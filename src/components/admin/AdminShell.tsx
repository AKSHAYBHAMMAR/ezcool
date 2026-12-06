'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  CalendarDays,
  ExternalLink,
  MailWarning,
  Menu,
  Snowflake,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import AdminSignOut from '@/app/admin/sign-out';

const NAV_ITEMS = [
  { href: '/admin', label: 'Overview', icon: Activity },
  { href: '/admin/bookings', label: 'Bookings', icon: CalendarDays },
  { href: '/admin/customers', label: 'Customers', icon: Users },
  { href: '/admin/technicians', label: 'Technicians', icon: Wrench },
  { href: '/admin/notifications', label: 'Notifications', icon: MailWarning },
];

export default function AdminShell({
  title,
  userEmail,
  children,
}: {
  title: string;
  userEmail?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);

  const navLinks = (onNavigate?: () => void) => (
    <nav aria-label="Admin navigation" className="mt-3 space-y-1">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
              active
                ? 'bg-sky-50 text-sky-800 shadow-sm ring-1 ring-sky-100'
                : 'text-slate-600 hover:bg-slate-50 hover:text-[#0f2744]'
            }`}
          >
            <Icon size={18} className={active ? 'text-[#0284c7]' : 'text-slate-400'} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <main className="min-h-screen bg-[#f4f9fd]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-[#dcecf7] bg-white px-5 py-6 lg:flex lg:flex-col">
        <Link href="/admin" className="flex items-center gap-3 px-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <Snowflake size={24} />
          </span>
          <span>
            <span className="block text-lg font-extrabold tracking-tight text-[#0f2744]">EZCOOL</span>
            <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              Admin Console
            </span>
          </span>
        </Link>

        <div className="mt-8">
          <p className="px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Workspace
          </p>
          {navLinks()}
        </div>

        <div className="mt-6 border-t border-slate-100 pt-4">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-50 hover:text-[#0284c7]"
          >
            <ExternalLink size={14} />
            <span>Public EZCOOL Site</span>
          </Link>
        </div>

        <div className="mt-auto rounded-2xl bg-[#f4f9fd] p-4">
          <p className="text-xs font-semibold text-[#0f2744]">Owner account</p>
          <p className="mt-1 break-all text-xs text-slate-500">{userEmail || 'Authorized owner'}</p>
          <AdminSignOut />
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white px-5 py-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <Link href="/admin" onClick={() => setMobileOpen(false)} className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                  <Snowflake size={22} />
                </span>
                <span>
                  <span className="block text-base font-extrabold tracking-tight text-[#0f2744]">EZCOOL</span>
                  <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                    Admin Console
                  </span>
                </span>
              </Link>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>

            <div className="mt-8">
              <p className="px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                Workspace
              </p>
              {navLinks(() => setMobileOpen(false))}
            </div>

            <div className="mt-6 border-t border-slate-100 pt-4">
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-[#0284c7]"
              >
                <ExternalLink size={14} />
                <span>Public EZCOOL Site</span>
              </Link>
            </div>

            <div className="mt-auto rounded-2xl bg-[#f4f9fd] p-4">
              <p className="text-xs font-semibold text-[#0f2744]">Owner account</p>
              <p className="mt-1 break-all text-xs text-slate-500">{userEmail || 'Authorized owner'}</p>
              <AdminSignOut />
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <section className="lg:pl-64">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#dcecf7] bg-white/95 px-4 py-3.5 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu size={20} />
            </button>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700">
                EZCOOL / Admin
              </p>
              <h1 className="text-lg font-bold text-[#0f2744]">{title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-500 sm:block">{userEmail}</span>
            <div className="lg:hidden">
              <AdminSignOut />
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-5 sm:py-8 md:px-8">{children}</div>
      </section>
    </main>
  );
}
