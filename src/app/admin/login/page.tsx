import { redirect } from 'next/navigation';
import LoginForm from './LoginForm';

export const metadata = {
  title: 'Owner Login | EZCOOL',
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  const ownerEmail = process.env.ADMIN_OWNER_EMAIL?.trim().toLowerCase();

  if (!ownerEmail) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f9fd] px-4">
        <div className="max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Admin access is not configured</h1>
          <p className="mt-2 text-sm text-slate-600">Set the ADMIN_OWNER_EMAIL environment variable in Vercel, then redeploy.</p>
        </div>
      </main>
    );
  }

  return <LoginForm ownerEmail={ownerEmail} />;
}
