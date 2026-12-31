// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  DataError,
  createPlatform,
  databaseFull,
  createSecondStep,
  createSessions,
  createEraser,
  createEmailRules,
  createKeeping,
  createTakeOuts,
  type TakeOutOptions,
  createPersonalData,
  createRateStore,
  createRecordService,
  type Hooks,
  type PdfRenderer,
  createSavedFilters,
  type SavedFilterInput,
  type ViewColumn,
  type Density,
  createComments,
  createAssignments,
  createProposals,
  createCalendarFeeds,
  createImports,
  createStandIns,
  createOpenWatches,
  myApprovals,
  myWork,
  createTimeline,
  createFileService,
  renamedObjects,
  storeWithNames,
  type FileStore,
  createInbox,
  readableNotices,
  createNotifier,
  ADMIN_ROLE,
  createOrganisations,
  createSendings,
  createPeople,
  createRepeats,
  createReportMails,
  emailChannel,
  type NoticeWords,
  type SayAlert,
  inAppChannel,
  parseAggregate,
  runReport,
  parseQuery,
  exportRows,
  exportXlsx,
  importFile,
  type ImportOptions,
  formatImport,
  EXPORT_FORMATS,
  type ExportFormat,
  LIST_LIMIT,
  type ListQuery,
  SEARCH_LIMIT,
  searchApp,
  type QueryIssue,
  type Ctx,
  type Db,
  type Doc,
  type TokenKind,
  createLiveHub,
  createSignalAlerts,
  createSignalHub,
  REPORT_FORMATS,
  type ReportFormat,
  rowTexts,
  type LiveHub,
  limitedRows,
  withTimeLimit,
} from '@specdesk/core';
import { Answers, holding, PARTS, type AnswerLimits } from './answers.js';
import {
  DEFAULT_MAX_FILE_SIZE,
  localDate,
  modelFor,
  PRINT_MAX,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { Readable } from 'node:stream';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  FEED_ENTRIES,
  calendarFeedRoutes,
  feedEntries,
  feedQueries,
  labelOf,
  toIcs,
} from './calendar-feeds.js';
import { liveRoute } from './live.js';
import { signalRoutes } from './signals.js';
import { addressKey, formRoutes, type FormLimits } from './forms.js';
import { LOGIN_LIMIT, LoginLimiter, PUBLIC_ROUTES, authRoutes, cookie, signedIn } from './auth.js';
import { OidcClient, oidcRoutes, type OidcOptions } from './oidc.js';
import { RequestMetrics, metricsRoute, type MetricsOptions } from './metrics.js';
import { parseTraceparent, type Span, type Tracer } from './tracing.js';
import { LIVE_TICKET_SECONDS, SESSION_TTL_SECONDS } from '@specdesk/core';
import {
  API_PREFIX,
  APP_ASSETS,
  APP_COMPONENTS,
  PACKAGE_ASSETS,
  SESSION_COOKIE,
  XLSX_TYPE,
} from './constants.js';
import {
  ICON_PATH,
  MANIFEST_PATH,
  NOT_PAGES,
  PREVIEW_PAGE,
  SHELL_HEADER,
  WORKER_PATH,
  buildShell,
  type Shell,
} from './pwa.js';
import { acceptedLang } from './accept-language.js';
import { ApiError, QueryError, toHttp, type IssueWords } from './errors.js';
import { databaseRoom } from './room.js';
import { toOpenApi } from './openapi.js';
import { fileRoutes } from './files.js';
import { studioRoutes, type StudioOptions } from './studio.js';
import { KeyRateLimiter, integrationRoutes } from './integrations.js';
import { organisationRoutes } from './organisation.js';
import { peopleRoutes } from './people.js';
import { emailRuleRoutes } from './email-rules.js';
import { historyCheckRoutes } from './history-check.js';
import { keepingRoutes } from './keeping.js';
import { confirmRoutes, createConfirm, needConfirmed } from './confirm.js';
import { takeOutRoutes } from './take-outs.js';
import { personalRoutes } from './personal.js';
import { accountRoutes } from './account.js';
import { SET_UP_ROUTES, secondStepRoutes } from './second-step.js';
import { repeatRoutes } from './repeats.js';
import { silenceRoutes } from './silence.js';
import { sendingRoutes } from './sendings.js';
import { reportMailRoutes } from './report-mails.js';
import { moveSignals } from './demo-signals.js';
import { DEMO_MAX_UPLOAD, demoRoutes, type DemoOptions } from './demo.js';

export interface ServerOptions {
  db: Db;
  model: SpecModel;
  /** Also queue notifications as emails in sd_core.outbox (no sender is wired; D-076). */
  emailOutbox?: boolean;
  /** Puts the platform's own notices in the words of who gets the email (faz-29/04). */
  noticeWords?: NoticeWords;
  /** Words of a refusal for a person, sent as `text` beside its `message` (faz-39/02a). */
  issueWords?: IssueWords;
  /** Puts alerts of signals in words (D-340). */
  alertWords?: SayAlert;
  /** Password links go out by email: a sender and a public address are set (faz-20/02a). */
  emailLinks?: boolean;
  /** JSON request logs at this level (D-119): method, path, status, time; no bodies, queries or headers. Off when unset. */
  logLevel?: 'silent' | 'error' | 'warn' | 'info' | 'debug';
  /** Log destination (tests); stdout by default. */
  logStream?: { write(line: string): void };
  /** Trust X-Forwarded-* headers from a proxy (Fastify trustProxy). */
  trustProxy?: boolean | number | string;
  /** Always mark the session cookie Secure (PUBLIC_URL is https). */
  secureCookies?: boolean;
  /** Encrypts the secrets of authenticator apps (faz-26/01); unset: no second step. */
  secretKey?: string;
  /** Version shown by /_health. */
  version?: string;
  /** Demo mode (D-123): one-click demo sign-in, write limit, upload cap, no keys. */
  demo?: DemoOptions;
  /** Milliseconds a statement of a request may take, ten times that for reports; 0: no limit (D-342). */
  queryTimeout?: number;
  /** Answers on their way to those who do not read them (D-342). */
  answers?: Partial<AnswerLimits>;
  /** Login failure limiter; one per server by default. */
  limiter?: LoginLimiter;
  /** Per-key request limiter (faz-11/03b); one per server by default. */
  keyLimiter?: KeyRateLimiter;
  /** Built UI (packages/ui/dist-app) served at `/` with SPA fallback; off when unset. */
  uiDir?: string;
  /** Resolved hooks of the app (loadHooks, D-064). */
  hooks?: Hooks;
  /** Spec editing for the studio (`serve --studio`, D-091); off when unset. */
  studio?: StudioOptions;
  /** Where attachment files are stored (D-103); the file routes are off when unset. */
  files?: FileStore;
  /** Lets admins take everything out as a file (D-272); needs `files`. */
  takeOut?: Pick<TakeOutOptions, 'app' | 'specdesk'>;
  /** Renders print formats as PDF (D-113); `GET /<object>/<id>/pdf` and hook attachPdf are off when unset. */
  pdf?: PdfRenderer;
  /** A report as a file; `GET /_reports/<object>/<view>?format=xlsx|pdf` is off when unset. */
  reportFile?: ReportFile;
  /** The app's `assets/` folder (company logo, D-111), served at /_app-assets/; off when unset. */
  assetsDir?: string;
  /** assets/ folders of used packages, served at /_pkg-assets/<name>/ (faz-10/05). */
  packageAssets?: { name: string; dir: string }[];
  /** Bundled component views (components.js/.css), served at /_app-components/; off when unset. */
  componentsDir?: string;
  /** Sign-in with an OpenID Connect provider (faz-13/01); off when unset. */
  oidc?: OidcOptions;
  /** false: POST /_auth/login is refused (PASSWORD_LOGIN=false). */
  passwordLogin?: boolean;
  /** Limits of public forms (faz-21/04a); see FORM_LIMITS. */
  formLimits?: Partial<FormLimits>;
  /** Prometheus metrics at GET /metrics (METRICS=true, faz-13/03a); off when unset. */
  metrics?: MetricsOptions;
  /** OpenTelemetry tracing (faz-13/03b): request and database spans; off when unset. */
  tracer?: Tracer;
  /** Live update fan-out (faz-15/04a); one per server, listening on `db`, by default. */
  live?: LiveHub;
  /** Seconds between SSE keep-alive comments (default 25). */
  liveHeartbeat?: number;
}

/** A caller's request id is kept when it is short and plain; otherwise a new one is made. */
export function requestId(header: unknown): string {
  return typeof header === 'string' && /^[\w.:-]{1,64}$/.test(header) ? header : randomUUID();
}

