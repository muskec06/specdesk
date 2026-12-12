// SPDX-License-Identifier: AGPL-3.0-or-later

/** A parameterized SQL statement: values are never written into `text`. */
export interface Sql {
  readonly text: string;
  readonly values: readonly unknown[];
}

const MAX_IDENT_BYTES = 63;

/** A quoted SQL identifier (schema, table, column), possibly qualified. */
export class Identifier {
  readonly quoted: string;
  constructor(parts: readonly string[]) {
    if (parts.length === 0) throw new Error('identifier needs at least one part');
    this.quoted = parts.map(quotePart).join('.');
  }
}

function quotePart(part: string): string {
  if (part.length === 0 || part.includes('\0')) {
    throw new Error(`invalid SQL identifier '${part}'`);
  }
  if (Buffer.byteLength(part, 'utf8') > MAX_IDENT_BYTES) {
    throw new Error(`SQL identifier '${part}' is longer than ${MAX_IDENT_BYTES} bytes`);
  }
  return `"${part.split('"').join('""')}"`;
}

/** Trusted SQL text (keywords, operators). Never pass user input. */
class Raw {
  constructor(readonly text: string) {}
}

class Fragment implements Sql {
  constructor(
    readonly strings: readonly string[],
    readonly args: readonly unknown[],
  ) {}

  get text(): string {
    return build(this).text;
  }

  get values(): readonly unknown[] {
    return build(this).values;
  }
}

/** `ident('app_x', 'supplier')` → `"app_x"."supplier"` */
export function ident(...parts: string[]): Identifier {
  return new Identifier(parts);
}

/** Inserts trusted SQL text as is. Use only for constants written in code. */
export function unsafeRaw(text: string): Raw {
  return new Raw(text);
}

/**
 * Tagged template: sql`select * from ${ident('t')} where id = ${id}`.
 * Values become $1, $2, …; identifiers, raw text and nested fragments are inlined.
 */
export function sql(strings: TemplateStringsArray, ...args: unknown[]): Sql {
  return new Fragment([...strings], args);
}

/** Joins fragments, identifiers or values with a trusted separator (default ", "). */
export function join(items: readonly unknown[], separator = ', '): Sql {
  const strings = items.length === 0 ? [''] : ['', ...items.slice(1).map(() => separator), ''];
  return new Fragment(strings, items);
}

function build(root: Fragment): Sql {
  const values: unknown[] = [];
  const walk = (f: Fragment): string => {
    let text = f.strings[0] ?? '';
    f.args.forEach((arg, i) => {
      if (arg instanceof Fragment) text += walk(arg);
      else if (arg instanceof Identifier) text += arg.quoted;
      else if (arg instanceof Raw) text += arg.text;
      else {
        values.push(arg);
        text += `$${values.length}`;
      }
      text += f.strings[i + 1] ?? '';
    });
    return text;
  };
  const text = walk(root);
  return { text, values };
}
