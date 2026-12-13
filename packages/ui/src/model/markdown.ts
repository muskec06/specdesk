// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The safe markdown subset of page text blocks (D-061): `#`/`##`/`###` headings,
 * paragraphs, `-` lists; inline **bold**, *italic*, `code` and [links](/path).
 * Never HTML: everything else stays literal text. Links go to app paths
 * (`/...`) or https URLs only.
 */
export type Inline =
  | { t: 'text'; text: string }
  | { t: 'strong' | 'em' | 'code'; text: string }
  | { t: 'link'; text: string; href: string };

export type MdBlock =
  | { t: 'heading'; level: 1 | 2 | 3; inline: Inline[] }
  | { t: 'para'; inline: Inline[] }
  | { t: 'list'; items: Inline[][] };

const INLINE = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** A link target is kept only when it is an app path or an https URL. */
export function safeHref(href: string): string | undefined {
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  return /^https:\/\/[^\s]+$/.test(href) ? href : undefined;
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const push = (text: string) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev?.t === 'text') prev.text += text;
    else out.push({ t: 'text', text });
  };
  for (const m of src.matchAll(INLINE)) {
    push(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) out.push({ t: 'strong', text: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'em', text: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'code', text: m[3] });
    else {
      const href = safeHref(m[5]!);
      if (href) out.push({ t: 'link', text: m[4]!, href });
      else push(m[4]!);
    }
  }
  push(src.slice(last));
  return out;
}

export function parseMarkdown(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  let para: string[] = [];
  let list: Inline[][] | undefined;
  const flush = () => {
    if (para.length) out.push({ t: 'para', inline: parseInline(para.join(' ')) });
    para = [];
    if (list) out.push({ t: 'list', items: list });
    list = undefined;
  };
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const li = /^[-*]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (h) {
      flush();
      out.push({ t: 'heading', level: h[1]!.length as 1 | 2 | 3, inline: parseInline(h[2]!) });
    } else if (li) {
      if (para.length) flush();
      (list ??= []).push(parseInline(li[1]!));
    } else {
      if (list) flush();
      para.push(line);
    }
  }
  flush();
  return out;
}

function inlineText(parts: Inline[]): string {
  return parts.map((p) => (p.t === 'link' ? `${p.text} (${p.href})` : p.text)).join('');
}

/** Plain-text lines for `render --text`: markup dropped, link targets kept, headings `== x`. */
export function markdownLines(src: string): string[] {
  return parseMarkdown(src).flatMap((b) =>
    b.t === 'heading'
      ? [`${'='.repeat(b.level + 1)} ${inlineText(b.inline)}`]
      : b.t === 'para'
        ? [inlineText(b.inline)]
        : b.items.map((i) => `- ${inlineText(i)}`),
  );
}