declare module 'fastify' {
  interface FastifyRequest {
    ctx: Ctx;
    auth: { tokenId: string; kind: TokenKind; needsSecondStep?: boolean };
  }
}

/** Token from `Authorization: Bearer <token>` or the session cookie. */
function tokenOf(req: FastifyRequest): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * A write signed by the session cookie but sent from another site (faz-14/03a): browsers
 * say so in Sec-Fetch-Site; older ones only send Origin. Bearer tokens are never sent by a
 * browser on its own, so they are not checked.
 */
export function crossSiteWrite(req: FastifyRequest): boolean {
  if (!UNSAFE.has(req.method) || req.headers.authorization?.startsWith('Bearer ')) return false;
  if (!(req.headers.cookie ?? '').includes(`${SESSION_COOKIE}=`)) return false;
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string') return site !== 'same-origin' && site !== 'none';
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    // URL drops a default port (:80, :443) on both sides.
    return new URL(origin).host !== new URL(`${req.protocol}://${req.host}`).host;
  } catch {
    return true;
  }
}

/**
 * Policy of the served UI pages (faz-14/03b): code, styles, fonts and requests from this server
 * only; inline styles for the theme and React style props; no framing, plugins or foreign forms.
 */
export const UI_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** That page may be framed by this server's own pages, and by nobody else. */
const PREVIEW_CSP = UI_CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'");

/** Version from the body or an `If-Match: "<n>"` header. */
function versionOf(req: FastifyRequest, body: Record<string, unknown>): number | undefined {
  if (typeof body['version'] === 'number') return body['version'];
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(String(req.headers['if-match'] ?? '').trim());
  return m ? Number(m[1]) : undefined;
}

/** Columns and density of a saved view as sent (null clears them); checked by the service. */
function viewPart(b: Record<string, unknown>): Pick<SavedFilterInput, 'columns' | 'density'> {
  const out: Pick<SavedFilterInput, 'columns' | 'density'> = {};
  if (b['columns'] !== undefined) out.columns = b['columns'] as (ViewColumn | string)[] | null;
  if (b['density'] !== undefined) out.density = b['density'] as Density | null;
  return out;
}

function bodyObject(req: FastifyRequest): Record<string, unknown> {
  const b = req.body;
  if (b === null || typeof b !== 'object' || Array.isArray(b)) {
    throw new ApiError('body', 'AP001', 'body must be a JSON object');
  }
  return b as Record<string, unknown>;
}

function sendDoc(reply: FastifyReply, doc: Doc, status = 200): FastifyReply {
  return reply.code(status).header('etag', `"${doc.version}"`).send({ data: doc });
}

/** A Fastify app serving one app spec as a REST API (D-032). */
/** The file of an import, alone or with the fields and options chosen for its columns and cells. */
const XLSX = XLSX_TYPE;
/** Makes the file of a report with the rights of `ctx`. */
export type ReportFile = (
  db: Db,
  ctx: Ctx,
  report: { object: string; view: string; query: string },
  o: { format: ReportFormat; lang: string | null; paper?: 'A4' | 'Letter' },
) => Promise<Buffer>;
const EXPORT_TYPES: Record<ExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
  xlsx: XLSX,
};

/** The file of an import: as it is, or in JSON with the chosen columns and values. */
function importBody(
  body: unknown,
): { data: string | Buffer } & Pick<ImportOptions, 'columns' | 'values'> {
  if (typeof body === 'string' || Buffer.isBuffer(body)) return { data: body };
  const map = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  const file = map(body) ? (body['xlsx'] ?? body['csv']) : undefined;
  if (!map(body) || typeof file !== 'string')
    throw new ApiError(
      'body',
      'AP001',
      'send the file (text/csv or .xlsx), or { csv | xlsx (base64), columns, values }',
    );
  const { columns, values } = body;
  if (
    columns !== undefined &&
    !(map(columns) && Object.values(columns).every((v) => v === null || typeof v === 'string'))
  )
    throw new ApiError('columns', 'AP001', 'columns: { <header>: <field> or null }');
  if (
    values !== undefined &&
    !(
      map(values) &&
      Object.values(values).every(
        (m) => map(m) && Object.values(m).every((v) => typeof v === 'string'),
      )
    )
  )
    throw new ApiError('values', 'AP001', 'values: { <field>: { <text>: <option> } }');
  return {
    data: body['xlsx'] === undefined ? file : Buffer.from(file, 'base64'),
    ...(columns ? { columns: columns as Record<string, string | null> } : {}),
    ...(values ? { values: values as Record<string, Record<string, string>> } : {}),
  };
}

/** Milliseconds a statement of a request may take, and how many times that for the long ones. */
const QUERY_MS = 30_000;
const LONG = 10;

/** Work that people wait for: reports, exports, prints, imports, take-outs, the studio. */
function takesLong(req: FastifyRequest): boolean {
  const route = req.routeOptions.url?.slice(API_PREFIX.length) ?? '';
  return (
    /^\/_(reports|admin|studio|proposals)\b|\/_(aggregate|imports|pdf)\b|\/pdf\b/.test(route) ||
    (route === '/:object' && (req.query as Record<string, unknown>)['format'] !== undefined)
  );
}

