import { demoConfig } from './demo.js';
import { err, ok, type Result } from './result.js';

/**
 * Everything the server needs, read once from environment variables at start.
 * The keys are the company's own API key and token (FieldRoutes: Admin > API > Manage Keys).
 * They stay in this process: they are sent only as request headers to the company's own API host.
 */
export interface ReaderConfig {
  /** The company's subdomain, e.g. "acmepest" for acmepest.pestroutes.com. */
  readonly subdomain: string;
  /** https://<subdomain>.pestroutes.com/api */
  readonly apiBase: string;
  readonly authKey: string;
  readonly authToken: string;
  /** Minimum gap between two requests, in milliseconds. At least 1000 for live requests. Zero for local demo data. */
  readonly minIntervalMs: number;
  /** Requests this process may send before it stops (a hard ceiling, retries included). */
  readonly maxRequests: number;
  /** Offices to search. Empty = every office the key can see (read once from the office list). */
  readonly officeIds: readonly number[];
}

export const ENV = {
  subdomain: 'FIELDROUTES_SUBDOMAIN',
  authKey: 'FIELDROUTES_AUTH_KEY',
  authToken: 'FIELDROUTES_AUTH_TOKEN',
  minIntervalMs: 'PEST_READER_MIN_INTERVAL_MS',
  maxRequests: 'PEST_READER_MAX_REQUESTS',
  officeIds: 'PEST_READER_OFFICE_IDS',
} as const;

export const DEFAULTS = {
  minIntervalMs: 1500,
  maxRequests: 300,
} as const;

export const LIMITS = {
  minIntervalFloorMs: 1000,
  maxRequestsCeiling: 3000,
} as const;

const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const KEY_SHAPED_RE = /^(?=[a-f0-9]*\d)[a-f0-9]{32,}$/;
const KNOWN_HOST_SUFFIXES = ['.pestroutes.com', '.fieldroutes.com'] as const;

/**
 * Accepts the subdomain the way an owner is likely to paste it: "acmepest",
 * "acmepest.pestroutes.com", "https://acmepest.pestroutes.com/api" or the same on fieldroutes.com.
 * Anything that is not one of those is refused, so the keys can never be sent to another host.
 */
export function parseSubdomain(raw: string): Result<string, string> {
  let s = raw.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '');
  s = s.replace(/\/.*$/, '');
  for (const suffix of KNOWN_HOST_SUFFIXES) {
    if (s.endsWith(suffix)) {
      s = s.slice(0, -suffix.length);
      break;
    }
  }
  // Never repeat what was typed: an owner filling three boxes can paste the key or token into this one, and these messages
  // reach the AI app's log. A long run of hex digits is how FieldRoutes keys and tokens look, never a company's subdomain.
  if (KEY_SHAPED_RE.test(s)) {
    return err(
      `${ENV.subdomain} looks like an API key or token, not your subdomain. Put the key and the token in their own settings; the subdomain is the first part of your FieldRoutes address, like "acmepest". If a key was pasted here, turn it off in FieldRoutes and make a new one.`,
    );
  }
  if (!SUBDOMAIN_RE.test(s) || s === 'www' || s === 'api') {
    return err(
      `${ENV.subdomain} must be your company's subdomain, like "acmepest" from acmepest.pestroutes.com. What was entered (${raw.trim().length} characters) is not one.`,
    );
  }
  return ok(s);
}

function parseIntSetting(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): Result<number, string> {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return ok(fallback);
  if (!/^\d+$/.test(raw.trim())) return err(`${name} must be a whole number. What was entered (${raw.trim().length} characters) is not one.`);
  const n = Number(raw.trim());
  if (n < min || n > max) return err(`${name} must be between ${min} and ${max} (got ${n}).`);
  return ok(n);
}

function parseOfficeIds(raw: string | undefined): Result<readonly number[], string> {
  if (raw === undefined || raw.trim() === '') return ok([]);
  const parts = raw.split(',').map((p) => p.trim()).filter((p) => p !== '');
  const ids: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,9}$/.test(p)) return err(`${ENV.officeIds} must be office ids separated by commas, like "1,4". What was entered (${raw.trim().length} characters) is not that.`);
    ids.push(Number(p));
  }
  return ok(ids);
}

/** A setting as typed, or '' when its box was left empty. Some apps pass an empty box on as its own placeholder. */
function setting(env: NodeJS.ProcessEnv, name: string): string {
  const s = (env[name] ?? '').trim();
  return /^\$\{user_config\.\w+\}$/.test(s) ? '' : s;
}

/** What Claude Desktop calls each setting. The other apps show the setting's own name. */
const BOX: Readonly<Record<string, string>> = {
  [ENV.subdomain]: 'Company subdomain',
  [ENV.authKey]: 'API key',
  [ENV.authToken]: 'API token',
};

/** What to tell the owner when the settings are missing or wrong: each problem with the box it is about, then how to fix it. */
export function setupMessage(problems: readonly string[]): string {
  const lines = problems.map((p) => {
    const name = Object.keys(BOX).find((n) => p.startsWith(`${n} `));
    return name ? `- The "${BOX[name]}" box (${name})${p.slice(name.length).replace(/^ is not set\.$/, ' is empty.')}` : `- ${p}`;
  });
  return [
    'Pest CRM Reader is not set up yet, so nothing was looked up.',
    ...lines,
    'To fix it in Claude Desktop: open Settings, go to Desktop app, click Manage next to Extensions, click Pest CRM Reader, correct the boxes above and save. Then quit Claude completely, open it again and start a new chat. In another app, correct the same settings where you added this connector.',
    'To try it first on made-up data, type demo in the "Company subdomain" box and leave the other two empty.',
  ].join('\n');
}

/** Reads and checks the configuration. Every problem is reported at once, in plain words. */
export function loadConfig(env: NodeJS.ProcessEnv): Result<ReaderConfig, string[]> {
  const problems: string[] = [];

  const rawSub = setting(env, ENV.subdomain);
  const authKey = setting(env, ENV.authKey);
  const authToken = setting(env, ENV.authToken);

  let subdomain = '';
  if (rawSub === '') problems.push(`${ENV.subdomain} is not set.`);
  else {
    const s = parseSubdomain(rawSub);
    if (s.ok) subdomain = s.value;
    else problems.push(s.error);
  }
  if (subdomain === 'demo') return ok(demoConfig());
  if (authKey === '') problems.push(`${ENV.authKey} is not set.`);
  if (authToken === '') problems.push(`${ENV.authToken} is not set.`);

  const interval = parseIntSetting(env, ENV.minIntervalMs, DEFAULTS.minIntervalMs, LIMITS.minIntervalFloorMs, 60_000);
  if (!interval.ok) problems.push(interval.error);
  const budget = parseIntSetting(env, ENV.maxRequests, DEFAULTS.maxRequests, 1, LIMITS.maxRequestsCeiling);
  if (!budget.ok) problems.push(budget.error);
  const offices = parseOfficeIds(env[ENV.officeIds]);
  if (!offices.ok) problems.push(offices.error);

  if (problems.length > 0 || !interval.ok || !budget.ok || !offices.ok) return err(problems);

  return ok({
    subdomain,
    apiBase: `https://${subdomain}.pestroutes.com/api`,
    authKey,
    authToken,
    minIntervalMs: interval.value,
    maxRequests: budget.value,
    officeIds: offices.value,
  });
}
