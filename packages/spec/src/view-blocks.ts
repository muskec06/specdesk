// SPDX-License-Identifier: AGPL-3.0-or-later
/** The checks of the blocks of a page. */
import { z } from 'zod';
import { checkProps, type ComponentInfo } from './components.js';
import { parseGroupBy } from './far.js';
import { filterProblem } from './filter.js';
import { parseWith } from './issues.js';
import { limitField, MARK_TONES, type Marks } from './marks.js';
import type { AttentionSource, Block, I18nText, PageFilter } from './model.js';
import {
  allBlocks,
  filteredObject,
  PAGE_FILTER_KINDS,
  PAGE_PERIODS,
  parsePagePeriod,
  unlikeFilter,
} from './page-filter.js';
import type { FieldType } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';
import { isName, isPlainObject } from './util.js';
import {
  checkMeasure,
  checkOverTime,
  checkOwnShape,
  checkQuery,
  farRef,
  fieldRef,
  fieldRefs,
  GROUPABLE,
  hintFor,
  i18n,
  marksOf,
  peersKey,
  STRIP,
  type FieldInfo,
  type ObjectFields,
} from './view-fields.js';
import {
  BLOCK_KINDS,
  BLOCK_SCHEMAS,
  datesFor,
  GROUP_BY,
  SIGNAL_BLOCKS,
  STACKABLE,
} from './view-schemas.js';

export interface BlockCtx {
  src: SourceFile;
  objects: ObjectFields;
  viewNames: Map<string, Set<string>>;
  /** `<object>.<view>` → its type. */
  viewTypes: Map<string, string>;
  pages: Set<string>;
  components: Map<string, ComponentInfo>;
  signals: Record<string, { type: string; of?: string | undefined }>;
  /** The keys the pages name of each signal, for a block that names none. */
  keys: Map<string, Set<string>>;
  /** Pages some link leads to, filled while links are checked. */
  linked: Set<string>;
}

/** Blocks of a page, section or tab on a grid of `columns`; `depth` 1 = inside a group. */
export function checkBlocks(
  ctx: BlockCtx,
  at: PathSeg[],
  raw: unknown[],
  columns: number,
  depth: number,
): Block[] {
  const out: Block[] = [];
  raw.forEach((b, i) => {
    const blk = checkBlock(ctx, [...at, i], b, columns, depth);
    if (blk) out.push(blk);
  });
  return out;
}

export function checkLinks(
  ctx: BlockCtx,
  at: PathSeg[],
  raw: { label: unknown; to: string }[],
): { label: I18nText; to: string }[] {
  return raw.map((l, i) => ({
    label: i18n(l.label as Parameters<typeof i18n>[0], 'link'),
    to: checkTo(ctx, [...at, i, 'to'], l.to),
  }));
}

/** A filter of a page (faz-30/02a): its fields mean one thing, and some block follows it. */
export function pageFilter(
  ctx: BlockCtx,
  at: PathSeg[],
  fname: string,
  f: {
    label?: string | Record<string, string> | undefined;
    on: Record<string, string>;
    default?: string | boolean | undefined;
  },
  blocks: Block[],
): PageFilter | undefined {
  const { src, objects } = ctx;
  if (!isName(fname)) {
    src.diag('SD014', at, `invalid filter name '${fname}'`, { key: true });
    return undefined;
  }
  let out: PageFilter | undefined;
  let first: { name: string; info: FieldInfo } | undefined;
  let good = true;
  for (const [object, fieldName] of Object.entries(f.on)) {
    const p = [...at, 'on', object];
    const fields = objects.get(object);
    if (!fields) {
      src.diag('VW001', p, `unknown object '${object}'`, {
        hint: hintFor(object, objects.keys(), 'objects'),
        key: true,
      });
      good = false;
      continue;
    }
    const info: FieldInfo | undefined =
      fieldName === 'id'
        ? { type: 'link', to: object }
        : farRef(src, p, fieldName, fields, objects, {
            types: Object.keys(PAGE_FILTER_KINDS),
            what: 'a page filter reads a date, select, bool, link or text field, or id',
          });
    if (!info) {
      good = false;
      continue;
    }
    if (!first) {
      first = { name: `${object}.${fieldName}`, info };
      out = {
        name: fname,
        kind: PAGE_FILTER_KINDS[info.type]!,
        ...(f.label !== undefined ? { label: i18n(f.label, fname) } : {}),
        on: {},
        ...(info.to ? { to: info.to } : {}),
      };
    } else {
      const differs = unlikeFilter(first.info, info);
      if (differs) {
        src.diag('VW018', p, `'${object}.${fieldName}' ${differs} '${first.name}'`, {
          hint: 'one choice must mean the same in every object; make two filters',
        });
        good = false;
        continue;
      }
    }
    out!.on[object] = fieldName;
    if (f.default === undefined) continue;
    const value = String(f.default);
    const problem =
      out!.kind === 'period'
        ? parsePagePeriod(value)
          ? undefined
          : {
              message: `'${value}' is not a period`,
              hint: `use ${PAGE_PERIODS.join(', ')} or 2026-01-01..2026-03-31`,
            }
        : filterProblem(fieldName, { ...info, type: info.type as FieldType }, 'eq', value);
    if (problem) {
      src.diag('VW004', [...at, 'default'], problem.message, { hint: problem.hint });
      return undefined;
    }
    out!.default = value;
  }
  if (!out) {
    if (good)
      src.diag('VW018', at, `filter '${fname}' names no object`, {
        hint: 'e.g. on: { order: order_date, invoice: issued_on }',
        key: true,
      });
    return undefined;
  }
  // What a component reads is in its code.
  const all = allBlocks(blocks);
  if (
    good &&
    !all.some((b) => b.kind === 'component' || out!.on[filteredObject(b) ?? ''] !== undefined)
  )
    src.diag('VW018', at, `no block follows filter '${fname}'`, {
      hint: `blocks over ${Object.keys(f.on).join(', ')} would; activity, record by id and forms do not`,
      key: true,
    });
  return out;
}

