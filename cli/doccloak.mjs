#!/usr/bin/env node
// Local CLI around @doccloak/core: check / redact / restore text without the web UI.
// Originals only ever go to the map file and to `restore --out`, never to stdout.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import { createEngine, memoryKV } from '@doccloak/core';
import { PreTrainedTokenizer } from '@huggingface/transformers';
import { parseArgs, loadTerms, applyTerms, countByType, redactWithMap, restoreWithMap, diskBlobCache } from './lib.mjs';

// Core logs via console.log -> keep stdout clean for the redacted text
console.log = console.info = console.debug = (...a) => console.error(...a);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOME_DIR = process.env.DOCCLOAK_HOME || join(homedir(), '.doccloak');
const CACHE_DIR = process.env.DOCCLOAK_CACHE || join(HOME_DIR, 'model-cache');
const DICT_FILE = join(HOME_DIR, 'dictionary.txt');
const IGNORE_FILE = join(HOME_DIR, 'ignore.txt');
const DEFAULT_MODEL = 'bardsai';  // same default as the web app on computers
// Regex rules: every region unless --region or DOCCLOAK_REGION picks one (nl, de, gb, ...)
const DEFAULT_REGION = process.env.DOCCLOAK_REGION || 'all';

const USAGE = `usage:
  doccloak check   [file|-]                       counts per type, no values
  doccloak redact  [file|-] --map M [--out F]     anonymized text -> stdout or F, table -> M
  doccloak restore [file|-] --map M --out F       originals back -> F (never stdout)
  doccloak terms                                  show dictionary/ignore file paths
options: --model ${DEFAULT_MODEL}|bardsai-v3|gliner2-pii-yethdev|...  --region all|nl|de|gb|... (env DOCCLOAK_REGION)`;

async function readInput(path) {
  if (!path || path === '-') {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    return Buffer.concat(chunks).toString('utf8');
  }

  return readFile(path, 'utf8');
}

async function detect(text, opts) {
  const engine = createEngine({
    kv: memoryKV(),
    modelCache: diskBlobCache(CACHE_DIR),
    fetch: (...args) => fetch(...args),
    wasm: { paths: pathToFileURL(join(ROOT, 'node_modules/onnxruntime-web/dist/')).href, numThreads: 1 },
    buildTokenizer: (json, config) => new PreTrainedTokenizer(json, config),
  });
  await engine.ready;
  await engine.switchProvider(opts.model || DEFAULT_MODEL);
  await engine.updateSettings({ regexEnabled: true, regexRegion: opts.region || DEFAULT_REGION });

  const found = await engine.detect(text);
  await engine.release?.();

  return applyTerms(text, found, loadTerms(DICT_FILE), loadTerms(IGNORE_FILE));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const [cmd, input] = opts._;

  switch (cmd) {
    case 'check': {
      const entities = await detect(await readInput(input), opts);
      process.stdout.write(JSON.stringify({ total: entities.length, byType: countByType(entities) }) + '\n');
      return;
    }

    case 'redact': {
      if (!opts.map) throw new Error('redact needs --map <file> (keeps the table for restore)');

      const text = await readInput(input);
      const entities = await detect(text, opts);
      const { redacted, map } = redactWithMap(text, entities, existsSync(opts.map) ? readFileSync(opts.map, 'utf8') : null);

      mkdirSync(dirname(resolve(opts.map)), { recursive: true });
      writeFileSync(opts.map, map);

      if (opts.out) writeFileSync(opts.out, redacted);
      else process.stdout.write(redacted);

      process.stderr.write(`doccloak: replaced ${entities.length} places ${JSON.stringify(countByType(entities))}\n`);
      return;
    }

    case 'restore': {
      if (!opts.map || !existsSync(opts.map)) throw new Error(`restore needs an existing --map (${opts.map})`);
      // Restored text holds the originals -> file only, so it never lands in an LLM context via stdout
      if (!opts.out) throw new Error('restore needs --out <file>; it never prints originals');

      const { restored, unresolved } = restoreWithMap(await readInput(input), readFileSync(opts.map, 'utf8'));

      writeFileSync(opts.out, restored);
      process.stderr.write(`doccloak: restored to ${opts.out}; unresolved placeholders: ${unresolved.length ? unresolved.join(', ') : 'none'}\n`);
      return;
    }

    case 'terms':
      process.stdout.write(JSON.stringify({ dictionary: DICT_FILE, ignore: IGNORE_FILE, modelCache: CACHE_DIR }) + '\n');
      return;

    default:
      console.error(USAGE);
      process.exitCode = 2;
  }
}

main().catch((e) => {
  console.error(`doccloak: ${e.message}`);
  process.exitCode = 1;
});
