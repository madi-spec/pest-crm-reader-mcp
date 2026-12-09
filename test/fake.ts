import type { ClientDeps } from '../src/client.js';
import type { ReaderConfig } from '../src/config.js';

/** Synthetic test values only. */
export const TEST_KEY = 'fake-key-for-tests-only';
export const TEST_TOKEN = 'fake-token-for-tests-only';

export function testConfig(over: Partial<ReaderConfig> = {}): ReaderConfig {
  return {
    subdomain: 'testco',
    apiBase: 'https://testco.pestroutes.com/api',
    authKey: TEST_KEY,
    authToken: TEST_TOKEN,
    minIntervalMs: 1000,
    maxRequests: 50,
    officeIds: [1],
    ...over,
  };
}

export interface Call {
  readonly url: string;
  readonly path: string;
  readonly method: string;
  readonly body: Record<string, unknown>;
  readonly headers: Record<string, string>;
  readonly redirect: string | undefined;
}

export interface Reply {
  readonly status?: number;
  readonly json?: unknown;
  readonly text?: string;
}

export function fakeFetch(handler: (path: string, body: Record<string, unknown>, n: number) => Reply) {
  const calls: Call[] = [];
  const fn: typeof fetch = async (input, init) => {
    const url = String(input);
    const path = new URL(url).pathname.replace(/^\/api/, '');
    const parsed: unknown = JSON.parse(String(init?.body ?? '{}'));
    const body = (parsed ?? {}) as Record<string, unknown>;
    calls.push({
      url,
      path,
      method: init?.method ?? 'GET',
      body,
      headers: (init?.headers ?? {}) as Record<string, string>,
      redirect: init?.redirect,
    });
    const r = handler(path, body, calls.length);
    const text = r.text ?? (r.json === undefined ? '' : JSON.stringify(r.json));
    return new Response(text, { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fn, calls };
}

/** A virtual clock: sleep() moves time forward instantly and records how long it was asked to wait. */
export function fakeTime() {
  let t = 1_000_000;
  const waits: number[] = [];
  const deps: Pick<ClientDeps, 'sleep' | 'now' | 'log'> = {
    sleep: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
    now: () => t,
    log: () => undefined,
  };
  return { deps, waits, advance: (ms: number) => (t += ms) };
}