/** A link target: /<object>[/new|?query] or /p/<page> (VW006). */
function checkTo(ctx: BlockCtx, at: PathSeg[], to: string): string {
  const target = to.replace(/^\//, '').split(/[/?]/)[0] ?? '';
  const ok = to.startsWith('/p/')
    ? ctx.pages.has(to.slice(3).split(/[/?]/)[0]!)
    : ctx.objects.has(target);
  if (ok && to.startsWith('/p/')) ctx.linked.add(to.slice(3).split(/[/?]/)[0]!);
  if (!ok)
    ctx.src.diag('VW006', at, `unknown link target '${to}'`, {
      hint: 'use /<object>[/new|?query] or /p/<page>',
    });
  return to;
}

/** component (faz-12/04a): a known app component and props that match its declaration. */
export function componentBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  o: { name: string; props?: Record<string, unknown> | undefined } & Record<string, unknown>,
  columns: number,
): Block | undefined {
  const { src } = ctx;
  const c = ctx.components.get(o.name);
  if (!c) {
    src.diag('CM001', [...p, 'name'], `unknown component '${o.name}'`, {
      hint: ctx.components.size
        ? hintFor(o.name, ctx.components.keys(), 'components')
        : `add or mend components/${o.name}.ts (props, text) and components/${o.name}.tsx (the view)`,
    });
    return undefined;
  }
  const props = o.props ?? {};
  for (const [k, message] of checkProps(c.props, props, ctx.objects))
    src.diag(
      'CM003',
      k ? [...p, 'props', k] : o.props ? [...p, 'props'] : [...p, 'name'],
      message,
      {
        hint: `props of ${o.name}: ${
          Object.entries(c.props)
            .map(([n, s]) => `${n}: ${s.type}${s.optional ? '?' : ''}`)
            .join(', ') || 'none'
        }`,
        key: k !== '',
      },
    );
  if (o['span'] !== undefined && (o['span'] as number) > columns)
    src.diag(
      'VW012',
      [...p, 'span'],
      `span ${String(o['span'])} is wider than the ${columns} columns`,
      {
        hint: `use span 1..${columns}, or raise columns`,
      },
    );
  const span = Math.min((o['span'] as number | undefined) ?? 2, columns);
  const out: Record<string, unknown> = {
    kind: 'component',
    span,
    spanMd: Math.min((o['span_md'] as number | undefined) ?? span, 2, columns),
    name: o.name,
    props: { ...props },
  };
  if (o['card'] === false) out['card'] = false;
  if (o['label'] !== undefined)
    out['label'] = i18n(o['label'] as Parameters<typeof i18n>[0], o.name);
  return out as unknown as Block;
}

