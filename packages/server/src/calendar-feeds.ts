// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A person's calendars for other programs (faz-24/05, D-257): `GET /_calendar.ics?key=…` answers
 * an iCalendar file (RFC 5545). The key is in the query, which the request log leaves out.
 */
import type { CalendarFeeds, Ctx, Doc, OpenFeed, RateStore } from '@specdesk/core';
import {
  currentOnly,
  dayStart,
  localDate,
  type CalendarViewDef,
  type ObjectDef,
} from '@specdesk/spec';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError, toHttp } from './errors.js';

/** Days before and after today that a feed holds, and the most entries. */
export const FEED_DAYS = { back: 90, ahead: 400 };
export const FEED_ENTRIES = 1000;
/** Programs ask every few minutes at most; whoever guesses keys gets no further. */
const PER_FEED = { max: 60, ms: 3_600_000 };
const UNKNOWN = { max: 20, ms: 3_600_000 };

/** A label in the person's language. */
export const labelOf = (l: Record<string, string | undefined>, lang: string): string =>
  l[lang] ?? l['en'] ?? Object.values(l)[0] ?? '';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** `20261224T183000Z` */
export const icsTime = (iso: string): string =>
  `${new Date(iso).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const icsDay = (day: string) => day.replace(/-/g, '');
const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const text = (s: string) =>
  s
    .replace(/[\\;,]/g, (c) => `\\${c}`)
    .replace(/\r\n?|\n/g, '\\n')
    // Other control characters end or break a line in some programs.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ');

/** At most 75 bytes a line, never inside a character; the rest goes on after a space. */
export function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  let size = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (size + n > (out.length ? 74 : 75)) {
      out.push(part);
      part = '';
      size = 0;
    }
    part += c;
    size += n;
  }
  return [...out, part].join('\r\n ');
}

export interface FeedEntry {
  /** Stays when the record moves, so that its entry moves. */
  uid: string;
  version: number;
  updated: string;
  title: string;
  /** A day (`YYYY-MM-DD`) or a moment. */
  start: string;
  /** Its last day, or the moment it ends. */
  end?: string | undefined;
  url?: string | undefined;
}

export function toIcs(name: string, entries: FeedEntry[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//specdesk//calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${text(name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of entries) {
    const allDay = e.start.length === 10;
    const end = e.end !== undefined && e.end > e.start ? e.end : undefined;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${text(e.uid)}`,
      `DTSTAMP:${icsTime(e.updated)}`,
      `LAST-MODIFIED:${icsTime(e.updated)}`,
      `SEQUENCE:${e.version}`,
      // The end of whole days is the day after the last one.
      ...(allDay
        ? [
            `DTSTART;VALUE=DATE:${icsDay(e.start)}`,
            `DTEND;VALUE=DATE:${icsDay(nextDay(end ?? e.start))}`,
            'TRANSP:TRANSPARENT',
          ]
        : [`DTSTART:${icsTime(e.start)}`, ...(end ? [`DTEND:${icsTime(end)}`] : [])]),
      `SUMMARY:${text(e.title)}`,
      ...(e.url ? [`URL:${e.url}`] : []),
      'END:VEVENT',
    );
  }
  return `${[...lines, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
}

/** Records of a calendar view as entries; days on the app's clock when the two fields differ. */
export function feedEntries(
  def: ObjectDef,
  view: CalendarViewDef,
  rows: Doc[],
  o: {
    app: string;
    zone: string | undefined;
    url: (id: string) => string | undefined;
    /** What the view's `show` says of a record, when it has one. */
    says?: (d: Doc) => string | undefined;
  },
): FeedEntry[] {
  return rows.flatMap((d): FeedEntry[] => {
    const start = d[view.date_field];
    if (typeof start !== 'string') return [];
    const raw = view.end_field === undefined ? undefined : d[view.end_field];
    // A day with a time at its end, or the other way round: both as days.
    const mixed = typeof raw === 'string' && (raw.length === 10) !== (start.length === 10);
    const day = (v: string) => (v.length === 10 ? v : localDate(new Date(v), o.zone));
    return [
      {
        uid: `${d.id}@${o.app}`,
        version: d.version,
        updated: String(d['updated_at']),
        title:
          o.says?.(d) || String((def.title_field && d[def.title_field]) || d.record_name || d.id),
        start: mixed ? day(start) : start,
        end: typeof raw === 'string' ? (mixed ? day(raw) : raw) : undefined,
        url: o.url(d.id),
      },
    ];
  });
}

/** The list queries of a feed: what starts in its days, and what started before and still goes on. */
export function feedQueries(
  def: ObjectDef,
  view: CalendarViewDef,
  query: string,
  zone: string | undefined,
  now = new Date(),
): string[] {
  const today = Date.parse(`${localDate(now, zone)}T00:00:00Z`);
  const day = (n: number) => new Date(today + n * 86_400_000).toISOString().slice(0, 10);
  const bound = (field: string, d: string) =>
    def.fields.find((f) => f.name === field)?.type === 'datetime'
      ? dayStart(d, zone).toISOString()
      : d;
  const { date_field: start, end_field: end } = view;
  const [from, to] = [day(-FEED_DAYS.back), day(FEED_DAYS.ahead)];
  const all = currentOnly(def, [view.filter, query].filter(Boolean).join('&'));
  const parts = (more: string[]) => [all, ...more, `sort=${start}`].filter(Boolean).join('&');
  return [
    parts([`${start}[gte]=${bound(start, from)}`, `${start}[lt]=${bound(start, to)}`]),
    ...(end
      ? [parts([`${start}[lt]=${bound(start, from)}`, `${end}[gte]=${bound(end, from)}`])]
      : []),
  ];
}

export function calendarFeedRoutes(
  api: FastifyInstance,
  feeds: CalendarFeeds,
  o: {
    /** The entries of a view for `ctx`; fails when it may not be read. */
    read: (
      ctx: Ctx,
      f: Pick<OpenFeed, 'object' | 'view' | 'query' | 'lang'> & { id?: string },
      req: FastifyRequest,
    ) => Promise<string>;
    /** A calendar without entries, for whoever may no longer read it. */
    empty: () => string;
    rates: RateStore;
    address: (req: FastifyRequest) => string;
    now?: () => number;
  },
): void {
  const now = o.now ?? Date.now;
  const person = (req: FastifyRequest): Ctx => {
    signedIn(req, 'calendar', 'calendar addresses');
    return req.ctx;
  };
  api.get('/_calendars', async (req) => ({ data: await feeds.list(req.ctx) }));
  api.post('/_calendars', async (req, reply) => {
    const ctx = person(req);
    const b = body(req);
    const get = (k: string, v = b[k]): string => {
      if (typeof v !== 'string' || v.length > 2000)
        throw new ApiError(k, 'AP001', `${k} must be a text`);
      return v;
    };
    const input = {
      object: get('object'),
      view: get('view'),
      query: get('query', b['query'] ?? '').replace(/^\?/, ''),
    };
    await o.read(ctx, { ...input, lang: null }, req);
    const { feed, key } = await feeds.create(ctx, input);
    return reply
      .code(201)
      .header('cache-control', 'no-store')
      .send({ data: { ...feed, path: `/api/v1/_calendar.ics?key=${key}` } });
  });
  api.delete<{ Params: { id: string } }>('/_calendars/:id', async (req, reply) => {
    await feeds.remove(person(req), req.params.id);
    return reply.code(204).send();
  });

  api.get('/_calendar.ics', async (req, reply) => {
    const late = (seconds: number) =>
      reply
        .code(429)
        .header('retry-after', String(seconds))
        .type('text/plain; charset=utf-8')
        .send('too many requests\n');
    const hit = async (name: string, l: { max: number; ms: number }) =>
      (await o.rates.hit(name, l.ms, now())) > l.max;
    const key = new URLSearchParams(req.url.split('?')[1] ?? '').get('key') ?? '';
    const feed = /^sdc_[\w-]{43}$/.test(key) ? await feeds.open(key) : undefined;
    if (!feed) {
      if (await hit(`calendar-unknown:${o.address(req)}`, UNKNOWN)) return late(3600);
      return reply.code(404).type('text/plain; charset=utf-8').send('no such calendar\n');
    }
    if (await hit(`calendar:${feed.id}`, PER_FEED)) return late(3600);
    // A lost role or a view that is gone empties the calendar: an error would keep the old entries.
    const ics = feed.ended
      ? o.empty()
      : await o.read(feed.ctx, feed, req).catch((e: unknown) => {
          // A fault of the server is not a reason to empty it: the program asks again later.
          if (toHttp(e).status >= 500) throw e;
          req.log.info({ feed: feed.id }, 'calendar not readable');
          return o.empty();
        });
    return reply
      .type('text/calendar; charset=utf-8')
      .header('cache-control', 'private, no-cache')
      .header('content-disposition', 'inline; filename="calendar.ics"')
      .header('x-robots-tag', 'noindex')
      .send(ics);
  });
}
