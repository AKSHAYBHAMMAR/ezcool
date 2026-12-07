import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import type { NextRequest } from 'next/server';

interface DbState {
  authMode: 'none' | 'non_owner' | 'owner';
  missingAdminClient: boolean;
  adminClientCalls: number;
  bookings: Array<Record<string, any>>;
  notifications: Array<Record<string, any>>;
  technicians: Array<Record<string, any>>;
  missingTechniciansTable: boolean;
  emailDispatchResult: { success: boolean; messageId?: string; error?: string; uncertain?: boolean };
  emailDispatchDelayMs: number;
  emailDispatchThrows: Error | null;
  resendBehavior:
    | { mode: 'success'; id: string }
    | { mode: 'missing_id' }
    | { mode: 'api_error'; message: string }
    | { mode: 'throw'; error: Error };
  dispatchedEmails: Array<{ fn: string; ref: string; to: string }>;
}

function createFreshDbState(): DbState {
  return {
    authMode: 'owner',
    missingAdminClient: false,
    adminClientCalls: 0,
    bookings: [
      {
        id: 'booking-uuid-1',
        booking_ref: 'EZCOOL-100001',
        customer_name: 'Aarav Sharma',
        customer_email: 'aarav@example.com',
        customer_phone: '9876543210',
        service_address: '12 Marine Drive, Mumbai',
        service_type: 'General AC Servicing',
        system_type: 'High-Wall Split',
        preferred_date: '2026-12-10',
        scheduled_service_date: null,
        arrival_window: 'Scheduled by Dispatch',
        status: 'queued',
        email_status: 'sent',
        technician_id: null,
        technician_name: null,
        technician_phone: null,
        assigned_technician: null,
        cancellation_reason: null,
        notes: null,
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    notifications: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        booking_id: 'booking-uuid-1',
        booking_ref: 'EZCOOL-100001',
        notification_type: 'booking_created',
        recipient_email: 'aarav@example.com',
        notification_status: 'sent',
        provider_message_id: 're_initial_123',
        error_message: null,
        claimed_at: null,
        attempt_count: 1,
        created_at: '2026-12-01T10:00:05.000Z',
        sent_at: '2026-12-01T10:00:06.000Z',
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        booking_id: 'booking-uuid-1',
        booking_ref: 'EZCOOL-100001',
        notification_type: 'status_confirmed',
        recipient_email: 'aarav@example.com',
        notification_status: 'failed',
        provider_message_id: null,
        error_message: 'Resend temporary failure',
        claimed_at: null,
        attempt_count: 1,
        created_at: '2026-12-01T10:05:00.000Z',
        sent_at: null,
      },
    ],
    technicians: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Vikram Patel',
        phone: '9988776655',
        email: 'vikram@ezcool.local',
        specialization: 'Split & VRF',
        is_active: true,
        notes: null,
        created_at: '2026-12-01T09:00:00.000Z',
        updated_at: '2026-12-01T09:00:00.000Z',
      },
    ],
    missingTechniciansTable: false,
    emailDispatchResult: { success: true, messageId: 're_mock_msg_999' },
    emailDispatchDelayMs: 0,
    emailDispatchThrows: null,
    resendBehavior: { mode: 'success', id: 're_sdk_ok_1' },
    dispatchedEmails: [],
  };
}

let dbState: DbState = createFreshDbState();

