// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The calls a hook or job makes through `ctx` (D-201). Agents forget `await`, so every call
 * belongs to the write anyway: calls run one after another (they share one connection, and
 * savepoints must not mix), the write waits for all of them, and one that fails without
 * anybody waiting for it fails the write.
 */
export interface HookCalls {
  /** Queues one call; `name` is what the hook wrote, e.g. `ctx.records.insert('task')`. */
  call<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Runs a hook and waits for the calls it left behind. */
  run(fn: () => void | Promise<void>): Promise<void>;
  /** The write is over: later calls are refused. */
  close(): void;
}

const noop = () => undefined;

/** A promise that knows whether anybody waits for it (`await` calls `then` of a subclass). */
class Watched<T> extends Promise<T> {
  static override get [Symbol.species]() {
    return Promise;
  }
  watched = false;
  override then<A = T, B = never>(
    ok?: ((value: T) => A | PromiseLike<A>) | null,
    bad?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    this.watched = true;
    return super.then(ok, bad);
  }
}

/** `together`: calls that share nothing need not wait for each other (`ctx.ask`, D-422). */
export function createHookCalls({ together = false } = {}): HookCalls {
  const active = new Set<Promise<void>>();
  let failed: { by: Watched<unknown>; error: unknown }[] = [];
  let last: Promise<unknown> = Promise.resolve();
  let closed = false;

  /** Waits for the calls left, and for those their continuations make. */
  async function drain(): Promise<void> {
    while (active.size) {
      await Promise.all(active);
      await new Promise((r) => setImmediate(r));
    }
  }

  return {
    call<T>(name: string, fn: () => Promise<T>): Promise<T> {
      if (closed) {
        const message = `${name} was called after the hook ended; await what it waits for`;
        process.emitWarning(message, 'HookWarning');
        const late = Promise.reject<T>(new Error(message));
        late.catch(noop);
        return late;
      }
      const result = together ? fn() : last.then(fn);
      if (!together) last = result.catch(noop);
      const out = new Watched<T>((ok, bad) => void result.then(ok, bad));
      const done: Promise<void> = result.then(noop, (error: unknown) => {
        failed.push({ by: out, error });
      });
      active.add(done);
      void done.then(() => active.delete(done));
      // Handled here, so a forgotten call cannot end the process; `run` reports it.
      Promise.prototype.then.call(out, noop, noop);
      return out;
    },
    async run(fn) {
      failed = [];
      try {
        await fn();
      } finally {
        await drain();
      }
      const forgotten = failed.find((f) => !f.by.watched);
      if (forgotten) throw forgotten.error;
    },
    close() {
      closed = true;
    },
  };
}
