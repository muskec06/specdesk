// SPDX-License-Identifier: AGPL-3.0-or-later
import fastifyStatic from '@fastify/static';
import {
  ADMIN_ROLE,
  LIVE_TICKET_SECONDS,
  SESSION_TTL_SECONDS,
  createAssignments,
  createComments,
  createEmailRules,
  createEraser,
  createFileService,
  createInbox,
  createKeeping,
  createLiveHub,
  createNotifier,
  createOrganisations,
  createPeople,
  createPersonalData,
  createPlatform,
  createProposals,
  createAskSender,
  createRateStore,
  createPartSaves,
  createRecordService,
  createRepeats,
  createSavedFilters,
  createSecondStep,
  createSendings,
  createSessions,
  createSignalAlerts,
  createSignalHub,
  createTakeOuts,
  createTimeline,
  databaseFull,
  emailChannel,
  inAppChannel,
  renamedObjects,
  storeWithNames,
  withTimeLimit,
  type Ctx,
  type Db,
  type FileStore,
  type Hooks,
  type AskSender,
  type Routes,
  type LiveHub,
  type NoticeWords,
  type PdfRenderer,
  type SayAlert,
  type TakeOutOptions,
  type TokenKind,
} from '@specdesk/core';
import { DEFAULT_MAX_FILE_SIZE, modelFor, type SpecModel } from '@specdesk/spec';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { acceptedLang } from './accept-language.js';
import { accountRoutes } from './account.js';
import { Answers, type AnswerLimits } from './answers.js';
import { LOGIN_LIMIT, LoginLimiter, PUBLIC_ROUTES, authRoutes, cookie } from './auth.js';
import { labelOf } from './calendar-feeds.js';
import { confirmRoutes, createConfirm, needConfirmed } from './confirm.js';
import {
  API_PREFIX,
  APP_ASSETS,
  APP_COMPONENTS,
  PACKAGE_ASSETS,
  SESSION_COOKIE,
} from './constants.js';
import { moveSignals } from './demo-signals.js';
import { DEMO_MAX_UPLOAD, demoRoutes, type DemoOptions } from './demo.js';
import { emailRuleRoutes } from './email-rules.js';
import { appRoutes, routeGate } from './app-routes.js';
import { ApiError, toHttp, type IssueWords } from './errors.js';
import { fileRoutes } from './files.js';
import { formRoutes, type FormLimits } from './forms.js';
import { historyCheckRoutes } from './history-check.js';
import { KeyRateLimiter, integrationRoutes } from './integrations.js';
import { keepingRoutes } from './keeping.js';
import { liveRoute } from './live.js';
import { RequestMetrics, metricsRoute, type MetricsOptions } from './metrics.js';
import { OidcClient, oidcRoutes, type OidcOptions } from './oidc.js';
import { toOpenApi } from './openapi.js';
import { organisationRoutes } from './organisation.js';
import { queryGuard } from './query-params.js';
import { peopleRoutes } from './people.js';
import { personalRoutes } from './personal.js';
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
import { repeatRoutes } from './repeats.js';
import { databaseRoom } from './room.js';
import type { AppParts } from './route-parts.js';
import type { ReportFile } from './route-parts.js';
import type { BuildReport } from '@specdesk/core';
import { everydayRoutes } from './routes-everyday.js';
import { importRoutes } from './routes-imports.js';
import { listRoutes } from './routes-lists.js';
import { printRoutes } from './routes-print.js';
import { recordRoutes } from './routes-records.js';
import { workRoutes } from './routes-work.js';
import { SET_UP_ROUTES, secondStepRoutes } from './second-step.js';
import { signalRoutes } from './signals.js';
import { silenceRoutes } from './silence.js';
import { studioRoutes, type StudioOptions } from './studio.js';
import { takeOutRoutes } from './take-outs.js';
import { parseTraceparent, type Span, type Tracer } from './tracing.js';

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
  /** Functions of the app's own routes (loadRoutes, D-420); without one its route answers 501. */
  routes?: Routes;
  /** Brings questions of those routes to other servers (D-422); over HTTP when unset. */
  askSender?: AskSender;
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
  /** A report as an email, for "Send now" (faz-44/04); only with `emailOutbox`. */
  reportEmail?: BuildReport;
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
  const recordsOn = (on: Db) =>
    createRecordService(on, model, {
      notifier,
      ...(opts.hooks ? { hooks: opts.hooks } : {}),
      ...(opts.pdf ? { pdf: opts.pdf } : {}),
      ...(opts.files ? { files: opts.files } : {}),
    });
  const records = recordsOn(db);
  const withParts = createPartSaves(db, model, recordsOn);
  const inbox = createInbox(db);
  const platform = createPlatform(db);
  const filters = createSavedFilters(db, model);
  const comments = createComments(db, model, { notifier });
  const assignments = createAssignments(db, model, { notifier });
  const repeats = createRepeats(db, model);
  const proposals = createProposals(db, model, {
    records: recordsOn,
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
      allowedPath: (path) => /^\/?(components\.(js|css)|parts\/[\w.-]+)$/.test(path),
      setHeaders: (res: unknown, path: string) => {
        const reply = res as { header(name: string, value: string): unknown };
        // The names of the parts carry a hash of their content.
        if (/[/\\]parts[/\\]/.test(path))
          reply.header('cache-control', 'public, max-age=31536000, immutable');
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
  const parts: AppParts = {
    db,
    model,
    opts,
    notifier,
    records,
    withParts,
    inbox,
    filters,
    comments,
    assignments,
    proposals,
    timeline,
    object,
    worded,
    page,
    rates,
    limitOf,
  };
  const checkQuery = queryGuard(model);
  const checkRoute = routeGate(model);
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
      api.addHook('onRequest', async (req) => checkRoute(req));
      // After the sign-in, and before a body is read: what it does not know it does not do.
      api.addHook('onRequest', async (req) => checkQuery(req));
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
      everydayRoutes(api, parts);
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
      appRoutes(api, { ...parts, recordsOn }, opts.routes, opts.askSender ?? createAskSender());
      listRoutes(api, parts);

      repeatRoutes(api, repeats, object);
      silenceRoutes(api, db, model, object);
      recordRoutes(api, parts);

      if (files)
        api.register(
          fileRoutes(
            model,
            files,
            object,
            opts.demo ? (opts.demo.maxUpload ?? DEMO_MAX_UPLOAD) : undefined,
          ),
        );
      printRoutes(api, parts);
      importRoutes(api, parts);
      workRoutes(api, parts);
    },
    { prefix: API_PREFIX },
  );
  return app;
}