function makeQueryBuilder(tableName: 'bookings' | 'booking_notifications' | 'technicians') {
  let op: 'select' | 'insert' | 'update' = 'select';
  let insertPayload: Record<string, any> | null = null;
  let updatePayload: Record<string, any> | null = null;
  const filters: Array<(row: Record<string, any>) => boolean> = [];
  let sortCol: string | null = null;
  let sortAsc = true;
  let rowLimit = 1000;

  function executeRows() {
    if (tableName === 'technicians' && dbState.missingTechniciansTable) {
      return {
        data: null,
        error: { code: '42P01', message: 'relation "public.technicians" does not exist' },
      };
    }

    const tableMap: Record<'bookings' | 'booking_notifications' | 'technicians', Array<Record<string, any>>> = {
      bookings: dbState.bookings,
      booking_notifications: dbState.notifications,
      technicians: dbState.technicians,
    };
    const table = tableMap[tableName];

    if (op === 'insert' && insertPayload) {
      if (tableName === 'technicians' && table.some((r) => r.phone === insertPayload!.phone)) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      if (
        tableName === 'booking_notifications' &&
        table.some((r) => {
          if (insertPayload!.notification_type === 'service_day_reminder') {
            return (
              r.booking_id === insertPayload!.booking_id &&
              r.notification_type === 'service_day_reminder' &&
              (r.service_date ?? null) === (insertPayload!.service_date ?? null)
            );
          }
          return (
            r.booking_id === insertPayload!.booking_id &&
            r.notification_type === insertPayload!.notification_type
          );
        })
      ) {
        return { data: null, error: { code: '23505', message: 'duplicate key' } };
      }
      const created = {
        id: `${tableName}-${table.length + 1}`,
        ...(tableName === 'bookings' && !insertPayload.booking_ref
          ? { booking_ref: `EZCOOL-${100001 + table.length}` }
          : {}),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...insertPayload,
      };
      table.push(created);
      return { data: [created], error: null };
    }

    const matched = table.filter((row) => filters.every((fn) => fn(row)));

    if (op === 'update' && updatePayload) {
      const updatedRows = matched.map((row) => Object.assign(row, updatePayload));
      return { data: updatedRows, error: null };
    }

    let result = [...matched];
    if (sortCol) {
      result.sort((a, b) => {
        const av = a[sortCol!] ?? '';
        const bv = b[sortCol!] ?? '';
        return sortAsc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
      });
    }
    result = result.slice(0, rowLimit);
    return { data: result, error: null };
  }

  const builder: any = {
    select() {
      return builder;
    },
    insert(payload: Record<string, any>) {
      op = 'insert';
      insertPayload = payload;
      return builder;
    },
    update(payload: Record<string, any>) {
      op = 'update';
      updatePayload = payload;
      return builder;
    },
    eq(col: string, val: unknown) {
      filters.push((r) => r[col] === val);
      return builder;
    },
    is(col: string, val: unknown) {
      filters.push((r) => (r[col] ?? null) === val);
      return builder;
    },
    in(col: string, vals: unknown[]) {
      filters.push((r) => vals.includes(r[col]));
      return builder;
    },
    or() {
      return builder;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      sortCol = col;
      sortAsc = opts?.ascending !== false;
      return builder;
    },
    limit(n: number) {
      rowLimit = n;
      return builder;
    },
    single() {
      const res = executeRows();
      if (res.error) return Promise.resolve({ data: null, error: res.error });
      return Promise.resolve({ data: res.data?.[0] ?? null, error: null });
    },
    maybeSingle() {
      const res = executeRows();
      if (res.error) return Promise.resolve({ data: null, error: res.error });
      return Promise.resolve({ data: res.data?.[0] ?? null, error: null });
    },
    then(resolve: (val: any) => void, reject?: (err: any) => void) {
      return Promise.resolve(executeRows()).then(resolve, reject);
    },
  };

  return builder;
}

function installOperationsHarness() {
  const originalLoad = (Module as unknown as {
    _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
  })._load;

  const projectRoot = path.resolve(__dirname, '..');

  (Module as unknown as {
    _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
  })._load = function patchedLoad(request: string, parent: NodeModule | null, isMain: boolean) {
    const normalizedReq = request.replace(/\\/g, '/');

    if (normalizedReq === '@/lib/supabase/admin' || normalizedReq.endsWith('/lib/supabase/admin')) {
      return {
        createAdminClient: () => {
          dbState.adminClientCalls += 1;
          if (dbState.missingAdminClient) return null;
          return {
            from: (table: 'bookings' | 'booking_notifications' | 'technicians') => makeQueryBuilder(table),
          };
        },
      };
    }

    if (request === 'resend') {
      return {
        Resend: class MockResend {
          emails = {
            send: async () => {
              if (dbState.resendBehavior.mode === 'throw') {
                throw dbState.resendBehavior.error;
              }
              if (dbState.resendBehavior.mode === 'api_error') {
                return { data: null, error: { message: dbState.resendBehavior.message } };
              }
              if (dbState.resendBehavior.mode === 'missing_id') {
                return { data: {}, error: null };
              }
              return { data: { id: dbState.resendBehavior.id }, error: null };
            },
          };
        },
      };
    }

    if (normalizedReq === '@/lib/email') {
      const realEmailMod = originalLoad.call(
        this,
        path.join(projectRoot, 'src', 'lib', 'email'),
        parent,
        isMain
      ) as typeof import('../src/lib/email');
      const recordSend = (fn: string) => async (params: { bookingRef: string; customerEmail: string }) => {
        if (dbState.emailDispatchDelayMs > 0) {
          await new Promise((r) => setTimeout(r, dbState.emailDispatchDelayMs));
        }
        dbState.dispatchedEmails.push({ fn, ref: params.bookingRef, to: params.customerEmail });
        if (dbState.emailDispatchThrows) {
          throw dbState.emailDispatchThrows;
        }
        return dbState.emailDispatchResult;
      };
      return {
        isDeliverableCustomerEmail: realEmailMod.isDeliverableCustomerEmail,
        isAmbiguousProviderError: realEmailMod.isAmbiguousProviderError,
        sendBookingConfirmationEmail: recordSend('sendBookingConfirmationEmail'),
        sendBookingStatusConfirmedEmail: recordSend('sendBookingStatusConfirmedEmail'),
        sendTechnicianAssignedEmail: recordSend('sendTechnicianAssignedEmail'),
        sendServiceDayReminderEmail: recordSend('sendServiceDayReminderEmail'),
        sendBookingCompletedEmail: recordSend('sendBookingCompletedEmail'),
        sendBookingCancellationEmail: recordSend('sendBookingCancellationEmail'),
      };
    }

    if (request.startsWith('@/')) {
      const resolved = path.join(projectRoot, 'src', request.slice(2));
      return originalLoad.call(this, resolved, parent, isMain);
    }

    if (request === 'next/headers') {
      return {
        cookies: () => ({
          getAll: () => (dbState.authMode === 'none' ? [] : [{ name: 'sb-access-token', value: 'token' }]),
          set: () => {},
        }),
      };
    }

    if (request === 'next/navigation') {
      return { redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); } };
    }

    if (request === '@supabase/ssr') {
      return {
        createServerClient: () => ({
          auth: {
            getUser: async () => {
              if (dbState.authMode === 'none') return { data: { user: null }, error: null };
              if (dbState.authMode === 'non_owner') {
                return { data: { user: { email: 'intruder@example.com' } }, error: null };
              }
              return { data: { user: { email: 'akshaybhammer662@gmail.com' } }, error: null };
            },
          },
        }),
      };
    }

    return originalLoad.call(this, request, parent, isMain);
  };
}

