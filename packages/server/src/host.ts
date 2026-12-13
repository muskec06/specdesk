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
  close(): Promise<void>;
}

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
      server = createHttpServer((req, res) => current.routing(req, res));
      return new Promise((done, fail) => {
        server!.once('error', fail);
        server!.listen(port, address, () => {
          const a = server!.address();
          const p = typeof a === 'object' && a ? a.port : port;
          done(`http://${address.includes(':') ? `[${address}]` : address}:${p}`);
        });
      });
    },
    async close() {
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((done) => server!.close(() => done()));
      }
      await Promise.all([current.close(), ...[...retired].map((a) => a.close())]);
      retired.clear();
    },
  };
  current = await build(host);
  await current.ready();
  return host;
}
