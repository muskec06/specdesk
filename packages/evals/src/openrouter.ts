// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * OpenRouter chat client for the eval model adapter (faz-11/04): OpenAI-style tool calls,
 * usage with cost, a spending cap shared by the runs of one model and retries on 429/5xx.
 * The key comes from OPENROUTER_API_KEY or a proxy that adds it; it is never logged.
 */
import type { ToolInfo } from './harness.js';
import type { Message, ModelClient, ModelTurn, ToolCall } from './model.js';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

/** Spending of one model across runs; `next` refuses once `spent` reaches `capUsd`. */
export interface Budget {
  capUsd: number;
  spent: number;
}

export class CostCapReached extends Error {
  constructor(readonly capUsd: number) {
    super(`cost cap of $${capUsd} reached`);
  }
}

export interface OpenRouterOptions {
  model: string;
  budget: Budget;
  apiKey?: string;
  maxTokens?: number;
  fetch?: typeof fetch;
  /** Waits between retries in ms (tests pass 0). */
  retryMs?: number;
}

interface WireCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
type WireMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: WireCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** Messages in the chat-completions shape. */
export function toWire(messages: readonly Message[]): WireMessage[] {
  return messages.map((m): WireMessage => {
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.id, content: m.text };
    if (m.role === 'assistant')
      return {
        role: 'assistant',
        content: m.text ?? null,
        ...(m.calls.length
          ? {
              tool_calls: m.calls.map((c) => ({
                id: c.id,
                type: 'function' as const,
                function: { name: c.name, arguments: JSON.stringify(c.args) },
              })),
            }
          : {}),
      };
    return { role: m.role, content: m.text };
  });
}

export const toolsWire = (tools: readonly ToolInfo[]) =>
  tools.map((t) => ({
    type: 'function' as const,
    function: { name: t.name, description: t.description ?? '', parameters: t.inputSchema },
  }));

/** Arguments the model sent; unparsable JSON becomes `{}` (the tool then reports what is missing). */
function parseArgs(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text || '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface WireResponse {
  choices?: {
    message?: { content?: string | null; tool_calls?: WireCall[] };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { message?: string; code?: number };
}

export function openRouterClient(o: OpenRouterOptions): ModelClient {
  const doFetch = o.fetch ?? globalThis.fetch.bind(globalThis);
  // The environment's proxy injects the real key; a placeholder keeps the header well formed.
  const key = o.apiKey ?? process.env['OPENROUTER_API_KEY'] ?? 'sk-or-placeholder';
  let seq = 0;
  return {
    name: o.model,
    async next(messages, tools): Promise<ModelTurn> {
      if (o.budget.spent >= o.budget.capUsd) throw new CostCapReached(o.budget.capUsd);
      const body = JSON.stringify({
        model: o.model,
        messages: toWire(messages),
        tools: toolsWire(tools),
        max_tokens: o.maxTokens ?? 4096,
        usage: { include: true },
      });
      let res: WireResponse | undefined;
      let last = '';
      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, (o.retryMs ?? 2000) * 2 ** attempt));
        const r = await doFetch(OPENROUTER_URL, {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body,
        });
        const text = await r.text();
        if (r.status === 429 || r.status >= 500) {
          last = `${r.status} ${text.slice(0, 200)}`;
          continue;
        }
        if (!r.ok) throw new Error(`openrouter ${r.status}: ${text.slice(0, 300)}`);
        res = JSON.parse(text) as WireResponse;
        if (res.error) {
          last = `${res.error.code ?? ''} ${res.error.message ?? ''}`;
          res = undefined;
          continue;
        }
        break;
      }
      if (!res) throw new Error(`openrouter failed after retries: ${last}`);
      const msg = res.choices?.[0]?.message ?? {};
      const cost = res.usage?.cost ?? 0;
      o.budget.spent += cost;
      const calls: ToolCall[] = (msg.tool_calls ?? []).map((c) => ({
        id: c.id || `call_${++seq}`,
        name: c.function.name,
        args: parseArgs(c.function.arguments),
      }));
      return {
        ...(msg.content ? { text: msg.content } : {}),
        calls,
        usage: {
          input: res.usage?.prompt_tokens ?? 0,
          output: res.usage?.completion_tokens ?? 0,
        },
        cost,
      };
    },
  };
}