installOperationsHarness();

function makeNextRequest(url: string, options?: { method?: string; body?: unknown; headers?: Record<string, string> }): NextRequest {
  const reqHeaders = new Headers(options?.headers || {});
  return {
    url,
    method: options?.method || 'GET',
    headers: reqHeaders,
    json: async () => options?.body ?? {},
  } as unknown as NextRequest;
}

test('API authorization blocks unauthenticated and non-owner requests on GET /api/bookings & PATCH', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'secret-service-key';

  try {
    const bookingsRoute = await import('../src/app/api/bookings/route');
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    dbState = createFreshDbState();
    dbState.authMode = 'none';
    const resUnauth = await bookingsRoute.GET(makeNextRequest('http://localhost/api/bookings'));
    assert.equal(resUnauth.status, 401);

    dbState.authMode = 'non_owner';
    const resForbidden = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: { status: 'confirmed' },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(resForbidden.status, 403);
  } finally {
    process.env = prevEnv;
  }
});

test('Booking lifecycle transitions, technician assignment, and validation via owner session', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';

  try {
    dbState = createFreshDbState();
    dbState.notifications = [];
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    // Invalid transition: queued -> completed is rejected
    const badTransition = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: { status: 'completed' },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(badTransition.status, 400);

    // Valid transition: queued -> confirmed
    const confirmRes = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: { status: 'confirmed', notes: 'Slot verified' },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(confirmRes.status, 200);
    assert.equal(dbState.bookings[0].status, 'confirmed');
    assert.equal(dbState.dispatchedEmails[0]?.fn, 'sendBookingStatusConfirmedEmail');

    // Invalid phone rejected on technician assignment
    const badPhoneRes = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: { status: 'technician_assigned', technician_name: 'Vikram', technician_phone: '123' },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(badPhoneRes.status, 400);

    // Assign technician using technician_id from public.technicians
    const assignRes = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: {
          status: 'technician_assigned',
          technician_id: '33333333-3333-4333-8333-333333333333',
          scheduled_service_date: '2026-12-12',
        },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(assignRes.status, 200);
    assert.equal(dbState.bookings[0].technician_name, 'Vikram Patel');
    assert.equal(dbState.bookings[0].technician_phone, '9988776655');
    assert.equal(dbState.bookings[0].scheduled_service_date, '2026-12-12');
    assert.equal(dbState.dispatchedEmails[1]?.fn, 'sendTechnicianAssignedEmail');

    // Cancellation requires reason
    const missingReasonRes = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: { status: 'cancelled' },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(missingReasonRes.status, 400);
  } finally {
    process.env = prevEnv;
  }
});

test('Notification retry prevents duplicates for sent emails and records real provider success/failure', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';

  try {
    dbState = createFreshDbState();
    const retryRoute = await import('../src/app/api/admin/notifications/[id]/retry/route');

    // Already sent -> blocked with 409
    const duplicateRes = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/11111111-1111-4111-8111-111111111111/retry', {
        method: 'POST',
      }),
      { params: { id: '11111111-1111-4111-8111-111111111111' } }
    );
    assert.equal(duplicateRes.status, 409);
    assert.equal(dbState.dispatchedEmails.length, 0);

    // Failed retry when provider fails -> stays failed (502)
    dbState.emailDispatchResult = { success: false, error: 'Resend sandbox restriction' };
    const failRetry = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
        method: 'POST',
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(failRetry.status, 502);
    assert.equal(dbState.notifications[1].notification_status, 'failed');
    assert.equal(dbState.notifications[1].error_message, 'Resend sandbox restriction');

    // Failed retry when provider accepts -> updated to sent with message ID
    dbState.emailDispatchResult = { success: true, messageId: 're_retry_ok_777' };
    const okRetry = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
        method: 'POST',
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(okRetry.status, 200);
    assert.equal(dbState.notifications[1].notification_status, 'sent');
    assert.equal(dbState.notifications[1].provider_message_id, 're_retry_ok_777');
  } finally {
    process.env = prevEnv;
  }
});

