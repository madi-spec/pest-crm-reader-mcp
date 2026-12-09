import { describe, expect, it } from 'vitest';
import { loadConfig, parseSubdomain } from '../src/config.js';

const base = { FIELDROUTES_SUBDOMAIN: 'acmepest', FIELDROUTES_AUTH_KEY: 'k'.repeat(20), FIELDROUTES_AUTH_TOKEN: 't'.repeat(20) };

describe('config', () => {
  it('accepts the subdomain the ways an owner pastes it', () => {
    for (const raw of ['acmepest', 'AcmePest', 'acmepest.pestroutes.com', 'https://acmepest.pestroutes.com/api', 'acmepest.fieldroutes.com']) {
      const r = parseSubdomain(raw);
      expect(r.ok && r.value).toBe('acmepest');
    }
  });

  it('refuses any other host, so keys only go to the company\'s own API', () => {
    for (const raw of ['evil.example.com', 'acmepest.pestroutes.com.evil.io', 'www', 'a b', 'https://attacker.test/api', '']) {
      expect(parseSubdomain(raw).ok).toBe(false);
    }
  });

  it('refuses a key or token pasted into the subdomain box, and never repeats what was typed', () => {
    const keyLike = '3f9a0c1d'.repeat(8); // 64 hex digits, the shape of a FieldRoutes key or token
    for (const raw of [keyLike, keyLike.slice(0, 40), keyLike.toUpperCase()]) {
      const r = parseSubdomain(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain('looks like an API key or token');
        expect(r.error.toLowerCase()).not.toContain(raw.toLowerCase().slice(0, 16));
      }
    }
    const typo = parseSubdomain('acme pest secret!');
    expect(!typo.ok && typo.error).not.toContain('secret');
    expect(parseSubdomain('acmepest2024').ok).toBe(true);
  });

  it('builds the API base and safe defaults', () => {
    const r = loadConfig(base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.apiBase).toBe('https://acmepest.pestroutes.com/api');
      expect(r.value.minIntervalMs).toBe(1500);
      expect(r.value.maxRequests).toBe(300);
      expect(r.value.officeIds).toEqual([]);
    }
  });

  it('lists every missing setting at once', () => {
    const r = loadConfig({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toHaveLength(3);
  });

  it('never paces faster than 60 a minute and caps the request ceiling', () => {
    expect(loadConfig({ ...base, PEST_READER_MIN_INTERVAL_MS: '200' }).ok).toBe(false);
    expect(loadConfig({ ...base, PEST_READER_MAX_REQUESTS: '50000' }).ok).toBe(false);
    const r = loadConfig({ ...base, PEST_READER_MAX_REQUESTS: '40', PEST_READER_OFFICE_IDS: '1, 4' });
    expect(r.ok && r.value.maxRequests).toBe(40);
    expect(r.ok && r.value.officeIds).toEqual([1, 4]);
  });
});
