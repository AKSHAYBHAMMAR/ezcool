import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';

interface CookieRecord {
  name: string;
  value: string;
  options?: Record<string, unknown>;
}

interface MockAuthState {
  signInCalls: Array<{ email: string; password: string }>;
  signOutCalls: number;
  signInResult: { data: { user: { email?: string } | null }; error: { message: string } | null };
  signOutResult: { error: { message: string } | null };
  signOutThrows: Error | null;
  cookieSetError: Error | null;
  getUserResult: { data: { user: { email?: string } | null }; error: { message: string } | null };
  capturedClientArgs: Array<{ url: string; key: string }>;
  cookieJar: Map<string, CookieRecord>;
}

function createRedirectError(target: string): Error & { digest: string } {
  const err = new Error(`NEXT_REDIRECT:${target}`) as Error & { digest: string };
  err.digest = `NEXT_REDIRECT;replace;${target};307;`;
  return err;
}

function createFreshState(): MockAuthState {
  return {
    signInCalls: [],
    signOutCalls: 0,
    signInResult: { data: { user: { email: 'akshaybhammer662@gmail.com' } }, error: null },
    signOutResult: { error: null },
    signOutThrows: null,
    cookieSetError: null,
    getUserResult: { data: { user: { email: 'akshaybhammer662@gmail.com' } }, error: null },
    capturedClientArgs: [],
    cookieJar: new Map(),
  };
}

let activeState: MockAuthState = createFreshState();

function installTestHarness() {
  const originalLoad = (Module as unknown as {
    _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
  })._load;

  const projectRoot = path.resolve(__dirname, '..');

  (Module as unknown as {
    _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
  })._load = function patchedLoad(request: string, parent: NodeModule | null, isMain: boolean) {
    if (request.startsWith('@/')) {
      const resolved = path.join(projectRoot, 'src', request.slice(2));
      return originalLoad.call(this, resolved, parent, isMain);
    }

    if (request === 'next/navigation') {
      return {
        redirect: (url: string) => {
          throw createRedirectError(url);
        },
      };
    }

    if (request === 'next/headers') {
      return {
        cookies: () => ({
          getAll: () => Array.from(activeState.cookieJar.values()).map(({ name, value }) => ({ name, value })),
          set: (name: string, value: string, options?: Record<string, unknown>) => {
            if (activeState.cookieSetError) {
              throw activeState.cookieSetError;
            }
            if (value === '') {
              activeState.cookieJar.delete(name);
            } else {
              activeState.cookieJar.set(name, { name, value, options });
            }
          },
        }),
      };
    }

    if (request === '@supabase/ssr') {
      return {
        createServerClient: (
          url: string,
          key: string,
          options: {
            cookies: {
              getAll: () => Array<{ name: string; value: string }>;
              setAll: (cookies: CookieRecord[]) => void;
            };
          }
        ) => {
          activeState.capturedClientArgs.push({ url, key });
          return {
            auth: {
              signInWithPassword: async (creds: { email: string; password: string }) => {
                activeState.signInCalls.push(creds);
                if (!activeState.signInResult.error && activeState.signInResult.data.user) {
                  options.cookies.setAll([
                    {
                      name: 'sb-access-token',
                      value: 'mock-jwt-token',
                      options: { httpOnly: true, sameSite: 'lax', path: '/' },
                    },
                  ]);
                }
                return activeState.signInResult;
              },
              getUser: async () => {
                const currentCookies = options.cookies.getAll();
                const hasSession = currentCookies.some((c) => c.name === 'sb-access-token' && c.value);
                if (!hasSession) {
                  return { data: { user: null }, error: null };
                }
                return activeState.getUserResult;
              },
              signOut: async () => {
                activeState.signOutCalls += 1;
                if (activeState.signOutThrows) {
                  throw activeState.signOutThrows;
                }
                if (!activeState.signOutResult.error) {
                  options.cookies.setAll([
                    { name: 'sb-access-token', value: '', options: { maxAge: 0, path: '/' } },
                  ]);
                }
                return activeState.signOutResult;
              },
            },
          };
        },
      };
    }

    return originalLoad.call(this, request, parent, isMain);
  };
}

installTestHarness();

function makeFormData(email: string, password: string): FormData {
  const fd = new FormData();
  fd.set('email', email);
  fd.set('password', password);
  return fd;
}