test('Technicians API enforces auth, phone validation, missing-migration handling, and public lookup stays intact', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';

  try {
    dbState = createFreshDbState();
    const techRoute = await import('../src/app/api/admin/technicians/route');
    const techIdRoute = await import('../src/app/api/admin/technicians/[id]/route');
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    // Create technician with invalid phone -> 400
    const badTech = await techRoute.POST(
      makeNextRequest('http://localhost/api/admin/technicians', {
        method: 'POST',
        body: { name: 'Ramesh', phone: '12345' },
      })
    );
    assert.equal(badTech.status, 400);

    // Create technician -> 201
    const okTech = await techRoute.POST(
      makeNextRequest('http://localhost/api/admin/technicians', {
        method: 'POST',
        body: { name: 'Ramesh Yadav', phone: '9123456789', specialization: 'Installation' },
      })
    );
    assert.equal(okTech.status, 201);

    // Deactivate technician -> 200
    const toggleRes = await techIdRoute.PATCH(
      makeNextRequest('http://localhost/api/admin/technicians/33333333-3333-4333-8333-333333333333', {
        method: 'PATCH',
        body: { is_active: false },
      }),
      { params: { id: '33333333-3333-4333-8333-333333333333' } }
    );
    assert.equal(toggleRes.status, 200);
    assert.equal(dbState.technicians[0].is_active, false);

    // Missing table returns 503 migration_required instead of crashing
    dbState.missingTechniciansTable = true;
    const missingRes = await techRoute.GET();
    assert.equal(missingRes.status, 503);

    // Public customer lookup requires 10-digit phone when unauthenticated
    dbState.authMode = 'none';
    const noPhone = await refRoute.GET(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001'),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(noPhone.status, 400);

    const validCustomer = await refRoute.GET(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001?phone=9876543210'),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(validCustomer.status, 200);
  } finally {
    process.env = prevEnv;
  }
});

test('Concurrent notification retry uses atomic claim, marks timeout as uncertain, and recovers via owner reconciliation', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';

  try {
    dbState = createFreshDbState();
    dbState.emailDispatchDelayMs = 15;
    const retryRoute = await import('../src/app/api/admin/notifications/[id]/retry/route');
    const reconcileRoute = await import('../src/app/api/admin/notifications/[id]/reconcile/route');

    // Concurrent retry on same 'failed' row: one wins claim (200), second gets 409 Conflict
    const [res1, res2] = await Promise.all([
      retryRoute.POST(
        makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
          method: 'POST',
        }),
        { params: { id: '22222222-2222-4222-8222-222222222222' } }
      ),
      retryRoute.POST(
        makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
          method: 'POST',
        }),
        { params: { id: '22222222-2222-4222-8222-222222222222' } }
      ),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    assert.equal(dbState.dispatchedEmails.length, 1);
    assert.equal(dbState.notifications[1].attempt_count, 2);
    assert.equal(dbState.notifications[1].claimed_at, null);

    // Provider timeout transitions row to 'uncertain' and blocks blind retry until owner reconciles
    dbState = createFreshDbState();
    dbState.emailDispatchThrows = new Error('ETIMEDOUT: Resend request timed out');
    const timeoutRes = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
        method: 'POST',
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(timeoutRes.status, 502);
    assert.equal(dbState.notifications[1].notification_status, 'uncertain');
    assert.equal(dbState.bookings[0].email_status, 'uncertain');
    assert.match(String(dbState.notifications[1].error_message), /ETIMEDOUT/);

    // Automatic /retry on 'uncertain' is blocked with 409 Conflict (no duplicate dispatch)
    const blockedRetryRes = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
        method: 'POST',
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(blockedRetryRes.status, 409);
    assert.equal(dbState.dispatchedEmails.length, 1);

    // Owner confirms non-delivery in Resend logs via /reconcile -> unlocks back to 'failed'
    const reconcileUnlockRes = await reconcileRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/reconcile', {
        method: 'POST',
        body: { resolution: 'confirm_not_sent', note: 'Checked Resend logs, absent' },
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(reconcileUnlockRes.status, 200);
    assert.equal(dbState.notifications[1].notification_status, 'failed');

    // Subsequent retry succeeds once provider recovers
    dbState.emailDispatchThrows = null;
    dbState.emailDispatchResult = { success: true, messageId: 're_after_timeout_888' };
    const recoveredRes = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
        method: 'POST',
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(recoveredRes.status, 200);
    assert.equal(dbState.notifications[1].notification_status, 'sent');
  } finally {
    process.env = prevEnv;
  }
});

test('Technician ID conflicts and deactivated technician assignment are rejected while preserving historical bookings', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';

  try {
    dbState = createFreshDbState();
    dbState.bookings[0].status = 'confirmed';
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    // Conflicting technician_name for technician_id -> 400
    const nameConflict = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: {
          status: 'technician_assigned',
          technician_id: '33333333-3333-4333-8333-333333333333',
          technician_name: 'Someone Else',
        },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(nameConflict.status, 400);

    // Conflicting technician_phone for technician_id -> 400
    const phoneConflict = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: {
          status: 'technician_assigned',
          technician_id: '33333333-3333-4333-8333-333333333333',
          technician_phone: '9000000000',
        },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(phoneConflict.status, 400);

    // Assign active technician cleanly -> derives name & phone from DB
    const assignOk = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: {
          status: 'technician_assigned',
          technician_id: '33333333-3333-4333-8333-333333333333',
        },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(assignOk.status, 200);

    // Now deactivate the technician -> re-assigning with technician_id fails (400)
    dbState.technicians[0].is_active = false;
    const inactiveAssign = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: {
          status: 'technician_assigned',
          technician_id: '33333333-3333-4333-8333-333333333333',
        },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(inactiveAssign.status, 400);

    // Completing the historical booking without re-assigning preserves historical technician info
    const completeHistorical = await refRoute.PATCH(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
        method: 'PATCH',
        body: { status: 'completed', notes: 'Historical tech preserved' },
      }),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(completeHistorical.status, 200);
    assert.equal(dbState.bookings[0].technician_name, 'Vikram Patel');
    assert.equal(dbState.bookings[0].technician_phone, '9988776655');
  } finally {
    process.env = prevEnv;
  }
});

