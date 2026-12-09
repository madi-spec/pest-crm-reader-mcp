import { describe, expect, it } from 'vitest';
import { ReadOnlyClient, isReadPath, READ_ENTITIES } from '../src/client.js';
import { fakeFetch, fakeTime, testConfig, TEST_KEY, TEST_TOKEN } from './fake.js';

const ok = (extra: Record<string, unknown> = {}) => ({ json: { success: true, count: 0, customers: [], customerIDs: [], ...extra } });

function make(handler: Parameters<typeof fakeFetch>[0], cfg = testConfig()) {
  const f = fakeFetch(handler);
  const time = fakeTime();
  const client = new ReadOnlyClient(cfg, { ...time.deps, fetch: f.fn, rateBackoffMs: [15_000, 45_000] });
  return { client, calls: f.calls, waits: time.waits };
}

describe('requests', () => {
  it('reads with POST /<entity>/search, the auth headers, every office and includeData', async () => {
    const { client, calls } = make(() => ok({ customers: [{ customerID: '7', fname: 'Ada' }], customerIDs: ['7'], count: '1' }));
    const res = await client.search('customer', { lname: 'Smith' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.rows).toHaveLength(1);
      expect(res.value.matched).toBe(1);
    }
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.url).toBe('https://testco.pestroutes.com/api/customer/search');
    expect(c.method).toBe('POST');
    expect(c.redirect).toBe('error');
    expect(c.headers['AuthenticationKey']).toBe(TEST_KEY);
    expect(c.headers['AuthenticationToken']).toBe(TEST_TOKEN);
    expect(c.body).toEqual({ lname: 'Smith', officeIDs: [1], includeData: 1 });
  });

  it('reads the office list once when no offices are configured, then keeps it', async () => {
    const { client, calls } = make(
      (path) =>
        path === '/office/search'
          ? { json: { success: true, officeIDs: ['1', '3'], offices: [{ officeID: '1', officeName: 'Main' }, { officeID: '3', officeName: 'North' }] } }
          : ok(),
      testConfig({ officeIds: [] }),
    );
    const cfg0 = await client.search('customer', {});
    const cfg1 = await client.search('customer', {});
    const list = await client.offices();
    expect(cfg0.ok && cfg1.ok).toBe(true);
    expect(list.ok && list.value.rows).toHaveLength(2);
    expect(calls.map((c) => c.path)).toEqual(['/office/search', '/customer/search', '/customer/search']);
    expect(calls[0]!.body).toEqual({ includeData: 1 });
    expect(calls[1]!.body['officeIDs']).toEqual([1, 3]);
  }, 10_000);

  it('handles collections keyed by id as well as arrays', async () => {
    const { client } = make(() => ({ json: { success: true, customers: { '5': { customerID: '5' }, '6': { customerID: '6' } } } }));
    const res = await client.get('customer', [5, 6]);
    expect(res.ok && res.value.length).toBe(2);
  });

  it('paces requests at least minIntervalMs apart', async () => {
    const { client, waits } = make(() => ok());
    await client.search('customer', {});
    await client.search('customer', {});
    await client.search('customer', {});
    expect(waits).toEqual([1000, 1000]);
  });
});

