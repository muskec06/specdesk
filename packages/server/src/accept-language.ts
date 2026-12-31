// SPDX-License-Identifier: AGPL-3.0-or-later
/** The language of `known` that `Accept-Language` wants most (`tr-TR,tr;q=0.9,en;q=0.8` → tr). */
export function acceptedLang(
  header: string | undefined,
  known: readonly string[],
): string | undefined {
  let best: string | undefined;
  let most = 0;
  // Longer than any browser sends: not worth reading.
  for (const part of (header ?? '').slice(0, 500).split(',')) {
    const [tag = '', ...params] = part.trim().split(/\s*;\s*/);
    const lang = tag.split('-')[0]!.toLowerCase();
    const q = Number(params.find((p) => p.startsWith('q='))?.slice(2) ?? 1);
    if (q > most && known.includes(lang)) [best, most] = [lang, q];
  }
  return best;
}
