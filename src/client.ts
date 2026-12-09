import type { ReaderConfig } from './config.js';
import { err, ok, type Result } from './result.js';

/**
 * A READ-ONLY client for the FieldRoutes API.
 *
 * The API reads with POST /<entity>/search and POST /<entity>/get, and changes data with other
 * actions on the same entities (create, update, cancel, ...). Because reads are POSTs too, the HTTP
 * method cannot keep this client read-only, so the path does:
 *   - the only actions this file can name are "search" and "get" (the ReadAction type);
 *   - the only entities are the ones in READ_ENTITIES;
 *   - the one place that calls fetch() checks the path against that allowlist again at run time
 *     and refuses anything else before any network request is made.
 * There is no method that takes a free path, entity or action from a caller.
 */
export const READ_ENTITIES = [
  'customer',
  'appointment',
  'subscription',
  'ticket',
  'route',
  'employee',
  'office',
  'serviceType',
] as const;
export type ReadEntity = (typeof READ_ENTITIES)[number];

export const READ_ACTIONS = ['search', 'get'] as const;
export type ReadAction = (typeof READ_ACTIONS)[number];

const READ_PATH = new RegExp(`^/(${READ_ENTITIES.join('|')})/(${READ_ACTIONS.join('|')})$`);

/** Body keys this client never sends. includePortalLogin makes the API mint a customer portal login link. */
const REFUSED_BODY_KEYS = /^(includePortalLogin|authentication.*)$/i;

export type Operator = '>' | '<' | '>=' | '<=' | '=' | '!=' | 'IN' | 'BETWEEN' | 'LIKE' | 'STARTSWITH' | 'ENDSWITH' | 'CONTAINS';
export type Scalar = string | number;
export type FilterValue = Scalar | readonly Scalar[] | { readonly operator: Operator; readonly value: Scalar | readonly Scalar[] };
export type Filters = Readonly<Record<string, FilterValue>>;

export type ReaderErrorKind =
  | 'auth' // the key or token was refused: stops this process
  | 'quota' // the daily request allowance is spent: stops this process
  | 'rate' // per-minute limit still hit after backing off
  | 'budget' // this process reached PEST_READER_MAX_REQUESTS
  | 'stopped' // an earlier auth or quota error stopped this process
  | 'refused' // a request this client will not send (never reaches the network)
  | 'network'
  | 'http'
  | 'api'
  | 'bad_response';

export interface ReaderError {
  readonly kind: ReaderErrorKind;
  /** Plain words, safe to show: never holds the key, the token or a raw response body. */
  readonly message: string;
}

export type Row = Readonly<Record<string, unknown>>;

export interface SearchResult {
  /** Full records: search() gives at most the first 1000 matches (the API's own limit). */
  readonly rows: readonly Row[];
  /** How many records matched in all. */
  readonly matched: number;
  /** The ids of every match (the API lists up to 50,000). */
  readonly ids: readonly number[];
  /** True when rows holds every match. */
  readonly complete: boolean;
}

/** The API sends full records for the first 1000 matches only; searchAll reads the rest by id up to this many rows. */
export const SEARCH_ALL_CAP = 5000;
const GET_BATCH = 1000;

export interface ClientDeps {
  readonly fetch: typeof fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /** One line per request, to stderr by default. Never receives keys, tokens or record data. */
  readonly log: (line: string) => void;
  /** Waits before the 1st and 2nd retry of a per-minute rate limit. */
  readonly rateBackoffMs: readonly number[];
  readonly timeoutMs: number;
}

