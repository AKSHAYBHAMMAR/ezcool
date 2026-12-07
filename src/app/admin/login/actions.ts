'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAuthorizedAdminEmails } from '@/lib/admin-auth';

export interface LoginActionState {
  error: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Authenticates the EZCOOL owner on the server using runtime environment
 * variables and Supabase SSR cookies, enforcing owner-only allowlist checks
 * both before and after Supabase authentication.
 */
export async function loginOwnerAction(
  _prevState: LoginActionState,
  formData: FormData
): Promise<LoginActionState> {
  const allowedEmails = getAuthorizedAdminEmails();
  if (allowedEmails.size === 0) {
    return {
      error: 'Authentication is not configured. Please contact the site administrator.',
    };
  }

  const rawEmail = formData.get('email');
  const rawPassword = formData.get('password');

  const normalizedEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    return { error: 'Please enter a valid owner email address.' };
  }

  if (!password || password.trim().length === 0) {
    return { error: 'Please enter your password.' };
  }

  // Pre-authentication owner check
  if (!allowedEmails.has(normalizedEmail)) {
    return {
      error: 'This account is not authorized to access the EZCOOL admin dashboard.',
    };
  }

  const supabase = createClient();
  if (!supabase) {
    return {
      error: 'Authentication is not configured. Please contact the site administrator.',
    };
  }

  let authErrorMessage: string | null = null;
  let signedInEmail: string | undefined;

  try {
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (signInError) {
      if (signInError.message === 'Invalid login credentials') {
        authErrorMessage = 'Incorrect email or password.';
      } else if (signInError.message.toLowerCase().includes('email not confirmed')) {
        authErrorMessage = 'Owner email address is not confirmed.';
      } else {
        console.error('[Admin Auth] Provider sign-in error:', signInError.message);
        authErrorMessage = 'Authentication failed. Please verify your credentials and try again.';
      }
    } else {
      signedInEmail = data.user?.email?.trim().toLowerCase();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected authentication error.';
    console.error('[Admin Auth] Login exception:', msg);
    return { error: 'Unable to sign in right now. Please try again.' };
  }

  if (authErrorMessage) {
    return { error: authErrorMessage };
  }

  // Post-authentication owner verification: sign out immediately if mismatched
  if (!signedInEmail || !allowedEmails.has(signedInEmail)) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Best-effort cleanup for unauthorized session
    }
    return {
      error: 'This account is not authorized to access the EZCOOL admin dashboard.',
    };
  }

  // Called outside try/catch so Next.js NEXT_REDIRECT is never swallowed
  redirect('/admin');
}

export interface SignOutActionResult {
  error: string;
}

/**
 * Signs out the current admin session on the server and redirects to /admin/login.
 * Returns an error object without redirecting if Supabase is unconfigured or sign-out fails.
 */
export async function signOutOwnerAction(): Promise<SignOutActionResult | void> {
  const supabase = createClient();
  if (!supabase) {
    console.warn('[Admin Auth] Sign-out skipped: Supabase client is not configured.');
    return {
      error: 'Authentication is not configured. Unable to sign out.',
    };
  }

  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error('[Admin Auth] Sign-out error:', error.message);
      return {
        error: 'Unable to sign out right now. Please try again.',
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected sign-out error.';
    console.error('[Admin Auth] Sign-out exception:', msg);
    return {
      error: 'Unable to sign out right now. Please try again.',
    };
  }

  // Called outside try/catch so Next.js NEXT_REDIRECT is never swallowed
  redirect('/admin/login');
}
