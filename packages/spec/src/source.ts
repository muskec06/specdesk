// SPDX-License-Identifier: AGPL-3.0-or-later
import { LineCounter, isMap, isNode, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import type { Code } from './codes.js';
import type { Diagnostic } from './diagnostics.js';

export type PathSeg = string | number;

/** A parsed YAML spec file that can map value paths back to line/column. */
export class SourceFile {
  readonly diagnostics: Diagnostic[] = [];
  /** Plain JS value; undefined when the YAML has errors. */
  readonly data: unknown;
  private readonly lc = new LineCounter();
  private readonly contents: unknown;

  constructor(
    readonly path: string,
    text: string,
  ) {
    const doc = parseDocument(text, {
      lineCounter: this.lc,
      uniqueKeys: true,
      prettyErrors: false,
    });
    this.contents = doc.contents;
    for (const e of doc.errors) {
      const { line, col } = this.lc.linePos(e.pos[0]);
      if (e.code === 'DUPLICATE_KEY') {
        const key = /^[^:\s]+/.exec(text.slice(e.pos[0]))?.[0] ?? '';
        this.diagnostics.push({
          file: path,
          line,
          col,
          code: 'SD033',
          message: `duplicate key '${key}'`,
        });
      } else {
        const msg = (e.message.split('\n')[0] ?? '').replace(/ at line \d+, column \d+:?$/, '');
        this.diagnostics.push({ file: path, line, col, code: 'SD001', message: msg });
      }
    }
    this.data = doc.errors.length ? undefined : doc.toJS();
  }

  /** Places told already as unreadable: what is missing there now is no mistake of its own. */
  private readonly unread = new Set<string>();

  /** The part at `path` could not be read and is told; what holds it lacks it from now on. */
  leftOut(path: readonly PathSeg[]): void {
    this.unread.add(JSON.stringify(path));
    if (path.length > 2) this.unread.add(JSON.stringify(path.slice(0, -1)));
  }

  /**
   * Position of the value at `path` (or of its key with `key: true`).
   * Falls back to the deepest existing ancestor.
   */
  at(path: readonly PathSeg[], opts: { key?: boolean } = {}): { line: number; col: number } {
    let node: unknown = this.contents;
    let best: Node | undefined = isNode(node) ? node : undefined;
    for (let i = 0; i < path.length; i++) {
      const seg = path[i];
      if (isMap(node)) {
        const pair = node.items.find((p) => isScalar(p.key) && p.key.value === seg);
        if (!pair) break;
        const key = isNode(pair.key) ? pair.key : undefined;
        const value = pair.value;
        const emptyValue = !isNode(value) || (isScalar(value) && value.value === null);
        if ((i === path.length - 1 && opts.key) || emptyValue) {
          best = key ?? best;
          break;
        }
        node = value;
        best = value as Node;
      } else if (isSeq(node) && typeof seg === 'number') {
        node = node.items[seg];
        if (!isNode(node)) break;
        best = node;
      } else break;
    }
    return this.lc.linePos(best?.range?.[0] ?? 0);
  }

  diag(
    code: Code,
    path: readonly PathSeg[],
    message: string,
    opts: { key?: boolean; hint?: string | undefined } = {},
  ): void {
    if (this.unread.has(JSON.stringify(path))) return;
    const { line, col } = this.at(path, opts);
    const d: Diagnostic = { file: this.path, line, col, code, message };
    if (opts.hint !== undefined) d.hint = opts.hint;
    this.diagnostics.push(d);
  }
}