const defaultDeps: ClientDeps = {
  fetch: (input, init) => fetch(input, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  log: (line) => process.stderr.write(`pest-crm-reader: ${line}\n`),
  rateBackoffMs: [15_000, 45_000],
  timeoutMs: 30_000,
};

const EMPTY_5XX_RETRY_MS = 1000;
const GLOBAL_OFFICE_ID = -1;

const DAILY_CAP_RE = /per day|daily (limit|allowance|cap)/i;
const RATE_RE = /per minute|rate.?limit|too many requests/i;
const AUTH_RE = /authenticat|api key|invalid key|invalid token|unauthori[sz]ed|not authori[sz]ed/i;
/** A key that works but may not read this kind of record: not retried, and other tools keep working. */
const PERMISSION_RE = /permission|access denied|not allowed/i;

export function isReadPath(path: string): boolean {
  return READ_PATH.test(path);
}

export class ReadOnlyClient {
  private readonly deps: ClientDeps;
  private sent = 0;
  private stoppedBy: ReaderError | null = null;
  private lastStart = Number.NEGATIVE_INFINITY;
  private queue: Promise<unknown> = Promise.resolve();
  private officeIdsCache: readonly number[] | null;
  private officeRowsCache: SearchResult | null = null;

  constructor(
    private readonly cfg: ReaderConfig,
    deps: Partial<ClientDeps> = {},
  ) {
    this.deps = { ...defaultDeps, ...deps };
    this.officeIdsCache = cfg.officeIds.length > 0 ? cfg.officeIds : null;
  }

  get requestsSent(): number {
    return this.sent;
  }

  get stoppedReason(): ReaderError | null {
    return this.stoppedBy;
  }

  /** The offices searches run across: PEST_READER_OFFICE_IDS, else every office the key can see (one read, kept). */
  async officeIds(): Promise<Result<readonly number[], ReaderError>> {
    if (this.officeIdsCache) return ok(this.officeIdsCache);
    const res = await this.offices();
    if (!res.ok) return res;
    const ids = res.value.rows.map((r) => r['officeID']).flatMap((v) => idList([v]));
    if (ids.length === 0) return err({ kind: 'bad_response', message: 'The API returned no offices for this key.' });
    this.officeIdsCache = ids;
    return ok(ids);
  }

  /**
   * Search one entity across the configured offices and return the matching records (includeData=1).
   * Without officeIDs the API quietly answers for the key's home office only, so they are always sent.
   */
  async search(entity: Exclude<ReadEntity, 'office'>, filters: Filters): Promise<Result<SearchResult, ReaderError>> {
    const offices = await this.officeIds();
    if (!offices.ok) return offices;
    const officeIDs = entity === 'serviceType' ? [...offices.value, GLOBAL_OFFICE_ID] : [...offices.value];
    const res = await this.send(entity, 'search', { ...filters, officeIDs, includeData: 1 });
    if (!res.ok) return res;
    return ok(readSearch(entity, res.value));
  }

  /**
   * Like search(), but when more than 1000 records match it reads the rest by id, 1000 per request,
   * up to `cap` rows in all, so counts and sorting cover every match. The result's complete flag says whether they do.
   */
  async searchAll(
    entity: Exclude<ReadEntity, 'office' | 'serviceType'>,
    filters: Filters,
    cap: number = SEARCH_ALL_CAP,
  ): Promise<Result<SearchResult, ReaderError>> {
    const first = await this.search(entity, filters);
    if (!first.ok || first.value.complete) return first;
    const rows: Row[] = [...first.value.rows];
    const have = new Set(rows.map((r) => Number(r[`${entity}ID`])));
    const missing = first.value.ids.filter((id) => !have.has(id));
    for (let i = 0; i < missing.length && rows.length < cap; i += GET_BATCH) {
      const batch = missing.slice(i, Math.min(i + GET_BATCH, i + cap - rows.length));
      const more = await this.get(entity, batch);
      if (!more.ok) return more;
      rows.push(...more.value);
    }
    return ok({ rows, matched: first.value.matched, ids: first.value.ids, complete: rows.length >= first.value.matched });
  }

  /** The office list itself (names and ids), read once and kept. */
  async offices(): Promise<Result<SearchResult, ReaderError>> {
    if (this.officeRowsCache) return ok(this.officeRowsCache);
    const res = await this.send('office', 'search', { includeData: 1 });
    if (!res.ok) return res;
    this.officeRowsCache = readSearch('office', res.value);
    return ok(this.officeRowsCache);
  }

  /** Records by id (at most 1000 ids, the API's own limit). */
  async get(entity: Exclude<ReadEntity, 'office' | 'serviceType'>, ids: readonly number[]): Promise<Result<readonly Row[], ReaderError>> {
    if (ids.length === 0) return ok([]);
    if (ids.length > 1000) return err({ kind: 'refused', message: 'At most 1000 ids can be read at once.' });
    const res = await this.send(entity, 'get', { [`${entity}IDs`]: [...ids] });
    if (!res.ok) return res;
    return ok(toRows(res.value[`${entity}s`]));
  }

  /** Every request goes through here, one at a time, paced. */
  private send(entity: ReadEntity, action: ReadAction, body: Record<string, unknown>): Promise<Result<Record<string, unknown>, ReaderError>> {
    const run = this.queue.then(() => this.sendPaced(entity, action, body));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async sendPaced(entity: ReadEntity, action: ReadAction, body: Record<string, unknown>): Promise<Result<Record<string, unknown>, ReaderError>> {
    const path = `/${entity}/${action}`;
    // The run-time half of the read-only guarantee: checked before anything else, no network on a refusal.
    if (!isReadPath(path)) return err({ kind: 'refused', message: `Refused: ${path} is not a read. This connector only reads.` });
    for (const key of Object.keys(body)) {
      if (REFUSED_BODY_KEYS.test(key)) return err({ kind: 'refused', message: `Refused: this connector never sends "${key}".` });
    }
    if (this.stoppedBy) {
      return err({ kind: 'stopped', message: `Stopped after an earlier error, so no more requests are sent: ${this.stoppedBy.message} Restart the connector once it is fixed.` });
    }

    let rateRetries = 0;
    let emptyServerRetried = false;
    for (;;) {
      if (this.sent >= this.cfg.maxRequests) {
        return err({
          kind: 'budget',
          message: `This connector has used its ${this.cfg.maxRequests} requests for this run (PEST_READER_MAX_REQUESTS). Restart it or raise the number to read more.`,
        });
      }
      const wait = this.lastStart + this.cfg.minIntervalMs - this.deps.now();
      if (wait > 0) await this.deps.sleep(wait);
      this.lastStart = this.deps.now();
      this.sent += 1;

      const attempt = await this.attempt(path, body);
      if (attempt.ok) {
        this.deps.log(`${path} ok (${this.sent} of ${this.cfg.maxRequests} requests used)`);
        return attempt;
      }
      const e = attempt.error;
      this.deps.log(`${path} ${e.kind} (${this.sent} of ${this.cfg.maxRequests} requests used)`);

      if (e.kind === 'auth' || e.kind === 'quota') {
        this.stoppedBy = e;
        return attempt;
      }
      if (e.kind === 'rate' && rateRetries < this.deps.rateBackoffMs.length) {
        await this.deps.sleep(this.deps.rateBackoffMs[rateRetries] ?? 0);
        rateRetries += 1;
        continue;
      }
      if (e.kind === 'http' && isEmptyServerError(e) && !emptyServerRetried) {
        emptyServerRetried = true;
        await this.deps.sleep(EMPTY_5XX_RETRY_MS);
        continue;
      }
      return err(e.kind === 'http' ? { kind: 'http', message: e.message } : e);
    }
  }

  /** One request. The only fetch() call in this package. */
  private async attempt(path: string, body: Record<string, unknown>): Promise<Result<Record<string, unknown>, ReaderError & { emptyServerError?: boolean }>> {
    if (!isReadPath(path)) return err({ kind: 'refused', message: `Refused: ${path} is not a read.` });
    let res: Response;
    try {
      res = await this.deps.fetch(`${this.cfg.apiBase}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          AuthenticationKey: this.cfg.authKey,
          AuthenticationToken: this.cfg.authToken,
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(this.deps.timeoutMs),
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      const why = name === 'TimeoutError' || name === 'AbortError' ? 'it did not answer in time' : 'the request could not be completed (network error or a redirect, which this connector refuses)';
      return err({ kind: 'network', message: `Could not reach ${this.cfg.subdomain}.pestroutes.com: ${why}.` });
    }

    const text = this.scrub(await res.text().catch(() => ''));
    let json: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = text.trim() === '' ? null : JSON.parse(text);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) json = parsed as Record<string, unknown>;
    } catch {
      json = null;
    }
    const apiMessage = json ? cleanMessage(json['errorMessage'] ?? json['processMessage'] ?? json['message']) : '';

    if (!res.ok) {
      const classified = classify(apiMessage || text.slice(0, 300), res.status);
      if (classified) return err(classified);
      return err({
        kind: 'http',
        message: `The API answered HTTP ${res.status}${apiMessage ? `: ${apiMessage}` : ''}.`,
        emptyServerError: res.status >= 500 && text.trim() === '',
      });
    }
    if (!json) return err({ kind: 'bad_response', message: 'The API answered with something that is not JSON.' });
    if (json['success'] === false || json['success'] === 'false') {
      return err(classify(apiMessage, undefined) ?? { kind: 'api', message: `The API refused the request${apiMessage ? `: ${apiMessage}` : '.'}` });
    }
    delete json['params']; // the API echoes the request back, headers included
    return ok(json);
  }

  /** Removes the key and token from anything the API sends back (it echoes request parameters). */
  private scrub(text: string): string {
    let out = text;
    for (const secret of [this.cfg.authKey, this.cfg.authToken]) {
      if (secret.length >= 8) out = out.split(secret).join('[redacted]');
    }
    return out;
  }
}

function classify(message: string, status: number | undefined): ReaderError | null {
  if (DAILY_CAP_RE.test(message)) {
    return { kind: 'quota', message: `FieldRoutes says this key's daily request allowance is used up${message ? ` ("${message}")` : ''}. The connector has stopped; it resets the next day.` };
  }
  if (status === 429 || RATE_RE.test(message)) {
    return { kind: 'rate', message: `FieldRoutes is limiting requests right now${message ? ` ("${message}")` : ''}. Try again in a minute.` };
  }
  // A permission refusal often names the key ("This API key does not have permission ..."), so it is read before the
  // key checks: it refuses that one read and the connector keeps answering. Only a 401 always means a refused key.
  if (status !== 401 && PERMISSION_RE.test(message)) {
    return { kind: 'api', message: `FieldRoutes says this API key may not read this kind of record ("${message}"). Other questions still work; the key's permissions are set in FieldRoutes.` };
  }
  if (status === 401 || status === 403 || AUTH_RE.test(message)) {
    return { kind: 'auth', message: `FieldRoutes refused the API key or token${message ? ` ("${message}")` : ''}. Check FIELDROUTES_AUTH_KEY, FIELDROUTES_AUTH_TOKEN and FIELDROUTES_SUBDOMAIN.` };
  }
  return null;
}

function isEmptyServerError(e: ReaderError & { emptyServerError?: boolean }): boolean {
  return e.emptyServerError === true;
}

function cleanMessage(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** The API returns collections as arrays or as objects keyed by id. */
export function toRows(raw: unknown): Row[] {
  if (Array.isArray(raw)) return raw.filter(isRow);
  if (raw !== null && typeof raw === 'object') return Object.values(raw as Record<string, unknown>).filter(isRow);
  return [];
}

function isRow(v: unknown): v is Row {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function idList(raw: unknown): number[] {
  const values = Array.isArray(raw) ? raw : raw !== null && typeof raw === 'object' ? Object.values(raw) : [];
  const out: number[] = [];
  for (const v of values) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : NaN;
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function readSearch(entity: ReadEntity, json: Record<string, unknown>): SearchResult {
  const rows = toRows(json[`${entity}s`]);
  const ids = idList(json[`${entity}IDs`]);
  const count = typeof json['count'] === 'number' ? json['count'] : typeof json['count'] === 'string' && /^\d+$/.test(json['count']) ? Number(json['count']) : NaN;
  const matched = Math.max(rows.length, ids.length, Number.isFinite(count) ? count : 0);
  return { rows, matched, ids, complete: rows.length >= matched };
}
