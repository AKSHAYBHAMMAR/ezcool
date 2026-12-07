import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAuthorizedAdminEmails } from '@/lib/admin-auth';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Owner Login | EZCOOL',
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams?: { error?: string };
}) {
  const allowedEmails = getAuthorizedAdminEmails();

  if (allowedEmails.size === 0) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f9fd] px-4">
        <div className="max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Admin access is not configured</h1>
          <p className="mt-2 text-sm text-slate-600">
            Set the ADMIN_OWNER_EMAILS (or ADMIN_OWNER_EMAIL) environment variable in Vercel, then redeploy.
          </p>
        </div>
      </main>
    );
  }

  let initialError =
    searchParams?.error === 'unauthorized'
      ? 'This account is not authorized to access the EZCOOL admin dashboard.'
      : '';

  const supabase = createClient();
  if (supabase) {
    const { data } = await supabase.auth.getUser();
    const currentEmail = data?.user?.email?.trim().toLowerCase();
    if (currentEmail && allowedEmails.has(currentEmail)) {
      redirect('/admin');
    }
    if (currentEmail && !allowedEmails.has(currentEmail) && !initialError) {
      initialError = 'This account is not authorized to access the EZCOOL admin dashboard.';
    }
  }

  return <LoginForm initialError={initialError} />;
}
