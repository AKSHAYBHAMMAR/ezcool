import Link from 'next/link';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  MailWarning,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { requireAdminUser } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import AdminShell from '@/components/admin/AdminShell';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Admin Dashboard | EZCOOL',
  robots: { index: false, follow: false },
};

function MetricCard({
  label,
  value,
  detail,
  href,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number | string;
  detail: string;
  href: string;
  icon: LucideIcon;
  accent: string;
}) {
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-[#dcecf7] bg-white p-5 shadow-sm transition hover:border-sky-300 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500 group-hover:text-[#0f2744]">{label}</p>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f2744]">{value}</p>
          <p className="mt-1 text-xs text-slate-400">{detail}</p>
        </div>
        <div className={`rounded-xl p-3 ${accent}`}>
          <Icon size={21} />
        </div>
      </div>
    </Link>
  );
}

function formatDate(value: string) {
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
    queued: 'bg-amber-50 text-amber-700',
    confirmed: 'bg-sky-50 text-sky-700',
    technician_assigned: 'bg-violet-50 text-violet-700',
    completed: 'bg-emerald-50 text-emerald-700',
    cancelled: 'bg-rose-50 text-rose-700',
    in_progress: 'bg-indigo-50 text-indigo-700',
  };
  return styles[status] || 'bg-slate-100 text-slate-600';
}