test('successful owner login prefers server env vars, persists cookies with options, and redirects to /admin', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://public-fallback.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'public-fallback-key';

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');

    await assert.rejects(
      () => loginOwnerAction({ error: '' }, makeFormData('AKSHAYBHAMMER662@gmail.com ', 'correct-password')),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin;307;'
    );

    assert.equal(activeState.capturedClientArgs[0]?.url, 'https://server-runtime.supabase.co');
    assert.equal(activeState.capturedClientArgs[0]?.key, 'server-anon-key');
    assert.equal(activeState.signInCalls.length, 1);
    const savedCookie = activeState.cookieJar.get('sb-access-token');
    assert.equal(savedCookie?.value, 'mock-jwt-token');
    assert.deepEqual(savedCookie?.options, { httpOnly: true, sameSite: 'lax', path: '/' });
  } finally {
    process.env = prevEnv;
  }
});

test('missing environment variables return safe configuration error during login', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    delete process.env.ADMIN_OWNER_EMAIL;
    delete process.env.ADMIN_OWNER_EMAILS;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');
    const missingOwnerRes = await loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'pass'));
    assert.deepEqual(missingOwnerRes, {
      error: 'Authentication is not configured. Please contact the site administrator.',
    });

    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    const missingSupabaseRes = await loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'pass'));
    assert.deepEqual(missingSupabaseRes, {
      error: 'Authentication is not configured. Please contact the site administrator.',
    });
  } finally {
    process.env = prevEnv;
  }
});

test('invalid inputs are rejected server-side without calling Supabase', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');

    const badEmail = await loginOwnerAction({ error: '' }, makeFormData('not-an-email', 'secret'));
    assert.deepEqual(badEmail, { error: 'Please enter a valid owner email address.' });

    const emptyPass = await loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', '   '));
    assert.deepEqual(emptyPass, { error: 'Please enter your password.' });
    assert.equal(activeState.signInCalls.length, 0);
  } finally {
    process.env = prevEnv;
  }
});

test('incorrect credentials return friendly error without redirecting or setting cookies', async () => {
  activeState = createFreshState();
  activeState.signInResult = { data: { user: null }, error: { message: 'Invalid login credentials' } };
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');
    const res = await loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'wrong-pass'));

    assert.deepEqual(res, { error: 'Incorrect email or password.' });
    assert.equal(activeState.cookieJar.has('sb-access-token'), false);
  } finally {
    process.env = prevEnv;
  }
});

test('pre-auth and post-auth non-owner rejection cleans up session', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');

    const preRes = await loginOwnerAction({ error: '' }, makeFormData('intruder@example.com', 'some-password'));
    assert.deepEqual(preRes, { error: 'This account is not authorized to access the EZCOOL admin dashboard.' });
    assert.equal(activeState.signInCalls.length, 0);

    activeState.signInResult = { data: { user: { email: 'intruder@example.com' } }, error: null };
    const postRes = await loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'some-password'));
    assert.deepEqual(postRes, { error: 'This account is not authorized to access the EZCOOL admin dashboard.' });
    assert.equal(activeState.signOutCalls, 1);
    assert.equal(activeState.cookieJar.has('sb-access-token'), false);
  } finally {
    process.env = prevEnv;
  }
});

test('cookie handling suppresses read-only Server Component error but surfaces unexpected write failures', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');

    // Read-only Server Component cookie error is ignored safely
    activeState.cookieSetError = new Error('Cookies can only be modified in a Server Action or Route Handler');
    await assert.rejects(
      () => loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'correct-password')),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin;307;'
    );

    // Unexpected Server Action cookie write failure is NOT swallowed silently
    activeState = createFreshState();
    activeState.cookieSetError = new Error('Unexpected cookie store failure');
    const errRes = await loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'correct-password'));
    assert.deepEqual(errRes, { error: 'Unable to sign in right now. Please try again.' });
  } finally {
    process.env = prevEnv;
  }
});

test('session persistence and requireAdminUser authorization boundary for /admin', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { requireAdminUser } = await import('../src/lib/admin-auth');

    await assert.rejects(
      () => requireAdminUser(),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin/login;307;'
    );

    activeState.cookieJar.set('sb-access-token', { name: 'sb-access-token', value: 'other-user-jwt' });
    activeState.getUserResult = { data: { user: { email: 'other@example.com' } }, error: null };
    await assert.rejects(
      () => requireAdminUser(),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin/login?error=unauthorized;307;'
    );

    activeState.getUserResult = { data: { user: { email: 'akshaybhammer662@gmail.com' } }, error: null };
    const user = await requireAdminUser();
    assert.equal(user.email, 'akshaybhammer662@gmail.com');
  } finally {
    process.env = prevEnv;
  }
});

test('successful logout clears session cookies and redirects to /admin/login', async () => {
  activeState = createFreshState();
  activeState.cookieJar.set('sb-access-token', { name: 'sb-access-token', value: 'mock-jwt-token' });
  const prevEnv = { ...process.env };

  try {
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { signOutOwnerAction } = await import('../src/app/admin/login/actions');

    await assert.rejects(
      () => signOutOwnerAction(),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin/login;307;'
    );

    assert.equal(activeState.signOutCalls, 1);
    assert.equal(activeState.cookieJar.has('sb-access-token'), false);
  } finally {
    process.env = prevEnv;
  }
});

