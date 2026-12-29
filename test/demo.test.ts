import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig } from '../src/config.js';
import { demoConfig, demoFetch } from '../src/demo.js';
import { buildServer } from '../src/server.js';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network request'); }));
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('try-it mode', () => {
  it('needs no credentials for demo and still requires both for other companies', () => {
    for (const subdomain of ['demo', ' DeMo ']) {
      expect(loadConfig({ FIELDROUTES_SUBDOMAIN: subdomain })).toEqual({ ok: true, value: demoConfig() });
    }
    const real = loadConfig({ FIELDROUTES_SUBDOMAIN: 'acmepest' });
    expect(real.ok).toBe(false);
    if (!real.ok) expect(real.error).toEqual(['FIELDROUTES_AUTH_KEY is not set.', 'FIELDROUTES_AUTH_TOKEN is not set.']);
  });

  it('answers the sample questions through all ten tools without a network', async () => {
    // Thursday, so tomorrow and Friday share one set of routes.
    vi.setSystemTime(new Date(2026, 11, 31, 12));
    const { server, client } = buildServer(demoConfig(), { fetch: demoFetch });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const mcp = new Client({ name: 'demo-test', version: '0.0.0' });
    await Promise.all([server.connect(serverSide), mcp.connect(clientSide)]);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const reply = await mcp.callTool({ name, arguments: args });
      expect(reply.isError).not.toBe(true);
      const [first] = reply.content as { text: string }[];
      if (!first) throw new Error('Missing reply for ' + name);
      const [summary, ...lines] = first.text.split('\n');
      const data: unknown = JSON.parse(lines.join('\n'));
      return { summary, data };
    };
    try {
      expect(mcp.getInstructions()).toContain('made up');
      const customers = await client.search('customer', {});
      if (!customers.ok) throw new Error(customers.error.message);
      expect(customers.value.rows).toHaveLength(12);
      for (const row of customers.value.rows) {
        expect(row.phone1).toMatch(/^\d{3}-555-01\d{2}$/);
        expect(row.email).toMatch(/@example\.com$/);
      }
      expect((await call('find_customers', { name: 'garcia' })).data).toHaveLength(3);
      expect((await call('find_customers', { phone: '(202) 555-0100' })).data)
        .toMatchObject([{ customerId: 10482 }]);
      expect((await call('get_customer', { customerId: 10482 })).data)
        .toMatchObject({ name: 'Lumi Garcia', balanceDollars: 95 });
      const balances = await call('list_balances_owed');
      expect(balances.summary).toContain('Total owed by all 5: $545.00');
      expect(balances.data).toMatchObject([
        { balanceDollars: 210, balanceAgeDays: 74 }, { balanceDollars: 135 },
        { balanceDollars: 95 }, { balanceDollars: 60 }, { balanceDollars: 45 },
      ]);
      expect((await call('list_appointments', { dateFrom: '2026-12-31', customerId: 10482 })).data)
        .toMatchObject([{ date: '2026-12-31', technician: 'Martha Fernwhisk', status: 'Pending' }]);
      expect((await call('service_history', { customerId: 10483 })).data)
        .toMatchObject([{ status: 'Completed', technician: 'Sol Mintwing', notesForCustomer: expect.stringContaining('ants') }]);
      expect((await call('list_subscriptions', { customerId: 10482, status: 'active' })).data)
        .toMatchObject([{ serviceType: 'Quarterly perimeter service', nextService: '2026-12-31' }]);
      expect((await call('list_invoices', { customerId: 10482 })).data)
        .toMatchObject([{ customerId: 10482, balanceDollars: 95 }]);
      const routes = await call('routes_for_day', { date: '2027-01-01', technicianId: 51, listAppointments: true });
      expect(routes.data).toMatchObject([{
        technician: 'Martha Fernwhisk', appointments: 1, appointmentList: [{ customerId: 10486, date: '2027-01-01' }],
      }]);
      expect((await call('list_technicians')).data).toHaveLength(4);
      expect((await call('list_offices')).data).toHaveLength(2);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      await mcp.close();
      await server.close();
    }
  });

  it('schedules Friday separately when it is later in the week', async () => {
    vi.setSystemTime(new Date(2026, 11, 28, 12));
    const { client } = buildServer(demoConfig(), { fetch: demoFetch });
    const routes = await client.search('route', { assignedTech: 51 });
    if (!routes.ok) throw new Error(routes.error.message);
    expect(routes.value.rows.map((row) => row.date)).toEqual(['2026-12-28', '2026-12-29', '2027-01-01']);
    const stops = await client.search('appointment', { date: { operator: 'BETWEEN', value: ['2027-01-01', '2027-01-01'] } });
    if (!stops.ok) throw new Error(stops.error.message);
    expect(stops.value.rows).toHaveLength(4);
  });

  it('returns an API error for unknown paths', async () => {
    const reply = await demoFetch(demoConfig().apiBase + '/unknown/search');
    expect(await reply.json()).toMatchObject({ success: false, errorMessage: expect.any(String) });
  });
});