/** image and gallery (faz-12/03b): assets, or an attachment field of records. */
function pictureBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  kind: 'image' | 'gallery',
  o: Record<string, unknown>,
  columns: number,
  raw: unknown,
): Block | undefined {
  const { src } = ctx;
  const assets = kind === 'image' ? 'src' : 'images';
  const hasAssets = o[assets] !== undefined;
  // A source the schema refused (SD012) already has its message.
  const written = (raw as Record<string, Record<string, unknown> | undefined>)[kind];
  if (!hasAssets && written?.[assets] !== undefined) return undefined;
  const fromRecords = o['object'] !== undefined || o['field'] !== undefined;
  if (hasAssets === fromRecords) {
    src.diag(
      'VW015',
      p,
      `${kind} needs ${assets} or object and field, not ${hasAssets ? 'both' : 'neither'}`,
      {
        hint:
          kind === 'image'
            ? 'e.g. {image: {src: assets/cover.png}} or {image: {object: item, field: image}}'
            : 'e.g. {gallery: {images: [{src: assets/a.png}]}} or {gallery: {object: item, field: image}}',
        key: true,
      },
    );
    return undefined;
  }
  if (fromRecords && (o['object'] === undefined || o['field'] === undefined)) {
    src.diag(
      'VW015',
      [...p, o['object'] === undefined ? 'field' : 'object'],
      'object and field go together',
      {
        hint: 'name the object and its attachment field',
        key: true,
      },
    );
    return undefined;
  }
  const extra = ['filter', 'limit'].find((k) => hasAssets && o[k] !== undefined);
  if (extra) {
    src.diag('VW015', [...p, extra], `${extra} goes with object and field`, {
      hint: `remove ${extra}, or show pictures of records`,
      key: true,
    });
    return undefined;
  }
  if (o['span'] !== undefined && (o['span'] as number) > columns)
    src.diag(
      'VW012',
      [...p, 'span'],
      `span ${String(o['span'])} is wider than the ${columns} columns`,
      {
        hint: `use span 1..${columns}, or raise columns`,
      },
    );
  const span = Math.min(
    (o['span'] as number | undefined) ?? (kind === 'image' ? 2 : columns),
    columns,
  );
  const out: Record<string, unknown> = {
    kind,
    span,
    spanMd: Math.min((o['span_md'] as number | undefined) ?? span, 2, columns),
    fit: o['fit'] ?? 'cover',
    height: o['height'] ?? 'medium',
  };
  if (o['card'] === false) out['card'] = false;
  if (o['label'] !== undefined) out['label'] = i18n(o['label'] as Parameters<typeof i18n>[0], kind);
  if (o['alt'] !== undefined) out['alt'] = i18n(o['alt'] as Parameters<typeof i18n>[0], 'image');
  if (o['to'] !== undefined) out['to'] = checkTo(ctx, [...p, 'to'], o['to'] as string);
  if (o['src'] !== undefined) out['src'] = o['src'];
  if (o['images'] !== undefined)
    out['images'] = (o['images'] as { src: string; alt?: unknown; to?: string }[]).map((im, i) => ({
      src: im.src,
      ...(im.alt !== undefined ? { alt: i18n(im.alt as Parameters<typeof i18n>[0], 'image') } : {}),
      ...(im.to !== undefined ? { to: checkTo(ctx, [...p, 'images', i, 'to'], im.to) } : {}),
    }));
  if (fromRecords) {
    const object = o['object'] as string;
    const fields = ctx.objects.get(object);
    if (!fields) {
      src.diag('VW001', [...p, 'object'], `unknown object '${object}'`, {
        hint: hintFor(object, ctx.objects.keys(), 'objects'),
      });
      return undefined;
    }
    fieldRef(src, [...p, 'field'], o['field'], fields, {
      types: ['attachment'],
      what: `${kind} needs an attachment field`,
    });
    checkQuery(
      src,
      [...p, 'filter'],
      o['filter'] as string | undefined,
      'filter',
      fields,
      ctx.objects,
    );
    for (const k of ['object', 'field', 'filter']) if (o[k] !== undefined) out[k] = o[k];
    if (kind === 'gallery') out['limit'] = o['limit'] ?? 8;
  }
  return out as unknown as Block;
}

/** `attention`: each source is one of records, a watched report or approvals (D-317). */
function attentionBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  b: z.infer<(typeof BLOCK_SCHEMAS)['attention']>,
  columns: number,
): Block {
  const { src, objects, viewNames } = ctx;
  if (b.span !== undefined && b.span > columns)
    src.diag('VW012', [...p, 'span'], `span ${b.span} is wider than the ${columns} columns`, {
      hint: `use span 1..${columns}, or raise columns`,
    });
  const span = Math.min(b.span ?? 2, columns);
  const from = b.from.flatMap((s, i): AttentionSource[] => {
    const at = [...p, 'from', i];
    const fields = objects.get(s.object);
    if (!fields) {
      src.diag('VW001', [...at, 'object'], `unknown object '${s.object}'`, {
        hint: hintFor(s.object, objects.keys(), 'objects'),
      });
      return [];
    }
    const kinds = (['where', 'report', 'approvals'] as const).filter((k) => s[k] !== undefined);
    if (kinds.length !== 1) {
      src.diag(
        'VW004',
        at,
        kinds.length ? `${kinds.join(' and ')} do not go together` : 'nothing says which records',
        { hint: "one of where: 'due[lt]=$today', report: <a report with watch>, approvals: true" },
      );
      return [];
    }
    const [kind] = kinds;
    for (const k of ['sort', 'show', 'tone'] as const)
      if (s[k] !== undefined && kind !== 'where' && !(k === 'tone' && kind === 'approvals'))
        src.diag('VW004', [...at, k], `${k} does not go with ${kind}`, {
          hint: k === 'tone' ? 'its limits say it' : `${k} goes with where`,
        });
    const base = {
      object: s.object,
      ...(s.why === undefined ? {} : { why: i18n(s.why, 'why') }),
    };
    const tone = s.tone ?? 'warning';
    if (kind === 'approvals') return [{ kind: 'approvals', ...base, tone }];
    if (kind === 'report') {
      const names = viewNames.get(s.object);
      if (!names?.has(s.report!)) {
        src.diag('VW006', [...at, 'report'], `unknown view '${s.report}' of ${s.object}`, {
          hint: `views: ${[...(names ?? [])].join(', ') || 'none (defaults only)'}`,
        });
        return [];
      }
      return [{ kind: 'report', ...base, view: s.report! }];
    }
    checkQuery(src, [...at, 'where'], s.where, 'filter', fields, objects);
    checkQuery(src, [...at, 'sort'], s.sort, 'sort', fields);
    s.show?.forEach((f, j) => {
      const info = farRef(src, [...at, 'show', j], f, fields, objects);
      if (info && (info.type === 'table' || info.type === 'attachment'))
        src.diag('VW003', [...at, 'show', j], `'${f}' is ${info.type}`, {
          hint: 'show single values',
        });
    });
    if (s.why === undefined) {
      src.diag('VW004', at, 'where needs why: the reason people read', {
        hint: 'e.g. why: { en: Late, tr: Gecikti }',
      });
      return [];
    }
    return [
      {
        kind: 'records',
        object: s.object,
        filter: s.where!,
        why: i18n(s.why, 'why'),
        tone,
        ...(s.sort === undefined ? {} : { sort: s.sort }),
        show: [...(s.show ?? [])],
      },
    ];
  });
  return {
    kind: 'attention',
    span,
    spanMd: Math.min(b.span_md ?? span, 2, columns),
    ...(b.card === false ? { card: false as const } : {}),
    ...(b.label === undefined ? {} : { label: i18n(b.label, 'attention') }),
    from,
    limit: b.limit ?? 8,
  };
}

function checkSignalBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  kind: 'kpi' | 'chart',
  raw: unknown,
  columns: number,
): Block | undefined {
  const { src, objects, signals } = ctx;
  const schema = SIGNAL_BLOCKS[kind];
  const o = parseWith(src, schema as (typeof SIGNAL_BLOCKS)['chart'], raw, p, () =>
    Object.keys(schema.shape),
  );
  if (!o) return undefined;
  const s = signals[o.signal];
  if (!s) {
    src.diag('VW001', [...p, 'signal'], `unknown signal '${o.signal}'`, {
      hint: hintFor(o.signal, Object.keys(signals), 'signals in app.yaml'),
    });
    return undefined;
  }
  const bad = (key: string | undefined, what: string, hint: string) =>
    src.diag('VW004', key ? [...p, key] : p, what, { hint });
  const show = kind === 'kpi' ? 'number' : o.chart;
  const numeric = s.type === 'int' || s.type === 'decimal';
  if (!numeric && show !== 'number')
    bad('signal', `a chart needs numbers; ${o.signal} is ${s.type}`, 'show it with kpi');
  if (!numeric && o.marks)
    bad('marks', `marks are limits of a number; ${o.signal} is ${s.type}`, 'leave them out');
  const fields = s.of === undefined ? undefined : objects.get(s.of);
  if (s.of !== undefined && !fields) return undefined; // said in app.yaml
  if (fields) checkQuery(src, [...p, 'filter'], o.filter, 'filter', fields, objects);
  else if (o.filter !== undefined)
    bad('filter', `${o.signal} is of no object, so there is nothing to filter`, 'key: <text>');
  for (const tone of MARK_TONES) {
    const by = limitField((o.marks as Marks | undefined)?.[tone]);
    if (!by) continue;
    if (!fields)
      bad('marks', `${o.signal} is of no object, so '${by.field}' is no limit`, "a number: '>80'");
    else
      fieldRef(src, [...p, 'marks', tone], by.field, fields, {
        types: ['int', 'decimal'],
        what: 'a limit is a number field of the record',
      });
  }
  const one = show === 'number' || show === 'line';
  const stands = peersKey(o.marks as Marks | undefined);
  if (one && stands)
    src.diag('VW019', [...p, 'marks', stands], 'a line has one key: there is nothing beside it', {
      hint: 'chart: bar or hbar shows many; or give a fixed limit',
    });
  if (one && (fields ? (o.key === undefined) === (o.filter === undefined) : o.key === undefined))
    bad(
      o.key === undefined ? undefined : 'key',
      o.key === undefined
        ? `which value of ${o.signal}? it has one for each ${s.of ?? 'key'}`
        : 'key and filter: one says it',
      s.of
        ? 'filter: name=<..> (the first that matches), or key: <id>'
        : o.key === undefined && ctx.keys.has(o.signal)
          ? `key: <text>; shown elsewhere: ${[...ctx.keys.get(o.signal)!].slice(0, 8).join(', ')}`
          : 'key: <text>, as its source names it',
    );
  else if (one && fields && o.key !== undefined && !/^[0-9a-f-]{36}$/i.test(o.key))
    bad('key', `'${o.key}' is not the id of a ${s.of!}`, 'filter: name=<..> finds it by a field');
  if (!one && o.key !== undefined)
    bad('key', `${show} shows many keys`, 'chart: line or kpi for one; filter narrows them');
  if (one && o.limit !== undefined) bad('limit', 'a line has one key', 'leave limit out');
  if (o.span !== undefined && o.span > columns)
    src.diag('VW012', [...p, 'span'], `span ${o.span} is wider than the ${columns} columns`, {
      hint: `use span 1..${columns}, or raise columns`,
    });
  const span = Math.min(o.span ?? (kind === 'kpi' ? 1 : 2), columns);
  return {
    kind: 'signal',
    show,
    signal: o.signal,
    span,
    spanMd: Math.min(o.span_md ?? span, 2, columns),
    ...(o.span === undefined && kind === 'kpi' ? { grow: true } : {}),
    ...(o.card === false ? { card: false } : {}),
    ...(o.label !== undefined ? { label: i18n(o.label, o.signal) } : {}),
    ...(s.of !== undefined ? { object: s.of } : {}),
    ...(o.key !== undefined ? { key: o.key } : {}),
    ...(o.filter !== undefined ? { filter: o.filter } : {}),
    ...(o.limit !== undefined ? { limit: o.limit } : {}),
    ...marksOf(src, [...p, 'marks'], o.marks as Marks | undefined),
  };
}