test('logout returning an error does not redirect or clear session falsely', async () => {
  activeState = createFreshState();
  activeState.cookieJar.set('sb-access-token', { name: 'sb-access-token', value: 'mock-jwt-token' });
  activeState.signOutResult = { error: { message: 'Session revocation failed' } };
  const prevEnv = { ...process.env };

  try {
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { signOutOwnerAction } = await import('../src/app/admin/login/actions');
    const res = await signOutOwnerAction();

    assert.deepEqual(res, { error: 'Unable to sign out right now. Please try again.' });
    assert.equal(activeState.signOutCalls, 1);
    assert.equal(activeState.cookieJar.get('sb-access-token')?.value, 'mock-jwt-token');
  } finally {
    process.env = prevEnv;
  }
});

test('logout throwing an exception does not redirect or claim success', async () => {
  activeState = createFreshState();
  activeState.cookieJar.set('sb-access-token', { name: 'sb-access-token', value: 'mock-jwt-token' });
  activeState.signOutThrows = new Error('Network timeout');
  const prevEnv = { ...process.env };

  try {
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { signOutOwnerAction } = await import('../src/app/admin/login/actions');
    const res = await signOutOwnerAction();

    assert.deepEqual(res, { error: 'Unable to sign out right now. Please try again.' });
    assert.equal(activeState.signOutCalls, 1);
    assert.equal(activeState.cookieJar.get('sb-access-token')?.value, 'mock-jwt-token');
  } finally {
    process.env = prevEnv;
  }
});

test('missing Supabase configuration during logout returns error without redirecting', async () => {
  activeState = createFreshState();
  activeState.cookieJar.set('sb-access-token', { name: 'sb-access-token', value: 'mock-jwt-token' });
  const prevEnv = { ...process.env };

  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const { signOutOwnerAction } = await import('../src/app/admin/login/actions');
    const res = await signOutOwnerAction();

    assert.deepEqual(res, { error: 'Authentication is not configured. Unable to sign out.' });
    assert.equal(activeState.signOutCalls, 0);
    assert.equal(activeState.cookieJar.get('sb-access-token')?.value, 'mock-jwt-token');
  } finally {
    process.env = prevEnv;
  }
});

test('LoginForm initializes email and password blank without exposing ownerEmail prop', () => {
  const loginFormPath = path.resolve(__dirname, '../../..', 'src/app/admin/login/LoginForm.tsx');
  const resolvedPath = fs.existsSync(loginFormPath)
    ? loginFormPath
    : path.resolve(process.cwd(), 'src/app/admin/login/LoginForm.tsx');
  const source = fs.readFileSync(resolvedPath, 'utf8');

  assert.equal(source.includes('ownerEmail'), false);
  assert.match(source, /useState\(''\)/);
  assert.match(source, /autoComplete="off"/);
});

test('verifyAdminApiRequest strictly enforces SSR owner session and isolated script auth prevents non-owner escalation', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';

    const { verifyAdminApiRequest, verifyBookingsAdminAccess } = await import('../src/lib/admin-auth');
    const makeReq = (headers: Record<string, string> = {}) =>
      ({
        headers: new Headers(headers),
      }) as unknown as import('next/server').NextRequest;

    // 1. No session -> 401 (even if service-role header sent to browser-only verifyAdminApiRequest)
    const unauth = await verifyAdminApiRequest();
    assert.equal(unauth.authorized, false);
    assert.equal(unauth.status, 401);

    // 2. Non-owner session -> 403 on both helpers (even with service-role header!)
    activeState.cookieJar.set('sb-access-token', { name: 'sb-access-token', value: 'other-jwt' });
    activeState.getUserResult = { data: { user: { email: 'nonowner@example.com' } }, error: null };
    const forbidden = await verifyAdminApiRequest();
    assert.equal(forbidden.authorized, false);
    assert.equal(forbidden.status, 403);

    const noEscalation = await verifyBookingsAdminAccess(
      makeReq({ authorization: 'Bearer test-service-role-secret' })
    );
    assert.equal(noEscalation.authorized, false);
    assert.equal(noEscalation.status, 403);

    // 3. Valid owner session -> 200 (session)
    activeState.getUserResult = { data: { user: { email: 'akshaybhammer662@gmail.com' } }, error: null };
    const okSession = await verifyAdminApiRequest();
    assert.equal(okSession.authorized, true);
    assert.equal(okSession.status, 200);
    assert.equal(okSession.via, 'session');

    // 4. Server-to-server script key without browser session -> 200 on verifyBookingsAdminAccess
    activeState.cookieJar.clear();
    const okKey = await verifyBookingsAdminAccess(
      makeReq({ authorization: 'Bearer test-service-role-secret' })
    );
    assert.equal(okKey.authorized, true);
    assert.equal(okKey.via, 'service_key');
  } finally {
    process.env = prevEnv;
  }
});

