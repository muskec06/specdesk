// SPDX-License-Identifier: AGPL-3.0-or-later
/** The people who save in load-signals.mjs, as a thread: it answers with the time each save took. */
import { performance } from 'node:perf_hooks';
import { parentPort, workerData } from 'node:worker_threads';

const { base, tokens, keys, saves, ms } = workerData;
const times = [];
const errors = [];
const every = (tokens.length * 1000) / saves;
const from = performance.now();
await Promise.all(
  tokens.map(async (token, n) => {
    for (let i = 0; ; i++) {
      const next = (i + n / tokens.length) * every;
      if (next > ms) return;
      await new Promise((r) => setTimeout(r, from + next - performance.now()));
      const s = performance.now();
      try {
        const r = await fetch(`${base}/note`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ body: `note ${n} ${i}`, tank: keys[(n * 97 + i) % keys.length] }),
        });
        const json = await r.json();
        if (!r.ok) errors.push(`/note ${r.status} ${JSON.stringify(json.errors?.[0])}`);
      } catch (e) {
        errors.push(`/note ${String(e?.cause ?? e)}`);
      }
      times.push(performance.now() - s);
    }
  }),
);
parentPort.postMessage({ times, errors });