function checkBlock(
  ctx: BlockCtx,
  at: PathSeg[],
  raw: unknown,
  columns: number,
  depth: number,
): Block | undefined {
  const { src, objects, viewNames } = ctx;
  const kind =
    isPlainObject(raw) && Object.keys(raw).length === 1 ? Object.keys(raw)[0]! : undefined;
  if (!kind || !(BLOCK_KINDS as readonly string[]).includes(kind)) {
    // Several keys usually means the block's settings were written beside its kind.
    const keys = isPlainObject(raw) ? Object.keys(raw) : [];
    const kinds = keys.filter((k) => (BLOCK_KINDS as readonly string[]).includes(k));
    const rest = keys.filter((k) => !kinds.includes(k));
    // The common slip (agent evals, faz-12/06): `- kpi: {...}` with `label:` beside it.
    const what =
      kinds.length === 1 && rest.length
        ? `block has ${rest.join(', ')} beside ${kinds[0]}: move ${rest.length > 1 ? 'them' : 'it'} into ${kinds[0]}: {..., ${rest.join(', ')}}`
        : keys.length > 1
          ? `block has keys ${keys.join(', ')}; it needs exactly one`
          : `unknown block '${kind ?? typeof raw}'`;
    src.diag('VW007', at, what, {
      hint: `one key per block, settings inside it, e.g. {kpi: {object, measure, label}}; kinds: ${BLOCK_KINDS.join(', ')}`,
    });
    return undefined;
  }
  const p: PathSeg[] = [...at, kind];
  if ((kind === 'section' || kind === 'tabs') && depth > 0) {
    src.diag('VW014', [...at, kind], `${kind} inside a section or tab`, {
      hint: 'put sections and tabs at the top of the page blocks',
      key: true,
    });
    return undefined;
  }
  const inside = (raw as Record<string, unknown>)[kind];
  if ((kind === 'kpi' || kind === 'chart') && isPlainObject(inside) && 'signal' in inside)
    return checkSignalBlock(ctx, p, kind, inside, columns);
  const schema = BLOCK_SCHEMAS[kind as keyof typeof BLOCK_SCHEMAS];
  const keys =
    'shape' in schema
      ? Object.keys(schema.shape)
      : kind === 'tabs' || kind === 'links'
        ? ['label', kind === 'tabs' ? 'blocks' : 'to']
        : [];
  const b = parseWith(src, schema, (raw as Record<string, unknown>)[kind], p, () => keys);
  if (b === undefined) return undefined;
  const full = { span: columns, spanMd: Math.min(columns, 2) };
  if (kind === 'text') return { kind: 'text', ...full, text: i18n(b as string, 'text') };
  if (kind === 'links')
    return {
      kind: 'links',
      ...full,
      links: checkLinks(ctx, p, b as { label: unknown; to: string }[]),
    };
  const empty = (where: PathSeg[], what: string) =>
    src.diag('VW013', where, `empty ${what}`, {
      hint: `add blocks to the ${what}, or remove it`,
      key: true,
    });
  if (kind === 'section') {
    const s = b as z.infer<(typeof BLOCK_SCHEMAS)['section']>;
    const inner = s.columns ?? columns;
    if (!s.blocks.length) empty(p, 'section');
    const out: Block = {
      kind: 'section',
      ...full,
      columns: inner,
      blocks: checkBlocks(ctx, [...p, 'blocks'], s.blocks, inner, depth + 1),
    };
    if (s.label !== undefined) out.label = i18n(s.label, 'section');
    if (s.description !== undefined) out.description = i18n(s.description, 'description');
    if (s.collapsible || s.collapsed) out.collapsible = true;
    if (s.collapsed) out.collapsed = true;
    if (s.card) out.card = true;
    return out;
  }
  if (kind === 'tabs') {
    const tabs = b as z.infer<(typeof BLOCK_SCHEMAS)['tabs']>;
    if (!tabs.length) empty(p, 'tabs');
    return {
      kind: 'tabs',
      ...full,
      tabs: tabs.map((tab, i) => {
        if (!tab.blocks.length) empty([...p, i], 'tab');
        return {
          label: i18n(tab.label, `tab ${i + 1}`),
          blocks: checkBlocks(ctx, [...p, i, 'blocks'], tab.blocks, columns, depth + 1),
        };
      }),
    };
  }
  if (kind === 'component')
    return componentBlock(
      ctx,
      p,
      b as { name: string; props?: Record<string, unknown> } & Record<string, unknown>,
      columns,
    );
  if (kind === 'attention')
    return attentionBlock(ctx, p, b as z.infer<(typeof BLOCK_SCHEMAS)['attention']>, columns);
  if (kind === 'image' || kind === 'gallery')
    return pictureBlock(ctx, p, kind, b as Record<string, unknown>, columns, raw);
  const o = b as Record<string, unknown> & {
    object: string;
    span?: number;
    span_md?: number;
    card?: boolean;
    label?: string;
  };
  const fields = objects.get(o.object);
  if (!fields) {
    src.diag('VW001', [...p, 'object'], `unknown object '${o.object}'`, {
      hint: hintFor(o.object, objects.keys(), 'objects'),
    });
    return undefined;
  }
  checkQuery(src, [...p, 'filter'], o['filter'] as string | undefined, 'filter', fields, objects);
  if (kind === 'list')
    checkQuery(src, [...p, 'sort'], o['sort'] as string | undefined, 'sort', fields);
  if (o.span !== undefined && o.span > columns)
    src.diag('VW012', [...p, 'span'], `span ${o.span} is wider than the ${columns} columns`, {
      hint: `use span 1..${columns}, or raise columns`,
    });
  const span = Math.min(
    o.span ?? (kind === 'kpi' || kind === 'progress' ? 1 : kind === 'status' ? columns : 2),
    columns,
  );
  const out: Record<string, unknown> = {
    kind,
    span,
    spanMd: Math.min(o.span_md ?? span, 2, columns),
  };
  if (o.span === undefined && (kind === 'kpi' || kind === 'progress')) out['grow'] = true;
  if (o.card === false) out['card'] = false;
  if (o.label !== undefined) out['label'] = i18n(o.label, kind);
  if (kind === 'list' && o['sort'] !== undefined) out['sort'] = o['sort'];
  for (const k of [
    'object',
    'filter',
    'chart',
    'group',
    'by',
    'stack',
    'beside',
    'view',
    'limit',
    'date',
    'period',
    'better',
    'before',
  ])
    if (o[k] !== undefined) out[k] = o[k];
  if (o['running']) out['running'] = true;
  if (kind === 'timeline' || kind === 'progress' || kind === 'compare')
    return dataBlock(src, p, kind, o, fields, objects, out);
  if (kind === 'record') return recordBlock(src, p, o, fields, out);
  if (kind === 'status') {
    const states = [...fields].find(([, f]) => f.states)?.[0];
    const field = o['field'] ?? states;
    if (field === undefined) {
      const selects = [...fields].filter(([, f]) => f.type === 'select').map(([n]) => n);
      src.diag('VW004', p, `${o.object} has no workflow, so status needs a field`, {
        hint: selects.length ? `field: ${selects.join(' | ')}` : 'give the object a select field',
      });
      return undefined;
    }
    if (!fieldRef(src, [...p, 'field'], field, fields, STRIP)) return undefined;
    out['field'] = field;
    return out as unknown as Block;
  }
  if (o['marks'] !== undefined) {
    const parts = o['stack'] === undefined ? 'beside' : 'stack';
    const why =
      o['chart'] !== 'bar' && o['chart'] !== 'hbar'
        ? `marks go with bars, not with chart: ${String(o['chart'])}`
        : o[parts] !== undefined
          ? `marks color a whole bar, and ${parts} colors its parts`
          : undefined;
    if (why) src.diag('VW004', [...p, 'marks'], why, { hint: 'use chart: bar or hbar alone' });
  }
  if (kind === 'chart') {
    const own = checkOwnShape(src, p, o, fields);
    if (own === null) return undefined;
    if (own) return { ...out, ...own, measure: 'count' } as unknown as Block;
  }
  const dateRef = (key: string) =>
    fieldRef(src, [...p, key], o[key], fields, {
      types: ['date', 'datetime'],
      what: 'periods need a date field',
    });
  const timed = o['running'] ? 'running' : o['before'] !== undefined ? 'before' : undefined;
  if (
    kind === 'kpi' &&
    (o['date'] !== undefined) !== (o['period'] !== undefined) &&
    !(o['running'] && o['date'] !== undefined)
  )
    src.diag(
      'VW004',
      [...p, o['date'] === undefined ? 'period' : 'date'],
      'date and period go together',
      {
        hint:
          o['before'] !== undefined && o['date'] !== undefined
            ? 'add running: true for the year so far, or period: month'
            : 'e.g. date: order_date, period: month',
      },
    );
  else if (kind === 'kpi' && o['date'] !== undefined) dateRef('date');
  if (kind === 'kpi' || kind === 'chart') {
    const measure = (o['measure'] as string | undefined) ?? 'count';
    checkMeasure(src, [...p, 'measure'], measure, fields);
    out['measure'] = measure;
    if (timed) checkOverTime(src, p, kind, timed, o, measure);
  }
  if (kind === 'chart' && typeof o['group'] === 'string')
    farRef(
      src,
      [...p, 'group'],
      o['group'],
      fields,
      objects,
      o['by'] === undefined
        ? undefined
        : {
            types: datesFor(o['by'] as string),
            what: `'by${o['by'] === 'hour' ? ": hour' needs a datetime" : "' needs a date"} field`,
          },
    );
  if (kind === 'chart') {
    checkParts(src, p, o, out['measure'] as string, fields, objects, timed);
    Object.assign(out, marksOf(src, [...p, 'marks'], o['marks'] as Marks | undefined));
  }
  if (
    kind === 'list' &&
    o['view'] !== undefined &&
    !viewNames.get(o.object)?.has(o['view'] as string)
  )
    src.diag('VW006', [...p, 'view'], `unknown view '${String(o['view'])}' of ${o.object}`, {
      hint: `views: ${[...(viewNames.get(o.object) ?? [])].join(', ') || 'none (defaults only)'}`,
    });
  const type = kind === 'list' ? ctx.viewTypes.get(`${o.object}.${String(o['view'])}`) : undefined;
  if (type === 'report' || type === 'print' || type === 'form')
    src.diag('VW006', [...p, 'view'], `view '${String(o['view'])}' of ${o.object} is a ${type}`, {
      hint: `a list block shows a list view${type === 'report' ? '; draw its numbers with chart, or link to it' : ''}`,
    });
  return out as unknown as Block;
}

