// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Permissions cannot limit rows by a value, so requesters read a copy of the published articles.
 * Written by an agent in faz-17/02; typed, and the copy's lookup and version fixed by hand.
 */
import type { HookContext, HookDoc } from '@specdesk/core';

/** after_save: keeps the copy in step with the article. */
export async function publish_article(ctx: HookContext, doc: HookDoc): Promise<void> {
  const source = doc['id'] as string;
  const copy = (await ctx.records.list('published_article', { filter: { source } })).rows[0];
  if (doc['status'] !== 'published') {
    if (copy) await ctx.records.remove('published_article', copy.id);
    return;
  }
  const values = {
    source,
    title: doc['title'],
    body: doc['body'],
    category: doc['category'],
    tags: doc['tags'],
  };
  if (copy)
    await ctx.records.update('published_article', copy.id, { ...values, version: copy.version });
  else await ctx.records.insert('published_article', values);
}