test('SQL migration revokes broad authenticated/anon privileges and browser-only routes reject service keys', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'secret-service-key';

  try {
    // 1. Browser-only /api/admin/technicians rejects requests without an owner session (never reads auth header)
    dbState = createFreshDbState();
    dbState.authMode = 'none';
    const techRoute = await import('../src/app/api/admin/technicians/route');
    const techRes = await techRoute.GET();
    assert.equal(techRes.status, 401);

    // 2. Verify Option A hardening migration revokes direct client table access & adds crash-recovery schema
    const migPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261202_admin_technicians_and_rls_hardening.sql'
    );
    const sql = fs.readFileSync(migPath, 'utf8');
    assert.match(sql, /revoke all on table public\.bookings from anon, authenticated/i);
    assert.doesNotMatch(sql, /grant insert on table public\.bookings to anon, authenticated/i);
    assert.match(sql, /revoke all on table public\.booking_notifications from anon, authenticated/i);
    assert.match(sql, /revoke all on table public\.technicians from anon, authenticated/i);
    assert.match(sql, /drop policy if exists "Allow public creation of bookings"/i);
    assert.doesNotMatch(sql, /create policy "Allow public creation of bookings"/i);
    assert.match(sql, /drop policy if exists "Allow authenticated staff to read bookings"/i);
    assert.match(sql, /drop policy if exists "Allow authenticated staff to update bookings"/i);
    assert.match(sql, /drop policy if exists "Allow authenticated staff to read notifications"/i);
    assert.match(sql, /claimed_at/i);
    assert.match(sql, /attempt_count/i);
    assert.match(sql, /'uncertain'/i);
  } finally {
    process.env = prevEnv;
  }
});

test('Stale pending (>5m) transitions to uncertain without auto-resending, and owner reconciliation confirms delivery', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';

  try {
    dbState = createFreshDbState();
    // Simulate crashed worker left in 'pending' 6 minutes ago
    dbState.notifications[1].notification_status = 'pending';
    dbState.notifications[1].claimed_at = new Date(Date.now() - 6 * 60 * 1000).toISOString();

    const retryRoute = await import('../src/app/api/admin/notifications/[id]/retry/route');
    const reconcileRoute = await import('../src/app/api/admin/notifications/[id]/reconcile/route');

    const staleRetryRes = await retryRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/retry', {
        method: 'POST',
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(staleRetryRes.status, 409);
    assert.equal(dbState.notifications[1].notification_status, 'uncertain');
    assert.equal(dbState.notifications[1].claimed_at, null);
    assert.equal(dbState.dispatchedEmails.length, 0);

    // Owner verifies Resend logs show the email WAS sent -> reconciles as confirm_sent
    const confirmSentRes = await reconcileRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/reconcile', {
        method: 'POST',
        body: { resolution: 'confirm_sent', provider_message_id: 're_verified_in_logs_777' },
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(confirmSentRes.status, 200);
    assert.equal(dbState.notifications[1].notification_status, 'sent');
    assert.equal(dbState.notifications[1].provider_message_id, 're_verified_in_logs_777');
    assert.equal(dbState.bookings[0].email_status, 'sent');

    // Non-owner cannot reconcile
    dbState.authMode = 'non_owner';
    const forbiddenReconcile = await reconcileRoute.POST(
      makeNextRequest('http://localhost/api/admin/notifications/22222222-2222-4222-8222-222222222222/reconcile', {
        method: 'POST',
        body: { resolution: 'confirm_sent' },
      }),
      { params: { id: '22222222-2222-4222-8222-222222222222' } }
    );
    assert.equal(forbiddenReconcile.status, 403);
  } finally {
    process.env = prevEnv;
  }
});