/** `stack`, `beside` (D-307, D-309) and `limit` of a chart. */
function checkParts(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  measure: string,
  fields: Map<string, FieldInfo>,
  objects: Parameters<typeof farRef>[4],
  timed: string | undefined,
): void {
  const key = o['beside'] === undefined ? 'stack' : 'beside';
  const bad = (what: string, hint: string, at: string = key) =>
    src.diag('VW004', [...p, at], what, { hint });
  const chart = o['chart'];
  if (o['limit'] !== undefined && (chart !== 'hbar' || o['by'] !== undefined))
    bad(
      chart === 'hbar' ? 'limit does not go with by' : 'limit needs chart: hbar',
      chart === 'hbar'
        ? 'dates stand in their order; narrow them with a filter'
        : 'only lying bars stand in the order of their size',
      'limit',
    );
  if (chart === 'heat') {
    checkHeat(src, p, o, fields, objects);
    return;
  }
  if (typeof o[key] !== 'string') return;
  if (o['stack'] !== undefined && o['beside'] !== undefined)
    bad('stack and beside show the same parts', 'on top of each other or side by side: keep one');
  else if (chart === 'donut')
    bad(
      `a donut has no ${key}`,
      key === 'stack' ? 'use chart: bar, or line for areas' : 'use chart: bar or hbar',
    );
  else if (key === 'beside' && chart === 'line')
    bad('beside needs chart: bar or hbar', 'or use stack for areas');
  else if (timed) bad(`${key} does not go with ${timed}`, 'one of the two; make a second chart');
  else if (o[key] === o['group'])
    bad(`${key} is the group itself`, 'name another field, e.g. a select or a link');
  else if (!/^(count$|sum:)/.test(measure))
    bad(`parts of '${measure}' do not add up`, 'use count or sum:<field>');
  else
    farRef(src, [...p, key], o[key], fields, objects, {
      types: STACKABLE,
      what: `${key} goes by ${STACKABLE.join('/')} fields`,
    });
}

