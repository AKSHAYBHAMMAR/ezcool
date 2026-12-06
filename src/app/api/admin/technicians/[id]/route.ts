import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyAdminApiRequest } from '@/lib/admin-auth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await verifyAdminApiRequest();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const id = params.id?.trim();
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid technician ID.' }, { status: 400 });
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return NextResponse.json({ error: 'Database service is currently unconfigured.' }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 100) {
      return NextResponse.json({ error: 'Technician name must be between 2 and 100 characters.' }, { status: 400 });
    }
    updatePayload.name = name;
  }

  if (body.phone !== undefined) {
    const cleanPhone = String(body.phone || '').replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      return NextResponse.json({ error: 'Technician phone must be a valid 10-digit mobile number.' }, { status: 400 });
    }
    updatePayload.phone = cleanPhone;
  }

  if (body.email !== undefined) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email && !EMAIL_REGEX.test(email)) {
      return NextResponse.json({ error: 'Please provide a valid technician email address.' }, { status: 400 });
    }
    updatePayload.email = email || null;
  }

  if (body.specialization !== undefined) {
    const spec = typeof body.specialization === 'string' ? body.specialization.trim() : '';
    updatePayload.specialization = spec ? spec.slice(0, 120) : null;
  }

  if (body.notes !== undefined) {
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    updatePayload.notes = notes ? notes.slice(0, 500) : null;
  }

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') {
      return NextResponse.json({ error: 'is_active must be a boolean.' }, { status: 400 });
    }
    updatePayload.is_active = body.is_active;
  }

  const { data, error } = await (adminClient as any)
    .from('technicians')
    .update(updatePayload)
    .eq('id', id)
    .select()
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'Another technician already uses this phone number.' },
        { status: 409 }
      );
    }
    console.error('[Admin Technicians PATCH] Error:', error.message);
    return NextResponse.json({ error: 'Failed to update technician.' }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ error: 'Technician not found.' }, { status: 404 });
  }

  return NextResponse.json({ success: true, technician: data });
}
