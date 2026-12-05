import { requireAdminUser } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import AdminShell from '@/components/admin/AdminShell';
import BookingsManager, { type BookingWithNotifications } from '@/components/admin/BookingsManager';
import type { BookingNotification, Technician } from '@/types/database';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Bookings Management | EZCOOL Admin',
  robots: { index: false, follow: false },
};

export default async function AdminBookingsPage({
  searchParams,
}: {
  searchParams?: { ref?: string; status?: string };
}) {
  const user = await requireAdminUser();
  const admin = createAdminClient();

  if (!admin) {
    return (
      <AdminShell title="Bookings" userEmail={user.email}>
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-sm text-red-700">
          Database service is not configured. Check server-side Supabase environment variables.
        </div>
      </AdminShell>
    );
  }

  const [bookingsRes, notificationsRes, techniciansRes] = await Promise.all([
    admin.from('bookings').select('*').order('created_at', { ascending: false }).limit(250),
    admin.from('booking_notifications').select('*').order('created_at', { ascending: false }),
    (admin as any).from('technicians').select('*').order('name', { ascending: true }),
  ]);

  const notificationsByBooking = new Map<string, BookingNotification[]>();
  if (!notificationsRes.error && notificationsRes.data) {
    for (const notif of notificationsRes.data as BookingNotification[]) {
      const list = notificationsByBooking.get(notif.booking_id) || [];
      list.push(notif);
      notificationsByBooking.set(notif.booking_id, list);
    }
  }

  const enrichedBookings: BookingWithNotifications[] = (bookingsRes.data || []).map((b: any) => ({
    ...b,
    notifications: notificationsByBooking.get(b.id) || [],
  }));

  const technicians: Technician[] =
    !techniciansRes?.error && Array.isArray(techniciansRes?.data) ? techniciansRes.data : [];

  return (
    <AdminShell title="Bookings" userEmail={user.email}>
      <BookingsManager
        initialBookings={enrichedBookings}
        technicians={technicians}
        initialRef={searchParams?.ref}
        initialStatusFilter={searchParams?.status}
        loadError={bookingsRes.error ? `Failed to load bookings: ${bookingsRes.error.message}` : null}
      />
    </AdminShell>
  );
}