/** The two groups of a heat map (D-320): `group` with `by`, and `stack`, a date as `field:unit`. */
function checkHeat(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: Parameters<typeof farRef>[4],
): void {
  const bad = (what: string, hint: string, at: string) =>
    src.diag('VW004', [...p, at], what, { hint });
  if (o['beside'] !== undefined) bad('a heat map has no beside', 'use stack', 'beside');
  if (typeof o['stack'] !== 'string') {
    bad('a heat map goes by two groups', 'add stack: <field> or <date>:<unit>', 'chart');
    return;
  }
  const { field, by }: { field: string; by?: string } = parseGroupBy(o['stack']);
  if (by !== undefined && !(GROUP_BY as readonly string[]).includes(by))
    bad(`unknown date unit '${by}'`, `units: ${GROUP_BY.join(', ')}`, 'stack');
  else if (field === o['group'] && by === o['by'])
    bad('stack is the group itself', 'name another field, or another unit of the date', 'stack');
  else {
    const info = farRef(
      src,
      [...p, 'stack'],
      field,
      fields,
      objects,
      by
        ? {
            types: datesFor(by),
            what: `':${by}' needs a ${by === 'hour' ? 'datetime' : 'date'} field`,
          }
        : { types: GROUPABLE, what: `stack goes by ${GROUPABLE.join('/')} fields` },
    );
    if (!by && info && ['date', 'datetime'].includes(info.type))
      bad(`'${field}' is a date and needs a unit`, `e.g. stack: ${field}:month`, 'stack');
  }
}

