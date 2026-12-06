import { requireAdminUser } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import AdminShell from '@/components/admin/AdminShell';
import TechniciansManager, {
  type AssignedBookingPreview,
  type TechnicianWithAssignments,
} from '@/components/admin/TechniciansManager';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Technicians | EZCOOL Admin',
  robots: { index: false, follow: false },
};

function isMissingTechniciansTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('technicians') && msg.includes('does not exist'))
  );
}

export default async function AdminTechniciansPage() {
  const user = await requireAdminUser();
  const admin = createAdminClient();

  if (!admin) {
    return (
      <AdminShell title="Technicians" userEmail={user.email}>
        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-sm text-red-700">
          Database service is not configured. Check server-side Supabase environment variables.
        </div>
      </AdminShell>
    );
  }

  const [techRes, bookingsRes] = await Promise.all([
    (admin as any)
      .from('technicians')
      .select('*')
      .order('is_active', { ascending: false })
      .order('name', { ascending: true }),
    admin
      .from('bookings')
      .select(
        'booking_ref, customer_name, service_type, preferred_date, scheduled_service_date, status, technician_id, technician_name, technician_phone, assigned_technician'
      )
      .order('created_at', { ascending: false }),
  ]);

  if (isMissingTechniciansTable(techRes.error)) {
    return (
      <AdminShell title="Technicians" userEmail={user.email}>
        <TechniciansManager initialTechnicians={[]} migrationRequired />
      </AdminShell>
    );
  }

  const techniciansRaw = techRes.data || [];
  const bookingsRaw = (!bookingsRes.error && bookingsRes.data) || [];

  const enriched: TechnicianWithAssignments[] = techniciansRaw.map((t: any) => {
    const cleanTechPhone = String(t.phone || '').replace(/\D/g, '');
    const normalizedTechName = String(t.name || '').trim().toLowerCase();

    const assignedBookings: AssignedBookingPreview[] = (bookingsRaw as any[])
      .filter((b) => {
        if (b.technician_id && b.technician_id === t.id) return true;
        const bPhone = String(b.technician_phone || '').replace(/\D/g, '');
        const bName = String(b.technician_name || b.assigned_technician || '').trim().toLowerCase();
        return Boolean(
          (cleanTechPhone && bPhone === cleanTechPhone) ||
            (normalizedTechName && bName === normalizedTechName)
        );
      })
      .map((b) => ({
        booking_ref: b.booking_ref,
        customer_name: b.customer_name,
        service_type: b.service_type,
        preferred_date: b.preferred_date,
        scheduled_service_date: b.scheduled_service_date,
        status: b.status,
      }));

    return {
      ...t,
      assignedBookings,
    };
  });

  return (
    <AdminShell title="Technicians" userEmail={user.email}>
      <TechniciansManager
        initialTechnicians={enriched}
        loadError={techRes.error ? `Failed to load technicians: ${techRes.error.message}` : null}
      />
    </AdminShell>
  );
}