test('Resend SDK outcome classification: confirmed message ID -> sent, timeout/missing ID -> uncertain, definite API error -> failed', async () => {
  const prevEnv = { ...process.env };
  process.env.RESEND_API_KEY = 're_test_mock_key';

  try {
    dbState = createFreshDbState();
    const realEmail = (await import('../src/lib/email')) as typeof import('../src/lib/email');
    // Note: patchedLoad above intercepts '@/lib/email' imports in routes, while direct '../src/lib/email' resolves without '@/lib/email'
    // Verify via real sendBookingConfirmationEmail using mocked 'resend' SDK class
    dbState.resendBehavior = { mode: 'success', id: 're_confirmed_sdk_42' };
    const sentRes = await realEmail.sendBookingConfirmationEmail({
      bookingRef: 'EZCOOL-200001',
      customerName: 'Rohan',
      customerEmail: 'rohan@example.com',
      serviceType: 'General AC Servicing',
      systemType: 'High-Wall Split',
      preferredDate: '2026-12-12',
      serviceAddress: 'Mumbai',
    });
    assert.equal(sentRes.success, true);
    assert.equal(sentRes.messageId, 're_confirmed_sdk_42');

    // Missing message ID from provider -> uncertain (never 'sent')
    dbState.resendBehavior = { mode: 'missing_id' };
    const missingIdRes = await realEmail.sendBookingConfirmationEmail({
      bookingRef: 'EZCOOL-200001',
      customerName: 'Rohan',
      customerEmail: 'rohan@example.com',
      serviceType: 'General AC Servicing',
      systemType: 'High-Wall Split',
      preferredDate: '2026-12-12',
      serviceAddress: 'Mumbai',
    });
    assert.equal(missingIdRes.success, false);
    assert.equal(missingIdRes.uncertain, true);

    // Definite Resend API rejection -> failed (uncertain = false)
    dbState.resendBehavior = { mode: 'api_error', message: 'Domain not verified for sending' };
    const rejectedRes = await realEmail.sendBookingConfirmationEmail({
      bookingRef: 'EZCOOL-200001',
      customerName: 'Rohan',
      customerEmail: 'rohan@example.com',
      serviceType: 'General AC Servicing',
      systemType: 'High-Wall Split',
      preferredDate: '2026-12-12',
      serviceAddress: 'Mumbai',
    });
    assert.equal(rejectedRes.success, false);
    assert.equal(rejectedRes.uncertain, false);

    // Provider network timeout exception -> uncertain (uncertain = true)
    dbState.resendBehavior = { mode: 'throw', error: new Error('ETIMEDOUT socket hang up') };
    const timeoutRes = await realEmail.sendBookingConfirmationEmail({
      bookingRef: 'EZCOOL-200001',
      customerName: 'Rohan',
      customerEmail: 'rohan@example.com',
      serviceType: 'General AC Servicing',
      systemType: 'High-Wall Split',
      preferredDate: '2026-12-12',
      serviceAddress: 'Mumbai',
    });
    assert.equal(timeoutRes.success, false);
    assert.equal(timeoutRes.uncertain, true);
  } finally {
    process.env = prevEnv;
  }
});

test('Concurrent immediate and cron service-day reminders use atomic claim so only one reminder dispatches', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';
  process.env.CRON_SECRET = 'cron-test-secret';

  try {
    const { getKolkataDateTime } = await import('../src/lib/timezone');
    const { dateStr: kolkataToday, hour: kolkataHour } = getKolkataDateTime();

    dbState = createFreshDbState();
    dbState.emailDispatchDelayMs = 15;
    dbState.bookings[0].status = 'technician_assigned';
    dbState.bookings[0].scheduled_service_date = kolkataToday;
    dbState.bookings[0].technician_id = '33333333-3333-4333-8333-333333333333';
    dbState.bookings[0].technician_name = 'Vikram Patel';
    dbState.bookings[0].technician_phone = '9988776655';

    const refRoute = await import('../src/app/api/bookings/[ref]/route');
    const cronRoute = await import('../src/app/api/cron/reminders/route');

    // Race two concurrent cron runs (and immediate PATCH if current IST hour >= 8)
    const cronReq1 = cronRoute.GET(
      makeNextRequest('http://localhost/api/cron/reminders', {
        headers: { authorization: 'Bearer cron-test-secret' },
      })
    );
    const cronReq2 = cronRoute.GET(
      makeNextRequest('http://localhost/api/cron/reminders', {
        headers: { authorization: 'Bearer cron-test-secret' },
      })
    );

    if (kolkataHour >= 8) {
      dbState.bookings[0].status = 'confirmed';
      const immediateReq = refRoute.PATCH(
        makeNextRequest('http://localhost/api/bookings/EZCOOL-100001', {
          method: 'PATCH',
          body: {
            status: 'technician_assigned',
            technician_id: '33333333-3333-4333-8333-333333333333',
            scheduled_service_date: kolkataToday,
          },
        }),
        { params: { ref: 'EZCOOL-100001' } }
      );
      await Promise.all([immediateReq, cronReq1, cronReq2]);
    } else {
      await Promise.all([cronReq1, cronReq2]);
    }

    const reminderEmails = dbState.dispatchedEmails.filter(
      (e) => e.fn === 'sendServiceDayReminderEmail'
    );
    assert.equal(reminderEmails.length, 1);
    const reminderRows = dbState.notifications.filter(
      (n) => n.notification_type === 'service_day_reminder' && n.service_date === kolkataToday
    );
    assert.equal(reminderRows.length, 1);
    assert.equal(reminderRows[0].notification_status, 'sent');
  } finally {
    process.env = prevEnv;
  }
});

