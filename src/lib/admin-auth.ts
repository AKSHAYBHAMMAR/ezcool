import crypto from 'node:crypto';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export interface AdminApiAuthResult {
  authorized: boolean;
  status: 200 | 401 | 403 | 503;
  error?: string;
  email?: string;
  via?: 'session' | 'service_key';
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Resolves the normalized set of authorized admin emails from both
 * ADMIN_OWNER_EMAILS (comma-separated) and legacy ADMIN_OWNER_EMAIL.
 */
export function getAuthorizedAdminEmails(): Set<string> {
  const rawSources = [
    process.env.ADMIN_OWNER_EMAILS || '',
    process.env.ADMIN_OWNER_EMAIL || '',
  ];

  const allowed = new Set<string>();
  for (const raw of rawSources) {
    for (const part of raw.split(',')) {
      const normalized = part.trim().toLowerCase();
      if (normalized) {
        allowed.add(normalized);
      }
    }
  }
  return allowed;
}

/**
 * Checks whether the supplied email belongs to the server-side admin allowlist.
 */
export function isAuthorizedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getAuthorizedAdminEmails().has(normalized);
}

/**
 * Verifies the Supabase session and restricts the admin area to configured owners.
 * ADMIN_OWNER_EMAILS / ADMIN_OWNER_EMAIL must be configured as server-only env vars.
 */
export async function requireAdminUser() {
  const allowedEmails = getAuthorizedAdminEmails();

  if (allowedEmails.size === 0) {
    throw new Error(
      'Admin access is not configured. Set ADMIN_OWNER_EMAILS or ADMIN_OWNER_EMAIL in the deployment environment.'
    );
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

  const userEmail = user.email?.trim().toLowerCase() || '';
  if (!userEmail || !allowedEmails.has(userEmail)) {
    redirect('/admin/login?error=unauthorized');
  }

  return user;
}

/**
 * Authorizes a browser-facing administrative API request exclusively via the
 * server-side Supabase SSR session and ADMIN_OWNER_EMAILS / ADMIN_OWNER_EMAIL allowlist.
 * Never accepts service-role keys as request credentials.
 */
export async function verifyAdminApiRequest(): Promise<AdminApiAuthResult> {
  const allowedEmails = getAuthorizedAdminEmails();
  if (allowedEmails.size === 0) {
    return {
      authorized: false,
      status: 503,
      error: 'Admin authorization is not configured on the server.',
    };
  }

  const supabase = createClient();
  if (!supabase) {
    return {
      authorized: false,
      status: 503,
      error: 'Authentication service is not configured.',
    };
  }

  const { data, error } = await supabase.auth.getUser();
  const user = data?.user;

  if (error || !user) {
    return {
      authorized: false,
      status: 401,
      error: 'Unauthorized. Owner sign-in is required.',
    };
  }

  const userEmail = user.email?.trim().toLowerCase() || '';
  if (!userEmail || !allowedEmails.has(userEmail)) {
    return {
      authorized: false,
      status: 403,
      error: 'Forbidden. This account is not authorized for EZCOOL admin actions.',
    };
  }

  return { authorized: true, status: 200, email: userEmail, via: 'session' };
}

/**
 * Server-to-server credential check isolated strictly for trusted CLI/automation
 * scripts calling bookings endpoints outside a browser session.
 * Never used by browser code or /api/admin/* dashboard endpoints.
 */
export function verifyServerScriptCredential(request: NextRequest): boolean {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!serviceRoleKey) return false;

  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const adminApiKey = (request.headers.get('x-admin-key') || '').trim();

  return Boolean(
    (bearerToken && timingSafeEqualString(bearerToken, serviceRoleKey)) ||
      (adminApiKey && timingSafeEqualString(adminApiKey, serviceRoleKey))
  );
}

/**
 * Authorizes bookings administrative endpoints:
 * - Prefers owner Supabase SSR session authentication (all browser dashboard requests).
 * - Rejects non-owner authenticated browser sessions with 403.
 * - Falls back to verifyServerScriptCredential() only when no browser session
 *   is present and a server-to-server secret header is explicitly provided.
 */
export async function verifyBookingsAdminAccess(
  request: NextRequest
): Promise<AdminApiAuthResult> {
  const sessionAuth = await verifyAdminApiRequest();
  if (sessionAuth.authorized) {
    return sessionAuth;
  }

  // If a browser user is logged in as a non-owner, never allow header fallback
  if (sessionAuth.status === 403) {
    return sessionAuth;
  }

  if (verifyServerScriptCredential(request)) {
    return { authorized: true, status: 200, via: 'service_key' };
  }

  return sessionAuth;
}
