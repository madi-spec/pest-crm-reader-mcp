import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildServer } from '../src/server.js';
import { fakeFetch, fakeTime, testConfig, TEST_KEY, TEST_TOKEN, type Reply } from './fake.js';

/** A small synthetic office: every name, id and number here is made up. */
const SERVICE_TYPES = { success: true, serviceTypes: [{ typeID: '21', description: 'Quarterly Pest' }, { typeID: '22', description: 'Termite Inspection' }] };
const EMPLOYEES = {
  success: true,
  employees: [
    { employeeID: '501', fname: 'Tara', lname: 'Tech', type: '1', active: '1', officeID: '1' },
    { employeeID: '502', fname: 'Omar', lname: 'Office', type: '0', active: '1', officeID: '1' },
    { employeeID: '503', fname: 'Old', lname: 'Hand', type: '1', active: '0', officeID: '1' },
  ],
};
const CUSTOMERS = [
  { customerID: '1001', fname: 'Pat', lname: 'Example', status: '1', statusText: 'Active', phone1: '5555550101', email: 'pat@example.com', address: '1 Test Way', city: 'Testville', state: 'TX', zip: '75001', balance: '129.50', balanceAge: '12', aPay: 'CC', officeID: '1' },
];
const APPOINTMENTS = [
  { appointmentID: '9001', customerID: '1001', date: '2026-01-05', start: '08:00:00', end: '10:00:00', status: '1', statusText: 'Completed', type: '21', servicedBy: '501', routeID: '77', notes: 'Treated perimeter.', ticketID: '3001' },
  { appointmentID: '9002', customerID: '1001', date: '2026-04-06', start: '09:00:00', end: '11:00:00', status: '1', statusText: 'Completed', type: '21', servicedBy: '501', routeID: '78', notes: 'No activity seen.', ticketID: '3002' },
];

function office(handler?: (path: string, body: Record<string, unknown>) => Reply | undefined) {
  const f = fakeFetch((path, body) => {
    const custom = handler?.(path, body);
    if (custom) return custom;
    if (path === '/serviceType/search') return { json: SERVICE_TYPES };
    if (path === '/employee/search') return { json: EMPLOYEES };
    if (path === '/customer/search') return { json: { success: true, count: '1', customerIDs: ['1001'], customers: CUSTOMERS } };
    if (path === '/customer/get') return { json: { success: true, customers: CUSTOMERS } };
    if (path === '/appointment/search') return { json: { success: true, count: '2', appointmentIDs: ['9001', '9002'], appointments: APPOINTMENTS } };
    if (path === '/route/search') return { json: { success: true, routeIDs: ['77'], routes: [{ routeID: '77', title: 'North', assignedTech: '501', officeID: '1' }] } };
    if (path === '/subscription/search') return { json: { success: true, subscriptions: [{ subscriptionID: '601', customerID: '1001', serviceType: 'Quarterly Pest', active: '1', frequency: '90', recurringCharge: '135.00', annualRecurringValue: '540.00', nextService: '2026-07-06' }] } };
    if (path === '/ticket/search') return { json: { success: true, tickets: [{ ticketID: '3002', customerID: '1001', date: '2026-04-06', total: '135.00', balance: '129.50', serviceID: '21' }] } };
    if (path === '/office/search') return { json: { success: true, offices: [{ officeID: '1', officeName: 'Main' }] } };
    return { json: { success: false, errorMessage: `unexpected ${path}` } };
  });
  return f;
}

async function connect(handler?: Parameters<typeof office>[0]) {
  const f = office(handler);
  const time = fakeTime();
  const { server } = buildServer(testConfig(), { ...time.deps, fetch: f.fn });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await mcp.callTool({ name, arguments: args });
    const content = r.content as { type: string; text: string }[];
    return { isError: r.isError === true, text: content.map((c) => c.text).join('\n') };
  };
  return { mcp, calls: f.calls, call };
}

const WRITE_WORDS = /^(create|add|new|update|edit|set|change|delete|remove|cancel|book|schedule|reschedule|move|pay|charge|refund|void|send|complete|reserve|freeze|activate|deactivate)/;