test('Public booking POST uses server-side admin client, GET /[ref] returns 503 when unconfigured, and no route exposes service credentials', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'super-secret-service-role-key-do-not-leak';

  try {
    dbState = createFreshDbState();
    dbState.authMode = 'none';

    const bookingsRoute = await import('../src/app/api/bookings/route');
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    // 1. Public booking creation invokes createAdminClient() and returns 201 + booking_ref without leaking secrets
    const postRes = await bookingsRoute.POST(
      makeNextRequest('http://localhost/api/bookings', {
        method: 'POST',
        body: {
          name: 'Priya Nair',
          email: 'priya@example.com',
          phone: '9820012345',
          address: 'Bandra West, Mumbai',
          service_type: 'General AC Servicing',
          system_type: 'High-Wall Split',
          preferred_date: '2026-12-20',
        },
      })
    );
    assert.equal(postRes.status, 201);
    assert.ok(dbState.adminClientCalls >= 1);
    const postJsonText = JSON.stringify(await postRes.json());
    assert.doesNotMatch(postJsonText, /super-secret-service-role-key-do-not-leak/);
    assert.match(postJsonText, /EZCOOL-/);

    // 2. Customer GET /api/bookings/[ref] returns 503 when createAdminClient() is unavailable (no createClient fallback)
    dbState.missingAdminClient = true;
    const missingAdminLookup = await refRoute.GET(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001?phone=9876543210'),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(missingAdminLookup.status, 503);

    // 3. Static check: GET /api/bookings/[ref] no longer imports createClient or falls back to anon SSR client
    const refRouteSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/api/bookings/[ref]/route.ts'),
      'utf8'
    );
    assert.doesNotMatch(refRouteSrc, /\bcreateClient\b/);

    // 4. Customer-facing components never reference SUPABASE_SERVICE_ROLE_KEY or createAdminClient
    const customerBookingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/BookingSection.tsx'),
      'utf8'
    );
    assert.doesNotMatch(customerBookingSrc, /SUPABASE_SERVICE_ROLE_KEY|createAdminClient/);
  } finally {
    process.env = prevEnv;
  }
});

test('End-to-end customer-to-admin workflow: create booking, reject duplicate & past date, mask notes on customer lookup, and complete via admin', async () => {
  const prevEnv = { ...process.env };
  process.env.ADMIN_OWNER_EMAIL = 'akshaybhammer662@gmail.com';
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-service-role-key';

  try {
    dbState = createFreshDbState();
    dbState.authMode = 'none';

    const bookingsRoute = await import('../src/app/api/bookings/route');
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    // 1. Reject past preferred_date
    const pastDateRes = await bookingsRoute.POST(
      makeNextRequest('http://localhost/api/bookings', {
        method: 'POST',
        body: {
          name: 'Meera Kapoor',
          email: 'meera@example.com',
          phone: '9811122233',
          address: 'Worli Sea Face, Mumbai',
          service_type: 'Deep AC Cleaning',
          preferred_date: '2020-01-01',
        },
      })
    );
    assert.equal(pastDateRes.status, 400);

    // 2. Customer creates reservation -> queued + booking_created email dispatched
    const createRes = await bookingsRoute.POST(
      makeNextRequest('http://localhost/api/bookings', {
        method: 'POST',
        body: {
          name: 'Meera Kapoor',
          email: 'meera@example.com',
          phone: '9811122233',
          address: 'Worli Sea Face, Mumbai',
          service_type: 'Deep AC Cleaning',
          preferred_date: '2026-12-22',
          notes: 'Internal note check',
        },
      })
    );
    assert.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    const createdRef = createdJson.booking.booking_ref;
    assert.equal(createdJson.booking.status, 'queued');
    assert.equal(createdJson.emailDelivery.sent, true);

    // 3. Duplicate active submission for same phone + service + date -> 409 Conflict with existing ref
    const duplicateRes = await bookingsRoute.POST(
      makeNextRequest('http://localhost/api/bookings', {
        method: 'POST',
        body: {
          name: 'Meera Kapoor',
          email: 'meera@example.com',
          phone: '9811122233',
          address: 'Worli Sea Face, Mumbai',
          service_type: 'Deep AC Cleaning',
          preferred_date: '2026-12-22',
        },
      })
    );
    assert.equal(duplicateRes.status, 409);
    const dupJson = await duplicateRes.json();
    assert.equal(dupJson.existing_booking_ref, createdRef);

    // 4. Customer self-lookup retrieves booking while omitting internal notes
    const customerLookupRes = await refRoute.GET(
      makeNextRequest(`http://localhost/api/bookings/${createdRef}?phone=9811122233`),
      { params: { ref: createdRef } }
    );
    assert.equal(customerLookupRes.status, 200);
    const customerLookupJson = await customerLookupRes.json();
    assert.equal(customerLookupJson.booking.booking_ref, createdRef);
    assert.equal(customerLookupJson.booking.notes, undefined);

    // 5. Admin views & transitions booking through confirmed -> technician_assigned -> completed
    dbState.authMode = 'owner';
    const adminListRes = await bookingsRoute.GET(
      makeNextRequest('http://localhost/api/bookings?include_notifications=true')
    );
    assert.equal(adminListRes.status, 200);
    const adminListJson = await adminListRes.json();
    assert.ok(adminListJson.bookings.some((b: any) => b.booking_ref === createdRef));

    const confirmRes = await refRoute.PATCH(
      makeNextRequest(`http://localhost/api/bookings/${createdRef}`, {
        method: 'PATCH',
        body: { status: 'confirmed' },
      }),
      { params: { ref: createdRef } }
    );
    assert.equal(confirmRes.status, 200);

    const assignRes = await refRoute.PATCH(
      makeNextRequest(`http://localhost/api/bookings/${createdRef}`, {
        method: 'PATCH',
        body: {
          status: 'technician_assigned',
          technician_id: '33333333-3333-4333-8333-333333333333',
          scheduled_service_date: '2026-12-22',
        },
      }),
      { params: { ref: createdRef } }
    );
    assert.equal(assignRes.status, 200);

    const completeRes = await refRoute.PATCH(
      makeNextRequest(`http://localhost/api/bookings/${createdRef}`, {
        method: 'PATCH',
        body: { status: 'completed', notes: 'Coil sanitised and pressure tested.' },
      }),
      { params: { ref: createdRef } }
    );
    assert.equal(completeRes.status, 200);
    const completeJson = await completeRes.json();
    assert.equal(completeJson.booking.status, 'completed');
    assert.equal(completeJson.booking.technician_name, 'Vikram Patel');

    // Confirm verified customer lookup now shows assigned technician and omits all internal/private fields
    dbState.authMode = 'none';
    const postUpdateLookup = await refRoute.GET(
      makeNextRequest(`http://localhost/api/bookings/${createdRef}?phone=9811122233`),
      { params: { ref: createdRef } }
    );
    assert.equal(postUpdateLookup.status, 200);
    const postLookupJson = await postUpdateLookup.json();
    assert.equal(postLookupJson.booking.status, 'completed');
    assert.equal(postLookupJson.booking.technician_name, 'Vikram Patel');
    assert.equal(postLookupJson.booking.notes, undefined);
    assert.equal(postLookupJson.booking.customer_email, undefined);
    assert.equal(postLookupJson.booking.customer_phone, undefined);
    assert.equal(postLookupJson.booking.service_address, undefined);
    assert.equal(postLookupJson.booking.email_error, undefined);
    assert.equal(postLookupJson.booking.email_message_id, undefined);
    assert.equal(postLookupJson.booking.technician_id, undefined);
    assert.equal(postLookupJson.booking.id, undefined);

    // Wrong phone number -> 404 (never reveals booking existence without phone match)
    const wrongPhoneLookup = await refRoute.GET(
      makeNextRequest(`http://localhost/api/bookings/${createdRef}?phone=9999999999`),
      { params: { ref: createdRef } }
    );
    assert.equal(wrongPhoneLookup.status, 404);

    // Unknown Booking ID -> 404
    const missingRefLookup = await refRoute.GET(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-999999?phone=9811122233'),
      { params: { ref: 'EZCOOL-999999' } }
    );
    assert.equal(missingRefLookup.status, 404);
  } finally {
    process.env = prevEnv;
  }
});

