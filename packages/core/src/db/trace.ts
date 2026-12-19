// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A tracing hook that background work (job runs, outbox sends) calls around each unit of
 * work (faz-14/04b). Core knows no tracer; serve passes one that opens a root span, and
 * `error` names the failure of a run that returned instead of throwing.
 */
export type Trace = <T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  run: () => Promise<T>,
  error?: (result: T) => string | undefined,
) => Promise<T>;