export async function createServer(opts: ServerOptions): Promise<FastifyInstance> {
  const { model, tracer } = opts;
  const db = tracer ? tracer.wrapDb(opts.db) : opts.db;
  const app = Fastify({
    // One text per parameter, the last one given; lists read the address themselves.
    routerOptions: {
      querystringParser: (s) => Object.fromEntries(new URLSearchParams(s)),
    },
    logger:
      opts.logLevel && opts.logLevel !== 'silent'
        ? {
            level: opts.logLevel,
            ...(opts.logStream ? { stream: opts.logStream } : {}),
            serializers: {
              req: (r: { method: string; url: string }) => ({
                method: r.method,
                path: r.url.split('?')[0],
              }),
              res: (r: { statusCode: number }) => ({ status: r.statusCode }),
            },
          }
        : false,
    // Every response carries x-request-id; logs name it reqId (faz-13/03a).
    genReqId: (req) => requestId(req.headers['x-request-id']),
    ...(opts.trustProxy === undefined
      ? {}
      : {
          trustProxy:
            typeof opts.trustProxy === 'number'
              ? (_addr: string, hop: number) => hop < (opts.trustProxy as number)
              : opts.trustProxy,
        }),
  });
  // Every answer: no MIME sniffing, no referrer to other sites; pages get the UI policy.
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'same-origin');
    if (
      !reply.hasHeader('content-security-policy') &&
      String(reply.getHeader('content-type') ?? '').startsWith('text/html')
    ) {
      reply.header('content-security-policy', UI_CSP);
      reply.header('x-frame-options', 'DENY');
    }
    return payload;
  });
  const notifier = createNotifier(
    opts.emailOutbox ? [inAppChannel, emailChannel(opts.noticeWords)] : [inAppChannel],
  );
  const records = createRecordService(db, model, {
    notifier,
    ...(opts.hooks ? { hooks: opts.hooks } : {}),
    ...(opts.pdf ? { pdf: opts.pdf } : {}),
    ...(opts.files ? { files: opts.files } : {}),
  });
  const inbox = createInbox(db);
  const platform = createPlatform(db);
  const filters = createSavedFilters(db, model);
  const comments = createComments(db, model, { notifier });
  const assignments = createAssignments(db, model, { notifier });
  const repeats = createRepeats(db, model);
  const proposals = createProposals(db, model, {
    records: (tx) =>
      createRecordService(tx, model, {
        notifier,
        ...(opts.hooks ? { hooks: opts.hooks } : {}),
        ...(opts.pdf ? { pdf: opts.pdf } : {}),
        ...(opts.files ? { files: opts.files } : {}),
      }),
    comments: (tx) => createComments(tx, model, { notifier }),
    ...(opts.emailOutbox && opts.pdf
      ? { sendings: (tx: Db) => createSendings(tx, model, opts.pdf!) }
      : {}),
    notifier,
  });
  const timeline = createTimeline(db, model);
  const live = opts.live ?? createLiveHub(opts.db);
  /** Open SSE streams, ended when the server closes. */
  const streams = new Set<() => void>();
  app.addHook('onClose', async () => {
    for (const end of streams) end();
    if (!opts.live) await live.close();
    // First the hub: a look that waits for it ends at once.
    await signals.close();
    await alerts.close();
  });
  // From the start, not with the first who looks: a value sent now is not sent again.
  const alerts = createSignalAlerts(opts.db, model, {
    notifier,
    ...(opts.alertWords ? { say: opts.alertWords } : {}),
    onError: (e) => app.log.error(`alerts of signals: ${(e as Error).message}`),
  });
  const signals = createSignalHub(opts.db, model, records, { onValue: alerts.heard });
  signals.start();
  alerts.start(signals);
  if (opts.demo) {
    const still = moveSignals(signals, records, model, opts.demo.tenantId);
    app.addHook('onClose', async () => still());
  }
  const files = opts.files
    ? createFileService(model, records, storeWithNames(db, opts.files))
    : undefined;
  const objects = new Map(model.objects.map((o) => [o.name, o]));
  /** Addresses from before an object got another name (D-387). */
  let renamed: Record<string, string> = {};
  let renamesRead = false;
  const readRenames = async () => {
    if (renamesRead) return;
    renamed = await renamedObjects(db, model.app.name);
    renamesRead = true;
  };
  // A server starts without its database too; then the next who opens the app reads them.
  await readRenames().catch(() => undefined);
  const object = (name: string) => {
    const o = objects.get(name);
    if (!o) {
      const now = objects.has(renamed[name] ?? '') ? renamed[name] : undefined;
      throw new ApiError(
        name,
        'AP003',
        `object '${name}' is not in the spec`,
        now && `it is '${now}' now`,
      );
    }
    return o;
  };

  if (tracer) {
    const spans = new WeakMap<FastifyRequest, Span>();
    // Callback style: the rest of the request runs inside the span's async context.
    app.addHook('onRequest', (req, _reply, done) => {
      const span = tracer.start(
        req.method,
        'server',
        parseTraceparent(req.headers['traceparent']),
        { 'http.request.method': req.method, 'specdesk.request_id': req.id },
      );
      spans.set(req, span);
      tracer.enter(span, done);
    });
    app.addHook('onResponse', async (req, reply) => {
      const span = spans.get(req);
      if (!span) return;
      const route = req.routeOptions.url;
      span.name = route ? `${req.method} ${route}` : req.method;
      span.attributes['http.response.status_code'] = reply.statusCode;
      if (route) span.attributes['http.route'] = route;
      if (reply.statusCode >= 500) span.error = `HTTP ${reply.statusCode}`;
      tracer.end(span);
    });
  }
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });
  // The time a statement may take (D-342). Reading a body loses the async context: set it again.
  const queryMs = opts.queryTimeout ?? QUERY_MS;
  const limitOf = (req: FastifyRequest) => queryMs * (takesLong(req) ? LONG : 1);
  const limitTime = (req: FastifyRequest, _reply: FastifyReply, done: () => void) =>
    withTimeLimit(limitOf(req), done);
  app.addHook('onRequest', limitTime);
  app.addHook('preValidation', limitTime);
  const answers = new Answers(opts.answers);
  app.addHook('onSend', async (req, reply, payload) => {
    answers.watch(req, reply);
    return payload;
  });
  if (opts.metrics) {
    const requests = new RequestMetrics();
    app.addHook('onResponse', async (req, reply) => {
      requests.observe(
        req.method,
        req.routeOptions.url ?? 'unmatched',
        reply.statusCode,
        reply.elapsedTime / 1000,
      );
    });
    metricsRoute(app, db, requests, opts.metrics);
  }

  app.decorateRequest('ctx', null as unknown as Ctx);
  app.decorateRequest('auth', null as unknown as FastifyRequest['auth']);
  const room = databaseRoom(db);
  const langs = model.app.languages ?? ['en', 'tr'];
  /** Their choice, else what the browser asks for, else the first language of the app. */
  const langOf = (req: FastifyRequest): string =>
    (req.ctx as Ctx | null)?.lang ??
    acceptedLang(req.headers['accept-language'], langs) ??
    langs[0]!;
  /** Of `object`: the lines of an import name the field alone, those of its undo nothing. */
  const worded = <T extends { target?: string; code: string; message: string }>(
    errors: readonly T[],
    req: FastifyRequest,
    object?: string,
  ): (T & { text?: string })[] => {
    if (!opts.issueWords) return [...errors];
    const lang = langOf(req);
    return errors.map((i) => {
      const target = [object, i.target].filter(Boolean).join('.');
      const text = opts.issueWords!({ target, code: i.code, message: i.message }, lang);
      return text === undefined ? i : { ...i, text };
    });
  };
  app.setErrorHandler((e, req, reply) => {
    const { status, errors } = toHttp(e);
    if (status >= 500) req.log.error(e);
    room.met(e);
    return reply.code(status).send({ errors: worded(errors, req) });
  });
  const shell = opts.uiDir
    ? buildShell({
        model,
        uiDir: opts.uiDir,
        assetsDir: opts.assetsDir,
        componentsDir: opts.componentsDir,
      })
    : undefined;
  /** The app's page: always asked for again, so an upgrade is seen at once. */
  const page = (reply: FastifyReply, s: Shell) =>
    reply
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-cache')
      .header(SHELL_HEADER, s.version)
      .send(s.html);
  if (opts.uiDir && shell) {
    await app.register(fastifyStatic, {
      root: opts.uiDir,
      prefix: '/',
      wildcard: false,
      index: false,
      globIgnore: ['index.html'],
      cacheControl: false,
      // Names in assets/ carry a hash of their content.
      setHeaders: (res: unknown, path: string) => {
        const reply = res as { header(name: string, value: string): unknown };
        reply.header(
          'cache-control',
          /[/\\]assets[/\\]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
    app.get('/', (_req, reply) => page(reply, shell));
    // The studio draws an unsaved app's screens in a frame of its own page (faz-22/03b).
    if (opts.studio)
      app.get(PREVIEW_PAGE, (_req, reply) =>
        page(
          reply
            .header('content-security-policy', PREVIEW_CSP)
            .header('x-frame-options', 'SAMEORIGIN'),
          shell,
        ),
      );
    const own: [string, string, string][] = [
      [MANIFEST_PATH, 'application/manifest+json', shell.manifest],
      [WORKER_PATH, 'text/javascript; charset=utf-8', shell.worker],
      [ICON_PATH, 'image/svg+xml', shell.icon],
    ];
    for (const [path, type, body] of own)
      app.get(path, (_req, reply) =>
        reply.type(type).header('cache-control', 'no-cache').send(body),
      );
  }
  const assetDirs = [
    ...(opts.assetsDir ? [{ root: opts.assetsDir, prefix: `${APP_ASSETS}/` }] : []),
    ...(opts.packageAssets ?? []).map((p) => ({
      root: p.dir,
      prefix: `${PACKAGE_ASSETS}/${p.name}/`,
    })),
  ];
  for (const a of assetDirs) {
    // Images only (logos on print formats, icons); never scripts or pages.
    await app.register(fastifyStatic, {
      root: resolve(a.root),
      prefix: a.prefix,
      decorateReply: false,
      index: false,
      dotfiles: 'deny',
      allowedPath: (path) => /\.(png|jpe?g|svg|webp)$/i.test(path),
      // @fastify/static 11 passes the Fastify reply here, not the raw response.
      setHeaders: (res: unknown) => {
        const reply = res as { header(name: string, value: string): unknown };
        reply.header('x-content-type-options', 'nosniff');
        reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
      },
    });
  }
  if (opts.componentsDir) {
    // The app's own code, built by `specdesk serve` from components/ (D-153).
    await app.register(fastifyStatic, {
      root: resolve(opts.componentsDir),
      prefix: `${APP_COMPONENTS}/`,
      decorateReply: false,
      index: false,
      dotfiles: 'deny',
      allowedPath: (path) => /^\/?components\.(js|css)$/.test(path),
      setHeaders: (res: unknown) => {
        const reply = res as { header(name: string, value: string): unknown };
        if (shell) reply.header(SHELL_HEADER, shell.version);
      },
    });
  }
  app.setNotFoundHandler((req, reply) => {
    // Client-side routes of the UI: any other GET outside the API gets the app page.
    if (shell && req.method === 'GET' && !NOT_PAGES.some((p) => req.url.startsWith(p)))
      return page(reply, shell);
    const { status, errors } = toHttp(
      new ApiError(req.url, 'AP003', `no route ${req.method} ${req.url}`),
    );
    return reply.code(status).send({ errors: worded(errors, req) });
  });

  // Shared by every server process on this database (faz-13/04a).
  const rates = createRateStore(db);
  const keyLimiter = opts.keyLimiter ?? new KeyRateLimiter(Date.now, rates);
  const keepRate = async (
    { tokenId, rateLimit }: { tokenId: string; rateLimit?: number | undefined },
    reply: FastifyReply,
  ) => {
    if (!rateLimit) return;
    const wait = await keyLimiter.take(tokenId, rateLimit);
    if (wait <= 0) return;
    reply.header('retry-after', String(wait));
    throw new ApiError('token', 'AU007', `over ${rateLimit} requests a minute`);
  };
  const oidc = opts.oidc ? new OidcClient(opts.oidc) : undefined;
  const limiter = opts.limiter ?? new LoginLimiter(LOGIN_LIMIT, Date.now, rates);
  // With passwords only: whoever comes through a provider has its second step.
  const secondStep =
    opts.demo || opts.passwordLogin === false
      ? undefined
      : createSecondStep(db, {
          key: opts.secretKey,
          issuer: labelOf(model.app.label, 'en'),
          app: model.app.name,
        });
  const sessions = opts.demo
    ? undefined
    : createSessions(db, {
        app: model.app.name,
        label: (lang) => labelOf(model.app.label, lang),
        ...(model.app.languages?.[0] ? { lang: model.app.languages[0] } : {}),
        ...(model.app.timezone ? { timezone: model.app.timezone } : {}),
        mail: opts.emailLinks ?? false,
      });
  const studioRole = opts.studio ? (opts.studio.role ?? ADMIN_ROLE) : undefined;
  await app.register(
    async (api) => {
      api.addHook('onRequest', async (req, reply) => {
        if (crossSiteWrite(req))
          throw new ApiError('cookie', 'AU011', 'this request came from another site');
        if (PUBLIC_ROUTES.has(req.routeOptions.url?.slice(API_PREFIX.length) ?? '')) return;
        // EventSource cannot send a bearer token: /_live also takes a ticket (faz-16/04b).
        const ticket =
          req.routeOptions.url === `${API_PREFIX}/_live`
            ? (req.query as Record<string, unknown>)['ticket']
            : undefined;
        if (typeof ticket === 'string') {
          const tctx = await platform.resolveTicket(ticket);
          if (!tctx) throw new ApiError('ticket', 'AU013', 'live ticket is invalid or expired');
          // A ticket opens several streams: each counts as a request of its key.
          await keepRate(tctx, reply);
          req.ctx = {
            tenantId: tctx.tenantId,
            userId: tctx.userId,
            roles: tctx.roles,
            lang: tctx.lang ?? langOf(req),
            ...(tctx.limits ? { limits: tctx.limits } : {}),
            ...(tctx.agent ? { agent: true } : {}),
          };
          req.auth = { tokenId: tctx.tokenId, kind: tctx.kind };
          return;
        }
        const token = tokenOf(req);
        const ctx = token ? await platform.resolveToken(token) : undefined;
        if (!ctx)
          throw new ApiError('token', 'AU001', token ? 'token is invalid or expired' : 'no token');
        await keepRate(ctx, reply);
        req.ctx = {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          roles: ctx.roles,
          lang: ctx.lang ?? langOf(req),
          ...(ctx.limits ? { limits: ctx.limits } : {}),
          ...(ctx.agent ? { agent: true } : {}),
        };
        const needsSecondStep = ctx.needsSecondStep === true && secondStep?.available === true;
        req.auth = {
          tokenId: ctx.tokenId,
          kind: ctx.kind,
          ...(needsSecondStep ? { needsSecondStep } : {}),
        };
        // The organisation asks for a second step this person has not set up (faz-26/01).
        if (
          needsSecondStep &&
          !SET_UP_ROUTES.has(req.routeOptions.url?.slice(API_PREFIX.length) ?? '')
        )
          throw new ApiError('second_step', 'AU017', 'the organisation asks for a second step');
        if (sessions)
          await needConfirmed(req, req.routeOptions.url?.slice(API_PREFIX.length) ?? '', sessions);
        // An agent key reads; its only write is a proposal (faz-15/05a, D-176).
        if (
          ctx.agent &&
          req.method !== 'GET' &&
          req.method !== 'HEAD' &&
          req.routeOptions.url !== `${API_PREFIX}/_proposals` &&
          req.routeOptions.url !== `${API_PREFIX}/_live/ticket`
        )
          throw new ApiError('token', 'AU012', 'an agent key may not change data directly');
      });
      // Nobody is asked for in the public routes: their answers are small.
      const shared = opts.demo !== undefined;
      api.addHook('onRequest', async (req, reply) => {
        // A live stream is no answer to wait for; it has limits of its own.
        if (req.routeOptions.url !== `${API_PREFIX}/_live`) await answers.turn(req, reply, shared);
      });
      api.addHook('onSend', async (req, reply, payload) => {
        answers.send(req, reply, shared, payload);
        return payload;
      });
      if (opts.demo)
        demoRoutes(
          api,
          platform,
          { ...opts.demo, ...(model.app.role_labels ? { roleLabels: model.app.role_labels } : {}) },
          (req, token) => cookie(req, token, SESSION_TTL_SECONDS, opts.secureCookies ?? false),
          rates,
        );
      authRoutes(
        api,
        platform,
        limiter,
        studioRole,
        model.app.languages,
        opts.secureCookies ?? false,
        opts.demo !== undefined,
        opts.passwordLogin ?? true,
        opts.emailOutbox ?? false,
        secondStep,
        sessions,
        (e) => app.log.error(e),
      );
      if (oidc)
        oidcRoutes(
          api,
          platform,
          oidc,
          (req, token, maxAge) => cookie(req, token, maxAge, opts.secureCookies ?? false),
          opts.secureCookies ?? false,
          (e) => app.log.warn(`oidc: ${(e as Error).message}`),
          sessions,
        );
      if (opts.studio) studioRoutes(api, opts.studio);
      integrationRoutes(api, db, opts.demo !== undefined);
      personalRoutes(
        api,
        createPersonalData(db, model),
        createEraser(db, model, opts.files),
        opts.demo !== undefined,
      );
      historyCheckRoutes(api, db, model.app.name);
      keepingRoutes(api, createKeeping(db, model, opts.files), opts.demo !== undefined);
      emailRuleRoutes(
        api,
        createEmailRules(db, model, opts.emailOutbox ?? false),
        opts.demo !== undefined,
      );
      organisationRoutes(api, createOrganisations(db), opts.demo !== undefined);
      const people = createPeople(db, {
        model,
        mail: opts.emailLinks ?? false,
        passwords: opts.passwordLogin ?? true,
        extraRoles: studioRole === undefined ? [] : [studioRole],
      });
      if (secondStep) secondStepRoutes(api, secondStep, platform, people, limiter);
      const confirm =
        sessions &&
        createConfirm({
          platform,
          sessions,
          secondStep,
          limiter,
          passwordLogin: opts.passwordLogin ?? true,
        });
      if (sessions && confirm) confirmRoutes(api, confirm, sessions);
      if (confirm && opts.files && opts.takeOut)
        takeOutRoutes(api, {
          takeOuts: createTakeOuts(db, model, {
            files: opts.files,
            ...opts.takeOut,
            onError: (e) => app.log.error(e),
          }),
          confirm,
          app: model.app.name,
        });
      if (sessions)
        accountRoutes(api, sessions, platform, people, {
          passwordLogin: opts.passwordLogin ?? true,
          limiter,
          mail: opts.emailLinks ?? false,
        });
      peopleRoutes(api, people, {
        demo: opts.demo !== undefined,
        passwordLogin: opts.passwordLogin ?? true,
        limiter,
        onError: (e) => app.log.error(e),
        languages: model.app.languages ?? ['en', 'tr'],
      });

      // Liveness and readiness for containers (D-118): public, touches the database.
      const largest = Math.max(
        DEFAULT_MAX_FILE_SIZE,
        ...model.objects.flatMap((o) => o.fields.map((f) => f.max_size ?? 0)),
      );
      const health = {
        app: model.app.name,
        ...(opts.version ? { version: opts.version } : {}),
        objects: model.objects.length,
      };
      api.get('/_health', async (_req, reply) => {
        try {
          await db.query({ text: 'select 1', values: [] });
        } catch (e) {
          room.met(e);
          const database = databaseFull(e) ? 'no room' : 'unreachable';
          return reply.code(503).send({ status: 'down', ...health, database });
        }
        // Still 200: people can read, and another server would have the same full disk.
        const [database, disk] = await Promise.all([room.look(), opts.files?.fault?.(largest)]);
        const faults = { ...(database ? { database } : {}), ...(disk ? { files: disk } : {}) };
        return { status: database || disk ? 'limited' : 'ok', ...health, ...faults };
      });

      const openapi = new WeakMap<SpecModel, ReturnType<typeof toOpenApi>>();
      // The app as the caller sees it (D-196).
      api.get('/_spec', async (req) => {
        await readRenames();
        const seen = modelFor(model, req.ctx.roles);
        const old = Object.entries(renamed).filter(
          ([was, now]) => !objects.has(was) && seen.objects.some((o) => o.name === now),
        );
        return old.length
          ? { ...seen, app: { ...seen.app, renamed: Object.fromEntries(old) } }
          : seen;
      });
      // Name and theme for the login page (faz-12/01): public, nothing else of the spec.
      if (model.app.forms)
        api.register(
          formRoutes({
            model,
            platform,
            records,
            files,
            rates,
            limits: {
              ...(opts.demo ? { bytes: opts.demo.maxUpload ?? DEMO_MAX_UPLOAD } : {}),
              ...opts.formLimits,
            },
          }),
        );
      api.get('/_brand', async () => ({
        data: {
          label: model.app.label,
          ...(model.app.theme ? { theme: model.app.theme } : {}),
          ...(oidc ? { sso: { name: oidc.opts.name ?? 'SSO' } } : {}),
          ...(opts.passwordLogin === false ? { password: false } : {}),
          // "Forgot password?" needs somewhere to send the link.
          ...(opts.emailLinks && opts.passwordLogin !== false && !opts.demo
            ? { forgot: true }
            : {}),
        },
      }));
      api.get('/openapi.json', async (req) => {
        const seen = modelFor(model, req.ctx.roles);
        const doc = openapi.get(seen) ?? toOpenApi(seen);
        openapi.set(seen, doc);
        return doc;
      });

      // Saved list filters (D-053): the caller's own and the shared ones of an object.
      api.get<{ Querystring: { limit?: string; unread?: string } }>(
        '/_notifications',
        async (req) => {
          const limit = Number(req.query.limit);
          const rows = await inbox.list(req.ctx, {
            ...(Number.isFinite(limit) && req.query.limit !== undefined ? { limit } : {}),
            unread: req.query.unread === 'true',
          });
          return { data: await readableNotices(db, model, req.ctx, rows) };
        },
      );
      // A short-lived ticket for /_live?ticket= (faz-16/04b), for clients with a bearer token.
      api.post('/_live/ticket', async (req, reply) => {
        const ticket = await platform.liveTicket(req.auth.tokenId);
        if (!ticket) throw new ApiError('token', 'AU001', 'token is invalid or expired');
        reply.header('cache-control', 'no-store');
        return { data: { ticket, expires_in: LIVE_TICKET_SECONDS } };
      });
      liveRoute(api, {
        model,
        live,
        signals,
        streams,
        shared: opts.demo !== undefined,
        heartbeat: opts.liveHeartbeat ?? 25,
        contextOf: async (tokenId) => {
          const now = await platform.contextOf(tokenId);
          return now && !(now.needsSecondStep && secondStep?.available) ? now : undefined;
        },
      });
      if (model.app.signals?.length) signalRoutes(api, signals);
      api.get('/_notifications/count', async (req) => ({
        data: { unread: await inbox.unread(req.ctx) },
      }));
      api.post('/_notifications/read-all', async (req) => ({
        data: { read: await inbox.markAllRead(req.ctx) },
      }));
      api.post<{ Params: { id: string } }>('/_notifications/:id/read', async (req, reply) => {
        await inbox.markRead(req.ctx, req.params.id);
        return reply.code(204).send();
      });

      api.get<{ Querystring: { object?: string } }>('/_views/filters', async (req) => ({
        data: await filters.list(req.ctx, String(req.query.object ?? '')),
      }));
      api.post('/_views/filters', async (req, reply) => {
        const b = bodyObject(req);
        const f = await filters.create(req.ctx, {
          object: String(b['object'] ?? ''),
          name: String(b['name'] ?? ''),
          query: String(b['query'] ?? ''),
          ...(b['shared'] === undefined ? {} : { shared: b['shared'] as boolean }),
          ...viewPart(b),
        });
        return reply.code(201).send({ data: f });
      });
      api.patch<{ Params: { id: string } }>('/_views/filters/:id', async (req) => {
        const b = bodyObject(req);
        const patch: Partial<Omit<SavedFilterInput, 'object'>> = viewPart(b);
        if (b['name'] !== undefined) patch.name = String(b['name']);
        if (b['query'] !== undefined) patch.query = String(b['query']);
        if (b['shared'] !== undefined) patch.shared = b['shared'] as boolean;
        return { data: await filters.update(req.ctx, req.params.id, patch) };
      });
      // A user's default list view (faz-16/03a): any filter they see, or none.
      api.post<{ Params: { id: string } }>('/_views/filters/:id/default', async (req) => ({
        data: await filters.setDefault(req.ctx, req.params.id),
      }));
      api.delete<{ Querystring: { object?: string } }>('/_views/default', async (req, reply) => {
        await filters.clearDefault(req.ctx, String(req.query.object ?? ''));
        return reply.code(204).send();
      });
      api.delete<{ Params: { id: string } }>('/_views/filters/:id', async (req, reply) => {
        await filters.remove(req.ctx, req.params.id);
        return reply.code(204).send();
      });

      /** An object as the caller sees it: a message never names a field hidden from them. */
      const seenObject = (ctx: Ctx, name: string): ObjectDef => {
        object(name);
        return modelFor(model, ctx.roles).objects.find((o) => o.name === name)!;
      };
      const report = async (ctx: Ctx, of: string, name: string, query: URLSearchParams) => {
        const def = seenObject(ctx, of);
        const view = modelFor(model, ctx.roles).views?.find(
          (v) => v.object === def.name && v.name === name,
        );
        if (view?.type !== 'report')
          throw new ApiError(`${def.name}.${name}`, 'AP003', `no report '${name}' on ${def.name}`);
        const r = await runReport(
          records,
          ctx,
          def,
          view,
          query,
          undefined,
          modelFor(model, ctx.roles).objects,
        );
        if (Array.isArray(r)) throw new QueryError(r);
        return r;
      };
      // Calendars for other programs (faz-24/05); a demo gives out no lasting keys.
      if (!opts.demo)
        calendarFeedRoutes(api, createCalendarFeeds(db, model.app.name), {
          rates,
          address: (req) => addressKey(req.ip),
          empty: () => toIcs(labelOf(model.app.label, 'en'), []),
          read: async (ctx, f, req) => {
            const def = seenObject(ctx, f.object);
            const view = modelFor(model, ctx.roles).views?.find(
              (v) => v.object === def.name && v.name === f.view,
            );
            if (view?.type !== 'calendar')
              throw new ApiError(
                `${def.name}.${f.view}`,
                'AP003',
                `no calendar '${f.view}' on ${def.name}`,
              );
            const rows = new Map<string, Doc>();
            for (const q of feedQueries(def, view, f.query, model.app.timezone)) {
              const parsed = parseQuery(
                def,
                new URLSearchParams(q),
                ctx,
                modelFor(model, ctx.roles).objects,
              );
              if (Array.isArray(parsed)) throw new QueryError(parsed);
              for (let offset = 0; rows.size < FEED_ENTRIES; offset += LIST_LIMIT.max) {
                const page = await records.list(ctx, def.name, {
                  ...parsed,
                  limit: LIST_LIMIT.max,
                  offset,
                });
                for (const d of page.rows) if (rows.size < FEED_ENTRIES) rows.set(d.id, d);
                if (page.rows.length < LIST_LIMIT.max) break;
              }
            }
            const lang = f.lang ?? 'en';
            const docs = [...rows.values()];
            const says = view.show
              ? await rowTexts(records, model, ctx, def.name, view.show, docs, lang)
              : undefined;
            return toIcs(
              `${labelOf(model.app.label, lang)} · ${labelOf(view.label, lang)}`,
              feedEntries(def, view, docs, {
                app: model.app.name,
                zone: model.app.timezone,
                url: (id) => `${req.protocol}://${req.host}/${def.name}/${id}`,
                says: (d) => says?.get(d.id)?.join(' · '),
              }),
            );
          },
        });
      if (opts.emailOutbox) reportMailRoutes(api, createReportMails(db, model.app), report);
      api.get<{ Params: { object: string; view: string } }>(
        '/_reports/:object/:view',
        async (req, reply) => {
          const query = new URLSearchParams(req.url.split('?')[1] ?? '');
          const { object: o, view } = req.params;
          const format = query.get('format');
          if (format === null) return { data: await report(req.ctx, o, view, query) };
          const kind = REPORT_FORMATS.find((x) => x === format);
          if (!kind || !opts.reportFile)
            throw new ApiError('format', 'AP001', `a report has no format '${format}'`);
          const lang = query.get('lang');
          const paper = query.get('paper') ?? model.app.paper ?? 'A4';
          if (paper !== 'A4' && paper !== 'Letter')
            throw new ApiError('paper', 'AP001', 'paper is A4 or Letter');
          for (const k of ['format', 'lang', 'paper']) query.delete(k);
          // Refuses a wrong one with a status, before the file is made.
          await report(req.ctx, o, view, query);
          const file = await opts.reportFile(
            db,
            req.ctx,
            { object: o, view, query: query.toString() },
            { format: kind, lang, paper },
          );
          const stamp = localDate(new Date(), model.app.timezone);
          return reply
            .header('content-type', kind === 'pdf' ? 'application/pdf' : XLSX)
            .header('content-disposition', `attachment; filename="${o}-${view}-${stamp}.${kind}"`)
            .header('cache-control', 'no-store')
            .send(file);
        },
      );

      api.get<{ Params: { object: string } }>('/:object/_aggregate', async (req) => {
        const def = seenObject(req.ctx, req.params.object);
        const q = parseAggregate(
          def,
          new URLSearchParams(req.url.split('?')[1] ?? ''),
          req.ctx,
          modelFor(model, req.ctx.roles).objects,
        );
        if (Array.isArray(q)) throw new QueryError(q);
        return { data: await records.aggregate(req.ctx, def.name, q) };
      });

      const listed = async (
        req: FastifyRequest,
        def: ObjectDef,
        params: URLSearchParams,
        more: Pick<ListQuery, 'deleted' | 'tree'> = {},
      ) => {
        const q = parseQuery(def, params, req.ctx, modelFor(model, req.ctx.roles).objects);
        if (Array.isArray(q)) throw new QueryError(q);
        const r = await records.list(req.ctx, def.name, { ...q, ...more });
        return {
          data: r.rows,
          total: r.total,
          limit: q.limit ?? LIST_LIMIT.default,
          offset: q.offset ?? 0,
          ...(r.children ? { children: r.children } : {}),
          ...(r.loops?.length ? { loops: r.loops } : {}),
          ...(r.groups ? { groups: r.groups } : {}),
          ...(r.totals ? { totals: r.totals } : {}),
          ...(r.totals_problem ? { totals_problem: r.totals_problem } : {}),
        };
      };
      api.get<{ Params: { object: string } }>('/:object', async (req, reply) => {
        const def = seenObject(req.ctx, req.params.object);
        const qs = new URLSearchParams(req.url.split('?')[1] ?? '');
        if (qs.has('format')) return sendExport(req, reply, def, qs);
        return listed(req, def, qs);
      });
      // Deleted records (faz-21/02a), for who may delete them.
      api.get<{ Params: { object: string } }>('/:object/_deleted', async (req) =>
        listed(
          req,
          seenObject(req.ctx, req.params.object),
          new URLSearchParams(req.url.split('?')[1] ?? ''),
          { deleted: true },
        ),
      );

      repeatRoutes(api, repeats, object);
      silenceRoutes(api, db, model, object);

      // One level of a tree view (faz-22/04): `under` a record, or the top of the tree.
      api.get<{ Params: { object: string; field: string } }>(
        '/:object/_tree/:field',
        async (req) => {
          const params = new URLSearchParams(req.url.split('?')[1] ?? '');
          const under = params.get('under');
          params.delete('under');
          const def = seenObject(req.ctx, req.params.object);
          return listed(req, def, params, {
            tree: { field: req.params.field, ...(under === null ? {} : { under }) },
          });
        },
      );

      /** `GET /<object>?format=csv|json|xlsx` (D-105, D-261): every matching row, streamed. */
      const sendExport = async (
        req: FastifyRequest,
        reply: FastifyReply,
        def: ObjectDef,
        qs: URLSearchParams,
      ) => {
        const format = qs.get('format')!;
        if (!(EXPORT_FORMATS as readonly string[]).includes(format))
          throw new ApiError(
            'format',
            'AP001',
            `unknown export format '${format}' (use ${EXPORT_FORMATS.join(' or ')})`,
          );
        const headers = qs.get('headers') === 'names' ? 'names' : 'labels';
        const lang = qs.get('lang') ?? 'en';
        const columns = qs.get('columns')?.split(',').filter(Boolean);
        const view = qs.get('_view');
        const lines = qs.get('_lines');
        for (const k of 'format headers lang columns _view _lines limit offset'.split(' '))
          qs.delete(k);
        const q = parseQuery(def, qs, req.ctx, modelFor(model, req.ctx.roles).objects);
        if (Array.isArray(q)) throw new QueryError(q);
        const how = {
          headers,
          lang,
          ...(columns?.length ? { columns } : {}),
          ...(view ? { view } : {}),
          ...(lines ? { lines } : {}),
        } as const;
        const rows: AsyncGenerator<string | Buffer> =
          format === 'xlsx'
            ? await exportXlsx(records, model, req.ctx, def.name, q, how)
            : exportRows(records, model, req.ctx, def.name, q, {
                ...how,
                format: format === 'json' ? 'json' : 'csv',
              });
        // The first chunk runs the permission check and the first query, so errors still
        // answer with a status and a body instead of a cut-off download.
        const head = await rows.next();
        const stream = Readable.from(
          (async function* () {
            if (!head.done) yield head.value;
            yield* limitedRows(limitOf(req), rows);
          })(),
        );
        // Some hundred rows of long texts are more than a part should be: what is held is counted.
        const first = head.done ? 0 : head.value.length;
        holding(stream, Math.max(PARTS.rows, 2 * first));
        const stamp = localDate(new Date(), def.timezone);
        return reply
          .header('content-type', EXPORT_TYPES[format as ExportFormat])
          .header('content-disposition', `attachment; filename="${def.name}-${stamp}.${format}"`)
          .header('cache-control', 'no-store')
          .send(stream);
      };

      api.post<{ Params: { object: string } }>('/:object', async (req, reply) => {
        const def = object(req.params.object);
        // The same key again answers with the record it made (D-256).
        const key = req.headers['idempotency-key'];
        const doc = await records.insert(
          req.ctx,
          def.name,
          bodyObject(req),
          typeof key === 'string' ? { key } : {},
        );
        return sendDoc(reply, doc, 201);
      });

      api.get<{ Params: { object: string; id: string } }>('/:object/:id', async (req, reply) => {
        const def = object(req.params.object);
        const doc = await records.get(req.ctx, def.name, req.params.id);
        if (!doc) throw notFound(def.name, req.params.id);
        return sendDoc(reply, doc);
      });

      api.patch<{ Params: { object: string; id: string } }>('/:object/:id', async (req, reply) => {
        const def = object(req.params.object);
        const body = bodyObject(req);
        const version = versionOf(req, body);
        if (version === undefined) {
          throw new ApiError(`${def.name}.version`, 'AP002', 'PATCH needs the record version');
        }
        const patch = Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'version'));
        const same = (req.query as Record<string, unknown>)['same'];
        if (same !== undefined && same !== 'keep')
          throw new ApiError(`${def.name}.same`, 'AP001', "same takes 'keep'");
        const doc = await records.update(
          req.ctx,
          def.name,
          req.params.id,
          { ...patch, version },
          same ? { keepSame: true } : {},
        );
        return sendDoc(reply, doc);
      });

      api.delete<{ Params: { object: string; id: string } }>('/:object/:id', async (req, reply) => {
        const def = object(req.params.object);
        await records.remove(req.ctx, def.name, req.params.id, versionOf(req, {}));
        return reply.code(204).send();
      });

      api.post<{ Params: { object: string; id: string } }>(
        '/:object/:id/_restore',
        async (req, reply) => {
          const def = object(req.params.object);
          return sendDoc(reply, await records.restore(req.ctx, def.name, req.params.id));
        },
      );

      if (files)
        api.register(
          fileRoutes(
            model,
            files,
            object,
            opts.demo ? (opts.demo.maxUpload ?? DEMO_MAX_UPLOAD) : undefined,
          ),
        );

      // A record's print format as PDF (D-114): read permission of the record.
      const pdf = opts.pdf;
      if (pdf) {
        /** What to print, checked: the object, its view, language and paper. */
        const printing = (
          ctx: Ctx,
          name: string,
          o: { view?: unknown; lang?: unknown; paper?: unknown; first?: unknown; zpl?: unknown },
        ) => {
          const def = object(name);
          const { view, lang = 'en', paper = model.app.paper ?? 'A4', first, zpl } = o;
          const spec = modelFor(model, ctx.roles).views?.find(
            (v) => v.type === 'print' && v.object === def.name && (!view || v.name === view),
          );
          if (view !== undefined && !spec)
            throw new ApiError(
              `${def.name}.${String(view)}`,
              'AP003',
              `no print view '${String(view)}' on ${def.name}`,
            );
          if (lang !== 'en' && lang !== 'tr')
            throw new ApiError('lang', 'AP001', `unknown language '${String(lang)}'; en or tr`);
          if (paper !== 'A4' && paper !== 'Letter')
            throw new ApiError('paper', 'AP001', `unknown paper '${String(paper)}'; A4 or Letter`);
          if (first !== undefined) {
            const sheet = spec?.type === 'print' ? spec.sheet : undefined;
            const places = sheet ? sheet.columns * sheet.rows : 1;
            if (!Number.isInteger(first) || Number(first) < 1 || Number(first) > places)
              throw new ApiError(
                'first',
                'AP001',
                sheet ? `a place from 1 to ${places}` : 'this print is no sheet of labels',
              );
          }
          if (zpl !== undefined && zpl !== 203 && zpl !== 300)
            throw new ApiError('zpl', 'AP001', 'dots an inch of the label printer: 203 or 300');
          if (zpl && !(spec?.type === 'print' && spec.paper))
            throw new ApiError('zpl', 'AP001', 'only for a print view with paper: {width, height}');
          return {
            def,
            opts: {
              ...(view === undefined ? {} : { view: String(view) }),
              lang,
              paper: paper as 'A4' | 'Letter',
              ...(first === undefined ? {} : { first: Number(first) }),
              ...(zpl === undefined ? {} : { zpl: zpl as 203 | 300 }),
            },
          };
        };
        const sendPrint = (reply: FastifyReply, bytes: Uint8Array, name: string, zpl?: number) =>
          reply
            .type(zpl ? 'application/zpl' : 'application/pdf')
            .header(
              'content-disposition',
              `${zpl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(`${name}.${zpl ? 'zpl' : 'pdf'}`)}`,
            )
            .header('x-content-type-options', 'nosniff')
            .header('cache-control', 'private, no-store')
            .send(Buffer.from(bytes));
        const origin = (req: FastifyRequest) => `${req.protocol}://${req.host}`;
        const printPdf = async (
          req: FastifyRequest<{
            Params: { object: string; id: string; view?: string };
            Querystring: { lang?: string; paper?: string; first?: string; zpl?: string };
          }>,
          reply: FastifyReply,
        ) => {
          const { lang, paper, first, zpl } = req.query;
          const { def, opts: o } = printing(req.ctx, req.params.object, {
            view: req.params.view,
            lang,
            paper,
            ...(first === undefined ? {} : { first: Number(first) }),
            ...(zpl === undefined ? {} : { zpl: Number(zpl) }),
          });
          const doc = await records.get(req.ctx, def.name, req.params.id);
          if (!doc) throw notFound(def.name, req.params.id);
          const bytes = await pdf(db, req.ctx, def.name, doc.id, { ...o, origin: origin(req) });
          if (!bytes) throw notFound(def.name, req.params.id);
          return sendPrint(reply, bytes, String(doc.record_name ?? doc.id), o.zpl);
        };
        // The chosen records of a list as one PDF (D-319). A POST for the length of the list only.
        api.post<{ Params: { object: string } }>('/:object/_pdf', async (req, reply) => {
          const body = (req.body ?? {}) as Record<string, unknown>;
          const { def, opts: o } = printing(req.ctx, req.params.object, body);
          const ids = body['ids'];
          if (
            !Array.isArray(ids) ||
            !ids.length ||
            ids.length > PRINT_MAX ||
            !ids.every((x) => typeof x === 'string')
          )
            throw new ApiError('ids', 'AP001', `1 to ${PRINT_MAX} record ids`);
          // Each one with the caller's rights, before anything is drawn: all of them or none.
          for (const id of new Set(ids as string[]))
            if (!(await records.get(req.ctx, def.name, id))) throw notFound(def.name, id);
          const bytes = await pdf(db, req.ctx, def.name, ids as string[], {
            ...o,
            origin: origin(req),
          });
          if (!bytes) throw notFound(def.name, String(ids[0]));
          return sendPrint(reply, bytes, def.name, o.zpl);
        });
        api.get('/:object/:id/pdf', printPdf);
        api.get('/:object/:id/pdf/:view', printPdf);
        if (opts.emailOutbox) sendingRoutes(api, createSendings(db, model, pdf));
      }

      const writing = (tx: Db) =>
        createRecordService(tx, model, opts.hooks ? { hooks: opts.hooks, notifier } : { notifier });
      // Imports as one thing, to take back (faz-25/02b).
      const imports = createImports(db, model, writing);
      api.get<{ Params: { object: string } }>('/:object/_imports', async (req) => ({
        data: await imports.list(req.ctx, object(req.params.object).name),
      }));
      api.post<{ Params: { object: string; id: string } }>(
        '/:object/_imports/:id/_undo',
        async (req) => {
          const def = object(req.params.object);
          const r = await imports.undo(req.ctx, def.name, req.params.id);
          return { data: { ...r, problems: worded(r.problems, req, def.name) } };
        },
      );

      // CSV import (D-106): the body is the file; the answer is the report, written or not.
      api.register(async (csv) => {
        csv.addContentTypeParser(
          ['text/csv', 'text/plain'],
          { parseAs: 'string', bodyLimit: 20 * 1024 * 1024 },
          (_req, body, done) => done(null, body),
        );
        csv.addContentTypeParser(
          XLSX,
          { parseAs: 'buffer', bodyLimit: 15 * 1024 * 1024 },
          (_req, body, done) => done(null, body),
        );
        // With chosen columns and values: { csv, columns, values } (faz-25/02a).
        csv.removeContentTypeParser('application/json');
        csv.addContentTypeParser(
          'application/json',
          { parseAs: 'string', bodyLimit: 22 * 1024 * 1024 },
          csv.getDefaultJsonParser('error', 'error'),
        );
        csv.post<{
          Params: { object: string };
          Querystring: { dry_run?: string; upsert?: string; file?: string; sheet?: string };
        }>('/:object/_import', async (req) => {
          const def = object(req.params.object);
          const { data, ...choices } = importBody(req.body);
          const result = await importFile(db, model, writing, req.ctx, def.name, data, {
            dryRun: req.query.dry_run === 'true',
            ...(req.query.upsert ? { key: req.query.upsert } : {}),
            ...(req.query.file ? { file: req.query.file } : {}),
            ...(req.query.sheet ? { sheet: req.query.sheet } : {}),
            ...choices,
          });
          return {
            data: {
              ...result,
              issues: worded(result.issues, req, def.name),
              text: formatImport(result, req.query.file ?? 'import.csv'),
            },
          };
        });
      });

      api.get<{ Params: { object: string; id: string } }>(
        '/:object/:id/_transitions',
        async (req) => {
          const def = object(req.params.object);
          return { data: await records.transitions(req.ctx, def.name, req.params.id) };
        },
      );

      api.post<{ Params: { object: string; id: string; name: string } }>(
        '/:object/:id/_transition/:name',
        async (req, reply) => {
          const def = object(req.params.object);
          const body =
            req.body && typeof req.body === 'object' && !Array.isArray(req.body)
              ? (req.body as Record<string, unknown>)
              : {};
          const version = versionOf(req, body);
          if (version === undefined)
            throw new ApiError(
              `${def.name}.version`,
              'AP002',
              'a transition needs the record version',
            );
          const { values } = body;
          if (
            values !== undefined &&
            (typeof values !== 'object' || !values || Array.isArray(values))
          )
            throw new ApiError(
              `${def.name}.values`,
              'AP002',
              'values is an object of field values',
            );
          if (body['for'] !== undefined)
            signedIn(req, `${def.name}.for`, 'something on behalf of a person');
          const doc = await records.transition(
            req.ctx,
            def.name,
            req.params.id,
            req.params.name,
            version,
            {
              ...(values === undefined ? {} : { values: values as Record<string, unknown> }),
              ...(body['for'] === undefined ? {} : { for: String(body['for']) }),
            },
          );
          return sendDoc(reply, doc);
        },
      );

      // A corrected record in place of a closed one (D-250).
      api.post<{ Params: { object: string; id: string } }>(
        '/:object/:id/_amend',
        async (req, reply) => {
          const def = object(req.params.object);
          const body = req.body === undefined || req.body === null ? {} : bodyObject(req);
          const version = versionOf(req, body);
          if (version === undefined)
            throw new ApiError(
              `${def.name}.version`,
              'AP002',
              'a correction needs the record version',
            );
          const { values } = body;
          if (
            values !== undefined &&
            (typeof values !== 'object' || !values || Array.isArray(values))
          )
            throw new ApiError(
              `${def.name}.values`,
              'AP002',
              'values is an object of field values',
            );
          const doc = await records.amend(
            req.ctx,
            def.name,
            req.params.id,
            version,
            values === undefined ? {} : { values: values as Record<string, unknown> },
          );
          return sendDoc(reply, doc, 201);
        },
      );

      // Comments on a record (faz-15/01a).
      type CommentParams = { object: string; id: string; comment: string };
      api.get<{ Params: { object: string; id: string } }>('/:object/:id/_comments', async (req) => {
        const def = object(req.params.object);
        return { data: await comments.list(req.ctx, def.name, req.params.id) };
      });
      api.post<{ Params: { object: string; id: string } }>(
        '/:object/:id/_comments',
        async (req, reply) => {
          const def = object(req.params.object);
          const c = await comments.add(req.ctx, def.name, req.params.id, bodyObject(req)['body']);
          return reply.code(201).send({ data: c });
        },
      );
      api.patch<{ Params: CommentParams }>('/:object/:id/_comments/:comment', async (req) => {
        const def = object(req.params.object);
        const p = req.params;
        return {
          data: await comments.edit(req.ctx, def.name, p.id, p.comment, bodyObject(req)['body']),
        };
      });
      api.delete<{ Params: CommentParams }>(
        '/:object/:id/_comments/:comment',
        async (req, reply) => {
          const def = object(req.params.object);
          await comments.remove(req.ctx, def.name, req.params.id, req.params.comment);
          return reply.code(204).send();
        },
      );

      // Assignments of a record (faz-15/02a).
      // What waits for the caller (faz-17/03): open assignments, proposals to decide.
      const watches = createOpenWatches(db, model);
      api.get('/_work', async (req) => ({
        data: await myWork(req.ctx, {
          assignments,
          proposals,
          watches,
          approvals: (ctx) => myApprovals(db, model, records, ctx),
        }),
      }));

      // Numbers past their limit (faz-31/07b): of a report, and silencing one for a time.
      api.get<{ Querystring: { object?: unknown; view?: unknown } }>('/_watches', async (req) => {
        const { object, view } = req.query;
        if (typeof object !== 'string' || typeof view !== 'string')
          throw new ApiError('view', 'AP001', 'name the report: ?object=&view=');
        return { data: await watches.list(req.ctx, { object, view }) };
      });
      const silence = async (req: FastifyRequest<{ Params: { id: string } }>, hours: unknown) => {
        // Others read who silenced it: a person does, not a key.
        signedIn(req, 'watch', 'who is told of a limit');
        return { data: await watches.silence(req.ctx, req.params.id, hours as number | null) };
      };
      api.put<{ Params: { id: string } }>('/_watches/:id/silence', (req) =>
        silence(req, bodyObject(req)['hours'] ?? 0),
      );
      api.delete<{ Params: { id: string } }>('/_watches/:id/silence', (req) => silence(req, null));

      // Who runs transitions for the caller while they are away (faz-24/03c). Naming somebody
      // hands over rights, so a key does not do it.
      const standIns = createStandIns(db, model);
      api.get('/_stand_in', async (req) => ({ data: await standIns.get(req.ctx) }));
      api.put('/_stand_in', async (req) => {
        signedIn(req, 'stand_in', 'who stands in for a person');
        return { data: await standIns.set(req.ctx, bodyObject(req)) };
      });
      api.delete('/_stand_in', async (req) => {
        signedIn(req, 'stand_in', 'who stands in for a person');
        return { data: await standIns.end(req.ctx) };
      });

      type AssignmentParams = { object: string; id: string; assignment: string };
      api.get<{ Params: { object: string; id: string } }>(
        '/:object/:id/_assignments',
        async (req) => {
          const def = object(req.params.object);
          return { data: await assignments.list(req.ctx, def.name, req.params.id) };
        },
      );
      api.post<{ Params: { object: string; id: string } }>(
        '/:object/:id/_assignments',
        async (req, reply) => {
          const def = object(req.params.object);
          const b = bodyObject(req);
          const a = await assignments.assign(req.ctx, def.name, req.params.id, {
            user: String(b['user'] ?? ''),
            ...(b['due_date'] === undefined ? {} : { due_date: b['due_date'] as string | null }),
          });
          return reply.code(201).send({ data: a });
        },
      );
      api.patch<{ Params: AssignmentParams }>(
        '/:object/:id/_assignments/:assignment',
        async (req) => {
          const def = object(req.params.object);
          const b = bodyObject(req);
          const patch: { due_date?: string | null; done?: true } = {};
          if ('due_date' in b) patch.due_date = b['due_date'] as string | null;
          if ('done' in b) patch.done = b['done'] as true;
          const p = req.params;
          return { data: await assignments.update(req.ctx, def.name, p.id, p.assignment, patch) };
        },
      );
      api.delete<{ Params: AssignmentParams }>(
        '/:object/:id/_assignments/:assignment',
        async (req, reply) => {
          const def = object(req.params.object);
          await assignments.remove(req.ctx, def.name, req.params.id, req.params.assignment);
          return reply.code(204).send();
        },
      );

      // Search across the app (faz-16/02): a few hits per readable object.
      api.get<{ Querystring: { q?: string; limit?: string } }>('/_search', async (req) => {
        const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
        if (
          limit !== undefined &&
          !(Number.isInteger(limit) && limit >= 1 && limit <= SEARCH_LIMIT.max)
        )
          throw new QueryError([
            {
              target: 'limit',
              code: 'QL005',
              message: `invalid limit '${req.query.limit}'`,
              hint: `limit 1..${SEARCH_LIMIT.max}`,
            },
          ]);
        const r = await searchApp(records, model, req.ctx, req.query.q ?? '', limit);
        if (r.length && 'code' in r[0]!) throw new QueryError(r as QueryIssue[]);
        return { data: r };
      });

      // Proposals (faz-15/05a): agents propose, people approve or reject.
      api.get<{
        Querystring: { object?: string; id?: string; status?: string; limit?: string };
      }>('/_proposals', async (req) => {
        const q = req.query;
        const status = q.status ?? 'open';
        if (!['open', 'approved', 'rejected', 'all'].includes(status))
          throw new ApiError('status', 'AP001', 'status must be open, approved, rejected or all');
        const limit = q.limit === undefined ? NaN : Number(q.limit);
        const data = await proposals.list(req.ctx, {
          status: status as 'open',
          ...(q.object ? { object: q.object } : {}),
          ...(q.id ? { id: q.id } : {}),
          ...(Number.isFinite(limit) ? { limit } : {}),
        });
        return { data };
      });
      api.post('/_proposals', async (req, reply) => {
        const b = bodyObject(req);
        const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : undefined);
        const p = await proposals.propose(req.ctx, {
          object: str('object') ?? '',
          operation: (str('operation') ?? '') as 'insert',
          reason: str('reason') ?? '',
          ...(str('id') ? { id: str('id')! } : {}),
          ...(str('transition') ? { transition: str('transition')! } : {}),
          ...(typeof b['version'] === 'number' ? { version: b['version'] } : {}),
          ...(b['values'] === undefined ? {} : { values: b['values'] as Record<string, unknown> }),
        });
        return reply.code(201).send({ data: p });
      });
      api.get<{ Params: { proposal: string } }>('/_proposals/:proposal', async (req) => ({
        data: await proposals.get(req.ctx, req.params.proposal),
      }));
      api.post<{ Params: { proposal: string } }>('/_proposals/:proposal/approve', async (req) => {
        // What leaves by email needs a signed-in person (D-264).
        if ((await proposals.get(req.ctx, req.params.proposal)).operation === 'send')
          signedIn(req, 'send', 'what leaves by email');
        const r = await proposals.approve(req.ctx, req.params.proposal);
        return { data: r.proposal };
      });
      api.post<{ Params: { proposal: string } }>('/_proposals/:proposal/reject', async (req) => {
        const b = req.body === undefined || req.body === null ? {} : bodyObject(req);
        return { data: await proposals.reject(req.ctx, req.params.proposal, b['note']) };
      });

      api.get<{ Params: { object: string; id: string }; Querystring: { limit?: string } }>(
        '/:object/:id/history',
        async (req) => {
          const def = object(req.params.object);
          const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
          const data = await records.history(
            req.ctx,
            def.name,
            req.params.id,
            limit === undefined || Number.isNaN(limit) ? {} : { limit },
          );
          return { data };
        },
      );

      type TimelineQuery = { limit?: string; before?: string };
      const pageOpts = (q: TimelineQuery) => {
        const limit = q.limit === undefined ? NaN : Number(q.limit);
        return {
          ...(Number.isFinite(limit) ? { limit } : {}),
          ...(q.before ? { before: q.before } : {}),
        };
      };
      api.get<{ Params: { object: string }; Querystring: TimelineQuery }>(
        '/:object/_timeline',
        async (req) => {
          const def = object(req.params.object);
          return timeline.object(req.ctx, def.name, pageOpts(req.query));
        },
      );
      api.get<{ Params: { object: string; id: string }; Querystring: TimelineQuery }>(
        '/:object/:id/_timeline',
        async (req) => {
          const def = object(req.params.object);
          return timeline.record(req.ctx, def.name, req.params.id, pageOpts(req.query));
        },
      );
    },
    { prefix: API_PREFIX },
  );
  return app;
}

/** Same error as the record service gives for update/remove (no existence leak). */
function notFound(object: string, id: string): DataError {
  return new DataError(object, 'DA003', `record ${id} not found`);
}
