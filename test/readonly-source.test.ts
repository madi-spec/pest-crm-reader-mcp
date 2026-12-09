import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A scan of the shipped code: no write action appears anywhere as a path or string,
 * and only the client file can make a network request.
 */
const ROOT = join(import.meta.dirname, '..');

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|js)$/.test(name) ? [p] : [];
  });
}

const WRITE_ACTIONS = [
  'create',
  'update',
  'delete',
  'cancel',
  'complete',
  'reserve',
  'createCharge',
  'createCredit',
  'createRefund',
  'createAddon',
  'deleteAddon',
  'createEncoded',
  'retry',
];
const WRITE_LITERAL = new RegExp(`['"\`/](${WRITE_ACTIONS.join('|')})['"\`]`);

describe('the source and the build', () => {
  const src = files(join(ROOT, 'src'));
  const dist = files(join(ROOT, 'dist'));

  it('has source files to scan', () => {
    expect(src.length).toBeGreaterThan(3);
  });

  it('names no write action as a string or path segment', () => {
    for (const f of [...src, ...dist]) {
      const body = readFileSync(f, 'utf8');
      const hit = body.match(WRITE_LITERAL);
      expect(hit ? `${f}: ${hit[0]}` : null).toBeNull();
    }
  });

  it('calls fetch only in the client', () => {
    for (const f of src) {
      const body = readFileSync(f, 'utf8');
      if (f.endsWith('client.ts')) continue;
      expect(/\bfetch\s*\(/.test(body) ? f : null).toBeNull();
    }
  });
});
