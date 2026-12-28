// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Live updates (faz-15/04a): Server-Sent Events. `change` has ids only, the client refetches;
 * with `?watch=` there are `signal` events with the values themselves (D-322).
 *
 * A client that reads slowly does not make the server keep a queue for it: of a value only the
 * newest waits, of changes a few, and past that the stream ends. A reconnect refetches everything.
 */
import type { ServerResponse } from 'node:http';
import {
  maySee,
  type LiveHub,
  type SignalFollower,
  type SignalHub,
  type SignalWatch,
} from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { ApiError } from './errors.js';

/** Entries of `watch`. */
export const WATCH_MAX = 200;
/** Changes that wait for a client that does not read. */
const WAITING_MAX = 500;
/** Heartbeats in a row a client may leave unread. */
const SILENT_MAX = 12;
/** Values that come close together go out in one event. */
const SIGNAL_MS = 200;

/**
 * `temperature:<key>:<key>,queue`: some keys of one signal, all of another. A key is
 * percent-encoded in itself, as it may have a comma or a colon in it.
 */
export function parseWatch(text: string): SignalWatch[] {
  const bad = (message: string) =>
    new ApiError('watch', 'AP001', message, 'watch=<signal>,<signal>:<key>:<key>; keys encoded');
  const out = text
    .split(',')
    .filter(Boolean)
    .flatMap((part): SignalWatch[] => {
      const [signal = '', ...keys] = part.split(':');
      if (!keys.length) return [{ signal }];
      return keys.map((k) => {
        try {
          return { signal, key: decodeURIComponent(k) };
        } catch {
          throw bad(`'${k.slice(0, 63)}' is not an encoded key`);
        }
      });
    });
  if (out.length > WATCH_MAX) throw bad(`${out.length} entries; at most ${WATCH_MAX}`);
  return out;
}

/** Writes events while the client reads; `idle` is called when there is room again. */
export function eventWriter(raw: ServerResponse, idle: () => void, end: () => void) {
  let n = 0;
  let waiting = new Set<string>();
  let unread = 0;
  const full = () => raw.writableNeedDrain;
  const event = (name: string, data: string) =>
    raw.write(`id: ${++n}\nevent: ${name}\ndata: ${data}\n\n`);
  raw.on('drain', () => {
    unread = 0;
    for (const data of waiting) {
      if (full()) return;
      waiting.delete(data);
      event('change', data);
    }
    if (!full()) idle();
  });
  return {
    full,
    change(data: string) {
      if (raw.writableEnded || raw.destroyed) return;
      if (!full() && !waiting.size) return void event('change', data);
      // The same record again says nothing more.
      waiting.add(data);
      if (waiting.size > WAITING_MAX) {
        waiting = new Set();
        end();
      }
    },
    signal: (data: string) => void event('signal', data),
    ping() {
      if (!full()) raw.write(': ping\n\n');
      else if (++unread >= SILENT_MAX) end();
    },
  };
}

export function liveRoute(
  api: FastifyInstance,
  o: {
    model: SpecModel;
    live: LiveHub;
    signals: SignalHub;
    /** Open streams, ended when the server closes. */
    streams: Set<() => void>;
    /** Seconds. */
    heartbeat: number;
    /** Who the token stands for now; undefined: signed out, or not let in any more. */
    contextOf(tokenId: string): Promise<{ roles: string[] } | undefined>;
  },
): void {
  const { model, live, signals, streams } = o;
  api.get('/_live', async (req, reply) => {
    if (!live.available)
      return reply.code(404).send({
        errors: [{ target: '_live', code: 'AP003', message: 'live updates are off' }],
      });
    const asked = new URLSearchParams(req.url.split('?')[1] ?? '').get('watch');
    const watch = asked === null ? undefined : parseWatch(asked);
    let ctx = req.ctx;
    const { tokenId } = req.auth;
    const raw = reply.raw;
    let follower: SignalFollower | undefined;
    let timer: NodeJS.Timeout | undefined;
    let first = true;
    let busy = false;
    let more = false;
    let closed = false;
    let off = (): void => undefined;

    const close = () => {
      closed = true;
      clearInterval(beat);
      clearTimeout(timer);
      off();
      follower?.stop();
      streams.delete(end);
    };
    const end = () => {
      close();
      // What a client does not read would wait for it for ever.
      if (raw.writableNeedDrain) raw.destroy();
      else raw.end();
    };
    const out = eventWriter(raw, () => void values(), end);

    /** The newest values, as soon as the client has read the last ones. */
    const values = async (): Promise<void> => {
      if (!follower || closed) return;
      if (busy) return void (more = true);
      if (out.full()) return; // again with `drain`
      busy = true;
      more = false;
      try {
        const news = await follower.take();
        if (!closed && (first || news.values.length || news.gone.length)) {
          out.signal(
            JSON.stringify({
              ...(first ? { all: true } : {}),
              values: news.values,
              ...(news.gone.length ? { gone: news.gone } : {}),
            }),
          );
          first = false;
        }
      } catch {
        // The database cannot be asked; the next heartbeat tries again.
      } finally {
        busy = false;
      }
      if (more) later();
    };
    const later = () => {
      if (closed || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void values();
      }, SIGNAL_MS);
      timer.unref();
    };

    off = await live.subscribe((e) => {
      if (!maySee(model, ctx, e)) return;
      const data = { object: e.object, id: e.id, kind: e.kind, action: e.action, by: e.by };
      out.change(JSON.stringify(data));
    });
    if (req.raw.destroyed) return void off();
    reply.hijack();
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-request-id': String(req.id),
    });
    // Clients reconnect after 3 s; a reconnect means "refetch what you show".
    raw.write('retry: 3000\n: connected\n\n');
    if (watch) {
      follower = signals.follow(ctx, watch, later);
      void values();
    }
    // Signed out, deactivated or other roles since: the stream follows (faz-20/02a).
    const check = async () => {
      const now = await o.contextOf(tokenId);
      if (closed) return;
      if (!now) return end();
      ctx = { ...ctx, roles: now.roles };
      await follower?.refresh(ctx);
      if (!closed && first && watch) later();
    };
    const beat = setInterval(
      () =>
        void check()
          .catch(() => undefined)
          .then(() => closed || out.ping()),
      o.heartbeat * 1000,
    );
    beat.unref();
    streams.add(end);
    req.raw.on('close', close);
  });
}
