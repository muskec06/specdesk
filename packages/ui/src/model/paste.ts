// SPDX-License-Identifier: AGPL-3.0-or-later
/** Cells copied from a sheet, read for the columns of a table (faz-47/02b). */
import { fromPercent, isPercent, withoutSign, type Field } from '@specdesk/spec/browser';
import type { Lang } from '../i18n.js';

/** Rows and cells of a copied range; undefined for a text that belongs in one cell. */
export function pastedCells(text: string): string[][] | undefined {
  const body = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (!/[\t\n]/.test(body)) return undefined;
  const rows: string[][] = [[]];
  // A cell with a break or a quote in it stands in quotes.
  const cell = /("(?:[^"]|"")*"(?=[\t\n]|$)|[^\t\n]*)([\t\n]|$)/gy;
  for (let m = cell.exec(body); m; m = cell.exec(body)) {
    const v = m[1]!;
    rows
      .at(-1)!
      .push(
        v.startsWith('"') && v.endsWith('"') && v.length > 1
          ? v.slice(1, -1).replace(/""/g, '"')
          : v,
      );
    if (m[2] === '') break;
    if (m[2] === '\n') rows.push([]);
  }
  return rows;
}

/**
 * A number as people write it: `1.234,5` and `1,234.5` leave no doubt; `1,234` and `1.234` are read
 * as the language writes them. What is no number stays as it is, and the server says so.
 */
function readNumber(text: string, lang: Lang): string {
  const v = text.replace(/[\s\u00a0\u202f]/g, '').replace(/^[^\d.,+-]+|[^\d.,]+$/g, '');
  if (!/^[+-]?[\d.,]+$/.test(v)) return text;
  const [dot, comma] = [v.lastIndexOf('.'), v.lastIndexOf(',')];
  const many = (c: string) => v.split(c).length > 2;
  const mark =
    dot >= 0 && comma >= 0
      ? dot > comma
        ? '.'
        : ','
      : many('.') || many(',')
        ? ''
        : dot < 0 && comma < 0
          ? ''
          : /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(v)
            ? lang === 'en'
              ? '.'
              : ','
            : dot >= 0
              ? '.'
              : ',';
  const out = [...v]
    .map((c) => (c === '.' || c === ',' ? (c === mark ? '.' : '') : c))
    .join('')
    .replace(/^\+/, '');
  return /^-?\d*\.?\d+$/.test(out) ? out : text;
}

function readDate(text: string, lang: Lang): string {
  const m = /^(\d{1,2})([./])(\d{1,2})\2(\d{4})$/.exec(text);
  if (!m) return text;
  const [a, b] = [Number(m[1]), Number(m[3])];
  // With dots the day comes first everywhere; a slash tells only when one of them is no month.
  const dayFirst = m[2] === '.' || lang !== 'en' || a > 12;
  if (!dayFirst && b <= 12 && a !== b) return text;
  const [day, month] = dayFirst ? [a, b] : [b, a];
  return `${m[4]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const YES = /^(true|yes|evet|x|1|✓)$/i;
const NO = /^(false|no|hayır|hayir|0|)$/i;

/** One pasted text as the value of a field. A link keeps the text: the server finds its record. */
export function readCell(f: Field, raw: string, lang: Lang): unknown {
  const text = raw.trim();
  if (f.type === 'bool') return YES.test(text) ? true : NO.test(text) ? false : text;
  if (text === '') return null;
  const option = (s: string) => {
    const low = s.trim().toLocaleLowerCase(lang);
    return (
      f.options?.find(
        (o) =>
          o.value === s.trim() ||
          Object.values(o.label).some((l) => l?.toLocaleLowerCase(lang) === low),
      )?.value ?? s.trim()
    );
  };
  switch (f.type) {
    case 'int':
    case 'decimal':
    case 'money': {
      if (!isPercent(f)) return readNumber(text, lang);
      const signed = withoutSign(text);
      const n = readNumber(signed ?? text, lang);
      // `0.05` is the fraction as a sheet holds it; `5` is what people type here.
      return signed === undefined && Math.abs(Number(n)) < 1 ? n : fromPercent(n);
    }
    case 'date':
      return readDate(text, lang);
    case 'select':
      return option(text);
    case 'multiselect':
      return text.split(/[,;]/).map(option).filter(Boolean);
    default:
      return raw;
  }
}
