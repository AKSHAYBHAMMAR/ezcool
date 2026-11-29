import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  Activity, CalendarDays, CheckCircle2, Clock3, LogOut,
  MailWarning, Snowflake, Users, Wrench,
} from 'lucide-react';
import { requireAdminUser } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import AdminSignOut from './sign-out';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Admin Dashboard | EZCOOL',
  robots: { index: false, follow: false },
};

function MetricCard({ label, value, detail, icon: Icon, accent }: {
  label: string; value: number | string; detail: string;
  icon: React.ComponentType<{ size?: number; className?: string }>; accent: string;
}) {
  return (
    <div className="rounded-2xl border border-[#dcecf7] bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f2744]">{value}</p>
          <p className="mt-1 text-xs text-slate-400">{detail}</p>
        </div>
        <div className={`rounded-xl p-3 ${accent}`}><Icon size={21} /></div>
      </div>
    </div>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  }).format(new Date(value));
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
    return <main className="min-h-screen bg-[#f4f9fd] p-8"><p className="rounded-xl bg-white p-6 text-red-700">Database service is not configured. Check the server-side Supabase environment variables.</p></main>;
  }

  const [total, queued, confirmed, assigned, completed, cancelled, failedEmails, recent] = await Promise.all([
    admin.from('bookings').select('id', { count: 'exact', head: true }),
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'queued'),
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'confirmed'),
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'technician_assigned'),
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'cancelled'),
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('email_status', 'failed'),
    admin.from('bookings').select('id, booking_ref, customer_name, customer_email, service_type, preferred_date, status, email_status, created_at').order('created_at', { ascending: false }).limit(8),
  ]);

  const queryError = [total, queued, confirmed, assigned, completed, cancelled, failedEmails, recent].find((result) => result.error)?.error;
  if (queryError) {
    console.error('[Admin Dashboard] Failed to load overview:', queryError.message);
  }
  const bookings = recent.data || [];

  return (
    <main className="min-h-screen bg-[#f4f9fd]">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-[#dcecf7] bg-white px-5 py-6 lg:flex lg:flex-col">
        <Link href="/" className="flex items-center gap-3 px-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><Snowflake size={24} /></span>
          <span><span className="block text-lg font-extrabold tracking-tight text-[#0f2744]">EZCOOL</span><span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Admin Console</span></span>
        </Link>
        <div className="mt-10">
          <p className="px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Workspace</p>
          <div className="mt-3 flex items-center gap-3 rounded-xl bg-sky-50 px-3 py-3 text-sm font-semibold text-sky-800"><Activity size={18} /> Overview</div>
          <div className="mt-2 space-y-1 text-sm text-slate-400">
            <div className="flex items-center gap-3 rounded-xl px-3 py-3"><CalendarDays size={18} /> Bookings <span className="ml-auto text-[10px]">NEXT</span></div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-3"><Users size={18} /> Customers</div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-3"><Wrench size={18} /> Technicians</div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-3"><MailWarning size={18} /> Notifications</div>
          </div>
        </div>
        <div className="mt-auto rounded-2xl bg-[#f4f9fd] p-4">
          <p className="text-xs font-semibold text-[#0f2744]">Owner account</p>
          <p className="mt-1 break-all text-xs text-slate-500">{user.email}</p>
          <AdminSignOut />
        </div>
      </aside>

      <section className="lg:pl-64">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#dcecf7] bg-white/90 px-5 py-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700 lg:hidden"><Snowflake size={20} /></span>
            <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">EZCOOL / Admin</p><h1 className="text-lg font-bold text-[#0f2744]">Overview</h1></div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-500 sm:block">{user.email}</span>
            <AdminSignOut />
          </div>
        </header>

        <div className="mx-auto max-w-7xl px-5 py-8 md:px-8">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-2xl font-bold tracking-tight text-[#0f2744]">Dashboard overview</h2><p className="mt-1 text-sm text-slate-500">Live booking activity from your EZCOOL database.</p></div>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">Live database</span>
          </div>

          {queryError && <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Some dashboard data could not be loaded. Check the server logs and Supabase connection.</div>}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Total bookings" value={total.count ?? '—'} detail="All reservations" icon={CalendarDays} accent="bg-sky-50 text-sky-700" />
            <MetricCard label="Awaiting confirmation" value={queued.count ?? '—'} detail="Queued bookings" icon={Clock3} accent="bg-amber-50 text-amber-700" />
            <MetricCard label="Confirmed" value={confirmed.count ?? '—'} detail="Confirmed appointments" icon={CheckCircle2} accent="bg-emerald-50 text-emerald-700" />
            <MetricCard label="Technician assigned" value={assigned.count ?? '—'} detail="Ready for service" icon={Wrench} accent="bg-violet-50 text-violet-700" />
            <MetricCard label="Completed" value={completed.count ?? '—'} detail="Completed services" icon={CheckCircle2} accent="bg-teal-50 text-teal-700" />
            <MetricCard label="Cancelled" value={cancelled.count ?? '—'} detail="Cancelled reservations" icon={CalendarDays} accent="bg-rose-50 text-rose-700" />
            <MetricCard label="Failed confirmation emails" value={failedEmails.count ?? '—'} detail="Bookings with email errors" icon={MailWarning} accent="bg-orange-50 text-orange-700" />
          </div>

          <section className="mt-8 overflow-hidden rounded-2xl border border-[#dcecf7] bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-5">
              <div><h3 className="font-bold text-[#0f2744]">Recent bookings</h3><p className="mt-1 text-xs text-slate-500">The latest 8 reservations</p></div>
              <span className="text-xs font-medium text-slate-400">Newest first</span>
            </div>
            {bookings.length === 0 ? (
              <div className="px-5 py-12 text-center"><CalendarDays className="mx-auto text-slate-300" size={28} /><p className="mt-3 text-sm font-semibold text-slate-600">No bookings found</p><p className="mt-1 text-xs text-slate-400">New customer reservations will appear here.</p></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500"><tr><th className="px-5 py-3 font-semibold">Booking</th><th className="px-5 py-3 font-semibold">Customer</th><th className="px-5 py-3 font-semibold">Service</th><th className="px-5 py-3 font-semibold">Preferred date</th><th className="px-5 py-3 font-semibold">Status</th><th className="px-5 py-3 font-semibold">Email</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {bookings.map((booking: any) => (
                      <tr key={booking.id} className="transition hover:bg-sky-50/40">
                        <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-semibold text-sky-700">{booking.booking_ref}</td>
                        <td className="px-5 py-4"><p className="font-semibold text-slate-800">{booking.customer_name}</p><p className="mt-0.5 text-xs text-slate-400">{booking.customer_email}</p></td>
                        <td className="px-5 py-4 text-slate-600">{booking.service_type}</td>
                        <td className="whitespace-nowrap px-5 py-4 text-slate-600">{formatDate(booking.preferred_date)}</td>
                        <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusStyle(booking.status)}`}>{String(booking.status).replaceAll('_', ' ')}</span></td>
                        <td className="px-5 py-4"><span className={booking.email_status === 'sent' ? 'text-emerald-700' : booking.email_status === 'failed' ? 'text-rose-700' : 'text-amber-700'}>{booking.email_status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="mt-6 text-center text-xs text-slate-400">EZCOOL Admin · Owner-only access</p>
        </div>
      </section>
    </main>
  );
}
