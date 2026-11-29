'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export default function LoginForm({ ownerEmail }: { ownerEmail: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(ownerEmail);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);

    const supabase = createClient();
    if (!supabase) {
      setError('Authentication is not configured. Please contact the site administrator.');
      setLoading(false);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail !== ownerEmail.trim().toLowerCase()) {
      setError('This account is not authorized to access the EZCOOL admin dashboard.');
      setLoading(false);
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (signInError) {
      setError(signInError.message === 'Invalid login credentials'
        ? 'Incorrect email or password.'
        : signInError.message);
      setLoading(false);
      return;
    }

    router.replace('/admin');
    router.refresh();
  }

  return (
    <main className="min-h-screen bg-[#f4f9fd] px-4 py-10 flex items-center justify-center">
      <section className="w-full max-w-md rounded-3xl border border-[#d0e6f7] bg-white p-8 shadow-[0_20px_60px_-25px_rgba(2,132,199,0.25)]">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
            <ShieldCheck size={25} />
          </div>
          <div>
            <p className="text-xl font-bold tracking-tight text-[#0f2744]">EZCOOL</p>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">Owner administration</p>
          </div>
        </div>

        <h1 className="text-2xl font-bold text-[#0f2744]">Welcome back</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Sign in with your authorized owner account to manage EZCOOL.</p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          <div>
            <label htmlFor="admin-email" className="mb-2 block text-sm font-semibold text-slate-700">Owner email</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input id="admin-email" type="email" autoComplete="username" required value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm text-slate-800 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="admin-password" className="mb-2 block text-sm font-semibold text-slate-700">Password</label>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input id="admin-password" type="password" autoComplete="current-password" required value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm text-slate-800 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                placeholder="Enter your password"
              />
            </div>
          </div>

          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

          <button type="submit" disabled={loading} className="w-full rounded-xl bg-[#0284c7] px-4 py-3.5 text-sm font-bold text-white shadow-lg shadow-sky-200 transition hover:bg-[#0369a1] disabled:cursor-not-allowed disabled:opacity-60">
            {loading ? 'Signing in…' : 'Sign in securely'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">Restricted to the authorized EZCOOL owner account.</p>
      </section>
    </main>
  );
}
