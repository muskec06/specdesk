// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Questions of a route to other servers (D-422). Only those app.yaml names are asked, below their
 * address; keys come from the environment and stand in no error, answer or log.
 */
import type { ServerDef, SpecModel } from '@specdesk/spec';
import { checkHost } from '../notify/webhook.js';

/** What `ctx.ask` takes beside the name of the server. */
export interface AskRequest {
  /** Below the `url` of the server, like `/notices`. */
  path?: string;
  query?: Record<string, string | number | boolean | null | undefined>;
  /** POST when there is a body, else GET; a route with `method: get` asks with GET alone. */
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
}

/**
 * Why there is no answer: it took too long, the server cannot be reached, it answered something else
 * than 2xx (`status`) or what nobody can read, or this server has no address or key for it.
 */
export type AskReason = 'late' | 'gone' | 'status' | 'wrong' | 'setup';

const SAID: Record<Exclude<AskReason, 'status'>, string> = {
  late: 'did not answer in time',
  gone: 'cannot be reached',
  wrong: 'gave an answer that cannot be read',
  setup: 'is not set up here',
};

/** Another server did not answer as it should. `said` is for who asks, the message for the log. */
export class AskFault extends Error {
  readonly said: string;
  /** What came with a `status`; left out of logs, which print the fields of an error. */
  declare readonly answer: unknown;
  constructor(
    readonly server: string,
    readonly reason: AskReason,
    detail?: string,
    readonly status?: number,
    answer?: unknown,
  ) {
    const said = `${server} ${reason === 'status' ? `answered ${status}` : SAID[reason]}`;
    super(detail ? `${said}: ${detail}` : said);
    this.name = 'AskFault';
    this.said = said;
    Object.defineProperty(this, 'answer', { value: answer, enumerable: false });
  }
}

