// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rows out of a running server and into it, and a value of a signal to it (faz-36/03a, 37/03). */
import { createWriteStream, readFileSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { formatDiagnostic, loadSpecDir, type Block, type SignalDef } from '@specdesk/spec';
import { atServer, find, originOf, Refused } from './data-record.js';
import type { CliResult } from './index.js';

const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });
const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `data: ${message}\n  hint: run 'specdesk data --help'`,
});

/** What is wrong with a server and its key as they were given. */
export const badServer = (server: string, token: string | undefined): string | undefined =>
  !/^https?:\/\/[^/]/.test(server)
    ? `'${server}' is not an address`
    : token
      ? undefined
      : '--server needs an API key in SPECDESK_TOKEN';

async function ask(
  url: string,
  token: string,
  body?: string | Uint8Array<ArrayBuffer>,
  type = 'application/json',
): Promise<Response> {
  return fetch(url, {
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': type }),
    },
    ...(body === undefined ? {} : { method: 'POST', body }),
  }).catch(() => {
    throw new Refused(`no answer from ${originOf(url)}`);
  });
}

type Errors = { errors?: { target: string; code: string; message: string }[] };
/** What a server says is shown in a terminal: it does not get to steer it. */
const told = (body: Errors, status: number): string =>
  body.errors
    ?.map((e) => `${e.target} ${e.code} ${e.message}`.replace(/\p{Cc}/gu, ' '))
    .join('\n') ?? `the server answered ${status}`;

const base = (server: string) => `${server.replace(/\/+$/, '')}/api/v1`;

