// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Answers that nobody reads (D-342). What a client does not take waits in the memory of the server:
 * so a person and an organisation have so much under way and no more, and a connection that takes
 * nothing for a while is ended. Requests of one person are answered so many at a time, the others
 * wait for their turn: what is made at once is in the memory too.
 */
import type { Socket } from 'node:net';
import { Readable } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';

const MB = 1024 * 1024;
export interface AnswerLimits {
  /** Bytes on their way to one person, and to all of an organisation. */
  person: number;
  organisation: number;
  /** Milliseconds in which something has to be read; it is noticed after twice that at the latest. */
  unread: number;
}
export const ANSWERS: AnswerLimits = { person: 32 * MB, organisation: 128 * MB, unread: 30_000 };

/** A smaller answer is always sent: errors, and what is not worth to be made again. */
const SMALL = 64 * 1024;
/** What an answer in parts holds: some of the file, or some hundred rows. */
export const PARTS = { file: 256 * 1024, rows: 4 * MB };

/** Requests in work at once: of ten connections to the database one person leaves some to others. */
const AT_ONCE = { person: 8, organisation: 64 };

/** A body has to come: this many bytes in as many milliseconds, or its end (2 KB a second). */
const SENDING = { bytes: 32 * 1024, ms: 15_000 };

/** Headers of an answer that is not sent after all. */
const OF_THE_ANSWER = ['content-type', 'content-length', 'content-disposition', 'etag'];

export class Answers {
  readonly #limits: AnswerLimits;
  readonly #sending: typeof SENDING;
  readonly #waiting = new Map<string, number>();
  readonly #working = new Map<string, { now: number; line: (() => void)[] }>();
  readonly #turns = new WeakMap<FastifyRequest, () => void>();
  readonly #connections = new WeakMap<Socket, Set<() => void>>();

  constructor(limits: Partial<AnswerLimits & { sending: typeof SENDING }> = {}) {
    const { sending = SENDING, ...rest } = limits;
    this.#limits = { ...ANSWERS, ...rest };
    this.#sending = sending;
  }

  /** Refuses the request of someone whose answers wait to be read. `more`: bytes of this one. */
  admit(req: FastifyRequest, reply: FastifyReply, shared: boolean, more = 0): void {
    for (const [who, most, counts] of this.#who(req, shared, more)) {
      const now = this.#waiting.get(who) ?? 0;
      // One answer alone may be larger than the limit.
      if (now === 0 || now + counts <= most) continue;
      reply.header('retry-after', '5');
      throw new ApiError('server', 'AP009', `${Math.ceil(now / MB)} MB of answers wait to be read`);
    }
  }

  /** Waits for the turn of this request; it is over with its answer. */
  async turn(req: FastifyRequest, reply: FastifyReply, shared: boolean): Promise<void> {
    this.admit(req, reply, shared);
    const [who] = this.#who(req, shared)[0] ?? [];
    if (!who) return;
    // Gone while the token was looked up: nobody will say that this one ended.
    if (reply.raw.destroyed || req.raw.destroyed || req.raw.socket?.destroyed) throw left();
    const most = shared ? AT_ONCE.organisation : AT_ONCE.person;
    const all = this.#working.get(who) ?? { now: 0, line: [] };
    this.#working.set(who, all);
    let state: 'waits' | 'works' | 'over' = all.now < most ? 'works' : 'waits';
    let wake = (): void => undefined;
    const end = () => {
      if (state === 'works') {
        const next = all.line.shift();
        if (next) next();
        else if (--all.now === 0) this.#working.delete(who);
      } else if (state === 'waits') {
        // Given up while it waits: it leaves the line and never had a turn.
        all.line.splice(all.line.indexOf(wake), 1);
        state = 'over';
        wake();
      }
      state = 'over';
    };
    this.#turns.set(req, end);
    reply.raw.once('close', end);
    if (state === 'works') {
      all.now++;
      return this.#receive(req, reply);
    }
    await new Promise<void>((ok) => {
      wake = () => {
        if (state === 'waits') state = 'works';
        ok();
      };
      all.line.push(wake);
    });
    if ((state as string) === 'over') throw left();
    // Meanwhile answers of the same person may have piled up.
    this.admit(req, reply, shared);
    this.#receive(req, reply);
  }

