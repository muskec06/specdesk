// SPDX-License-Identifier: AGPL-3.0-or-later
/** The source of the app: the API of the server it was loaded from. */
import type { SpecModel } from '@specdesk/spec/browser';
import type { SheetObject } from './sheet-objects.js';
import type {
  AccountData,
  AccountEvent,
  ConfirmSource,
  EmailRules,
  Erased,
  HistoryCheckState,
  KeepingRule,
  LinkInfo,
  LinkResult,
  PersonalFound,
  PersonalSource,
  PersonItem,
  SecondStepState,
  SignInRules,
  TakeOutSource,
} from './source-people.js';
import {
  SourceError,
  type AggregateRow,
  type ApiIssue,
  type AppSource,
  type AssignmentItem,
  type AuditEntry,
  type Brand,
  type CalendarAddress,
  type Codes,
  type CommentItem,
  type DemoInfo,
  type DocLike,
  type ImportEntry,
  type ImportResult,
  type IntegrationItem,
  type KeySilenceItem,
  type ListPage,
  type LiveChange,
  type LiveHandlers,
  type Me,
  type Member,
  type NotificationItem,
  type Organisation,
  type ProposalItem,
  type PublicForm,
  type RepeatItem,
  type ReportData,
  type ReportMailItem,
  type SavedFilter,
  type SearchGroupItem,
  type Session,
  type SignalNews,
  type SignalValue,
  type SilenceItem,
  type StandInItems,
  type TimelinePage,
  type TransitionItem,
  type UndoImportResult,
  type WatchItem,
  type WorkItems,
} from './source.js';
import type {
  BrokenRule,
  StudioCheck,
  StudioFileText,
  StudioPlan,
  StudioWriteResult,
} from './studio.js';

/**
 * Follows `/_live` with EventSource. The browser retries a dropped stream by itself; a
 * stream it gives up on (closed, e.g. a failed reconnect) is opened again after 1 s, doubling
 * to 30 s. Every open after the first is reported, so screens refetch what they show.
 * With a URL function (a ticketed URL, faz-16/04b) every reconnect asks it for a new URL, so
 * the browser's own retry, which would reuse an expired ticket, is not used.
 */
export function liveStream(
  url: string | (() => Promise<string>),
  h: LiveHandlers,
  make: (url: string) => EventSource = (u) => new EventSource(u, { withCredentials: true }),
): () => void {
  let es: EventSource | undefined;
  let opened = false;
  let stopped = false;
  let delay = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fresh = typeof url === 'function';
  const later = (): void => {
    if (stopped) return;
    timer = setTimeout(() => void connect(), delay);
    delay = Math.min(delay * 2, 30_000);
  };
  const connect = async (): Promise<void> => {
    let u: string;
    try {
      u = typeof url === 'string' ? url : await url();
    } catch {
      return later();
    }
    if (stopped) return;
    const s = make(u);
    es = s;
    s.onopen = () => {
      delay = 1000;
      h.open?.(opened);
      opened = true;
    };
    s.addEventListener('change', (m) => {
      try {
        h.change(JSON.parse((m as MessageEvent<string>).data) as LiveChange);
      } catch {
        // not a change: ignore
      }
    });
    if (h.signal)
      s.addEventListener('signal', (m) =>
        h.signal!(JSON.parse((m as MessageEvent<string>).data) as SignalNews),
      );
    s.onerror = () => {
      if (stopped) return;
      h.down?.();
      if (fresh) s.close();
      else if (s.readyState !== 2) return; // 2 = CLOSED; otherwise the browser retries
      later();
    };
  };
  void connect();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    es?.close();
  };
}

/** `?limit=..&before=..` for timeline pages ('' when neither is set). */
function pageQs(o: { limit?: number; before?: string }): string {
  const p = new URLSearchParams();
  if (o.limit !== undefined) p.set('limit', String(o.limit));
  if (o.before !== undefined) p.set('before', o.before);
  const q = p.toString();
  return q ? `?${q}` : '';
}

const base64 = (file: Blob): Promise<string> =>
  new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).replace(/^[^,]*,/, ''));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(file);
  });

export interface HttpSourceOptions {
  /** Default `/api/v1`. */
  baseUrl?: string;
  /** API key or session token; without it the session cookie is used. */
  token?: string;
  fetch?: typeof fetch;
  /** The language of the screen: refusals come back in it. */
  lang?: () => string;
}

