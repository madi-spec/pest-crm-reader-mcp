import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Filters, ReadOnlyClient, ReaderError, Row, SearchResult } from './client.js';
import { address, autopay, compact, day, daySpan, dollars, int, isRealDate, joinName, onOff, text } from './format.js';

/**
 * The tools an owner's AI assistant can call. Every one only reads.
 * Each tool builds its own request filters in code; none takes a free entity, path or parameter list.
 */

const MAX_RANGE_DAYS = 31;

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Not a real calendar date')
  .describe('A date as YYYY-MM-DD, in the office\'s own calendar');
const idSchema = z.number().int().positive();
const limitSchema = (fallback: number, max: number) =>
  z.number().int().min(1).max(max).default(fallback).describe(`Most rows to return (default ${fallback}, at most ${max})`);

export interface ToolSpec {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: z.ZodRawShape;
  readonly run: (args: Record<string, unknown>) => Promise<CallToolResult>;
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export const TOOL_ANNOTATIONS = READ_ONLY_ANNOTATIONS;

function answer(summary: string, data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: `${summary}\n${JSON.stringify(data, null, 1)}` }] };
}

function failure(e: ReaderError): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: e.message }] };
}

function refuse(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function shown(count: number, total: number, noun: string): string {
  return count < total ? `Showing ${count} of ${total} ${noun}. Ask for a higher limit or a narrower search to see more.` : `${total} ${noun}.`;
}

/** Said when FieldRoutes sent only part of a big result, so counts or order cover only those records. */
function partial(r: SearchResult, what: string): string {
  return r.complete ? '' : ` Note: ${r.matched} records matched but only the first ${r.rows.length} were read, so ${what} cover those ${r.rows.length}.`;
}

function between(from: string, to: string): Filters[string] {
  return { operator: 'BETWEEN', value: [from, to] };
}

const APPOINTMENT_STATUS = { pending: 0, completed: 1, no_show: 2, cancelled: -1, rescheduled: -2 } as const;
const SUBSCRIPTION_STATUS_WORDS = ['active', 'inactive', 'any'] as const;

/** Names for ids, read once per run and kept (service types and employees change rarely). */
class Lookups {
  private serviceTypes: Map<number, string> | null = null;
  private employees: Map<number, Row> | null = null;

  constructor(private readonly client: ReadOnlyClient) {}

  async serviceTypeNames(): Promise<Map<number, string>> {
    if (this.serviceTypes) return this.serviceTypes;
    const res = await this.client.search('serviceType', {});
    const map = new Map<number, string>();
    if (res.ok) {
      for (const r of res.value.rows) {
        const id = int(r, 'typeID') ?? int(r, 'serviceTypeID');
        const name = text(r, 'description');
        if (id !== null && name !== null) map.set(id, name);
      }
      this.serviceTypes = map;
    }
    return map;
  }

  async employeeRows(): Promise<Map<number, Row>> {
    if (this.employees) return this.employees;
    const res = await this.client.search('employee', {});
    const map = new Map<number, Row>();
    if (res.ok) {
      for (const r of res.value.rows) {
        const id = int(r, 'employeeID');
        if (id !== null) map.set(id, r);
      }
      this.employees = map;
    }
    return map;
  }

  async employeeName(id: number | null): Promise<string | null> {
    if (id === null || id <= 0) return null;
    const row = (await this.employeeRows()).get(id);
    return row ? joinName(row) : null;
  }
}

function customerSummary(r: Row) {
  return compact({
    customerId: int(r, 'customerID'),
    name: joinName(r),
    company: text(r, 'companyName'),
    status: text(r, 'statusText') ?? (text(r, 'status') === '1' ? 'Active' : text(r, 'status') === '0' ? 'Inactive' : null),
    phone: text(r, 'phone1'),
    email: text(r, 'email'),
    serviceAddress: address(r, ''),
    balanceDollars: dollars(r, 'balance'),
    officeId: int(r, 'officeID'),
  });
}

/** An id field, or null when it is missing or 0 (the API's "nobody"). */
function realId(r: Row, key: string): number | null {
  const n = int(r, key);
  return n !== null && n > 0 ? n : null;
}

/** One way to read a typed name: what to search for, and the same in words. */
interface NameReading {
  readonly filters: Filters;
  readonly says: string;
  /** Set when this reading takes the one word typed as a first name. */
  readonly onlyFirst?: string;
}

/**
 * How a typed name may be meant, the likely way first. A comma settles it: "Last, First" is how FieldRoutes lists print a
 * name. Without one, a single word may be a last or a first name, and more words may be one long last name ("De La Cruz").
 * Empty when nothing is left to search for.
 */
function readName(typed: string): NameReading[] {
  const starts = (first: string, last: string): NameReading => ({
    filters: {
      ...(last && { lname: { operator: 'STARTSWITH' as const, value: last } }),
      ...(first && { fname: { operator: 'STARTSWITH' as const, value: first } }),
    },
    says: [first && `a first name starting with "${first}"`, last && `a last name starting with "${last}"`].filter(Boolean).join(' and '),
  });
  const [before = '', after = ''] = typed.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
  if (typed.includes(',')) return before || after ? [starts(after, before)] : [];
  if (before === '') return [];
  const [first = '', ...rest] = before.split(' ');
  return rest.length === 0
    ? [starts('', first), { ...starts(first, ''), onlyFirst: first }]
    : [starts(first, rest.join(' ')), starts('', before)];
}

export function buildTools(client: ReadOnlyClient): ToolSpec[] {
  const lookups = new Lookups(client);

  /**
   * The technician on each route. A visit not yet done has no technician of its own (servicedBy and
   * assignedTech are 0); the technician is the one assigned to its route. One request for all the routes.
   */
  const routeTechs = async (rows: readonly Row[]): Promise<Map<number, number>> => {
    const map = new Map<number, number>();
    const need = [...new Set(rows.filter((r) => realId(r, 'servicedBy') === null && realId(r, 'assignedTech') === null).map((r) => realId(r, 'routeID')).filter((n): n is number => n !== null))];
    if (need.length === 0) return map;
    const res = await client.get('route', need.slice(0, 1000));
    if (res.ok) for (const route of res.value) {
      const id = realId(route, 'routeID');
      const tech = realId(route, 'assignedTech');
      if (id !== null && tech !== null) map.set(id, tech);
    }
    return map;
  };

  const appointmentRow = async (r: Row, withNotes: boolean, techByRoute: ReadonlyMap<number, number> = new Map()) => {
    const types = await lookups.serviceTypeNames();
    const typeId = int(r, 'type') ?? int(r, 'serviceID');
    const routeId = realId(r, 'routeID');
    const techId = realId(r, 'servicedBy') ?? realId(r, 'assignedTech') ?? (routeId !== null ? (techByRoute.get(routeId) ?? null) : null);
    const start = text(r, 'start');
    const end = text(r, 'end');
    return compact({
      appointmentId: int(r, 'appointmentID'),
      date: day(r, 'date'),
      timeWindow: start && end ? `${start}-${end}` : start,
      status: text(r, 'statusText'),
      customerId: int(r, 'customerID'),
      serviceType: typeId !== null ? (types.get(typeId) ?? `type ${typeId}`) : null,
      technician: await lookups.employeeName(techId),
      routeId: int(r, 'routeID'),
      durationMinutes: int(r, 'duration'),
      dateCompleted: day(r, 'dateCompleted'),
      invoiceId: int(r, 'ticketID'),
      subscriptionId: (int(r, 'subscriptionID') ?? 0) > 0 ? int(r, 'subscriptionID') : null,
      notesForCustomer: withNotes ? text(r, 'notes') : null,
      checkIn: withNotes ? text(r, 'checkIn') ?? text(r, 'timeIn') : null,
      checkOut: withNotes ? text(r, 'checkOut') ?? text(r, 'timeOut') : null,
    });
  };

  const byDateAsc = (a: Row, b: Row) =>
    `${text(a, 'date') ?? ''} ${text(a, 'start') ?? ''}`.localeCompare(`${text(b, 'date') ?? ''} ${text(b, 'start') ?? ''}`);

  const tools: ToolSpec[] = [
    {
      name: 'find_customers',
      title: 'Find customers',
      description:
        'Find customers by name, phone, email, street address, zip, company name or customer id. Returns each match with status, contact details, service address and balance owed (in dollars). Use get_customer for one customer\'s full record.',
      inputSchema: {
        name: z.string().min(2).max(80).optional().describe('Last name, "first last" or "last, first". Finds names that start with these words. One word is read as a last name, and as a first name when no last name starts with it. For a first name only, start with a comma: ", John".'),
        phone: z.string().max(30).optional().describe('Any 10-digit US phone number, in any format'),
        email: z.string().max(120).optional().describe('Exact email address'),
        address: z.string().min(3).max(120).optional().describe('Part of the service street address, e.g. "112 Oak"'),
        zip: z.string().regex(/^\d{5}$/).optional().describe('5-digit service zip code'),
        company: z.string().min(2).max(120).optional().describe('Part of a commercial account\'s company name'),
        customerId: idSchema.optional().describe('The customer id'),
        status: z.enum(['active', 'inactive', 'any']).default('any').describe('Only active or only inactive customers (default any)'),
        limit: limitSchema(10, 50),
      },
      run: async (a) => {
        const args = a as { name?: string; phone?: string; email?: string; address?: string; zip?: string; company?: string; customerId?: number; status: string; limit: number };
        const f: Record<string, Filters[string]> = {};
        const readings = args.name ? readName(args.name) : [];
        if (args.name && readings.length === 0) return refuse('Give a name with letters in it.'); // an empty start would match everybody
        if (args.phone) {
          const digits = args.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
          if (digits.length !== 10) return refuse('A phone number needs 10 digits.');
          f['phone'] = digits;
        }
        if (args.email) f['email'] = args.email.trim();
        if (args.address) f['address'] = { operator: 'CONTAINS', value: args.address.trim() };
        if (args.zip) f['zip'] = args.zip;
        if (args.company) f['companyName'] = { operator: 'CONTAINS', value: args.company.trim() };
        if (args.customerId) f['customerIDs'] = [args.customerId];
        if (Object.keys(f).length === 0 && readings.length === 0) return refuse('Give at least one of: name, phone, email, address, zip, company or customerId.');
        if (args.status === 'active') f['active'] = 1;
        if (args.status === 'inactive') f['active'] = 0;

        const [likely, other] = readings;
        let res = await client.search('customer', { ...f, ...likely?.filters });
        if (!res.ok) return failure(res.error);
        // Which reading of the name the list comes from. The other reading costs one more request, only when the first finds nobody.
        let how = '';
        if (likely && other) {
          const alsoFits = Object.keys(f).length > 0 ? ' who also fits the other filters' : '';
          if (res.value.matched > 0) {
            if (other.onlyFirst) how = ` These have ${likely.says}. For a first name only, search for ", ${other.onlyFirst}".`;
          } else {
            res = await client.search('customer', { ...f, ...other.filters });
            if (!res.ok) return failure(res.error);
            how = res.value.matched > 0
              ? ` Found nobody with ${likely.says}${alsoFits}, so these have ${other.says}.`
              : ` Found nobody with ${likely.says}, or with ${other.says}${alsoFits}.`;
          }
        }
        const rows = [...res.value.rows].sort((x, y) => (text(y, 'status') ?? '').localeCompare(text(x, 'status') ?? '') || (joinName(x) ?? '').localeCompare(joinName(y) ?? ''));
        const out = rows.slice(0, args.limit).map(customerSummary);
        return answer(`${shown(out.length, res.value.matched, 'matching customers')}${how}${partial(res.value, 'the order and the list')}`, out);
      },
    },
    {
      name: 'get_customer',
      title: 'Get one customer',
      description:
        'One customer\'s full record: contact details, service and billing address, status, balance owed and how many days it is past due (in dollars), autopay, source, and dates added or cancelled.',
      inputSchema: { customerId: idSchema.describe('The customer id (find_customers gives it)') },
      run: async (a) => {
        const { customerId } = a as { customerId: number };
        const res = await client.get('customer', [customerId]);
        if (!res.ok) return failure(res.error);
        const r = res.value[0];
        if (!r) return answer(`No customer ${customerId} was found.`, null);
        const out = compact({
          ...customerSummary(r),
          commercialAccount: text(r, 'commercialAccount') === '1',
          phone2: text(r, 'phone2'),
          billingName: [text(r, 'billingFName'), text(r, 'billingLName')].filter(Boolean).join(' ') || null,
          billingAddress: address(r, 'billing'),
          balanceAgeDays: int(r, 'balanceAge'),
          autopay: autopay(r),
          source: text(r, 'source'),
          preferredTechnician: await lookups.employeeName(int(r, 'preferredTechID')),
          dateAdded: text(r, 'dateAdded'),
          dateCancelled: text(r, 'dateCancelled'),
          dateUpdated: text(r, 'dateUpdated'),
          squareFeet: (int(r, 'squareFeet') ?? 0) > 0 ? int(r, 'squareFeet') : null,
          reminders: compact({ text: onOff(r, 'smsReminders'), phone: onOff(r, 'phoneReminders'), email: onOff(r, 'emailReminders') }),
        });
        return answer(`Customer ${customerId}.`, out);
      },
    },
    {
      name: 'list_balances_owed',
      title: 'Customers who owe money',
      description:
        'Customers with a balance owed, biggest first: name, phone, balance (in dollars), how many days it has been owed, and status. Also gives the total owed across them.',
      inputSchema: {
        minimumDollars: z.number().min(0).max(1_000_000).default(0).describe('Only balances above this many dollars (default 0)'),
        status: z.enum(['active', 'inactive', 'any']).default('any').describe('Only active or only inactive customers (default any)'),
        limit: limitSchema(25, 100),
      },
      run: async (a) => {
        const args = a as { minimumDollars: number; status: string; limit: number };
        const f: Record<string, Filters[string]> = { balance: { operator: '>', value: args.minimumDollars } };
        if (args.status === 'active') f['active'] = 1;
        if (args.status === 'inactive') f['active'] = 0;
        const res = await client.searchAll('customer', f);
        if (!res.ok) return failure(res.error);
        const rows = [...res.value.rows]
          .filter((r) => (dollars(r, 'balance') ?? 0) > args.minimumDollars)
          .sort((x, y) => (dollars(y, 'balance') ?? 0) - (dollars(x, 'balance') ?? 0));
        const owed = rows.reduce((sum, r) => sum + (dollars(r, 'balance') ?? 0), 0);
        const out = rows.slice(0, args.limit).map((r) => ({ ...customerSummary(r), ...compact({ balanceAgeDays: int(r, 'balanceAge') }) }));
        const total = res.value.complete ? ` Total owed by all ${rows.length}: ` + '$' + owed.toFixed(2) + '.' : '';
        return answer(`${shown(out.length, rows.length, 'customers who owe money, biggest balance first')}${total}${partial(res.value, 'the order and the total')}`, out);
      },
    },
    {
      name: 'list_appointments',
      title: 'List appointments',
      description:
        'Appointments scheduled in a date range (at most 31 days), optionally for one customer, one technician\'s routes, or one status. Each has date, time window, status, customer id, service type and technician.',
      inputSchema: {
        dateFrom: dateSchema.describe('First day, YYYY-MM-DD'),
        dateTo: dateSchema.optional().describe('Last day, YYYY-MM-DD (default: same as dateFrom)'),
        customerId: idSchema.optional().describe('Only this customer\'s appointments'),
        technicianId: idSchema.optional().describe('Only appointments on routes assigned to this technician (list_technicians gives ids)'),
        status: z.enum(['pending', 'completed', 'no_show', 'cancelled', 'rescheduled']).optional().describe('Only this status'),
        limit: limitSchema(25, 100),
      },
      run: async (a) => {
        const args = a as { dateFrom: string; dateTo?: string; customerId?: number; technicianId?: number; status?: keyof typeof APPOINTMENT_STATUS; limit: number };
        const to = args.dateTo ?? args.dateFrom;
        const span = daySpan(args.dateFrom, to);
        if (span < 1) return refuse('dateTo must be on or after dateFrom.');
        if (span > MAX_RANGE_DAYS) return refuse(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
        const f: Record<string, Filters[string]> = { date: between(args.dateFrom, to) };
        if (args.customerId) f['customerIDs'] = [args.customerId];
        if (args.status) f['status'] = APPOINTMENT_STATUS[args.status];
        if (args.technicianId) {
          const routes = await client.search('route', { assignedTech: args.technicianId, date: between(args.dateFrom, to) });
          if (!routes.ok) return failure(routes.error);
          const routeIds = routes.value.rows.map((r) => int(r, 'routeID')).filter((n): n is number => n !== null);
          if (routeIds.length === 0) return answer(`No routes are assigned to technician ${args.technicianId} from ${args.dateFrom} to ${to}.`, []);
          f['routeIDs'] = routeIds;
        }
        const res = await client.searchAll('appointment', f);
        if (!res.ok) return failure(res.error);
        const rows = [...res.value.rows].sort(byDateAsc).slice(0, args.limit);
        const techs = await routeTechs(rows);
        const out = [];
        for (const r of rows) out.push(await appointmentRow(r, false, techs));
        return answer(`${shown(out.length, res.value.matched, `appointments from ${args.dateFrom} to ${to}`)}${partial(res.value, 'the order')}`, out);
      },
    },
    {
      name: 'service_history',
      title: 'Service history',
      description:
        'A customer\'s completed services, newest first: date, service type, the technician who did it, the notes left for the customer, and check-in and check-out times.',
      inputSchema: {
        customerId: idSchema.describe('The customer id'),
        limit: limitSchema(10, 50),
      },
      run: async (a) => {
        const { customerId, limit } = a as { customerId: number; limit: number };
        const res = await client.search('appointment', { customerIDs: [customerId], status: APPOINTMENT_STATUS.completed });
        if (!res.ok) return failure(res.error);
        const rows = [...res.value.rows].sort((x, y) => byDateAsc(y, x)).slice(0, limit);
        const techs = await routeTechs(rows);
        const out = [];
        for (const r of rows) out.push(await appointmentRow(r, true, techs));
        return answer(shown(out.length, res.value.matched, `completed services for customer ${customerId}`), out);
      },
    },
    {
      name: 'list_subscriptions',
      title: 'List service plans',
      description:
        'Service plans (subscriptions): service type, status, how often it is serviced and billed, charges and annual value (in dollars), last and next service dates. Give a customer id for one customer\'s plans, or leave it out to list plans across the company.',
      inputSchema: {
        customerId: idSchema.optional().describe('Only this customer\'s plans'),
        status: z.enum(SUBSCRIPTION_STATUS_WORDS).default('any').describe('active, inactive or any (default any)'),
        limit: limitSchema(25, 100),
      },
      run: async (a) => {
        const args = a as { customerId?: number; status: (typeof SUBSCRIPTION_STATUS_WORDS)[number]; limit: number };
        const f: Record<string, Filters[string]> = {};
        if (args.customerId) f['customerIDs'] = [args.customerId];
        if (args.status === 'active') f['active'] = 1;
        if (args.status === 'inactive') f['active'] = 0;
        const res = await client.search('subscription', f);
        if (!res.ok) return failure(res.error);
        const out = res.value.rows.slice(0, args.limit).map((r) =>
          compact({
            subscriptionId: int(r, 'subscriptionID'),
            customerId: int(r, 'customerID'),
            serviceType: text(r, 'serviceType'),
            active: text(r, 'active') === null ? null : text(r, 'active') === '1',
            status: text(r, 'statusText'),
            frequency: text(r, 'frequencyText') ?? (int(r, 'frequency') !== null ? `every ${int(r, 'frequency')} days` : null),
            billingFrequency: text(r, 'billingFrequencyText'),
            initialChargeDollars: dollars(r, 'initialCharge'),
            recurringChargeDollars: dollars(r, 'recurringCharge'),
            annualRecurringValueDollars: dollars(r, 'annualRecurringValue'),
            contractValueDollars: dollars(r, 'contractValue'),
            lastCompleted: day(r, 'lastCompleted'),
            nextService: day(r, 'nextService'),
            soldBy: text(r, 'soldByName'),
            dateAdded: text(r, 'dateAdded'),
            dateCancelled: text(r, 'dateCancelled'),
          }),
        );
        return answer(shown(out.length, res.value.matched, args.customerId ? `plans for customer ${args.customerId}` : 'plans'), out);
      },
    },
    {
      name: 'list_invoices',
      title: 'List invoices',
      description:
        'Invoices with their totals and what is still owed (in dollars). By default only invoices with a balance left. Give a customer id, an invoice date range (at most 31 days), or both.',
      inputSchema: {
        customerId: idSchema.optional().describe('Only this customer\'s invoices'),
        dateFrom: dateSchema.optional().describe('Invoice date from, YYYY-MM-DD'),
        dateTo: dateSchema.optional().describe('Invoice date to, YYYY-MM-DD (default: same as dateFrom)'),
        openOnly: z.boolean().default(true).describe('Only invoices with a balance left (default true)'),
        limit: limitSchema(25, 100),
      },
      run: async (a) => {
        const args = a as { customerId?: number; dateFrom?: string; dateTo?: string; openOnly: boolean; limit: number };
        if (!args.customerId && !args.dateFrom) return refuse('Give a customerId, a dateFrom, or both.');
        const f: Record<string, Filters[string]> = {};
        if (args.customerId) f['customerIDs'] = [args.customerId];
        if (args.dateFrom) {
          const to = args.dateTo ?? args.dateFrom;
          const span = daySpan(args.dateFrom, to);
          if (span < 1) return refuse('dateTo must be on or after dateFrom.');
          if (span > MAX_RANGE_DAYS) return refuse(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
          f['invoiceDate'] = between(args.dateFrom, to);
        }
        if (args.openOnly) f['balance'] = { operator: '>', value: 0 };
        const res = await client.searchAll('ticket', f);
        if (!res.ok) return failure(res.error);
        const types = await lookups.serviceTypeNames();
        const invoiceDay = (r: Row) => day(r, 'invoiceDate') ?? day(r, 'date') ?? '';
        const all = [...res.value.rows].sort((x, y) => invoiceDay(y).localeCompare(invoiceDay(x)));
        const owed = all.reduce((sum, r) => sum + (dollars(r, 'balance') ?? 0), 0);
        const out = all.slice(0, args.limit).map((r) => {
          const typeId = int(r, 'serviceID');
          return compact({
            invoiceId: int(r, 'ticketID'),
            customerId: int(r, 'customerID'),
            invoiceDate: invoiceDay(r) || null,
            totalDollars: dollars(r, 'total'),
            balanceDollars: dollars(r, 'balance'),
            subtotalDollars: dollars(r, 'subTotal'),
            taxDollars: dollars(r, 'taxAmount'),
            serviceType: typeId !== null && typeId > 0 ? (types.get(typeId) ?? `type ${typeId}`) : null,
            appointmentId: (int(r, 'appointmentID') ?? 0) > 0 ? int(r, 'appointmentID') : null,
            subscriptionId: (int(r, 'subscriptionID') ?? 0) > 0 ? int(r, 'subscriptionID') : null,
          });
        });
        const total = res.value.complete ? ` Balance left on these ${all.length}: $${owed.toFixed(2)}.` : '';
        return answer(`${shown(out.length, res.value.matched, args.openOnly ? 'invoices with a balance left' : 'invoices')}${total}${partial(res.value, 'the order')}`, out);
      },
    },
    {
      name: 'routes_for_day',
      title: 'Routes for a day',
      description:
        'The routes for one day: each route\'s name, technician, and how many appointments it has (pending, completed, no-show; cancelled and rescheduled counted apart). Set listAppointments to also list them. Optionally only one technician\'s routes.',
      inputSchema: {
        date: dateSchema,
        technicianId: idSchema.optional().describe('Only this technician\'s routes'),
        listAppointments: z.boolean().default(false).describe('Also list each route\'s appointments, up to 40 a route (default false)'),
      },
      run: async (a) => {
        const args = a as { date: string; technicianId?: number; listAppointments: boolean };
        const f: Record<string, Filters[string]> = { date: between(args.date, args.date) };
        if (args.technicianId) f['assignedTech'] = args.technicianId;
        const routes = await client.search('route', f);
        if (!routes.ok) return failure(routes.error);
        const routeIds = routes.value.rows.map((r) => int(r, 'routeID')).filter((n): n is number => n !== null);
        const stopsByRoute = new Map<number, Row[]>();
        let note = '';
        if (routeIds.length > 0) {
          const appts = await client.searchAll('appointment', { routeIDs: routeIds, date: between(args.date, args.date) });
          if (!appts.ok) return failure(appts.error);
          note = partial(appts.value, 'the counts');
          for (const r of [...appts.value.rows].sort(byDateAsc)) {
            const id = int(r, 'routeID');
            if (id === null) continue;
            const list = stopsByRoute.get(id) ?? [];
            list.push(r);
            stopsByRoute.set(id, list);
          }
        }
        const isOff = (r: Row) => (int(r, 'status') ?? 0) < 0; // -1 cancelled, -2 rescheduled
        const techByRoute = new Map<number, number>();
        for (const r of routes.value.rows) {
          const id = realId(r, 'routeID');
          const tech = realId(r, 'assignedTech');
          if (id !== null && tech !== null) techByRoute.set(id, tech);
        }
        const out = [];
        let total = 0;
        for (const r of routes.value.rows) {
          const id = int(r, 'routeID');
          const all = id !== null ? (stopsByRoute.get(id) ?? []) : [];
          const live = all.filter((s) => !isOff(s));
          total += live.length;
          const listed = [];
          if (args.listAppointments) for (const s of live.slice(0, 40)) listed.push(await appointmentRow(s, false, techByRoute));
          out.push(
            compact({
              routeId: id,
              name: text(r, 'title'),
              group: text(r, 'groupTitle'),
              technician: await lookups.employeeName(int(r, 'assignedTech')),
              technicianId: (int(r, 'assignedTech') ?? 0) > 0 ? int(r, 'assignedTech') : null,
              officeId: int(r, 'officeID'),
              appointments: live.length,
              cancelledOrRescheduled: all.length - live.length || null,
              appointmentList: args.listAppointments ? listed : null,
            }),
          );
        }
        return answer(`${out.length} routes on ${args.date}, ${total} appointments on them (not counting cancelled or rescheduled).${note}`, out);
      },
    },
    {
      name: 'list_technicians',
      title: 'List technicians',
      description: 'Technicians with their ids, names and office, to use with list_appointments and routes_for_day.',
      inputSchema: { includeInactive: z.boolean().default(false).describe('Also list technicians no longer active') },
      run: async (a) => {
        const { includeInactive } = a as { includeInactive: boolean };
        const rows = [...(await lookups.employeeRows()).values()];
        if (rows.length === 0) {
          const probe = await client.search('employee', { type: 1 });
          if (!probe.ok) return failure(probe.error);
        }
        const techs = rows
          .filter((r) => text(r, 'type') === '1' && (includeInactive || text(r, 'active') !== '0'))
          .map((r) => compact({ technicianId: int(r, 'employeeID'), name: joinName(r), officeId: int(r, 'officeID'), active: text(r, 'active') !== '0' }))
          .sort((x, y) => (x.name ?? '').localeCompare(y.name ?? ''));
        return answer(`${techs.length} technicians.`, techs);
      },
    },
    {
      name: 'list_offices',
      title: 'List offices',
      description: 'The company\'s offices (branches) this API key can see, with their ids.',
      inputSchema: {},
      run: async () => {
        const res = await client.offices();
        if (!res.ok) return failure(res.error);
        const out = res.value.rows.map((r) => compact({ officeId: int(r, 'officeID'), name: text(r, 'officeName'), city: text(r, 'city'), state: text(r, 'state') }));
        return answer(`${out.length} offices.`, out);
      },
    },
  ];
  return tools;
}
