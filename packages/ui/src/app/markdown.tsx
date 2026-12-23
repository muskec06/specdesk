// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { parseMarkdown, type Inline } from '../model/markdown.js';

function inline(parts: Inline[]): ReactNode[] {
  return parts.map((p, i) => {
    switch (p.t) {
      case 'text':
        return p.text;
      case 'strong':
        return <strong key={i}>{p.text}</strong>;
      case 'em':
        return <em key={i}>{p.text}</em>;
      case 'code':
        return (
          <code key={i} className="rounded bg-surface-2 px-1 text-xs">
            {p.text}
          </code>
        );
      case 'link':
        return p.href.startsWith('/') ? (
          <Link key={i} to={p.href} className="text-accent underline">
            {p.text}
          </Link>
        ) : (
          <a key={i} href={p.href} rel="noopener noreferrer" className="text-accent underline">
            {p.text}
          </a>
        );
    }
  });
}

const HEADING = ['', 'text-xl font-semibold', 'text-base font-semibold', 'text-sm font-semibold'];

/** Safe markdown subset (D-061) as React elements; never raw HTML. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      {parseMarkdown(text).map((b, i) => {
        if (b.t === 'heading') {
          const H = (['h2', 'h2', 'h3', 'h4'] as const)[b.level];
          return (
            <H key={i} className={HEADING[b.level]}>
              {inline(b.inline)}
            </H>
          );
        }
        if (b.t === 'para') return <p key={i}>{inline(b.inline)}</p>;
        return (
          <ul key={i} className="list-disc pl-5">
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