  /** Sending a body slowly must not keep the turn. */
  #receive(req: FastifyRequest, reply: FastifyReply): void {
    const { raw } = req;
    if (
      raw.complete ||
      !(Number(raw.headers['content-length']) || raw.headers['transfer-encoding'])
    )
      return;
    let last = raw.socket.bytesRead;
    const timer = setInterval(() => {
      const now = raw.socket.bytesRead;
      if (raw.complete) clearInterval(timer);
      else if (now - last < this.#sending.bytes) raw.socket.destroy();
      last = now;
    }, this.#sending.ms).unref();
    reply.raw.once('close', () => clearInterval(timer));
  }

  /** Called with every answer of the API before it goes out: counts it until it is sent. */
  send(req: FastifyRequest, reply: FastifyReply, shared: boolean, payload: unknown): void {
    this.#turns.get(req)?.();
    const bytes = sizeOf(payload);
    if (bytes > SMALL)
      try {
        this.admit(req, reply, shared, bytes);
      } catch (e) {
        if (payload instanceof Readable) payload.destroy();
        for (const name of OF_THE_ANSWER) reply.removeHeader(name);
        throw e;
      }
    const { socket } = req.raw;
    const gone = reply.raw.destroyed || socket?.destroyed;
    if (!bytes || gone) return;
    const who = this.#who(req, shared, bytes);
    for (const [id, , counts] of who) this.#waiting.set(id, (this.#waiting.get(id) ?? 0) + counts);
    let counted = true;
    const sent = () => {
      if (!counted) return;
      counted = false;
      this.#connections.get(socket)?.delete(sent);
      for (const [id, , counts] of who) {
        const rest = this.#waiting.get(id)! - counts;
        if (rest > 0) this.#waiting.set(id, rest);
        else this.#waiting.delete(id);
      }
    };
    reply.raw.once('finish', sent);
    reply.raw.once('close', sent);
    // An answer behind another one on the same connection does not hear that it ended.
    if (socket) this.#withConnection(socket, sent);
  }

  /** From here on the client has to read. While the answer is being made it has nothing to. */
  watch(req: FastifyRequest, reply: FastifyReply): void {
    const { unread } = this.#limits;
    reply.raw.setTimeout(unread, () => {
      const { socket } = req.raw;
      const { _handle } = socket as unknown as { _handle?: { writeQueueSize?: number } };
      // Nothing waits for the client: it is the client who waits, for the next rows.
      if (socket.writableLength || _handle?.writeQueueSize) socket.destroy();
      else socket.setTimeout(unread);
    });
  }

  /** Who it is counted for, how much they may have, and how much of `bytes` counts. */
  #who(req: FastifyRequest, shared: boolean, bytes = 0): [string, number, number][] {
    const { ctx, auth } = req;
    if (!ctx) return [];
    const { person, organisation } = this.#limits;
    // One very large answer of one person does not refuse the whole organisation.
    const all: [string, number, number] = [ctx.tenantId!, organisation, Math.min(bytes, person)];
    // Everybody in a demo is the same person.
    if (shared) return [all];
    return [[`${ctx.tenantId} ${ctx.userId ?? auth.tokenId}`, person, bytes], all];
  }

  #withConnection(socket: Socket, sent: () => void): void {
    let all = this.#connections.get(socket);
    if (!all) {
      all = new Set();
      this.#connections.set(socket, all);
      const each = all;
      socket.once('close', () => [...each].forEach((f) => f()));
    }
    all.add(sent);
  }
}

const left = () => new ApiError('server', 'AP009', 'nobody waits for this');

/** An answer in parts that says how much of it is held at once. */
const weights = new WeakMap<Readable, number>();
export const holding = (stream: Readable, bytes: number): Readable => {
  weights.set(stream, bytes);
  return stream;
};

function sizeOf(payload: unknown): number {
  if (typeof payload === 'string') return Buffer.byteLength(payload);
  if (payload instanceof Uint8Array) return payload.byteLength;
  if (payload instanceof Readable) return weights.get(payload) ?? PARTS.file;
  return 0;
}
