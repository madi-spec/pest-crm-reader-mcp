import { isReadPath, type ClientDeps, type ReadEntity, type Row } from './client.js';
import type { ReaderConfig } from './config.js';

const offices = [
  { officeID: 1, officeName: 'Moonmoth Pest – North', city: 'Cloudwhistle', state: 'TX' },
  { officeID: 2, officeName: 'Moonmoth Pest – South', city: 'Sparkleburrow', state: 'TX' },
];

export function demoConfig(): ReaderConfig {
  return {
    subdomain: 'demo',
    apiBase: 'memory://demo/api',
    authKey: 'fake-demo-key',
    authToken: 'fake-demo-token',
    minIntervalMs: 0,
    maxRequests: 300,
    officeIds: offices.map((office) => office.officeID),
  };
}

const technicians = [
  { employeeID: 51, fname: 'Martha', lname: 'Fernwhisk', officeID: 1 },
  { employeeID: 52, fname: 'Sol', lname: 'Mintwing', officeID: 1 },
  { employeeID: 53, fname: 'Pip', lname: 'Cloudbell', officeID: 2 },
  { employeeID: 54, fname: 'Kit', lname: 'Dewquill', officeID: 2 },
].map((tech) => ({ ...tech, active: 1, type: 1 }));

// First name, last name, unpaid dollars, days since service.
const accounts = [
  ['Lumi', 'Garcia', 95, 18], ['Tavi', 'Smith', 0, 28],
  ['Zuzu', 'Petalwink', 210, 74], ['Piko', 'Reedglow', 0, 20],
  ['Nori', 'Garcia', 45, 9], ['Fenn', 'Pebblebee', 0, 23],
  ['Ollo', 'Bramblefin', 135, 31], ['Vivi', 'Twigtide', 0, 26],
  ['Rumi', 'Glassbud', 0, 29], ['Kiri', 'Garcia', 0, 21],
  ['Bex', 'Mosswhirl', 60, 6], ['Tilo', 'Starwisp', 0, 24],
] as const;

function records(today: Date): Record<ReadEntity, Row[]> {
  // Use the computer's local calendar, even across daylight saving changes.
  const date = (offset: number) =>
    new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + offset)).toISOString().slice(0, 10);
  const friday = (5 - today.getDay() + 7) % 7 || 7;
  const days = [...new Set([0, 1, friday])];
  const rows: Record<ReadEntity, Row[]> = {
    office: offices, employee: technicians, customer: [], appointment: [], route: [], subscription: [], ticket: [],
    serviceType: [
      { serviceTypeID: 1, officeID: -1, description: 'Monthly pest control' },
      { serviceTypeID: 2, officeID: -1, description: 'Quarterly perimeter service' },
    ],
  };

  for (const [index, tech] of technicians.entries()) {
    const { employeeID, officeID } = tech;
    const office = offices[officeID - 1]!;
    const routes = days.map((offset) => ({
      routeID: 100 * (offset + 1) + employeeID, date: date(offset), officeID,
      assignedTech: employeeID, title: office.city + (index % 2 ? ' West' : ' East'),
    }));
    rows.route.push(...routes);

    for (let i = index; i < accounts.length; i += technicians.length) {
      const [fname, lname, balance, age] = accounts[i]!;
      const slot = Math.floor(i / technicians.length);
      const route = routes[slot % routes.length]!;
      const customerID = 10482 + i;
      const subscriptionID = 600 + i;
      const ticketID = 800 + i;
      const appointmentID = 900 + i;
      const lastCompleted = date(-age);
      const quarterly = i % 2 === 0;
      const serviceID = quarterly ? 2 : 1;
      const charge = quarterly ? 210 : 95;
      const address = (101 + i) + ' Fizzlepuff Lane';
      const zip = officeID === 1 ? '00001' : '00002';
      const customer = { officeID, customerID };
      rows.customer.push({
        ...customer, fname, lname, status: 1, active: 1, balance, balanceAge: balance ? age : 0,
        phone1: '202-555-' + String(100 + i).padStart(4, '0'), email: fname.toLowerCase() + '@example.com',
        address, city: office.city, state: office.state, zip,
        billingAddress: address, billingCity: office.city, billingState: office.state, billingZip: zip,
        preferredTechID: employeeID, aPay: balance ? '0' : 'CC', dateAdded: date(-365 - i),
        commercialAccount: i === 2 ? 1 : 0, companyName: i === 2 ? 'Petalwink Cloud Bakery' : '',
      });
      rows.subscription.push({
        ...customer, subscriptionID, active: 1, statusText: 'Active', lastCompleted, nextService: route.date,
        serviceType: rows.serviceType[serviceID - 1]!.description, frequency: quarterly ? 90 : 30,
        billingFrequencyText: 'Per visit', recurringCharge: charge, annualRecurringValue: charge * (quarterly ? 4 : 12),
      });
      rows.ticket.push({
        ...customer, ticketID, appointmentID, subscriptionID, serviceID, invoiceDate: lastCompleted,
        total: charge, balance,
      });
      const visit = { ...customer, type: serviceID, subscriptionID, duration: 45 };
      rows.appointment.push({
        ...visit, appointmentID, ticketID, date: lastCompleted, dateCompleted: lastCompleted,
        status: 1, statusText: 'Completed', servicedBy: employeeID, checkIn: '09:00', checkOut: '09:45',
        notes: quarterly ? 'Cleared webs from the eaves and checked the perimeter.' : 'Checked kitchen monitors. No ants found.',
      }, {
        ...visit, appointmentID: 1000 + i, date: route.date, routeID: route.routeID,
        start: slot === 2 ? '13:00' : '09:00', end: slot === 2 ? '14:00' : '10:00',
        status: 0, statusText: 'Pending',
      });
    }
  }
  return rows;
}

// Only the filters emitted by the reader's tools.
function matches(row: Row, key: string, filter: unknown): boolean {
  if (key === 'includeData') return true;
  if (key === 'phone') return String(row.phone1).replace(/\D/g, '') === filter;
  if (Array.isArray(filter)) return filter.includes(row[key.replace(/IDs$/, 'ID')]);
  const field = String(row[key]).toLowerCase();
  if (!filter || typeof filter !== 'object') return field === String(filter).toLowerCase();
  const { operator, value } = filter as Row;
  switch (operator) {
    case 'BETWEEN': return Array.isArray(value) && field >= String(value[0]) && field <= String(value[1]);
    case '>': return Number(field) > Number(value);
    case 'STARTSWITH': return field.startsWith(String(value).toLowerCase());
    case 'CONTAINS': return field.includes(String(value).toLowerCase());
    default: return false;
  }
}

export const demoFetch: ClientDeps['fetch'] = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), 'memory://demo').pathname.replace(/^\/api\//, '/');
  if (!isReadPath(path)) return Response.json({ success: false, errorMessage: 'Unknown demo path.' });
  const entity = path.split('/')[1] as ReadEntity;
  const filters = Object.entries(JSON.parse(String(init?.body ?? '{}')) as Row);
  const rows = records(new Date())[entity].filter((row) => filters.every(([key, value]) => matches(row, key, value)));
  return Response.json({
    success: true, count: rows.length, [entity + 's']: rows,
    [entity + 'IDs']: rows.map((row) => row[entity + 'ID']),
  });
};