test('Track Your Service API contract covers all booking statuses cleanly without inventing technician data, and UI entry points exist', async () => {
  const prevEnv = { ...process.env };
  process.env.SUPABASE_URL = 'https://server-runtime.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'server-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-service-role-key';

  try {
    dbState = createFreshDbState();
    dbState.authMode = 'none';
    const refRoute = await import('../src/app/api/bookings/[ref]/route');

    // Queued booking (no technician assigned yet) -> technician fields remain null
    dbState.bookings[0].status = 'queued';
    dbState.bookings[0].technician_name = null;
    dbState.bookings[0].technician_phone = null;
    const queuedRes = await refRoute.GET(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001?phone=9876543210'),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(queuedRes.status, 200);
    const queuedJson = await queuedRes.json();
    assert.equal(queuedJson.booking.status, 'queued');
    assert.equal(queuedJson.booking.technician_name, null);
    assert.equal(queuedJson.booking.technician_phone, null);

    // Cancelled booking -> returns cancellation_reason cleanly
    dbState.bookings[0].status = 'cancelled';
    dbState.bookings[0].cancellation_reason = 'Customer rescheduled';
    const cancelledRes = await refRoute.GET(
      makeNextRequest('http://localhost/api/bookings/EZCOOL-100001?phone=9876543210'),
      { params: { ref: 'EZCOOL-100001' } }
    );
    assert.equal(cancelledRes.status, 200);
    const cancelledJson = await cancelledRes.json();
    assert.equal(cancelledJson.booking.status, 'cancelled');
    assert.equal(cancelledJson.booking.cancellation_reason, 'Customer rescheduled');

    // Verify customer-facing UI files contain required links and page contract
    const trackPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/track-service/page.tsx'), 'utf8');
    const trackClientSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/TrackServiceClient.tsx'), 'utf8');
    const bookingSectionSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/BookingSection.tsx'), 'utf8');
    const navbarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Navbar.tsx'), 'utf8');

    assert.match(trackPageSrc, /Track Your Service/);
    assert.match(trackClientSrc, /EZCOOL-304565/);
    assert.match(trackClientSrc, /\/api\/bookings\/\$\{encodeURIComponent\(normalizedRef\)\}\?phone=/);
    assert.match(bookingSectionSrc, /Already booked\?/);
    assert.match(bookingSectionSrc, /Track your service/);
    assert.match(bookingSectionSrc, /href="\/track-service"/);
    assert.match(bookingSectionSrc, /href="tel:9270108181"/);
    assert.doesNotMatch(bookingSectionSrc, /18005553926|555\s*3926/);
    assert.match(trackClientSrc, /href="tel:9270108181"/);
    assert.doesNotMatch(trackClientSrc, /18005553926|555\s*3926/);
    const emailSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/email.ts'), 'utf8');
    assert.doesNotMatch(emailSrc, /18005553926|555\s*3926/);
    assert.match(navbarSrc, /href="\/track-service"/);
  } finally {
    process.env = prevEnv;
  }
});