/** DataSource over the REST API. */
export function createHttpSource(opts: HttpSourceOptions = {}): AppSource {
  const base = (opts.baseUrl ?? '/api/v1').replace(/\/$/, '');
  /** What the server said, else its status alone. */
  const refused = (res: Response, json: unknown, target: string) => {
    const { errors } = json as { errors?: ApiIssue[] };
    return new SourceError(
      res.status,
      errors?.length ? errors : [{ target, code: 'HTTP', message: `status ${res.status}` }],
    );
  };
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  let reads = new AbortController();

  const confirm: ConfirmSource = {
    asks: async () =>
      (await send<{ data: { password: boolean; code: boolean } }>('GET', '/_auth/confirm')).data,
    give: (given) => send<undefined>('POST', '/_auth/confirm', given),
  };
  async function call<T>(...request: Parameters<typeof send>): Promise<T> {
    try {
      return await send<T>(...request);
    } catch (e) {
      const asked = e instanceof SourceError && e.issues[0]?.code === 'AU018';
      if (!asked || !(await confirm.ask?.())) throw e;
      return send<T>(...request);
    }
  }
  /** Who asks, and the language of the screen: what a hook refuses comes back in it. */
  const who = (): Record<string, string> => {
    const lang = opts.lang?.();
    return {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(lang ? { 'accept-language': lang } : {}),
    };
  };
  async function send<T>(
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
  ): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json', ...who(), ...extra };
    const lost = (e: unknown): never => {
      const message = `the server cannot be reached (${e instanceof Error ? e.message : String(e)})`;
      throw new SourceError(0, [{ target: path, code: 'HTTP', message }]);
    };
    // The browser writes the type of a form itself: it holds the boundary of the parts.
    const parts = body instanceof FormData;
    if (body !== undefined && !parts) headers['content-type'] = 'application/json';
    const res = await doFetch(`${base}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      ...(body === undefined ? {} : { body: parts ? body : JSON.stringify(body) }),
      ...(method === 'GET' ? { signal: reads.signal } : {}),
    }).catch(lost);
    if (res.status === 204) return undefined as T;
    if (res.ok && /^application\/(pdf|zpl)$/.test(res.headers.get('content-type') ?? ''))
      return (await res.blob()) as T;
    const text = await res.text().catch(lost);
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new SourceError(res.status, [
        { target: path, code: 'HTTP', message: `invalid response (${res.status})` },
      ]);
    }
    if (!res.ok) throw refused(res, json, path);
    return json as T;
  }
  const enc = encodeURIComponent;
  async function page(path: string, query = ''): Promise<ListPage> {
    const r = await call<Omit<ListPage, 'rows'> & { data: DocLike[] }>(
      'GET',
      `${path}${query ? `?${query.replace(/^\?/, '')}` : ''}`,
    );
    const { data: rows, ...rest } = r;
    return { rows, ...rest };
  }

  /** Sends the bytes of a file as the body. */
  const sendRaw = (
    method: 'POST' | 'PUT',
    url: string,
    file: Blob | string,
    type = (file as Blob).type,
  ): Promise<Response> => {
    const headers: Record<string, string> = {
      accept: 'application/json',
      'content-type': type || 'application/octet-stream',
      ...who(),
    };
    return doFetch(url, { method, headers, credentials: 'same-origin', body: file });
  };
  const sendFile = async <T>(
    method: 'POST' | 'PUT',
    url: string,
    file: Blob | string,
    target: string,
    type?: string,
  ): Promise<T> => {
    const res = await sendRaw(method, url, file, type);
    const json = (await res.json().catch(() => ({}))) as { data?: T; errors?: ApiIssue[] };
    if (!res.ok || !json.data) throw refused(res, json, target);
    return json.data;
  };
  return {
    dropReads() {
      reads.abort();
      reads = new AbortController();
    },
    list: (object, query) => page(`/${enc(object)}`, query),
    tree: (object, field, query, under) =>
      page(
        `/${enc(object)}/_tree/${enc(field)}`,
        [query.replace(/^\?/, ''), under ? `under=${enc(under)}` : ''].filter(Boolean).join('&'),
      ),
    deleted: (object, query) => page(`/${enc(object)}/_deleted`, query),
    async get(object, id) {
      try {
        return (await call<{ data: DocLike }>('GET', `/${enc(object)}/${enc(id)}`)).data;
      } catch (e) {
        if (e instanceof SourceError && e.status === 404) return undefined;
        throw e;
      }
    },
    async insert(object, input, key) {
      const extra = key === undefined ? {} : { 'idempotency-key': key };
      return (await call<{ data: DocLike }>('POST', `/${enc(object)}`, input, extra)).data;
    },
    async update(object, id, patch) {
      return (await call<{ data: DocLike }>('PATCH', `/${enc(object)}/${enc(id)}`, patch)).data;
    },
    uploadFile: (object, id, field, file, name) =>
      sendFile<DocLike>(
        'POST',
        `${base}/${enc(object)}/${enc(id)}/files/${enc(field)}?name=${enc(name)}`,
        file,
        field,
      ),
    imports: async (object) =>
      (await call<{ data: ImportEntry[] }>('GET', `/${enc(object)}/_imports`)).data,
    undoImport: async (object, id) =>
      (
        await call<{ data: UndoImportResult }>(
          'POST',
          `/${enc(object)}/_imports/${enc(id)}/_undo`,
          {},
        )
      ).data,
    async importFile(object, file, o) {
      const q = new URLSearchParams();
      if (o.dryRun) q.set('dry_run', 'true');
      if (o.upsert) q.set('upsert', o.upsert);
      if (o.file) q.set('file', o.file);
      if (o.underWay) q.set('under_way', 'true');
      if (o.sheet) q.set('sheet', o.sheet);
      const mapped = o.columns || o.values;
      return sendFile<ImportResult>(
        'POST',
        `${base}/${enc(object)}/_import?${q.toString()}`,
        mapped
          ? JSON.stringify({
              ...(typeof file === 'string' ? { csv: file } : { xlsx: await base64(file) }),
              columns: o.columns,
              values: o.values,
            })
          : file,
        object,
        mapped
          ? 'application/json'
          : typeof file === 'string'
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
    },
    async removeFile(object, id, field, fileId) {
      const path = `/${enc(object)}/${enc(id)}/files/${enc(field)}${fileId ? `/${enc(fileId)}` : ''}`;
      return (await call<{ data: DocLike }>('DELETE', path)).data;
    },
    exportUrl(object, query, o) {
      const q = new URLSearchParams(query.replace(/^\?/, ''));
      for (const k of ['limit', 'offset']) q.delete(k);
      q.set('format', o.format);
      if (o.columns?.length) q.set('columns', o.columns.join(','));
      if (o.lang) q.set('lang', o.lang);
      if (o.view) q.set('_view', o.view);
      return `${base}/${enc(object)}?${q.toString()}`;
    },
    reportUrl(object, view, query, lang, format = 'xlsx') {
      const q = new URLSearchParams(query.replace(/^\?/, ''));
      q.set('format', format);
      q.set('lang', lang);
      return `${base}/_reports/${enc(object)}/${enc(view)}?${q.toString()}`;
    },
    pdfUrl(object, id, o) {
      const q = new URLSearchParams({ lang: o.lang, paper: o.paper });
      if (o.first) q.set('first', String(o.first));
      if (o.zpl) q.set('zpl', String(o.zpl));
      return `${base}/${enc(object)}/${enc(id)}/pdf${o.view ? `/${enc(o.view)}` : ''}?${q.toString()}`;
    },
    printMany: (object, ids, o) => call('POST', `/${enc(object)}/_pdf`, { ids, ...o }),
    organisation: async () => (await call<{ data: Organisation }>('GET', '/_organisation')).data,
    saveOrganisation: async (texts) =>
      (await call<{ data: Organisation }>('PATCH', '/_organisation', texts)).data,
    async setOrganisationLogo(file) {
      if (!file) return (await call<{ data: Organisation }>('DELETE', '/_organisation/logo')).data;
      return sendFile<Organisation>('PUT', `${base}/_organisation/logo`, file, 'logo');
    },
    organisationLogoUrl: (tag) => `${base}/_organisation/logo?v=${enc(tag)}`,
    assetUrl(path) {
      // Assets are served beside the API, from the server root (D-112).
      const root = base.replace(/\/api\/v\d+$/, '');
      return `${root}/_app-assets/${path
        .replace(/^assets\//, '')
        .split('/')
        .map(enc)
        .join('/')}`;
    },
    fileUrl(object, id, field, fileId, small) {
      return `${base}/${enc(object)}/${enc(id)}/files/${enc(field)}${fileId ? `/${enc(fileId)}` : ''}${small ? `?small=${enc(small)}` : ''}`;
    },
    async putSmall(object, id, field, fileId, data) {
      await sendRaw(
        'PUT',
        `${base}/${enc(object)}/${enc(id)}/files/${enc(field)}/${enc(fileId)}/small`,
        data,
      );
    },
    async remove(object, id, version) {
      const ifMatch = version === undefined ? {} : { 'if-match': `"${version}"` };
      await call('DELETE', `/${enc(object)}/${enc(id)}`, undefined, ifMatch);
    },
    async restore(object, id) {
      return (await call<{ data: DocLike }>('POST', `/${enc(object)}/${enc(id)}/_restore`)).data;
    },
    async transitions(object, id) {
      const url = `/${enc(object)}/${enc(id)}/_transitions`;
      return (await call<{ data: TransitionItem[] }>('GET', url)).data;
    },
    async standIn() {
      return (await call<{ data: StandInItems }>('GET', '/_stand_in')).data;
    },
    async setStandIn(input) {
      return (await call<{ data: StandInItems }>('PUT', '/_stand_in', input)).data;
    },
    async endStandIn() {
      return (await call<{ data: StandInItems }>('DELETE', '/_stand_in')).data;
    },
    async sendRecord(object, id, m) {
      await call('POST', `/${enc(object)}/${enc(id)}/_send`, m);
    },
    async transition(object, id, name, version, behalf) {
      const url = `/${enc(object)}/${enc(id)}/_transition/${enc(name)}`;
      const body = { version, ...(behalf ? { for: behalf } : {}) };
      return (await call<{ data: DocLike }>('POST', url, body)).data;
    },
    async amend(object, id, version) {
      const url = `/${enc(object)}/${enc(id)}/_amend`;
      return (await call<{ data: DocLike }>('POST', url, { version })).data;
    },
    async historyCheck() {
      return (await call<{ data: HistoryCheckState | null }>('GET', '/_admin/history')).data;
    },
    async history(object, id) {
      return (await call<{ data: AuditEntry[] }>('GET', `/${enc(object)}/${enc(id)}/history`)).data;
    },
    async comments(object, id) {
      const url = `/${enc(object)}/${enc(id)}/_comments`;
      return (await call<{ data: CommentItem[] }>('GET', url)).data;
    },
    async addComment(object, id, body) {
      const url = `/${enc(object)}/${enc(id)}/_comments`;
      return (await call<{ data: CommentItem }>('POST', url, { body })).data;
    },
    async editComment(object, id, comment, body) {
      const url = `/${enc(object)}/${enc(id)}/_comments/${enc(comment)}`;
      return (await call<{ data: CommentItem }>('PATCH', url, { body })).data;
    },
    async deleteComment(object, id, comment) {
      await call('DELETE', `/${enc(object)}/${enc(id)}/_comments/${enc(comment)}`);
    },
    async assignments(object, id) {
      const url = `/${enc(object)}/${enc(id)}/_assignments`;
      return (await call<{ data: AssignmentItem[] }>('GET', url)).data;
    },
    async assign(object, id, input) {
      const url = `/${enc(object)}/${enc(id)}/_assignments`;
      return (await call<{ data: AssignmentItem }>('POST', url, input)).data;
    },
    async updateAssignment(object, id, assignment, patch) {
      const url = `/${enc(object)}/${enc(id)}/_assignments/${enc(assignment)}`;
      return (await call<{ data: AssignmentItem }>('PATCH', url, patch)).data;
    },
    async removeAssignment(object, id, assignment) {
      await call('DELETE', `/${enc(object)}/${enc(id)}/_assignments/${enc(assignment)}`);
    },
    async timeline(object, id, opts = {}) {
      return call<TimelinePage>('GET', `/${enc(object)}/${enc(id)}/_timeline${pageQs(opts)}`);
    },
    async route({ name, method }, takes) {
      const path = `/_app/${enc(name)}`;
      if (method === 'post') return (await call<{ data: unknown }>('POST', path, takes)).data;
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(takes))
        if (v !== undefined && v !== null) p.set(k, String(v));
      const query = p.toString();
      return (await call<{ data: unknown }>('GET', `${path}${query ? `?${query}` : ''}`)).data;
    },
    async signals(watch) {
      const p = new URLSearchParams({ signal: [...new Set(watch.map((w) => w.signal))].join() });
      // Too many keys for an address: then all of these signals.
      if (watch.length <= 100 && watch.every((w) => w.key !== undefined))
        for (const key of new Set(watch.map((w) => w.key!))) p.append('key', key);
      return (await call<{ data: SignalValue[] }>('GET', `/_signals?${p.toString()}`)).data;
    },
    // EventSource sends the session cookie only; with a token it uses a ticket (faz-16/04b).
    ...(typeof EventSource !== 'undefined'
      ? {
          live: (h: LiveHandlers, watch?: string) =>
            liveStream(
              opts.token === undefined
                ? `${base}/_live${watch ? `?watch=${watch}` : ''}`
                : async () => {
                    const t = await call<{ data: { ticket: string } }>('POST', '/_live/ticket');
                    return `${base}/_live?ticket=${enc(t.data.ticket)}${watch ? `&watch=${watch}` : ''}`;
                  },
              h,
            ),
        }
      : {}),
    async activity(object, opts = {}) {
      return call<TimelinePage>('GET', `/${enc(object)}/_timeline${pageQs(opts)}`);
    },
    async search(q, limit) {
      const p = new URLSearchParams({ q });
      if (limit !== undefined) p.set('limit', String(limit));
      return (await call<{ data: SearchGroupItem[] }>('GET', `/_search?${p.toString()}`)).data;
    },
    async watches(object, view) {
      const p = new URLSearchParams({ object, view });
      return (await call<{ data: WatchItem[] }>('GET', `/_watches?${p.toString()}`)).data;
    },
    async silenceWatch(id, hours) {
      const path = `/_watches/${enc(id)}/silence`;
      return hours === null ? call('DELETE', path) : call('PUT', path, { hours });
    },
    silence: async (object, id) =>
      (await call<{ data: SilenceItem | null }>('GET', `/${enc(object)}/${enc(id)}/_silence`)).data,
    async setSilence(object, id, hours) {
      const path = `/${enc(object)}/${enc(id)}/_silence`;
      return (
        await (hours === null
          ? call<{ data: SilenceItem }>('DELETE', path)
          : call<{ data: SilenceItem }>('PUT', path, { hours }))
      ).data;
    },
    keySilences: async () => (await call<{ data: KeySilenceItem[] }>('GET', '/_silences')).data,
    setKeySilence: async (signal, keys, hours) =>
      (await call<{ data: KeySilenceItem }>('PUT', `/_silences/${enc(signal)}`, { keys, hours }))
        .data,
    async work() {
      return (await call<{ data: WorkItems }>('GET', '/_work')).data;
    },
    async proposals(q = {}) {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) if (v !== undefined) p.set(k, v);
      const qs = p.size ? `?${p.toString()}` : '';
      return (await call<{ data: ProposalItem[] }>('GET', `/_proposals${qs}`)).data;
    },
    async approveProposal(id) {
      return (await call<{ data: ProposalItem }>('POST', `/_proposals/${enc(id)}/approve`, {}))
        .data;
    },
    async rejectProposal(id, note) {
      const body = note === undefined ? {} : { note };
      return (await call<{ data: ProposalItem }>('POST', `/_proposals/${enc(id)}/reject`, body))
        .data;
    },
    async lookup(object, ids) {
      if (!ids.length) return [];
      const q = `id[in]=${ids.map(enc).join(',')}&limit=500`;
      return (await this.list(object, q)).rows;
    },
    async notifications(opts = {}) {
      const q = new URLSearchParams();
      if (opts.unread) q.set('unread', 'true');
      if (opts.limit !== undefined) q.set('limit', String(opts.limit));
      const qs = q.toString();
      return (
        await call<{ data: NotificationItem[] }>('GET', `/_notifications${qs ? `?${qs}` : ''}`)
      ).data;
    },
    async unreadCount() {
      return (await call<{ data: { unread: number } }>('GET', '/_notifications/count')).data.unread;
    },
    async markRead(id) {
      await call('POST', `/_notifications/${enc(id)}/read`);
    },
    async markAllRead() {
      await call('POST', '/_notifications/read-all');
    },
    async members(all = false) {
      const path = `/_auth/members${all ? '?all=true' : ''}`;
      return (await call<{ data: Member[] }>('GET', path)).data;
    },
    async me() {
      return (await call<{ data: Me }>('GET', '/_auth/me')).data;
    },
    async setLang(lang) {
      await call('PATCH', '/_auth/me', { lang });
    },
    calendars: async () => (await call<{ data: CalendarAddress[] }>('GET', '/_calendars')).data,
    addCalendar: async (input) =>
      (await call<{ data: CalendarAddress & { path: string } }>('POST', '/_calendars', input)).data,
    async removeCalendar(id) {
      await call('DELETE', `/_calendars/${enc(id)}`);
    },
    reportMails: async () => (await call<{ data: ReportMailItem[] }>('GET', '/_report_mails')).data,
    saveReportMail: async (input) =>
      (await call<{ data: ReportMailItem }>('POST', '/_report_mails', input)).data,
    async removeReportMail(id) {
      await call('DELETE', `/_report_mails/${enc(id)}`);
    },
    sendReportMail: async (id) =>
      (await call<{ data: { problem?: string } }>('POST', `/_report_mails/${enc(id)}/_send`, {}))
        .data,
    repeats: async (object) =>
      (await call<{ data: RepeatItem[] }>('GET', `/${enc(object)}/_repeats`)).data,
    repeat: async (object, id) =>
      (await call<{ data: RepeatItem | null }>('GET', `/${enc(object)}/${enc(id)}/_repeat`)).data,
    setRepeat: async (object, id, input) =>
      (await call<{ data: RepeatItem }>('PUT', `/${enc(object)}/${enc(id)}/_repeat`, input)).data,
    async endRepeat(object, id) {
      await call('DELETE', `/${enc(object)}/${enc(id)}/_repeat`);
    },
    async report(object, view, query) {
      const q = query.replace(/^\?/, '');
      return (
        await call<{ data: ReportData }>(
          'GET',
          `/_reports/${enc(object)}/${enc(view)}${q ? `?${q}` : ''}`,
        )
      ).data;
    },
    async aggregate(object, query) {
      return (
        await call<{ data: AggregateRow[] }>(
          'GET',
          `/${enc(object)}/_aggregate${query ? `?${query.replace(/^\?/, '')}` : ''}`,
        )
      ).data;
    },
    async filters(object) {
      return (await call<{ data: SavedFilter[] }>('GET', `/_views/filters?object=${enc(object)}`))
        .data;
    },
    async saveFilter(input) {
      return (await call<{ data: SavedFilter }>('POST', '/_views/filters', input)).data;
    },
    async updateFilter(id, patch) {
      return (await call<{ data: SavedFilter }>('PATCH', `/_views/filters/${enc(id)}`, patch)).data;
    },
    async deleteFilter(id) {
      await call('DELETE', `/_views/filters/${enc(id)}`);
    },
    async setDefaultFilter(id) {
      return (await call<{ data: SavedFilter }>('POST', `/_views/filters/${enc(id)}/default`, {}))
        .data;
    },
    async clearDefaultFilter(object) {
      await call('DELETE', `/_views/default?object=${enc(object)}`);
    },
    confirm,
    takeOut: {
      state: async () =>
        (
          await call<{ data: Awaited<ReturnType<TakeOutSource['state']>> }>(
            'GET',
            '/_admin/take-out',
          )
        ).data,
      ask: async () => {
        await call('POST', '/_admin/take-out');
      },
      link: async (id, given) => {
        const { data } = await call<{ data: { ticket: string } }>(
          'POST',
          `/_admin/take-out/${enc(id)}/ticket`,
          given,
        );
        return `${base}/_admin/take-out/${enc(id)}/file?ticket=${enc(data.ticket)}`;
      },
      remove: async (id) => {
        await call('DELETE', `/_admin/take-out/${enc(id)}`);
      },
    },
    personal: {
      fields: async () =>
        (
          await call<{ data: { fields: Awaited<ReturnType<PersonalSource['fields']>> } }>(
            'GET',
            '/_admin/personal',
          )
        ).data.fields,
      find: async (q) =>
        (await call<{ data: PersonalFound }>('POST', '/_admin/personal/find', { q })).data,
      takeOut: async (q, records) =>
        (await call<{ data: unknown }>('POST', '/_admin/personal/take-out', { q, records })).data,
      keeping: async () => (await call<{ data: KeepingRule[] }>('GET', '/_admin/keeping')).data,
      setKeeping: async (object, on, rule) =>
        (
          await call<{ data: KeepingRule[] }>('PUT', `/_admin/keeping/${object}`, {
            on,
            ...(on ? { rule } : {}),
          })
        ).data,
      erase: async (q, records, again) =>
        (
          await call<{ data: Erased }>('POST', '/_admin/personal/erase', {
            q,
            records,
            ...(again === undefined ? {} : { again }),
          })
        ).data,
    },
    emails: {
      list: async () => (await call<{ data: EmailRules }>('GET', '/_admin/emails')).data,
      set: async (object, name, on, key) =>
        (
          await call<{ data: EmailRules }>('PUT', `/_admin/emails/${object}/${name}`, {
            on,
            ...(on ? { key } : {}),
          })
        ).data,
    },
    account: {
      get: async () => (await call<{ data: AccountData }>('GET', '/_auth/account')).data,
      async endSession(id) {
        await call('DELETE', `/_auth/sessions/${enc(id)}`);
      },
      async endOthers() {
        await call('DELETE', '/_auth/sessions');
      },
      async changePassword(password, next) {
        await call('PUT', '/_auth/me/password', { password, new_password: next });
      },
      signIns: async (id) =>
        (await call<{ data: AccountEvent[] }>('GET', `/_admin/people/${enc(id)}/sign-ins`)).data,
      rules: async () => (await call<{ data: SignInRules }>('GET', '/_admin/sign-in')).data,
      async setRules(on) {
        await call('PUT', '/_admin/sign-in', { new_device_mail: on });
      },
    },
    secondStep: {
      state: async () => (await call<{ data: SecondStepState }>('GET', '/_auth/second-step')).data,
      begin: async (password) =>
        (
          await call<{ data: { secret: string; uri: string } }>('POST', '/_auth/second-step', {
            password,
          })
        ).data,
      confirm: async (code) =>
        (await call<Codes>('POST', '/_auth/second-step/confirm', { code })).data.recovery_codes,
      renewCodes: async (password, code) =>
        (await call<Codes>('POST', '/_auth/second-step/recovery-codes', { password, code })).data
          .recovery_codes,
      async turnOff(password, code) {
        await call('POST', '/_auth/second-step/off', { password, code });
      },
      policy: async () =>
        (
          await call<{ data: { available: boolean; roles: string[] } }>(
            'GET',
            '/_admin/second-step',
          )
        ).data,
      async setPolicy(roles) {
        await call('PUT', '/_admin/second-step', { roles });
      },
      async reset(id) {
        await call('DELETE', `/_admin/people/${enc(id)}/second-step`);
      },
    },
    async login(email, password, tenant, code) {
      const body = { email, password, ...(tenant ? { tenant } : {}), ...(code ? { code } : {}) };
      return (await call<{ data: Session }>('POST', '/_auth/login', body)).data;
    },
    ssoUrl(next) {
      return `${base}/_auth/oidc/start?next=${encodeURIComponent(next)}`;
    },
    async form(name, tenant) {
      const q = tenant ? `?tenant=${enc(tenant)}` : '';
      return (await call<{ data: PublicForm }>('GET', `/_forms/${enc(name)}${q}`)).data;
    },
    async sendForm(name, values, files, tenant) {
      const q = tenant ? `?tenant=${enc(tenant)}` : '';
      const all = Object.entries(files).flatMap(([k, list]) => list.map((f) => [k, f] as const));
      const form = new FormData();
      form.append('_values', JSON.stringify(values));
      for (const [k, f] of all) form.append(k, f, f.name);
      await call('POST', `/_forms/${enc(name)}${q}`, all.length ? form : values);
    },
    async brand() {
      try {
        return (await call<{ data: Brand }>('GET', '/_brand')).data;
      } catch {
        return null;
      }
    },
    async demo() {
      try {
        return (await call<{ data: DemoInfo }>('GET', '/_demo')).data;
      } catch {
        return null;
      }
    },
    async demoLogin(role) {
      return (await call<{ data: Session }>('POST', '/_demo/login', { role })).data;
    },
    async logout() {
      await call('POST', '/_auth/logout');
    },
    async spec() {
      return call<SpecModel>('GET', '/_spec');
    },
    async integrations() {
      return (await call<{ data: IntegrationItem[] }>('GET', '/_admin/integrations')).data;
    },
    async rotateIntegration(name) {
      const path = `/_admin/integrations/${encodeURIComponent(name)}/rotate`;
      return (await call<{ data: { token: string; expires_at: string | null } }>('POST', path))
        .data;
    },
    async revokeIntegration(name) {
      await call('DELETE', `/_admin/integrations/${encodeURIComponent(name)}`);
    },
    people: {
      async list() {
        const r = await call<{ data: PersonItem[]; roles: string[]; links: boolean }>(
          'GET',
          '/_admin/people',
        );
        return { people: r.data, roles: r.roles, links: r.links };
      },
      async add(input) {
        type Added = { data: { person: PersonItem; link?: LinkResult } };
        return (await call<Added>('POST', '/_admin/people', input)).data;
      },
      async update(id, next) {
        return (await call<{ data: PersonItem }>('PATCH', `/_admin/people/${id}`, next)).data;
      },
      async link(id) {
        return (await call<{ data: LinkResult }>('POST', `/_admin/people/${id}/link`)).data;
      },
      async history(id) {
        return (await call<{ data: AuditEntry[] }>('GET', `/_admin/people/${id}/history`)).data;
      },
    },
    async openLink(token) {
      return (await call<{ data: LinkInfo }>('POST', '/_auth/link', { token })).data;
    },
    async setPassword(token, password) {
      const body = { token, password };
      return (await call<{ data: { email: string } }>('POST', '/_auth/password', body)).data;
    },
    async forgotPassword(email) {
      await call('POST', '/_auth/forgot', { email });
    },
    async studioCheck() {
      return (await call<{ data: StudioCheck }>('GET', '/_studio/check')).data;
    },
    async studioModel() {
      return (await call<{ data: SpecModel | null }>('GET', '/_studio/model')).data;
    },
    async studioPlan() {
      return (await call<{ data: StudioPlan }>('GET', '/_studio/plan')).data;
    },
    async studioBroken(path, ops) {
      return (await call<{ data: BrokenRule[] }>('POST', '/_studio/broken', { path, ops })).data;
    },
    async studioApply(allowDestructive) {
      return (
        await call<{ data: StudioPlan }>('POST', '/_studio/apply', {
          allow_destructive: allowDestructive,
        })
      ).data;
    },
    async studioFiles() {
      return (await call<{ data: { path: string; tag: string }[] }>('GET', '/_studio/files')).data;
    },
    async studioCreateObject(name, fields, access) {
      return (
        await call<{ data: StudioWriteResult }>('POST', '/_studio/object', { name, fields, access })
      ).data;
    },
    async studioPropose(files) {
      const sent = await Promise.all(
        files.map(async ({ name, data }) => ({
          name,
          ...(typeof data === 'string' ? { csv: data } : { xlsx: await base64(data) }),
        })),
      );
      return (await call<{ data: SheetObject[] }>('POST', '/_studio/propose', { files: sent }))
        .data;
    },
    async studioCreateObjects(objects, access) {
      return (
        await call<{ data: { names: string[] } }>('POST', '/_studio/objects', { objects, access })
      ).data;
    },
    async studioDeleteObject(name) {
      return (await call<{ data: { deleted: string[] } }>('DELETE', `/_studio/object/${enc(name)}`))
        .data;
    },
    async studioPreview(path, ops, route, as) {
      return (
        await call<{ data: { code: number; text: string } }>('POST', '/_studio/preview', {
          path,
          ops,
          route,
          as,
        })
      ).data;
    },
    async studioSandbox(path, ops, as) {
      const body = { path, ops, as };
      return (
        await call<{ data: { id: string } | { lines: string[] } }>('POST', '/_studio/sandbox', body)
      ).data;
    },
    async studioFile(path) {
      return (await call<{ data: StudioFileText }>('GET', `/_studio/file?path=${enc(path)}`)).data;
    },
    async studioWrite(path, yaml, o) {
      const body = {
        path,
        yaml,
        dry_run: o.dryRun,
        ...(o.base === undefined ? {} : { base: o.base }),
      };
      return (await call<{ data: StudioWriteResult }>('PUT', '/_studio/file', body)).data;
    },
    async studioPatch(path, ops, o) {
      const body = { path, ops, dry_run: o.dryRun, ...(o.base ? { base: o.base } : {}) };
      return (await call<{ data: StudioWriteResult }>('POST', '/_studio/patch', body)).data;
    },
  };
}
