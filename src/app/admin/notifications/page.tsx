import { requireAdminUser } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import AdminShell from '@/components/admin/AdminShell';
import NotificationsManager from '@/components/admin/NotificationsManager';
import type { BookingNotification } from '@/types/database';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Notifications | EZCOOL Admin',
  robots: { index: false, follow: false },
};

export default async function AdminNotificationsPage({
  searchParams,
}: {
  searchParams?: { status?: string };
}) {
  const user = await requireAdminUser();
  const admin = createAdminClient();

  if (!admin) {
    return (
      <AdminShell title="Notifications" userEmail={user.email}>
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-sm text-red-700">
          Database service is not configured. Check server-side Supabase environment variables.
        </div>
      </AdminShell>
    );
  }

  const { data, error } = await admin
    .from('booking_notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(250);

  return (
    <AdminShell title="Notifications" userEmail={user.email}>
      <NotificationsManager
        initialNotifications={(data as BookingNotification[]) || []}
        initialStatusFilter={searchParams?.status}
        loadError={error ? `Failed to load notification history: ${error.message}` : null}
      />
    </AdminShell>
  );
}
