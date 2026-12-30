import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { demoConfig, demoFetch } from '../src/demo.js';
import { buildServer, buildSetupServer } from '../src/server.js';

const network = vi.fn(() => { throw new Error('Unexpected network request'); });
beforeEach(() => { network.mockClear(); vi.stubGlobal('fetch', network); });
afterEach(() => { vi.unstubAllGlobals(); });

async function connect(server: ReturnType<typeof buildSetupServer>) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'setup-test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)]);
  return mcp;
}

/** Arguments each tool accepts, so the answer comes from the tool and not from the check of its arguments. */
const ARGS: Record<string, Record<string, unknown>> = {
  find_customers: { name: 'garcia' },
  get_customer: { customerId: 1 },
  list_appointments: { dateFrom: '2027-01-04', dateTo: '2027-01-05' },
  service_history: { customerId: 1 },
  list_subscriptions: { customerId: 1 },
  list_invoices: { customerId: 1 },
  routes_for_day: { date: '2027-01-04' },
};

describe('settings missing', () => {
  it('starts, lists the same tools, and every tool says which box to fill and reads nothing', async () => {
    const mcp = await connect(buildSetupServer(['FIELDROUTES_AUTH_KEY is not set.']));
    const full = await connect(buildServer(demoConfig(), { fetch: demoFetch }).server);
    const { tools } = await mcp.listTools();
    expect(tools).toEqual((await full.listTools()).tools);
    expect(tools).toHaveLength(10);
    expect(mcp.getInstructions()).toContain('The "API key" box (FIELDROUTES_AUTH_KEY) is empty.');
    for (const { name } of tools) {
      const reply = await mcp.callTool({ name, arguments: ARGS[name] ?? {} });
      const [first] = reply.content as { text: string }[];
      expect(reply.isError, name).toBe(true);
      expect(first?.text, name).toMatch(/^Pest CRM Reader is not set up yet, so nothing was looked up\.\n- The "API key" box/);
    }
    expect(network).not.toHaveBeenCalled();
  });
});