describe('the tool list', () => {
  it('has only read tools, each marked read-only', async () => {
    const { mcp } = await connect();
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['find_customers', 'get_customer', 'list_appointments', 'list_balances_owed', 'list_invoices', 'list_offices', 'list_subscriptions', 'list_technicians', 'routes_for_day', 'service_history'].sort(),
    );
    for (const t of tools) {
      expect(t.name).not.toMatch(WRITE_WORDS);
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
    }
  });

  it('has no tool for a write: calling one is an error and sends nothing', async () => {
    const { mcp, calls } = await connect();
    let failed = false;
    try {
      const r = await mcp.callTool({ name: 'create_appointment', arguments: { customerId: 1001, date: '2026-05-01' } });
      failed = r.isError === true;
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe('tools', () => {
  it('find_customers by phone sends 10 digits and returns the match without secrets', async () => {
    const { call, calls } = await connect();
    const r = await call('find_customers', { phone: '+1 (555) 555-0101' });
    expect(r.isError).toBe(false);
    expect(r.text).toContain('Pat Example');
    expect(r.text).toContain('"balanceDollars": 129.5');
    expect(r.text).not.toContain(TEST_KEY);
    expect(r.text).not.toContain(TEST_TOKEN);
    const search = calls.find((c) => c.path === '/customer/search');
    expect(search?.body['phone']).toBe('5555550101');
  });

  it('find_customers by name uses starts-with on first and last name', async () => {
    const { call, calls } = await connect();
    await call('find_customers', { name: 'Pat Exam' });
    const search = calls.find((c) => c.path === '/customer/search');
    expect(search?.body['lname']).toEqual({ operator: 'STARTSWITH', value: 'Exam' });
    expect(search?.body['fname']).toEqual({ operator: 'STARTSWITH', value: 'Pat' });
  });

  it('find_customers reads "Last, First" the way FieldRoutes lists print it', async () => {
    const { call, calls } = await connect();
    for (const name of ['Exam, Pat', 'Exam,', ', Pat', 'Smith, Mary Ann', 'Smith,  John & Jane', 'De La Cruz,']) await call('find_customers', { name });
    const asked = calls.filter((c) => c.path === '/customer/search').map((c) => [c.body['lname'], c.body['fname']]);
    const starts = (value: string) => ({ operator: 'STARTSWITH', value });
    expect(asked).toEqual([
      [starts('Exam'), starts('Pat')], [starts('Exam'), undefined], [undefined, starts('Pat')],
      [starts('Smith'), starts('Mary Ann')], [starts('Smith'), starts('John & Jane')], [starts('De La Cruz'), undefined],
    ]);
  });

  it('find_customers tries one word as a first name only when no last name matches, and says so', async () => {
    const none = { json: { success: true, count: '0', customerIDs: [], customers: [] } };
    const { call, calls } = await connect((path, body) => (path === '/customer/search' && body['lname'] ? none : undefined));
    const r = await call('find_customers', { name: 'Pat', status: 'active' });
    const searches = calls.filter((c) => c.path === '/customer/search');
    expect(searches).toHaveLength(2);
    expect(searches[1]?.body['fname']).toEqual({ operator: 'STARTSWITH', value: 'Pat' });
    expect(searches[1]?.body['lname']).toBeUndefined();
    expect(searches[1]?.body['active']).toEqual(searches[0]?.body['active']);
    expect(r.text).toContain('"name": "Pat Example"');
    expect(r.text).toContain('Found nobody with a last name starting with "Pat" who also fits the other filters, so these have a first name starting with "Pat".');
  });

  it('find_customers says a one-word match is by last name, and how to ask for the first name', async () => {
    const { call, calls } = await connect();
    expect((await call('find_customers', { name: 'Exam' })).text).toContain('These have a last name starting with "Exam". For a first name only, search for ", Exam".');
    expect((await call('find_customers', { name: ', Pat' })).text).not.toMatch(/These have|Found nobody/);
    expect(calls.filter((c) => c.path === '/customer/search')).toHaveLength(2);
  });

  it('find_customers tries several words as one long last name when nobody has them as first and last name', async () => {
    const none = { json: { success: true, count: '0', customerIDs: [], customers: [] } };
    const { call, calls } = await connect((path, body) => (path === '/customer/search' && body['fname'] ? none : undefined));
    const r = await call('find_customers', { name: 'De La Cruz' });
    const searches = calls.filter((c) => c.path === '/customer/search');
    expect(searches).toHaveLength(2);
    expect(searches[1]?.body['lname']).toEqual({ operator: 'STARTSWITH', value: 'De La Cruz' });
    expect(searches[1]?.body['fname']).toBeUndefined();
    expect(r.text).toContain('so these have a last name starting with "De La Cruz".');
  });

  it('find_customers asks once when the first search finds somebody, or when a comma settles which name is which', async () => {
    for (const name of ['Exam', 'Pat Exam']) {
      const hit = await connect();
      await hit.call('find_customers', { name });
      expect(hit.calls.filter((c) => c.path === '/customer/search'), name).toHaveLength(1);
    }
    const miss = await connect((path) => (path === '/customer/search' ? { json: { success: true, count: '0', customerIDs: [], customers: [] } } : undefined));
    const r = await miss.call('find_customers', { name: 'Nobody, Pat' });
    expect(miss.calls.filter((c) => c.path === '/customer/search')).toHaveLength(1);
    expect(r.text).toContain('0 matching customers');
  });

  it('find_customers says when a word is nobody\'s last or first name', async () => {
    const { call } = await connect((path) => (path === '/customer/search' ? { json: { success: true, count: '0', customerIDs: [], customers: [] } } : undefined));
    expect((await call('find_customers', { name: 'Zzz' })).text).toContain('Found nobody with a last name starting with "Zzz", or with a first name starting with "Zzz".');
    // Somebody may have the name and be left out by another filter: the answer must not say that nobody has it.
    for (const other of [{ status: 'inactive' }, { zip: '99999' }, { phone: '5555550199' }, { customerId: 7 }]) {
      expect((await call('find_customers', { name: 'Zzz', ...other })).text, JSON.stringify(other)).toContain('who also fits the other filters.');
    }
  });

  it('find_customers never turns an empty name into a search for everybody', async () => {
    const { call, calls } = await connect();
    expect((await call('find_customers', { name: ' , ' })).isError).toBe(true);
    for (const name of [',,', '   ', ' , , ']) expect((await call('find_customers', { name })).isError, name).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('find_customers with nothing to search by is refused without a request', async () => {
    const { call, calls } = await connect();
    const r = await call('find_customers', {});
    expect(r.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('get_customer shows balance, autopay and the preferred technician', async () => {
    const { call } = await connect((path) => (path === '/customer/get' ? { json: { success: true, customers: [{ ...CUSTOMERS[0], preferredTechID: '501' }] } } : undefined));
    const r = await call('get_customer', { customerId: 1001 });
    expect(r.text).toContain('"autopay": "card"');
    expect(r.text).toContain('"balanceAgeDays": 12');
    expect(r.text).toContain('"preferredTechnician": "Tara Tech"');
  });

  it('service_history asks for completed visits and lists the newest first, with names', async () => {
    const { call, calls } = await connect();
    const r = await call('service_history', { customerId: 1001 });
    const search = calls.find((c) => c.path === '/appointment/search');
    expect(search?.body['status']).toBe(1);
    expect(search?.body['customerIDs']).toEqual([1001]);
    expect(r.text.indexOf('2026-04-06')).toBeLessThan(r.text.indexOf('2026-01-05'));
    expect(r.text).toContain('Quarterly Pest');
    expect(r.text).toContain('Tara Tech');
    expect(r.text).toContain('No activity seen.');
  });

  it('list_appointments sends a date range and refuses more than 31 days without a request', async () => {
    const { call, calls } = await connect();
    const r = await call('list_appointments', { dateFrom: '2026-01-01', dateTo: '2026-01-31' });
    expect(r.isError).toBe(false);
    expect(calls.find((c) => c.path === '/appointment/search')?.body['date']).toEqual({ operator: 'BETWEEN', value: ['2026-01-01', '2026-01-31'] });
    const before = calls.length;
    const tooLong = await call('list_appointments', { dateFrom: '2026-01-01', dateTo: '2026-03-01' });
    expect(tooLong.isError).toBe(true);
    expect(calls.length).toBe(before);
  });

  it('names the technician of a visit not yet done from its route, never from who booked it', async () => {
    const pending = [{ appointmentID: '9201', customerID: '1001', date: '2026-04-07', start: '08:00:00', end: '09:00:00', status: '0', statusText: 'Pending', type: '21', servicedBy: '0', assignedTech: '0', employeeID: '502', routeID: '77' }];
    const { call, calls } = await connect((path) => {
      if (path === '/appointment/search') return { json: { success: true, appointments: pending } };
      if (path === '/route/get') return { json: { success: true, routes: [{ routeID: '77', assignedTech: '501' }] } };
      return undefined;
    });
    const r = await call('list_appointments', { dateFrom: '2026-04-07' });
    expect(calls.find((c) => c.path === '/route/get')?.body['routeIDs']).toEqual([77]);
    expect(r.text).toContain('"technician": "Tara Tech"');
    expect(r.text).not.toContain('Omar Office');
  });

  it('list_appointments for a technician goes through that technician\'s routes', async () => {
    const { call, calls } = await connect();
    await call('list_appointments', { dateFrom: '2026-04-06', technicianId: 501 });
    expect(calls.find((c) => c.path === '/route/search')?.body['assignedTech']).toBe(501);
    expect(calls.find((c) => c.path === '/appointment/search')?.body['routeIDs']).toEqual([77]);
  });

  it('list_invoices defaults to open balances and adds up what is owed', async () => {
    const { call, calls } = await connect();
    const r = await call('list_invoices', { customerId: 1001 });
    expect(calls.find((c) => c.path === '/ticket/search')?.body['balance']).toEqual({ operator: '>', value: 0 });
    expect(r.text).toContain('$129.50');
  });

  it('list_invoices filters a date range on the invoice date', async () => {
    const { call, calls } = await connect();
    await call('list_invoices', { dateFrom: '2026-04-01', dateTo: '2026-04-30', openOnly: false });
    const body = calls.find((c) => c.path === '/ticket/search')?.body;
    expect(body?.['invoiceDate']).toEqual({ operator: 'BETWEEN', value: ['2026-04-01', '2026-04-30'] });
    expect(body?.['balance']).toBeUndefined();
  });

  it('list_balances_owed lists the biggest balances first with the total', async () => {
    const owing = [
      { customerID: '1', fname: 'Small', lname: 'Owed', balance: '20.00', balanceAge: '5', status: '1' },
      { customerID: '2', fname: 'Big', lname: 'Owed', balance: '310.25', balanceAge: '64', status: '1' },
    ];
    const { call, calls } = await connect((path) => (path === '/customer/search' ? { json: { success: true, count: '2', customerIDs: ['1', '2'], customers: owing } } : undefined));
    const r = await call('list_balances_owed', {});
    expect(calls.find((c) => c.path === '/customer/search')?.body['balance']).toEqual({ operator: '>', value: 0 });
    expect(r.text.indexOf('Big Owed')).toBeLessThan(r.text.indexOf('Small Owed'));
    expect(r.text).toContain('Total owed by all 2: ' + '$' + '330.25.');
    expect(r.text).toContain('"balanceAgeDays": 64');
  });

  it('list_subscriptions shows dollars and frequency', async () => {
    const { call } = await connect();
    const r = await call('list_subscriptions', { customerId: 1001 });
    expect(r.text).toContain('"recurringChargeDollars": 135');
    expect(r.text).toContain('every 90 days');
  });

  it('routes_for_day counts each route\'s live appointments and lists them only when asked', async () => {
    const day = [
      { appointmentID: '9101', routeID: '77', date: '2026-04-06', start: '08:00:00', end: '09:00:00', status: '0', statusText: 'Pending', type: '21', customerID: '1001' },
      { appointmentID: '9102', routeID: '77', date: '2026-04-06', start: '09:00:00', end: '10:00:00', status: '-1', statusText: 'Cancelled', type: '21', customerID: '1002' },
    ];
    const { call } = await connect((path) => (path === '/appointment/search' ? { json: { success: true, appointments: day } } : undefined));
    const r = await call('routes_for_day', { date: '2026-04-06' });
    expect(r.text).toContain('1 routes on 2026-04-06, 1 appointments');
    expect(r.text).toContain('"name": "North"');
    expect(r.text).toContain('"technician": "Tara Tech"');
    expect(r.text).toContain('"appointments": 1');
    expect(r.text).toContain('"cancelledOrRescheduled": 1');
    expect(r.text).not.toContain('9101');
    const listed = await call('routes_for_day', { date: '2026-04-06', listAppointments: true });
    expect(listed.text).toContain('9101');
    expect(listed.text).not.toContain('9102');
  });

  it('list_technicians lists active technicians only by default', async () => {
    const { call } = await connect();
    const r = await call('list_technicians');
    expect(r.text).toContain('Tara Tech');
    expect(r.text).not.toContain('Omar Office');
    expect(r.text).not.toContain('Old Hand');
  });

  it('an API refusal comes back as a tool error in plain words', async () => {
    const { call } = await connect(() => ({ status: 401, json: { success: false, errorMessage: 'Invalid authentication' } }));
    const r = await call('find_customers', { zip: '75001' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('refused the API key or token');
  });
});