test('ADMIN_OWNER_EMAILS authorizes both jauntyjaya01@gmail.com and akshaybhammer662@gmail.com after session verification and blocks unauthorized accounts', async () => {
  activeState = createFreshState();
  const prevEnv = { ...process.env };

  try {
    delete process.env.ADMIN_OWNER_EMAIL;
    process.env.ADMIN_OWNER_EMAILS = '  JauntyJaya01@gmail.com , , akshaybhammer662@gmail.com  ';
    process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'server-anon-key';

    const { loginOwnerAction } = await import('../src/app/admin/login/actions');
    const {
      getAuthorizedAdminEmails,
      requireAdminUser,
      verifyAdminApiRequest,
    } = await import('../src/lib/admin-auth');

    assert.deepEqual(
      Array.from(getAuthorizedAdminEmails()).sort(),
      ['akshaybhammer662@gmail.com', 'jauntyjaya01@gmail.com']
    );

    // 1. First authorized admin login + verified session
    activeState.signInResult = {
      data: { user: { email: 'jauntyjaya01@gmail.com' } },
      error: null,
    };
    await assert.rejects(
      () => loginOwnerAction({ error: '' }, makeFormData(' JAUNTYJAYA01@GMAIL.COM ', 'pass-1')),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin;307;'
    );

    activeState.getUserResult = { data: { user: { email: 'jauntyjaya01@gmail.com' } }, error: null };
    const firstUser = await requireAdminUser();
    assert.equal(firstUser.email, 'jauntyjaya01@gmail.com');
    const firstApiAuth = await verifyAdminApiRequest();
    assert.equal(firstApiAuth.authorized, true);
    assert.equal(firstApiAuth.status, 200);
    assert.equal(firstApiAuth.email, 'jauntyjaya01@gmail.com');

    // 2. Second authorized admin login + verified session
    activeState = createFreshState();
    activeState.signInResult = {
      data: { user: { email: 'akshaybhammer662@gmail.com' } },
      error: null,
    };
    await assert.rejects(
      () => loginOwnerAction({ error: '' }, makeFormData('akshaybhammer662@gmail.com', 'pass-2')),
      (err: Error & { digest?: string }) => err.digest === 'NEXT_REDIRECT;replace;/admin;307;'
    );

    activeState.getUserResult = { data: { user: { email: 'akshaybhammer662@gmail.com' } }, error: null };
    const secondUser = await requireAdminUser();
    assert.equal(secondUser.email, 'akshaybhammer662@gmail.com');
    const secondApiAuth = await verifyAdminApiRequest();
    assert.equal(secondApiAuth.authorized, true);
    assert.equal(secondApiAuth.status, 200);
    assert.equal(secondApiAuth.email, 'akshaybhammer662@gmail.com');

    // 3. Unauthorized email rejected pre-auth and in session/API checks
    const rejectedLogin = await loginOwnerAction(
      { error: '' },
      makeFormData('unauthorized@example.com', 'some-pass')
    );
    assert.deepEqual(rejectedLogin, {
      error: 'This account is not authorized to access the EZCOOL admin dashboard.',
    });
    assert.equal(activeState.signInCalls.length, 1);

    activeState.getUserResult = { data: { user: { email: 'unauthorized@example.com' } }, error: null };
    await assert.rejects(
      () => requireAdminUser(),
      (err: Error & { digest?: string }) =>
        err.digest === 'NEXT_REDIRECT;replace;/admin/login?error=unauthorized;307;'
    );
    const rejectedApiAuth = await verifyAdminApiRequest();
    assert.equal(rejectedApiAuth.authorized, false);
    assert.equal(rejectedApiAuth.status, 403);

    // 4. Combining legacy ADMIN_OWNER_EMAIL with ADMIN_OWNER_EMAILS includes both
    process.env.ADMIN_OWNER_EMAILS = 'jauntyjaya01@gmail.com';
    process.env.ADMIN_OWNER_EMAIL = 'AkshayBhammer662@gmail.com';
    assert.deepEqual(
      Array.from(getAuthorizedAdminEmails()).sort(),
      ['akshaybhammer662@gmail.com', 'jauntyjaya01@gmail.com']
    );
  } finally {
    process.env = prevEnv;
  }
});
