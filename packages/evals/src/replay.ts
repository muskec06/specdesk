// SPDX-License-Identifier: AGPL-3.0-or-later
import type { AgentAdapter } from './harness.js';
import type { ReplayStep } from './task.js';

/**
 * Plays recorded tool calls in order (D-080). Keeps tasks solvable and tests the harness in
 * CI without a model; token counts are estimated by the harness.
 */
export function replayAdapter(steps: readonly ReplayStep[]): AgentAdapter {
  return {
    name: 'replay',
    async run(session) {
      for (const s of steps) await session.call(s.tool, s.args);
      return { turns: steps.length };
    },
  };
}
