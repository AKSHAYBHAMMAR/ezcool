import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

/**
 * Verifies the Supabase session and restricts the admin area to one configured owner.
 * ADMIN_OWNER_EMAIL must be configured as a server-only environment variable.
 */
export async function requireAdminUser() {
  const ownerEmail = process.env.ADMIN_OWNER_EMAIL?.trim().toLowerCase();

  if (!ownerEmail) {
    throw new Error('Admin access is not configured. Set ADMIN_OWNER_EMAIL in the deployment environment.');
  }

  const supabase = createClient();
  if (!supabase) {
    throw new Error('Supabase authentication is not configured.');
  }

  const { data, error } = await supabase.auth.getUser();
  const user = data?.user;

  if (error || !user) {
    redirect('/admin/login');
  }

  if (user.email?.trim().toLowerCase() !== ownerEmail) {
    redirect('/admin/login?error=unauthorized');
  }

  return user;
}
