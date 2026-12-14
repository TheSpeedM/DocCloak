// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DetectedEntity } from '@doccloak/core';
import {
  parseArgs,
  parseTerms,
  findTerms,
  applyTerms,
  countByType,
  redactWithMap,
  restoreWithMap,
  diskBlobCache,
} from '../../cli/lib.mjs';

const entity = (text: string, value: string, type: DetectedEntity['type'], from = 0): DetectedEntity => {
  const start = text.indexOf(value, from);
  return { type, value, start, end: start + value.length, confidence: 0.99, detector: 'model' };
};

const spans = (entities: DetectedEntity[]) => entities.map((e) => [e.start, e.end, e.value, e.type]);

describe('parseArgs', () => {
  it('splits positionals, valued flags and boolean flags', () => {
    expect(parseArgs(['redact', 'in.txt', '--map', 'm.json', '--verbose'])).toEqual({
      _: ['redact', 'in.txt'],
      map: 'm.json',
      verbose: true,
    });
  });

  it('treats a flag followed by another flag as boolean', () => {
    expect(parseArgs(['--dry', '--out', 'f'])).toEqual({ _: [], dry: true, out: 'f' });
  });
});

describe('parseTerms', () => {
  it('skips comments and blank lines, = marks case-sensitive, CRLF is fine', () => {
    expect(parseTerms('# header\r\nAcme Corp\r\n\r\n=Ad\r\n  spaced  \n')).toEqual([
      { word: 'Acme Corp', cs: false },
      { word: 'Ad', cs: true },
      { word: 'spaced', cs: false },
    ]);
  });
});

describe('findTerms', () => {
  it('matches whole words case-insensitively by default', () => {
    const text = 'Acme hired acme. Acmeville is not Acme.';
    expect(spans(findTerms(text, [{ word: 'acme', cs: false }]))).toEqual([
      [0, 4, 'Acme', 'OTHER'],
      [11, 15, 'acme', 'OTHER'],
      [34, 38, 'Acme', 'OTHER'],
    ]);
  });

  it('respects case sensitivity and non-ASCII word boundaries', () => {
    const text = 'Ad called; ad hoc; Adèle and Adviseur stay.';
    expect(findTerms(text, [{ word: 'Ad', cs: true }]).map((e) => e.value)).toEqual(['Ad']);
  });

  it('escapes regex characters in terms', () => {
    const text = 'Uses C++ (v2) and C# here.';
    expect(findTerms(text, [{ word: 'C++ (v2)', cs: false }]).map((e) => e.value)).toEqual(['C++ (v2)']);
  });
});

describe('applyTerms', () => {
  const text = 'Jan from Vonk Plastics met henk in Veghel.';

  it('adds dictionary words and drops model finds that overlap them', () => {
    const found = [entity(text, 'Vonk', 'PERSON'), entity(text, 'Jan', 'PERSON')];
    const result = applyTerms(text, found, [{ word: 'Vonk Plastics', cs: false }, { word: 'henk', cs: false }], []);
    expect(spans(result)).toEqual([
      [0, 3, 'Jan', 'PERSON'],
      [9, 22, 'Vonk Plastics', 'OTHER'],
      [27, 31, 'henk', 'OTHER'],
    ]);
  });

  it('removes ignored values, case-insensitive unless marked', () => {
    const found = [entity(text, 'Jan', 'PERSON'), entity(text, 'Veghel', 'ADDRESS')];
    expect(applyTerms(text, found, [], [{ word: 'veghel', cs: false }]).map((e) => e.value)).toEqual(['Jan']);
    expect(applyTerms(text, found, [], [{ word: 'veghel', cs: true }]).map((e) => e.value)).toEqual(['Jan', 'Veghel']);
  });
});

describe('countByType', () => {
  it('counts per entity type', () => {
    const text = 'a@b.nl c@d.nl Jan';
    const found = [entity(text, 'a@b.nl', 'EMAIL'), entity(text, 'c@d.nl', 'EMAIL'), entity(text, 'Jan', 'PERSON')];
    expect(countByType(found)).toEqual({ EMAIL: 2, PERSON: 1 });
  });
});

describe('redactWithMap / restoreWithMap', () => {
  const text = 'Pieter de Vries mailed p.devries@example.com about Acme.';
  const found = [
    entity(text, 'Pieter de Vries', 'PERSON'),
    entity(text, 'p.devries@example.com', 'EMAIL'),
    entity(text, 'Acme', 'COMPANY'),
  ];

  it('replaces every entity with a placeholder and restores the originals', () => {
    const { redacted, map } = redactWithMap(text, found, null);
    expect(redacted).toBe('[PERSON_1] mailed [EMAIL_1] about [COMPANY_1].');
    expect(redacted).not.toContain('Pieter');

    const { restored, unresolved } = restoreWithMap('Reply to [PERSON_1] at [EMAIL_1] ([COMPANY_1]).', map);
    expect(restored).toBe('Reply to Pieter de Vries at p.devries@example.com (Acme).');
    expect(unresolved).toEqual([]);
  });

  it('keeps placeholders stable when a second text reuses the map', () => {
    const first = redactWithMap(text, found, null);
    const second = 'Acme wrote back to Pieter de Vries.';
    const { redacted } = redactWithMap(second, [entity(second, 'Acme', 'COMPANY'), entity(second, 'Pieter de Vries', 'PERSON')], first.map);
    expect(redacted).toBe('[COMPANY_1] wrote back to [PERSON_1].');
  });

  it('reports placeholders the map does not know', () => {
    const { map } = redactWithMap(text, found, null);
    const { restored, unresolved } = restoreWithMap('[PERSON_1] and [PERSON_9]', map);
    expect(restored).toBe('Pieter de Vries and [PERSON_9]');
    expect(unresolved).toEqual(['[PERSON_9]']);
  });
});

describe('diskBlobCache', () => {
  it('stores, returns and deletes blobs by url', async () => {
    const cache = diskBlobCache(mkdtempSync(join(tmpdir(), 'doccloak-cache-')));
    const url = 'https://example.com/model.onnx';

    expect(await cache.match(url)).toBeUndefined();
    expect(await cache.put(url, new Blob(['weights']))).toBe(true);
    expect(await (await cache.match(url))!.text()).toBe('weights');

    await cache.delete(url);
    expect(await cache.match(url)).toBeUndefined();
  });
});