export default async function AdminDashboardPage() {
  const user = await requireAdminUser();
  const admin = createAdminClient();
  if (!admin) {
    return (
      <AdminShell title="Overview" userEmail={user.email}>
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-sm text-red-700 shadow-sm">
          Database service is not configured. Check the server-side Supabase environment variables.
        </div>
      </AdminShell>
    );
  }

  const [total, queued, confirmed, assigned, completed, cancelled, failedEmails, recent, activeTechs] =
    await Promise.all([
      admin.from('bookings').select('id', { count: 'exact', head: true }),
      admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'queued'),
      admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'confirmed'),
      admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'technician_assigned'),
      admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
      admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'cancelled'),
      admin.from('bookings').select('id', { count: 'exact', head: true }).in('email_status', ['failed', 'uncertain']),
      admin
        .from('bookings')
        .select('id, booking_ref, customer_name, customer_email, customer_phone, service_type, preferred_date, status, email_status, created_at')
        .order('created_at', { ascending: false })
        .limit(8),
      (admin as any).from('technicians').select('id', { count: 'exact', head: true }).eq('is_active', true),
    ]);

  const queryError = [total, queued, confirmed, assigned, completed, cancelled, failedEmails, recent].find(
    (result) => result.error
  )?.error;

  if (queryError) {
    console.error('[Admin Dashboard] Failed to load overview:', queryError.message);
  }

  const bookings = recent.data || [];
  const techCountDisplay = activeTechs?.error ? 'Setup needed' : (activeTechs?.count ?? 0);

  return (
    <AdminShell title="Overview" userEmail={user.email}>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0f2744]">Dashboard overview</h2>
          <p className="mt-1 text-sm text-slate-500">Live booking activity from your EZCOOL database.</p>
        </div>
        {queryError ? (
          <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
            Database unavailable
          </span>
        ) : (
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
            Live database
          </span>
        )}
      </div>

      {queryError && (
        <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Some dashboard data could not be loaded ({queryError.message}). Check server logs and Supabase connectivity.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total bookings"
          value={total.error ? '—' : (total.count ?? 0)}
          detail="All reservations"
          href="/admin/bookings"
          icon={CalendarDays}
          accent="bg-sky-50 text-sky-700"
        />
        <MetricCard
          label="New / Queued"
          value={queued.error ? '—' : (queued.count ?? 0)}
          detail="Awaiting confirmation"
          href="/admin/bookings?status=queued"
          icon={Clock3}
          accent="bg-amber-50 text-amber-700"
        />
        <MetricCard
          label="Confirmed"
          value={confirmed.error ? '—' : (confirmed.count ?? 0)}
          detail="Ready for technician assignment"
          href="/admin/bookings?status=confirmed"
          icon={CheckCircle2}
          accent="bg-sky-50 text-sky-700"
        />
        <MetricCard
          label="Technician assigned"
          value={assigned.error ? '—' : (assigned.count ?? 0)}
          detail="Dispatched for service"
          href="/admin/bookings?status=technician_assigned"
          icon={Wrench}
          accent="bg-violet-50 text-violet-700"
        />
        <MetricCard
          label="Completed"
          value={completed.error ? '—' : (completed.count ?? 0)}
          detail="Completed services"
          href="/admin/bookings?status=completed"
          icon={CheckCircle2}
          accent="bg-emerald-50 text-emerald-700"
        />
        <MetricCard
          label="Cancelled"
          value={cancelled.error ? '—' : (cancelled.count ?? 0)}
          detail="Cancelled reservations"
          href="/admin/bookings?status=cancelled"
          icon={XCircle}
          accent="bg-rose-50 text-rose-700"
        />
        <MetricCard
          label="Email attention needed"
          value={failedEmails.error ? '—' : (failedEmails.count ?? 0)}
          detail="Failed or uncertain delivery"
          href="/admin/notifications"
          icon={MailWarning}
          accent="bg-orange-50 text-orange-700"
        />
        <MetricCard
          label="Active technicians"
          value={techCountDisplay}
          detail="Manage field specialists"
          href="/admin/technicians"
          icon={Users}
          accent="bg-teal-50 text-teal-700"
        />
      </div>

      <section className="mt-8 overflow-hidden rounded-2xl border border-[#dcecf7] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-5">
          <div>
            <h3 className="font-bold text-[#0f2744]">Recent bookings</h3>
            <p className="mt-1 text-xs text-slate-500">Click any booking reference to view details and manage status</p>
          </div>
          <Link
            href="/admin/bookings"
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 transition hover:bg-sky-100"
          >
            <span>Manage all bookings</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        {bookings.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <CalendarDays className="mx-auto text-slate-300" size={28} />
            <p className="mt-3 text-sm font-semibold text-slate-600">No bookings found</p>
            <p className="mt-1 text-xs text-slate-400">New customer reservations will appear here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Booking</th>
                  <th className="px-5 py-3 font-semibold">Customer</th>
                  <th className="px-5 py-3 font-semibold">Service</th>
                  <th className="px-5 py-3 font-semibold">Preferred date</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Email</th>
                  <th className="px-5 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((booking: any) => (
                  <tr key={booking.id} className="transition hover:bg-sky-50/40">
                    <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-semibold text-sky-700">
                      <Link href={`/admin/bookings?ref=${encodeURIComponent(booking.booking_ref)}`} className="hover:underline">
                        {booking.booking_ref}
                      </Link>
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-800">{booking.customer_name}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{booking.customer_email}</p>
                    </td>
                    <td className="px-5 py-4 text-slate-600">{booking.service_type}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-slate-600">{formatDate(booking.preferred_date)}</td>
                    <td className="px-5 py-4">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusStyle(booking.status)}`}>
                        {String(booking.status).replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={
                          booking.email_status === 'sent'
                            ? 'text-emerald-700 font-medium'
                            : booking.email_status === 'failed'
                              ? 'text-rose-700 font-medium'
                              : booking.email_status === 'uncertain'
                                ? 'text-orange-700 font-medium'
                                : 'text-amber-700 font-medium'
                        }
                      >
                        {booking.email_status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <Link
                        href={`/admin/bookings?ref=${encodeURIComponent(booking.booking_ref)}`}
                        className="text-xs font-semibold text-sky-700 hover:text-sky-900 hover:underline"
                      >
                        Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="mt-6 text-center text-xs text-slate-400">EZCOOL Admin · Owner-only access</p>
    </AdminShell>
  );
}
