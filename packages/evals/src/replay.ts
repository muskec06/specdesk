// SPDX-License-Identifier: AGPL-3.0-or-later
import type { AgentAdapter } from './harness.js';
import type { ReplayStep } from './task.js';

/**
 * Plays recorded tool calls in order (D-080). Keeps tasks solvable and tests the harness in
 * CI without a model; token counts are estimated by the harness. An argument `$id:<text>` is
 * the record id on the first line of earlier output that contains the text.
 */
export function replayAdapter(steps: readonly ReplayStep[]): AgentAdapter {
  return {
    name: 'replay',
    async run(session) {
      const seen: string[] = [];
      for (const s of steps) {
        const args = Object.fromEntries(
          Object.entries(s.args).map(([k, v]) => [k, resolveId(v, seen)]),
        );
        seen.push(...(await session.call(s.tool, args)).text.split('\n'));
      }
      return { turns: steps.length };
    },
  };
}

function resolveId(v: unknown, seen: readonly string[]): unknown {
  if (typeof v !== 'string' || !v.startsWith('$id:')) return v;
  const line = seen.find((l) => l.includes(v.slice(4)) && UUID.test(l));
  if (!line) throw new Error(`replay: no id for '${v.slice(4)}' in earlier output`);
  return UUID.exec(line)![0];
}

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;
