// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values that move, for a demo (D-332): a demo has no source outside, so signals with `sample` get
 * theirs from here. Numbers swing around their sample, a sample of 0 stands still, and what is one
 * of several goes from one to the next.
 */
import type { RecordService, SignalHub } from '@specdesk/core';
import type { SignalDef, SignalValue, SpecModel } from '@specdesk/spec';

/** Records of an object that get values, the oldest ones: as many as `render --text` shows. */
const RECORDS = 50;
/** People add records in a demo too. */
const LOOK_AGAIN = 30_000;
const SLOWEST = 2000;
/** How long one of several choices stays. */
const STAYS = 20_000;

const digits = (n: number): number => String(n).split('.')[1]?.length ?? 0;

/** What the `i`-th key of a signal says at `ms`. */
export function demoValue(def: SignalDef, i: number, ms: number): SignalValue {
  const sample = def.sample!;
  const at = sample[i % sample.length]!;
  if (typeof at !== 'number')
    return sample[(i + Math.floor((ms + i * 3700) / STAYS)) % sample.length]!;
  if (at === 0) return 0;
  const all = sample.filter((v) => typeof v === 'number');
  const span = Math.max(...all) - Math.min(...all) || Math.abs(at);
  // Two waves of different length, so that it does not look like one.
  const swing = 0.7 * Math.sin(ms / 9000 + i * 1.7) + 0.3 * Math.sin(ms / 2300 + i);
  const places =
    def.type === 'int' ? 0 : (def.decimals ?? Math.min(6, Math.max(...all.map(digits))));
  const v = Number((at + span * 0.12 * swing).toFixed(places));
  // What is never below zero in the samples is not here either.
  return at > 0 ? Math.max(0, v) : v;
}

/** Sends them until the answer is called. */
export function moveSignals(
  signals: Pick<SignalHub, 'publish'>,
  records: Pick<RecordService, 'list'>,
  model: SpecModel,
  tenantId: string,
): () => void {
  const ctx = { tenantId };
  const known = new Map<string, { at: number; keys: Promise<string[]> }>();
  const keysOf = (def: SignalDef): Promise<string[]> => {
    if (def.of === undefined)
      return Promise.resolve(def.sample!.map((_, i) => `${def.name} ${i + 1}`));
    const old = known.get(def.of);
    if (old && Date.now() - old.at < LOOK_AGAIN) return old.keys;
    const keys = records
      .list(ctx, def.of, {
        sort: [{ field: 'created_at' }, { field: 'record_name' }],
        limit: RECORDS,
      })
      .then((x) => x.rows.map((r) => r.id));
    known.set(def.of, { at: Date.now(), keys });
    // Asked again the next time.
    keys.catch(() => known.delete(def.of!));
    return keys;
  };
  const timers = (model.app.signals ?? [])
    .filter((def) => def.sample?.length)
    .map((def) => {
      const send = async () => {
        const keys = await keysOf(def);
        const now = Date.now();
        await signals.publish(
          ctx,
          keys.map((key, i) => ({ signal: def.name, key, value: demoValue(def, i, now) })),
        );
      };
      // The database of a demo that is being reset is closed under it.
      const quiet = () => void send().catch(() => undefined);
      quiet();
      const often = Math.min(Math.max(def.every, SLOWEST), def.stale_after / 2);
      return setInterval(quiet, often).unref();
    });
  return () => timers.forEach((t) => clearInterval(t));
}
