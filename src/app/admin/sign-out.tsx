'use client';

import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { signOutOwnerAction } from './login/actions';

export default function AdminSignOut() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function signOut() {
    setError('');
    setLoading(true);
    try {
      const result = await signOutOwnerAction();
      if (result?.error) {
        setError(result.error);
        setLoading(false);
      }
    } catch {
      setError('Unable to sign out right now. Please try again.');
      setLoading(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={signOut} disabled={loading}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50">
        <LogOut size={14} /> {loading ? 'Signing out…' : 'Sign out'}
      </button>
      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
