// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DetectedEntity } from '@doccloak/core';
import { redactWithMap } from '../../cli/lib.mjs';

const CLI = resolve(__dirname, '../../cli/doccloak.mjs');

let dir: string;

const run = (args: string[], env: Record<string, string> = {}, input?: string) =>
  spawnSync(process.execPath, [CLI, ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, DOCCLOAK_HOME: dir, ...env },
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'doccloak-cli-'));
});

describe('doccloak CLI without a model', () => {
  it('prints usage and exits 2 on an unknown command', () => {
    const r = run(['frobnicate']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage:');
    expect(r.stdout).toBe('');
  });

  it('refuses redact without --map', () => {
    const r = run(['redact', '-'], {}, 'text');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('needs --map');
  });

  it('restores into --out and never prints the originals', () => {
    const text = 'Pieter de Vries works at Acme.';
    const found: DetectedEntity[] = [
      { type: 'PERSON', value: 'Pieter de Vries', start: 0, end: 15, confidence: 1, detector: 'model' },
      { type: 'COMPANY', value: 'Acme', start: 25, end: 29, confidence: 1, detector: 'model' },
    ];
    const mapFile = join(dir, 'map.json');
    writeFileSync(mapFile, redactWithMap(text, found, null).map);

    const reply = join(dir, 'reply.txt');
    const out = join(dir, 'reply.restored.txt');
    writeFileSync(reply, 'Thanks [PERSON_1], [COMPANY_1] agrees. Ask [PERSON_7].');

    const r = run(['restore', reply, '--map', mapFile, '--out', out]);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('unresolved placeholders: [PERSON_7]');
    expect(r.stderr).not.toContain('Pieter');
    expect(readFileSync(out, 'utf8')).toBe('Thanks Pieter de Vries, Acme agrees. Ask [PERSON_7].');
  });

  it('refuses restore without --out, writing nothing', () => {
    const mapFile = join(dir, 'map.json');
    writeFileSync(mapFile, redactWithMap('Acme', [{ type: 'COMPANY', value: 'Acme', start: 0, end: 4, confidence: 1, detector: 'model' }], null).map);

    const r = run(['restore', '-', '--map', mapFile], {}, '[COMPANY_1]');
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('never prints originals');
  });

  it('refuses restore with a missing map', () => {
    const r = run(['restore', '-', '--map', join(dir, 'nope.json'), '--out', join(dir, 'o.txt')], {}, 'x');
    expect(r.status).toBe(1);
    expect(existsSync(join(dir, 'o.txt'))).toBe(false);
  });

  it('reports term and cache paths under DOCCLOAK_HOME', () => {
    const r = run(['terms']);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({
      dictionary: join(dir, 'dictionary.txt'),
      ignore: join(dir, 'ignore.txt'),
      modelCache: join(dir, 'model-cache'),
    });
  });
});

// Needs the BardS.ai model (279 MB): opt in with DOCCLOAK_MODEL_TESTS=1, reuses ~/.doccloak/model-cache
// unless DOCCLOAK_CACHE points elsewhere.
describe.skipIf(!process.env.DOCCLOAK_MODEL_TESTS)('doccloak CLI with the model', () => {
  const cache = { DOCCLOAK_CACHE: process.env.DOCCLOAK_CACHE || join(homedir(), '.doccloak', 'model-cache') };
  const text = 'Gisteren sprak ik met Pieter de Vries. Bel hem op 06-12345678 of mail p.devries@example.com.';

  it('check prints counts only', () => {
    const r = run(['check', '-', '--region', 'nl'], cache, text);
    expect(r.status).toBe(0);
    const result = JSON.parse(r.stdout);
    expect(result.byType).toMatchObject({ PERSON: 1, PHONE: 1, EMAIL: 1 });
    expect(r.stdout).not.toContain('Pieter');
  }, 120_000);

  it('redact applies the dictionary and round-trips through restore', () => {
    writeFileSync(join(dir, 'dictionary.txt'), '=Gisteren\n');
    const mapFile = join(dir, 'map.json');

    const r = run(['redact', '-', '--map', mapFile, '--region', 'nl'], cache, text);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/Pieter|06-12345678|p\.devries|Gisteren/);

    const out = join(dir, 'back.txt');
    expect(run(['restore', '-', '--map', mapFile, '--out', out], cache, r.stdout).status).toBe(0);
    expect(readFileSync(out, 'utf8')).toBe(text);
  }, 120_000);
});
