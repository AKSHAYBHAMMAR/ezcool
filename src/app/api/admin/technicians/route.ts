import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyAdminApiRequest } from '@/lib/admin-auth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export async function GET() {
  const auth = await verifyAdminApiRequest();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return NextResponse.json({ error: 'Database service is currently unconfigured.' }, { status: 503 });
  }

  const { data, error } = await (adminClient as any)
    .from('technicians')
    .select('*')
    .order('is_active', { ascending: false })
    .order('name', { ascending: true });

  if (error) {
    if (isMissingTechniciansTable(error)) {
      return NextResponse.json(
        {
          error: 'Technicians table has not been created in Supabase yet. Apply the latest migration first.',
          migration_required: true,
          migration_file: 'supabase/migrations/20261202_admin_technicians_and_rls_hardening.sql',
        },
        { status: 503 }
      );
    }
    console.error('[Admin Technicians GET] Error:', error.message);
    return NextResponse.json({ error: 'Failed to load technicians.' }, { status: 500 });
  }

  return NextResponse.json({ success: true, technicians: data || [] });
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdminApiRequest();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return NextResponse.json({ error: 'Database service is currently unconfigured.' }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const cleanPhone = String(body.phone || '').replace(/\D/g, '');
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const specialization = typeof body.specialization === 'string' ? body.specialization.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const isActive = body.is_active === undefined ? true : Boolean(body.is_active);

  if (name.length < 2 || name.length > 100) {
    return NextResponse.json({ error: 'Technician name must be between 2 and 100 characters.' }, { status: 400 });
  }

  if (cleanPhone.length !== 10) {
    return NextResponse.json({ error: 'Technician phone must be a valid 10-digit mobile number.' }, { status: 400 });
  }

  if (email && !EMAIL_REGEX.test(email)) {
    return NextResponse.json({ error: 'Please provide a valid technician email address.' }, { status: 400 });
  }

  const { data, error } = await (adminClient as any)
    .from('technicians')
    .insert({
      name,
      phone: cleanPhone,
      email: email || null,
      specialization: specialization ? specialization.slice(0, 120) : null,
      notes: notes ? notes.slice(0, 500) : null,
      is_active: isActive,
    })
    .select()
    .single();

  if (error) {
    if (isMissingTechniciansTable(error)) {
      return NextResponse.json(
        {
          error: 'Technicians table has not been created in Supabase yet. Apply the migration first.',
          migration_required: true,
        },
        { status: 503 }
      );
    }
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'A technician with this phone number already exists.' },
        { status: 409 }
      );
    }
    console.error('[Admin Technicians POST] Error:', error.message);
    return NextResponse.json({ error: 'Failed to create technician.' }, { status: 500 });
  }

  return NextResponse.json({ success: true, technician: data }, { status: 201 });
}
