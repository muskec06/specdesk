// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Provider-neutral model adapter (D-080): a tool-use loop over any client that maps these
 * messages to its API. No provider is wired here; choosing one is a user decision (faz-6/07).
 */
import type { AgentAdapter, ToolInfo } from './harness.js';

export type Message =
  | { role: 'system' | 'user'; text: string }
  | { role: 'assistant'; text?: string; calls: ToolCall[] }
  | { role: 'tool'; id: string; text: string; error: boolean };

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ModelTurn {
  text?: string;
  calls: ToolCall[];
  usage: { input: number; output: number };
}

export interface ModelClient {
  /** Name shown in results, e.g. the provider and model id. */
  name: string;
  next(messages: readonly Message[], tools: readonly ToolInfo[]): Promise<ModelTurn>;
}

/** Loops until the model answers without tool calls (or a harness limit stops it). */
export function modelAdapter(client: ModelClient, opts: { maxTurns?: number } = {}): AgentAdapter {
  const maxTurns = opts.maxTurns ?? 60;
  return {
    name: client.name,
    async run(session) {
      const messages: Message[] = [
        { role: 'system', text: session.guide },
        { role: 'user', text: session.brief },
      ];
      let input = 0;
      let output = 0;
      let turns = 0;
      while (turns < maxTurns) {
        const turn = await client.next(messages, session.tools);
        turns++;
        input += turn.usage.input;
        output += turn.usage.output;
        messages.push({
          role: 'assistant',
          ...(turn.text !== undefined ? { text: turn.text } : {}),
          calls: turn.calls,
        });
        if (turn.calls.length === 0) break;
        for (const c of turn.calls) {
          const r = await session.call(c.name, c.args);
          messages.push({ role: 'tool', id: c.id, text: r.text, error: r.error });
        }
      }
      return { tokensIn: input, tokensOut: output, turns };
    },
  };
}
