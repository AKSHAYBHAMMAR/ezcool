import { requireAdminUser } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import AdminShell from '@/components/admin/AdminShell';
import CustomersManager, { type CustomerRecord } from '@/components/admin/CustomersManager';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Customers | EZCOOL Admin',
  robots: { index: false, follow: false },
};

export default async function AdminCustomersPage() {
  const user = await requireAdminUser();
  const admin = createAdminClient();

  if (!admin) {
    return (
      <AdminShell title="Customers" userEmail={user.email}>
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-sm text-red-700">
          Database service is not configured. Check server-side Supabase environment variables.
        </div>
      </AdminShell>
    );
  }

  const { data: bookings, error } = await admin
    .from('bookings')
    .select(
      'id, booking_ref, customer_name, customer_email, customer_phone, service_address, service_type, system_type, preferred_date, scheduled_service_date, status, created_at'
    )
    .order('created_at', { ascending: false });

  const customerMap = new Map<string, CustomerRecord>();

  if (!error && bookings) {
    for (const row of bookings as any[]) {
      const normalizedPhone = String(row.customer_phone || '').replace(/\D/g, '');
      const normalizedEmail = String(row.customer_email || '').trim().toLowerCase();
      const key = normalizedPhone || normalizedEmail || String(row.id);

      const existing = customerMap.get(key);
      const summary = {
        id: row.id,
        booking_ref: row.booking_ref,
        service_type: row.service_type,
        system_type: row.system_type,
        preferred_date: row.preferred_date,
        scheduled_service_date: row.scheduled_service_date,
        status: row.status,
        service_address: row.service_address,
        created_at: row.created_at,
      };

      if (!existing) {
        customerMap.set(key, {
          key,
          name: row.customer_name,
          phone: row.customer_phone,
          email: row.customer_email,
          latestAddress: row.service_address,
          totalBookings: 1,
          latestBookingDate: row.created_at,
          servicesUsed: row.service_type ? [String(row.service_type)] : [],
          bookings: [summary],
        });
      } else {
        existing.totalBookings += 1;
        existing.bookings.push(summary);
        if (row.service_type && !existing.servicesUsed.includes(String(row.service_type))) {
          existing.servicesUsed.push(String(row.service_type));
        }
        if (
          (!existing.email || existing.email.includes('legacy-booking')) &&
          row.customer_email &&
          !String(row.customer_email).includes('legacy-booking')
        ) {
          existing.email = row.customer_email;
        }
      }
    }
  }

  return (
    <AdminShell title="Customers" userEmail={user.email}>
      <CustomersManager
        customers={Array.from(customerMap.values())}
        loadError={error ? `Failed to load customer booking history: ${error.message}` : null}
      />
    </AdminShell>
  );
}