/** `specdesk data export ... --server <url>`: the same file as the browser gets. */
export async function exportFromServer(
  server: string,
  token: string,
  object: string,
  v: {
    filter: string;
    format: string;
    columns?: string;
    lines?: string;
    names: boolean;
    lang: string;
    out?: string;
  },
): Promise<CliResult> {
  const q = new URLSearchParams(v.filter);
  q.set('format', v.format);
  q.set('lang', v.lang);
  if (v.names) q.set('headers', 'names');
  if (v.columns) q.set('columns', v.columns);
  if (v.lines) q.set('_lines', v.lines);
  try {
    const res = await ask(`${base(server)}/${encodeURIComponent(object)}?${q.toString()}`, token);
    if (!res.ok || !res.body)
      return fail(told((await res.json().catch(() => ({}))) as Errors, res.status));
    if (v.out === undefined) {
      // `text()` would drop the mark at the beginning that tells Excel of UTF-8.
      const all = Buffer.from(await res.arrayBuffer()).toString('utf8');
      return { code: 0, stdout: all.trimEnd(), stderr: '' };
    }
    let size = 0;
    // What is there already stays until all of the new one is here.
    const part = `${v.out}.part`;
    const file = createWriteStream(part);
    try {
      await pipeline(
        Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
        async function* (parts: AsyncIterable<Uint8Array>) {
          for await (const p of parts) {
            size += p.length;
            yield p;
          }
        },
        file,
      );
      await rename(part, v.out);
    } catch (e) {
      // Half a file looks like a whole one.
      await rm(part, { force: true }).catch(() => undefined);
      if (/^(open|write|rename)$/.test((e as NodeJS.ErrnoException).syscall ?? ''))
        return fail(`cannot write ${v.out}: ${(e as Error).message}`);
      return fail(`the answer of ${server} was cut off; nothing written`);
    }
    return { code: 0, stdout: `wrote ${v.out} (${size} bytes)`, stderr: '' };
  } catch (e) {
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** `specdesk data import ... --server <url>`: all rows or none, as in the browser. */
export async function importAtServer(
  server: string,
  token: string,
  object: string,
  path: string,
  v: {
    dryRun: boolean;
    upsert?: string;
    sheet?: string;
    underWay?: boolean;
    columns?: Record<string, null>;
  },
): Promise<CliResult> {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch {
    return fail(`${path} IM006 cannot read the file`);
  }
  const q = new URLSearchParams({ file: basename(path) });
  if (v.dryRun) q.set('dry_run', 'true');
  if (v.upsert) q.set('upsert', v.upsert);
  if (v.sheet) q.set('sheet', v.sheet);
  if (v.underWay) q.set('under_way', 'true');
  const excel = bytes.subarray(0, 2).toString('latin1') === 'PK';
  try {
    const res = await ask(
      `${base(server)}/${encodeURIComponent(object)}/_import?${q.toString()}`,
      token,
      v.columns
        ? JSON.stringify({
            ...(excel ? { xlsx: bytes.toString('base64') } : { csv: bytes.toString('utf8') }),
            columns: v.columns,
          })
        : new Uint8Array(bytes),
      v.columns ? 'application/json' : excel ? XLSX : 'text/csv',
    );
    const body = (await res.json().catch(() => ({}))) as Errors & {
      data?: { ok: boolean; text: string };
    };
    if (!res.ok || !body.data) return fail(told(body, res.status));
    const stdout = body.data.text.replace(/[^\P{Cc}\n]/gu, ' ');
    return { code: body.data.ok ? 0 : 1, stdout, stderr: '' };
  } catch (e) {
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}

/** Every block of a page, also those in groups and tabs. */
const blocksOf = (blocks: readonly Block[]): Block[] =>
  blocks.flatMap((b) => [
    b,
    ...('blocks' in b ? blocksOf(b.blocks) : []),
    ...('tabs' in b ? b.tabs.flatMap((x) => blocksOf(x.blocks)) : []),
  ]);

/**
 * `specdesk data silence`: others read who silenced an alert, so a person does it and no key
 * (as the API has it, D-345); it says where.
 */
export async function silenceCommand(
  args: readonly string[],
  server: string | undefined,
  token: string | undefined,
): Promise<CliResult> {
  const [dir, name, ref, ...extra] = args;
  if (!dir || !name || !ref || extra.length)
    return usage('data silence needs <dir> <signal or object> <record or key>');
  const bad = server === undefined ? undefined : badServer(server, token);
  if (bad) return usage(bad);
  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) return fail(diagnostics.map(formatDiagnostic).join('\n'));
  const signals = model.app.signals ?? [];
  const signal = signals.find((s) => s.name === name);
  const object = model.objects.find((o) => o.name === (signal ? signal.of : name));
  if (!signals.some((s) => (signal ? s === signal : s.of === object?.name) && s.alerts?.length))
    return fail(
      `${name} SG001 no signal or object with alerts '${name}'\n  hint: signals: ${
        signals
          .filter((s) => s.alerts?.length)
          .map((s) => s.name)
          .join(', ') || 'none'
      }`,
    );
  const site = server?.replace(/\/+$/, '') ?? '';
  const refused = (where: string) =>
    fail(`${name} AU014 a person silences alerts, no command and no key: ${where}`);
  if (!object) {
    const pages = (model.pages ?? []).filter((p) =>
      blocksOf(p.blocks).some((b) => 'signal' in b && b.signal === name),
    );
    const at = pages.map((p) => `${site}/p/${p.name}`).join(' or ');
    return refused(at ? `beside '${ref}' on ${at}` : `no page shows '${name}'`);
  }
  if (server === undefined) return refused(`on the page of ${object.name} ${ref}`);
  try {
    const doc = await find(atServer(server, token!, object.name), object, ref);
    if (typeof doc === 'string') return fail(doc);
    return refused(`${site}/${object.name}/${doc.id}`);
  } catch (e) {
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}

/** The value as the signal wants it; the server says what is wrong with others. */
const typed = (def: SignalDef, text: string): unknown =>
  (def.type === 'int' || def.type === 'decimal') &&
  text.trim() !== '' &&
  !Number.isNaN(Number(text))
    ? Number(text)
    : def.type === 'bool' && /^(true|false)$/.test(text)
      ? text === 'true'
      : text;

/** `specdesk data send <dir> <signal> <record|key> <value> --server <url>`. */
export async function sendCommand(
  args: readonly string[],
  server: string | undefined,
  token: string | undefined,
): Promise<CliResult> {
  const [dir, signal, ref, value, ...extra] = args;
  if (!dir || !signal || !ref || value === undefined || extra.length)
    return usage('data send needs <dir> <signal> <record or key> <value>');
  if (server === undefined)
    return usage('data send needs --server <url>: live values are in the memory of a server');
  const bad = badServer(server, token);
  if (bad) return usage(bad);
  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) return fail(diagnostics.map(formatDiagnostic).join('\n'));
  const signals = model.app.signals ?? [];
  const def = signals.find((s) => s.name === signal);
  if (!def)
    return fail(
      `${signal} SG001 no signal '${signal}'\n  hint: signals: ${signals.map((s) => s.name).join(', ') || 'none'}`,
    );
  try {
    let key = ref;
    let of = '';
    if (def.of !== undefined) {
      const object = model.objects.find((o) => o.name === def.of)!;
      const doc = await find(atServer(server, token!, object.name), object, ref);
      if (typeof doc === 'string') return fail(doc);
      key = doc.id;
      of = `${object.name} ${doc.record_name === doc.id ? ref : doc.record_name}`;
    }
    const res = await ask(
      `${base(server)}/_signals`,
      token!,
      JSON.stringify({ values: [{ signal, key, value: typed(def, value) }] }),
    );
    const body = (await res.json().catch(() => ({}))) as Errors;
    if (!res.ok || body.errors) return fail(told(body, res.status));
    return { code: 0, stdout: `${signal} of ${of || key} is ${value}`, stderr: '' };
  } catch (e) {
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}