export interface Question {
  method: string;
  /** Checked: below the address of the server. */
  path: string;
  query: [string, string][];
  /** JSON. */
  body?: string;
}
/** Brings a question to a server and gives its answer; throws an AskFault. */
export type AskSender = (server: ServerDef, q: Question, stop: AbortSignal) => Promise<unknown>;

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** `ctx.ask`: what the function wrote, checked and given to `send`. */
export function createAsk(
  model: SpecModel,
  send: AskSender | undefined,
  stop: AbortSignal,
  reads: boolean,
): (server: string, request?: AskRequest) => Promise<unknown> {
  const servers = model.app.servers ?? [];
  return async (name, request = {}) => {
    const at = `ctx.ask('${name}')`;
    const server = servers.find((s) => s.name === name);
    if (!server)
      throw new Error(`${at}: no such server; servers: ${servers.map((s) => s.name).join(', ')}`);
    const { path = '', query = {}, body } = request;
    const method = request.method ?? (body === undefined ? 'GET' : 'POST');
    if (!METHODS.includes(method)) throw new Error(`${at}: method is ${METHODS.join(', ')}`);
    if (reads && method !== 'GET')
      throw new Error(`${at}: a route with method: get asks with GET; make it method: post`);
    if (method === 'GET' && body !== undefined) throw new Error(`${at}: a GET has no body`);
    // A path with a value of the caller must not lead to another place of the server.
    if ((path && !path.startsWith('/')) || /[?#\\]/.test(path) || hasDots(path))
      throw new Error(
        `${at}: path begins with / and has no ?, # or ..; values go through encodeURIComponent or query`,
      );
    if (!send) throw new AskFault(name, 'setup', 'nothing asks other servers here');
    return send(
      server,
      {
        method,
        path,
        query: Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null)
          .map(([k, v]) => [k, String(v)]),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      stop,
    );
  };
}

/** `..` and `.` also as an address reads them: `%2e%2e`. */
const hasDots = (path: string): boolean =>
  path.split('/').some((p) => /^(?:\.|%2e){1,2}$/i.test(p));

/** Bytes of an answer that are read. */
const ANSWER_MAX = 5_000_000;

export interface AskOptions {
  /** Where `${NAME}` comes from (default process.env). */
  env?: Record<string, string | undefined>;
  /** Private and loopback addresses too: WEBHOOK_ALLOW_PRIVATE. */
  allowPrivate?: boolean;
  fetch?: typeof fetch;
}

/** The `${NAME}` of a server that the environment does not have. */
export function missingEnv(s: ServerDef, env: Record<string, string | undefined>): string[] {
  const text = [s.url, ...Object.values(s.headers)].join(' ');
  const names = [...text.matchAll(/\$\{([A-Z][A-Z0-9_]*)\}/g)].map((m) => m[1]!);
  return [...new Set(names)].filter((n) => !env[n]);
}

/** Asks over HTTP. */
export function createAskSender(opts: AskOptions = {}): AskSender {
  const env = opts.env ?? process.env;
  const doFetch = opts.fetch ?? fetch;
  const fill = (text: string) =>
    text.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (_, n: string) => env[n] ?? '');
  return async (server, q, stop) => {
    const no = (reason: AskReason, detail?: string) => new AskFault(server.name, reason, detail);
    const missing = missingEnv(server, env);
    if (missing.length) throw no('setup', `${missing.join(', ')} is not set`);
    let url: URL;
    let headers: Headers;
    try {
      url = new URL(fill(server.url).replace(/\/+$/, '') + q.path);
      // From the environment too: what comes after would be lost or go elsewhere.
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash)
        throw new Error();
      for (const [k, v] of q.query) url.searchParams.append(k, v);
      headers = new Headers({ accept: 'application/json', 'user-agent': 'specdesk' });
      for (const [k, v] of Object.entries(server.headers)) headers.set(k, fill(v).trim());
      if (q.body !== undefined) headers.set('content-type', 'application/json');
    } catch {
      // What went wrong is not told: it can hold the key.
      throw no('setup', 'its address or a header cannot be used');
    }
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), server.timeout);
    const signal = AbortSignal.any([late.signal, stop]);
    try {
      return await within(signal, async () => {
        if (!opts.allowPrivate)
          await checkHost(url).catch((e: unknown) => {
            const code = (e as { code?: string }).code;
            throw code ? no('gone', code) : no('setup', (e as Error).message);
          });
        const res = await doFetch(url, {
          method: q.method,
          headers,
          redirect: 'manual',
          signal,
          ...(q.body === undefined ? {} : { body: q.body }),
        });
        return await read(server.name, res);
      });
    } catch (e) {
      if (signal.aborted)
        throw no('late', late.signal.aborted ? `${server.timeout} ms` : undefined);
      if (e instanceof AskFault) throw e;
      // `fetch failed` says nothing; its cause has a code, and no header.
      const code = (e as { cause?: { code?: unknown } }).cause?.code;
      throw no('gone', typeof code === 'string' ? code : undefined);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Looking up a name does not listen to a signal. */
function within<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((ok, bad) => {
    const stop = () => bad(new Error('stopped'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    fn()
      .then(ok, bad)
      .finally(() => signal.removeEventListener('abort', stop));
  });
}

async function read(name: string, res: Response): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (res.body ?? []) as AsyncIterable<Uint8Array>) {
    size += part.length;
    // Leaving the loop lets go of the connection.
    if (size > ANSWER_MAX) throw new AskFault(name, 'wrong', `more than ${ANSWER_MAX} bytes`);
    parts.push(part);
  }
  const text = Buffer.concat(parts).toString('utf8');
  let answer: unknown = text || null;
  let bad = false;
  if (text && /\bjson\b/.test(res.headers.get('content-type') ?? ''))
    try {
      answer = JSON.parse(text);
    } catch {
      bad = true;
    }
  // A redirect too: it could lead to a place app.yaml does not name.
  if (!res.ok) throw new AskFault(name, 'status', undefined, res.status, answer);
  if (bad) throw new AskFault(name, 'wrong', 'no JSON');
  return answer;
}

/**
 * Answers for tests and trials, without a network: by server, or by server and question
 * (`maker GET /notices`). `{ "$fails": "late" | "gone" | "wrong" | 503 }` is no answer.
 */
export function givenAnswers(answers: Record<string, unknown>): AskSender {
  return async (server, q) => {
    const keys = [`${server.name} ${q.method} ${q.path}`, server.name];
    const key = keys.find((k) => Object.hasOwn(answers, k));
    if (key === undefined)
      throw new AskFault(server.name, 'setup', `no answer is given for '${keys[0]}'`);
    const a = answers[key];
    const fails = (a as { $fails?: unknown } | null)?.$fails;
    if (fails === undefined) return structuredClone(a);
    if (typeof fails === 'number') throw new AskFault(server.name, 'status', undefined, fails);
    const reason = (['late', 'gone', 'wrong'] as const).find((r) => r === fails);
    if (!reason) throw new Error(`$fails of '${key}' is late, gone, wrong or a status like 503`);
    throw new AskFault(server.name, reason);
  };
}
