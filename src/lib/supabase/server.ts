import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { Database } from '@/types/database';

/**
 * Creates a request-scoped Supabase SSR client using runtime server environment
 * variables (preferring SUPABASE_URL / SUPABASE_ANON_KEY over NEXT_PUBLIC_*).
 */
export function createClient() {
  const supabaseUrl =
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';
  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    '';

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  let cookieStore: ReturnType<typeof cookies> | null = null;
  try {
    cookieStore = cookies();
  } catch {
    cookieStore = null;
  }

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore?.getAll() ?? [];
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore?.set(name, value, options);
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (message.includes('Cookies can only be modified in a Server Action or Route Handler')) {
            return;
          }
          console.error('[Supabase SSR] Unexpected cookie write error:', message);
          throw err;
        }
      },
    },
  });
}

