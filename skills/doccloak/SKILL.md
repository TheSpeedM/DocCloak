---
name: doccloak
description: Read and write files that may hold personal or customer data WITHOUT the originals entering Claude's context, using the local DocCloak CLI (anonymize -> placeholders like [PERSON_1] -> restore into a file). Use BEFORE opening a file whose name, path or structure suggests people, customers or correspondence (customer mails, meeting notes, CVs, HR/salary exports, contact lists, CSV/XLSX customer exports, logs with user data, fixtures/seed data with real-looking contacts), when the user asks to anonymize, pseudonymize or "redact" text, or invokes /doccloak. Not for .env/key/certificate files (never open those at all) and not for ordinary source code without personal or customer data.
---

# doccloak

Local anonymizer (DocCloak engine, BardS.ai EU PII model, regex rules per country). Runs fully
offline once the model is cached. It lets you work on sensitive text while only placeholders reach
this conversation: the originals stay on disk.

The CLI lives in the DocCloak repo at `cli/doccloak.mjs`; its path is in `$DOCCLOAK_CLI`. If that
variable is empty, ask the user where their DocCloak checkout is. Don't search the disk for it.

```
CLI="$DOCCLOAK_CLI"
node "$CLI" check   <file>                         # {"total":N,"byType":{...}} - counts only, no values
node "$CLI" redact  <file> --map <map.json>        # anonymized text on stdout, table -> map
node "$CLI" redact  <file> --map <map.json> --out <copy>
node "$CLI" restore <file> --map <map.json> --out <target>   # originals -> file, never stdout
node "$CLI" terms                                  # paths of word list / ignore list
```

Every call takes ~2-3 s (model load). `-` as file reads stdin. `[DocCloak] ...` lines on stderr are
engine logs, ignore them.

## Hard rules

1. NEVER Read, cat, grep, head or diff the original file, the map file, or a `restore --out` file.
   Those hold the originals. Only the CLI touches them.
2. NEVER use this as a way into secret files (.env, keys, certificates, password/token dumps).
   Don't open those at all, redacted or not: the secret detection is not complete.
3. If the CLI fails, stop and report. Don't fall back to reading the original.
4. Keep placeholders byte-for-byte: `[PERSON_1]`, `[COMPANY_2]`, `[PERSON_1_FIRST]`, `[SECRET_1]`.
   Don't rename, translate, merge or invent them. A placeholder you invent can't be restored.
5. Map files live in `~/.doccloak/maps/` - never in a repo, never committed.

## When to use

Decide from names and structure only, before opening anything:

| Signal | Action |
|---|---|
| Customer mail/notes/reports, CVs, HR, salary, contact lists, CRM/CSV exports, logs with users | `check`, then ask (below) |
| Fixtures/seed data/SQL dumps that may hold real people | `check`, then ask |
| Ordinary source code, configs without contacts, docs about the codebase | Just read it, no doccloak |
| .env, *.key, *.pem, *.pfx, credential stores | Never open, mention once what/where |

`check` only reports counts, so it is safe to run before asking. If `total` is 0 and nothing else
points at sensitive content, read the file normally.

Otherwise tell the user what `check` found (file, count, types) and ask whether to read it
anonymized through DocCloak. If the user or their organization gave a data policy, follow its
wording and rules for this question. After a "yes" for this kind of data, don't ask again in this
conversation.

DocCloak hides who and where (people, companies, contact data, IDs, IBAN, IPs, part of the secrets).
It does NOT hide what: prices and margins (only partly, as CURRENCY), technical content, contract
terms, drawings. Confidential content of that kind still needs the user's go-ahead on its own;
redaction doesn't replace it.

## Reading

Use one map per task, e.g. `~/.doccloak/maps/<short-task-name>.json`, and reuse it for every file
of that task: the same person or company keeps the same placeholder across files.

```
node "$CLI" redact "<file>" --map ~/.doccloak/maps/<task>.json
```

Work with the stdout text. Refer to people and companies by their placeholder in your answers.

## Writing new text (mail draft, summary, report)

1. Write the draft with placeholders to a scratch file (not the repo).
2. `node "$CLI" restore <draft> --map <map> --out <target path the user wants>`
3. Check stderr: `unresolved placeholders: none`. Anything else -> you used a placeholder that isn't
   in the map; fix the draft, don't guess the original.
4. Tell the user where the restored file is. Don't open it.

## Editing an existing file

1. `node "$CLI" redact "<file>" --map <map> --out <scratch dir>/<name>.redacted.<ext>`
2. Edit only that copy.
3. `node "$CLI" restore <copy> --map <map> --out "<file>"` (overwrites the original with the edited
   version, originals put back).
4. Verify without reading content: `git diff --stat -- "<file>"` and the unresolved count. Don't run a
   plain `git diff` on it, that prints the original lines.

In code a placeholder can cover more than the value, e.g. `API_KEY = "sk-..."` becomes `[SECRET_1]"`.
That is expected; restore puts it back exactly. Don't "fix" the syntax around placeholders.

## Word list and ignore list

Models miss bare customer names in code strings, short first names ("Ad") and lowercase names
("henk"). Fix with the word list, `~/.doccloak/dictionary.txt`: one term per line, case-insensitive
whole words, prefix `=` for case-sensitive (`=Ad`). `~/.doccloak/ignore.txt` lists terms that must
never be replaced. When the user names customers or colleagues that keep slipping through, offer to
add them. Only add terms the user typed in chat themselves.

## Cleanup

Map files hold every original value. When the user is done with a task, offer to delete its map:
`rm ~/.doccloak/maps/<task>.json`. After that, restore is no longer possible.

## Options

`--model` default `bardsai` (BardS.ai EU PII v1, the web app's default). `--region` default `all`
(every country's regex rules) unless `DOCCLOAK_REGION` is set; pass a country code (`nl`, `de`,
`gb`, ...) when the text's country is known, its ID and postcode rules are more precise.
