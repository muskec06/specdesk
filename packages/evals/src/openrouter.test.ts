// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CostCapReached, openRouterClient, toWire, type Budget } from './openrouter.js';

const reply = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('openRouterClient', () => {
  it('maps messages and tool calls, counts tokens and cost, retries 5xx', async () => {
    const sent: { body: string; auth: string }[] = [];
    const answers = [
      reply(503, 'busy'),
      reply(200, {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                { id: 'c1', type: 'function', function: { name: 'check', arguments: '{}' } },
                { id: 'c2', type: 'function', function: { name: 'data', arguments: 'not json' } },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 1200, completion_tokens: 30, cost: 0.0004 },
      }),
    ];
    const budget: Budget = { capUsd: 0.001, spent: 0 };
    const c = openRouterClient({
      model: 'x/y',
      budget,
      apiKey: 'k',
      retryMs: 0,
      fetch: (async (_u: string, init: RequestInit) => {
        sent.push({
          body: init.body as string,
          auth: (init.headers as Record<string, string>)['authorization']!,
        });
        return answers.shift()!;
      }) as typeof fetch,
    });
    const turn = await c.next(
      [
        { role: 'system', text: 'guide' },
        { role: 'user', text: 'brief' },
      ],
      [{ name: 'check', description: 'Check', inputSchema: { type: 'object' } }],
    );
    expect(sent).toHaveLength(2);
    expect(sent[1]!.auth).toBe('Bearer k');
    const body = JSON.parse(sent[1]!.body);
    expect(body).toMatchObject({
      model: 'x/y',
      messages: [
        { role: 'system', content: 'guide' },
        { role: 'user', content: 'brief' },
      ],
      tools: [{ type: 'function', function: { name: 'check', parameters: { type: 'object' } } }],
      usage: { include: true },
    });
    expect(turn).toEqual({
      calls: [
        { id: 'c1', name: 'check', args: {} },
        { id: 'c2', name: 'data', args: {} },
      ],
      usage: { input: 1200, output: 30 },
      cost: 0.0004,
    });
    expect(budget.spent).toBe(0.0004);
    budget.spent = 0.001;
    await expect(c.next([], [])).rejects.toBeInstanceOf(CostCapReached);
  });

  it('sends assistant tool calls and tool results back in the chat shape', () => {
    expect(
      toWire([
        { role: 'assistant', calls: [{ id: 'a', name: 'render', args: { route: '/' } }] },
        { role: 'tool', id: 'a', text: 'ok', error: false },
      ]),
    ).toEqual([
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'a', type: 'function', function: { name: 'render', arguments: '{"route":"/"}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'a', content: 'ok' },
    ]);
  });
});
