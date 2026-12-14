// Pure helpers of the CLI (no engine, no model): kept apart so they can be tested without a download.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { AnonymizationSession } from '@doccloak/core';

/** `--flag value` / `--flag` (true) / positionals in `_`. */
export function parseArgs(argv) {
  const opts = { _: [] };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      opts._.push(a);
      continue;
    }

    const next = argv[i + 1];
    opts[a.slice(2)] = next === undefined || next.startsWith('--') ? true : argv[++i];
  }

  return opts;
}

/** One term per line, '#' = comment, '=' prefix = case-sensitive. */
export function parseTerms(source) {
  return source.split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.startsWith('=') ? { word: l.slice(1), cs: true } : { word: l, cs: false });
}

export function loadTerms(path) {
  return existsSync(path) ? parseTerms(readFileSync(path, 'utf8')) : [];
}

/** Whole-word matches of the terms, as entities like the web app's dictionary words. */
export function findTerms(text, terms) {
  const out = [];

  for (const { word, cs } of terms) {
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Letters/digits of any script count as word characters, so 'Ad' doesn't hit 'Adviseur'
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, cs ? 'gu' : 'giu');
    for (const m of text.matchAll(re)) {
      out.push({ type: 'OTHER', value: m[0], start: m.index, end: m.index + m[0].length, confidence: 1, detector: 'dictionary' });
    }
  }

  return out;
}

/** Detector output + dictionary + ignore list -> final entities, sorted by start. */
export function applyTerms(text, found, dictTerms, ignoreTerms) {
  const dict = findTerms(text, dictTerms);

  // Dictionary terms win over whatever the model found on the same span
  const kept = found.filter((e) => !dict.some((d) => e.start < d.end && e.end > d.start));

  const ignored = (e) => ignoreTerms.some((t) => t.cs ? t.word === e.value : t.word.toLowerCase() === e.value.toLowerCase());

  return [...kept.filter((e) => !ignored(e)), ...dict].sort((a, b) => a.start - b.start);
}

export function countByType(entities) {
  const counts = {};
  for (const e of entities) counts[e.type] = (counts[e.type] || 0) + 1;
  return counts;
}

/** Returns { redacted, map } with map the serialized table; an existing map keeps its placeholders. */
export function redactWithMap(text, entities, mapJson) {
  const session = mapJson ? AnonymizationSession.deserialize(mapJson) : new AnonymizationSession();
  const redacted = session.anonymizeText(text, entities);
  return { redacted, map: session.serialize() };
}

/** Returns { restored, unresolved } with unresolved the placeholder-like tokens not in the map. */
export function restoreWithMap(text, mapJson) {
  const session = AnonymizationSession.deserialize(mapJson);
  return { restored: session.deanonymize(text), unresolved: session.unresolvedTokens(text) };
}

/** Blob cache on disk so the model downloads once, not per run. */
export function diskBlobCache(dir) {
  mkdirSync(dir, { recursive: true });
  const file = (url) => join(dir, createHash('sha256').update(url).digest('hex'));

  return {
    async match(url) {
      const f = file(url);
      return existsSync(f) ? new Blob([await readFile(f)]) : undefined;
    },
    async put(url, blob) {
      await writeFile(file(url), Buffer.from(await blob.arrayBuffer()));
      return true;
    },
    async delete(url) {
      await unlink(file(url)).catch(() => {});
    },
  };
}