/** timeline, progress and compare (faz-12/03a): field refs, measures and the goal. */
function dataBlock(
  src: SourceFile,
  p: PathSeg[],
  kind: 'timeline' | 'progress' | 'compare',
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
  out: Record<string, unknown>,
): Block {
  const dates = { types: ['date', 'datetime'], what: `${kind} needs a date field` };
  if (kind === 'timeline') {
    fieldRef(src, [...p, 'date'], o['date'], fields, dates);
    fieldRefs(src, [...p, 'fields'], o['fields'] as string[] | undefined, fields);
    if (o['fields'] !== undefined) out['fields'] = [...(o['fields'] as string[])];
  } else if (kind === 'progress') {
    checkMeasure(src, [...p, 'measure'], o['measure'] as string, fields);
    out['measure'] = o['measure'];
    const goal = o['goal'];
    if (typeof goal === 'string') checkMeasure(src, [...p, 'goal'], goal, fields);
    else if (o['goal_filter'] !== undefined)
      src.diag('VW004', [...p, 'goal_filter'], 'goal_filter needs a measure goal', {
        hint: "e.g. goal: count, goal_filter: 'status[ne]=cancelled'",
      });
    checkQuery(
      src,
      [...p, 'goal_filter'],
      o['goal_filter'] as string | undefined,
      'filter',
      fields,
      objects,
    );
    out['goal'] = goal;
    if (o['goal_filter'] !== undefined) out['goalFilter'] = o['goal_filter'];
  } else {
    fieldRef(src, [...p, 'date'], o['date'], fields, dates);
    const measure = (o['measure'] as string | undefined) ?? 'count';
    checkMeasure(src, [...p, 'measure'], measure, fields);
    out['measure'] = measure;
    out['period'] = o['period'] ?? 'month';
    if (o['group'] !== undefined)
      fieldRef(src, [...p, 'group'], o['group'], fields, {
        types: ['select', 'link', 'bool'],
        what: 'compare groups by a select, link or bool field',
      });
  }
  return out as unknown as Block;
}

/** record (faz-12/03c): one way to pick the record, or a quick-entry form; shown fields. */
function recordBlock(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  out: Record<string, unknown>,
): Block | undefined {
  const pickers = (['id', 'filter', 'sort', 'mine'] as const).filter(
    (k) => o[k] !== undefined && o[k] !== false,
  );
  if (o['form'] === true) {
    const extra = [...pickers, ...(o['history'] !== undefined ? ['history'] : [])];
    if (extra.length) {
      src.diag('VW016', [...p, extra[0]!], `${extra[0]} does not go with form: true`, {
        hint: 'a quick-entry form creates a new record; remove it',
        key: true,
      });
      return undefined;
    }
  } else if (!pickers.length || (pickers.includes('id') && pickers.length > 1)) {
    const other = pickers.find((k) => k !== 'id');
    src.diag(
      'VW016',
      other ? [...p, other] : p,
      other
        ? `record has an id; ${other} does not apply`
        : 'record needs id, filter, sort or mine: true',
      { hint: 'e.g. filter: "status=open", sort: -updated_at; or form: true', key: true },
    );
    return undefined;
  }
  const form = o['form'] === true;
  (o['fields'] as string[] | undefined)?.forEach((f, i) => {
    const at = [...p, 'fields', i];
    const info = fieldRef(src, at, f, fields);
    if (!info) return;
    if (info.type === 'table' || (form && (info.type === 'attachment' || info.type === 'system')))
      src.diag(
        'VW003',
        at,
        `'${f}' is ${info.type}; ${form ? 'a quick-entry form' : 'a record block'} cannot show it`,
        {
          hint: form
            ? 'use the full form for tables and files'
            : 'use a list or the record page for tables',
        },
      );
  });
  if (o['sort'] !== undefined) checkQuery(src, [...p, 'sort'], o['sort'] as string, 'sort', fields);
  for (const k of ['id', 'sort', 'mine', 'history'])
    if (o[k] !== undefined && o[k] !== false) out[k] = o[k];
  if (o['fields'] !== undefined) out['fields'] = [...(o['fields'] as string[])];
  if (form) out['form'] = true;
  return out as unknown as Block;
}
