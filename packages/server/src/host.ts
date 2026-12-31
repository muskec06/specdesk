// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A served app that can be rebuilt in place (D-097): after the studio migrates the database,
 * the next request goes to a server built from the new model, without a restart.
 */
import { createServer as createHttpServer, type Server } from 'node:http';
import type { FastifyInstance } from 'fastify';

export interface AppHost {
  /** The app serving requests now. */
  readonly app: FastifyInstance;
  /** Builds a new app and sends the next requests to it; the old one closes a little later. */
  reload(): Promise<void>;
  /** Listens on `port` and `host`; returns the address like `http://127.0.0.1:3000`. */
  listen(port: number, host: string): Promise<string>;
  /**
   * Stops accepting connections, lets running requests finish (at most `graceMs`, default
   * 10 s, then cuts the rest) and closes the apps (D-119).
   */
  close(graceMs?: number): Promise<void>;
}

/**
 * Longer than proxies keep an idle connection (nginx 60 s, Caddy 2 min): the one that sends the
 * next request must be the one that closes, else that request is lost (502). Node says 5 s.
 */
export const KEEP_ALIVE_MS = 125_000;

export async function createAppHost(
  build: (host: AppHost) => Promise<FastifyInstance>,
): Promise<AppHost> {
  let current: FastifyInstance;
  let server: Server | undefined;
  const retired = new Set<FastifyInstance>();
  const host: AppHost = {
    get app() {
      return current;
    },
    async reload() {
      const next = await build(host);
      await next.ready();
      const old = current;
      current = next;
      // The request that asked for the reload is still running on the old app.
      retired.add(old);
      setTimeout(() => {
        retired.delete(old);
        void old.close();
      }, 1000).unref();
    },
    listen(port, address) {
      server = createHttpServer({ keepAliveTimeout: KEEP_ALIVE_MS }, (req, res) =>
        current.routing(req, res),
      );
      return new Promise((done, fail) => {
        server!.once('error', fail);
        server!.listen(port, address, () => {
          const a = server!.address();
          const p = typeof a === 'object' && a ? a.port : port;
          done(`http://${address.includes(':') ? `[${address}]` : address}:${p}`);
        });
      });
    },
    async close(graceMs = 10_000) {
      if (server) {
        const s = server;
        const closed = new Promise<void>((done) => s.close(() => done()));
        // Keep-alive connections go as soon as their request is answered.
        const idle = setInterval(() => s.closeIdleConnections(), 50);
        const cut = setTimeout(() => s.closeAllConnections(), graceMs);
        s.closeIdleConnections();
        await closed;
        clearInterval(idle);
        clearTimeout(cut);
      }
      await Promise.all([current.close(), ...[...retired].map((a) => a.close())]);
      retired.clear();
    },
  };
  current = await build(host);
  await current.ready();
  return host;
}