describe('stops and retries', () => {
  it('stops on an auth refusal (HTTP 401): no retry, and no request after it', async () => {
    const { client, calls } = make(() => ({ status: 401, json: { success: false, errorMessage: 'Invalid authentication' } }));
    const first = await client.search('customer', {});
    expect(!first.ok && first.error.kind).toBe('auth');
    const second = await client.search('customer', {});
    expect(!second.ok && second.error.kind).toBe('stopped');
    expect(calls).toHaveLength(1);
  });

  it('stops on an auth refusal sent as success:false', async () => {
    const { client, calls } = make(() => ({ json: { success: false, errorMessage: 'Invalid API key or token.' } }));
    const first = await client.search('customer', {});
    expect(!first.ok && first.error.kind).toBe('auth');
    expect((await client.get('customer', [1])).ok).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('stops on a plain HTTP 403 "Forbidden" (a refused key), not just on 401', async () => {
    const { client, calls } = make(() => ({ status: 403, json: { success: false, errorMessage: 'Forbidden' } }));
    const first = await client.search('customer', {});
    expect(!first.ok && first.error.kind).toBe('auth');
    const second = await client.search('customer', {});
    expect(!second.ok && second.error.kind).toBe('stopped');
    expect(calls).toHaveLength(1);
  });

  it('stops on the daily cap: no retry, and no request after it', async () => {
    const msg = 'Alert! You have reached the maximum number of read requests per day (3000 per day)!';
    const { client, calls, waits } = make(() => ({ json: { success: false, errorMessage: msg } }));
    const first = await client.search('appointment', {});
    expect(!first.ok && first.error.kind).toBe('quota');
    const second = await client.search('appointment', {});
    expect(!second.ok && second.error.kind).toBe('stopped');
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it('backs off on the per-minute limit and succeeds when it clears', async () => {
    const msg = 'Alert! You have reached the maximum number of read requests per minute (60 per minute)!';
    const { client, calls, waits } = make((_p, _b, n) => (n < 3 ? { json: { success: false, errorMessage: msg } } : ok()));
    const res = await client.search('customer', {});
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([15_000, 45_000]);
  });

  it('gives up after two per-minute retries (HTTP 429 too)', async () => {
    const { client, calls } = make(() => ({ status: 429, text: '' }));
    const res = await client.search('customer', {});
    expect(!res.ok && res.error.kind).toBe('rate');
    expect(calls).toHaveLength(3);
    // a rate limit does not stop the process
    expect(client.stoppedReason).toBeNull();
  });

  it('retries an empty 5xx once, and a 5xx with a body not at all', async () => {
    const a = make((_p, _b, n) => (n === 1 ? { status: 502, text: '' } : ok()));
    expect((await a.client.search('customer', {})).ok).toBe(true);
    expect(a.calls).toHaveLength(2);

    const b = make(() => ({ status: 500, json: { success: false, errorMessage: 'Server exploded' } }));
    const res = await b.client.search('customer', {});
    expect(!res.ok && res.error.kind).toBe('http');
    expect(b.calls).toHaveLength(1);
  });

  it('does not retry a network error', async () => {
    let n = 0;
    const time = fakeTime();
    const client = new ReadOnlyClient(testConfig(), {
      ...time.deps,
      fetch: async () => {
        n += 1;
        throw new TypeError('fetch failed');
      },
    });
    const res = await client.search('customer', {});
    expect(!res.ok && res.error.kind).toBe('network');
    expect(n).toBe(1);
  });

  it('refuses past the request ceiling without sending', async () => {
    const { client, calls } = make(() => ok(), testConfig({ maxRequests: 2 }));
    await client.search('customer', {});
    await client.search('customer', {});
    const third = await client.search('customer', {});
    expect(!third.ok && third.error.kind).toBe('budget');
    expect(calls).toHaveLength(2);
  });
});

describe('results past the API\'s 1000-record limit', () => {
  const ids = Array.from({ length: 2500 }, (_, i) => String(i + 1));
  const rowsFor = (list: readonly (string | number)[]) => list.map((id) => ({ appointmentID: String(id) }));

  it('searchAll reads the rest by id, 1000 per request, and says the result is complete', async () => {
    const { client, calls } = make((path, body) => {
      if (path === '/appointment/search') return { json: { success: true, count: '2500', appointmentIDs: ids, appointments: rowsFor(ids.slice(0, 1000)) } };
      return { json: { success: true, appointments: rowsFor(body['appointmentIDs'] as number[]) } };
    });
    const res = await client.searchAll('appointment', {});
    expect(res.ok && res.value.rows.length).toBe(2500);
    expect(res.ok && res.value.complete).toBe(true);
    expect(calls.map((c) => c.path)).toEqual(['/appointment/search', '/appointment/get', '/appointment/get']);
    expect((calls[1]!.body['appointmentIDs'] as number[]).length).toBe(1000);
    expect((calls[2]!.body['appointmentIDs'] as number[]).length).toBe(500);
  });

  it('searchAll stops at its cap and says the result is partial', async () => {
    const { client, calls } = make((path, body) => {
      if (path === '/appointment/search') return { json: { success: true, appointmentIDs: ids, appointments: rowsFor(ids.slice(0, 1000)) } };
      return { json: { success: true, appointments: rowsFor(body['appointmentIDs'] as number[]) } };
    });
    const res = await client.searchAll('appointment', {}, 1500);
    expect(res.ok && res.value.rows.length).toBe(1500);
    expect(res.ok && res.value.complete).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it('plain search marks a cut-off result as not complete', async () => {
    const { client } = make(() => ({ json: { success: true, appointmentIDs: ids, appointments: rowsFor(ids.slice(0, 1000)) } }));
    const res = await client.search('appointment', {});
    expect(res.ok && res.value.complete).toBe(false);
    expect(res.ok && res.value.matched).toBe(2500);
  });
});

describe('a key that may not read one kind of record', () => {
  it('is refused for that read only, not retried, and the connector keeps working', async () => {
    const { client, calls } = make((path) =>
      path === '/ticket/search' ? { status: 403, json: { success: false, errorMessage: 'Permission denied for this endpoint' } } : ok(),
    );
    const res = await client.search('ticket', {});
    expect(!res.ok && res.error.kind).toBe('api');
    expect(client.stoppedReason).toBeNull();
    expect((await client.search('customer', {})).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('stays a one-read refusal when the message names the API key', async () => {
    const { client, calls } = make((path) =>
      path === '/ticket/search'
        ? { status: 403, json: { success: false, errorMessage: 'This API key does not have permission to access this endpoint' } }
        : ok(),
    );
    const res = await client.search('ticket', {});
    expect(!res.ok && res.error.kind).toBe('api');
    expect(client.stoppedReason).toBeNull();
    expect((await client.search('customer', {})).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('still stops on a 401, whatever the words', async () => {
    const { client, calls } = make(() => ({ status: 401, json: { success: false, errorMessage: 'Permission denied' } }));
    const res = await client.search('ticket', {});
    expect(!res.ok && res.error.kind).toBe('auth');
    expect(client.stoppedReason).not.toBeNull();
    expect((await client.search('customer', {})).ok).toBe(false);
    expect(calls).toHaveLength(1);
  });
});

describe('never leaks the key or token', () => {
  it('drops the echoed params and scrubs both values from data and errors', async () => {
    const echo = { params: { AuthenticationKey: TEST_KEY, AuthenticationToken: TEST_TOKEN }, success: true, customers: [{ customerID: '1', note: `x ${TEST_KEY} y` }] };
    const a = make(() => ({ json: echo }));
    const res = await a.client.search('customer', {});
    const s = JSON.stringify(res);
    expect(s).not.toContain(TEST_KEY);
    expect(s).not.toContain(TEST_TOKEN);

    const b = make(() => ({ json: { success: false, errorMessage: `bad request for ${TEST_TOKEN}` } }));
    const bad = await b.client.search('customer', {});
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).not.toContain(TEST_TOKEN);
  });
});

describe('read-only by construction', () => {
  it('knows only search and get paths', () => {
    for (const e of READ_ENTITIES) {
      expect(isReadPath(`/${e}/search`)).toBe(true);
      expect(isReadPath(`/${e}/get`)).toBe(true);
      for (const w of ['create', 'update', 'delete', 'cancel', 'complete', 'reserve', 'createCharge', 'createRefund', 'deleteAddon']) {
        expect(isReadPath(`/${e}/${w}`)).toBe(false);
      }
    }
    expect(isReadPath('/payment/search')).toBe(false);
    expect(isReadPath('/paymentProfile/get')).toBe(false);
    expect(isReadPath('/customer/search/../create')).toBe(false);
  });

  it('refuses a write even when the private sender is reached around the types, before any network request', async () => {
    const { client, calls } = make(() => ok());
    const send = Reflect.get(client, 'send') as (entity: string, action: string, body: Record<string, unknown>) => Promise<{ ok: boolean; error?: { kind: string } }>;
    for (const [entity, action] of [
      ['appointment', 'create'],
      ['customer', 'update'],
      ['ticket', 'delete'],
      ['subscription', 'cancel'],
      ['payment', 'create'],
    ] as const) {
      const res = await send.call(client, entity, action, { customerID: 1 });
      expect(res.ok).toBe(false);
      expect(res.error?.kind).toBe('refused');
    }
    expect(calls).toHaveLength(0);
  });

  it('never sends includePortalLogin', async () => {
    const { client, calls } = make(() => ok());
    const res = await client.search('customer', { includePortalLogin: 1 });
    expect(!res.ok && res.error.kind).toBe('refused');
    expect(calls).toHaveLength(0);
  });
});
