// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio (Phase 7, D-091): what the spec holds and what the check says, as one view model
 * shared by the React screen and the text dump.
 */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';

/** One check message from GET /_studio/check (file relative to the app). */
export interface StudioDiagnostic {
  file: string;
  line: number;
  code: string;
  message: string;
  hint: string;
}

export interface StudioCheck {
  ok: boolean;
  summary: string;
  diagnostics: StudioDiagnostic[];
  /** IN001 missing translations and other problems that do not stop the app (D-115). */
  warnings?: StudioDiagnostic[];
  /** Roles in app.yaml as saved; the running app may still have the old ones. */
  roles?: string[];
}

/** Migration plan or apply result (GET /_studio/plan, POST /_studio/apply; D-097). */
export interface StudioPlan {
  ok: boolean;
  pending: boolean;
  applied: boolean;
  lines: string[];
  summary: string;
}

/** Records of the organisation that break a rule between fields; `example` is the number of one. */
export interface BrokenRule {
  check: string;
  count: number;
  example: string;
  /** At least so many: the newest records were looked at. */
  more?: boolean;
}

export interface StudioFileText {
  path: string;
  text: string;
  tag: string;
}

/** Result of POST /_studio/patch (dry run or write). */
export interface StudioWriteResult {
  ok: boolean;
  written: boolean;
  tag: string;
  text: string;
  changes: string[];
  diagnostics: StudioDiagnostic[];
}

/** `app` holds the app-wide parts of views/_app.yaml: the menu. */
export type StudioKind = 'object' | 'view' | 'page' | 'app';

export interface StudioItem {
  kind: StudioKind;
  name: string;
  label: string;
  /** Spec file the item lives in. */
  file: string;
  /** Check messages in that file. */
  errors: number;
  route: string;
  /** Objects from a package (faz-10/05): `<name>@<version>`. */
  package?: string;
  /** A package object: `extend` when the app's file extends it, else read-only. */
  source?: 'extend' | 'read-only';
}

export interface StudioViewModel {
  app: string;
  items: StudioItem[];
  selected?: StudioItem;
  ok: boolean;
  summary: string;
  /** Check messages grouped by file, in file order. */
  groups: { file: string; item?: StudioItem; diagnostics: StudioDiagnostic[] }[];
  /** Warnings in file and line order, each with the item of its file when there is one. */
  warnings: (StudioDiagnostic & { item?: StudioItem })[];
}

/** Spec file of a studio item. */
export function studioFile(kind: StudioKind, name: string): string {
  if (kind === 'object') return `objects/${name}.yaml`;
  if (kind === 'view') return `views/${name}.yaml`;
  if (kind === 'app' && ['theme', 'settings', 'forms', 'signals'].includes(name)) return 'app.yaml';
  return 'views/_app.yaml';
}

export function studioModel(
  model: SpecModel,
  check: StudioCheck,
  lang: Lang = 'en',
  selected?: { kind: string; name: string },
  /** Spec files on disk (GET /_studio/files): object files the loaded model lacks are listed too. */
  files: readonly string[] = [],
  /** Page names in `views/_app.yaml` on disk: pages the loaded model lacks are listed too. */
  pages: readonly string[] = [],
): StudioViewModel {
  const errorsIn = (file: string) => check.diagnostics.filter((d) => d.file === file).length;
  const item = (kind: StudioKind, name: string, text: string): StudioItem => {
    const file = studioFile(kind, name);
    return {
      kind,
      name,
      label: text,
      file,
      errors: errorsIn(file),
      route: `/studio/${kind}/${name}`,
    };
  };
  const items: StudioItem[] = [];
  const versions = new Map((model.packages ?? []).map((p) => [p.name, p.version]));
  for (const o of model.objects) {
    const it = item('object', o.name, label(o.label, lang));
    if (o.package) {
      const v = versions.get(o.package);
      it.package = v ? `${o.package}@${v}` : o.package;
      it.source = files.includes(it.file) ? 'extend' : 'read-only';
    }
    items.push(it);
  }
  for (const f of files) {
    const m = /^objects\/([a-z][a-z0-9_]*)\.yaml$/.exec(f);
    if (m && !model.objects.some((o) => o.name === m[1])) items.push(item('object', m[1]!, m[1]!));
  }
  // Every object can have views; those the loaded model lacks are on disk.
  for (const o of items.filter((i) => i.kind === 'object'))
    items.push(item('view', o.name, o.label));
  for (const p of model.pages ?? []) items.push(item('page', p.name, label(p.label, lang)));
  for (const p of pages)
    if (!model.pages?.some((x) => x.name === p)) items.push(item('page', p, p));
  if (files.includes('app.yaml'))
    items.push(item('app', 'settings', lang === 'tr' ? 'Uygulama ayarları' : 'App settings'));
  // Without the file it opens empty and offers the first group (faz-19/04).
  if (model.menu || files.includes('views/_app.yaml') || files.includes('app.yaml'))
    items.push(item('app', 'menu', lang === 'tr' ? 'Menü' : 'Menu'));
  if (files.includes('app.yaml'))
    items.push(
      item('app', 'theme', lang === 'tr' ? 'Tema' : 'Theme'),
      item('app', 'forms', lang === 'tr' ? 'Herkese açık formlar' : 'Public forms'),
      item('app', 'signals', lang === 'tr' ? 'Canlı değerler' : 'Live values'),
    );

  const problemFiles = [...new Set(check.diagnostics.map((d) => d.file))].sort();
  const groups = problemFiles.map((file) => {
    const owner =
      items.find((i) => i.file === file && i.kind !== 'page') ?? items.find((i) => i.file === file);
    return {
      file,
      ...(owner ? { item: owner } : {}),
      diagnostics: check.diagnostics.filter((d) => d.file === file).sort((a, b) => a.line - b.line),
    };
  });
  const ownerOf = (file: string) =>
    items.find((i) => i.file === file && i.kind !== 'page') ?? items.find((i) => i.file === file);
  const warnings = [...(check.warnings ?? [])]
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
    .map((w) => {
      const owner = ownerOf(w.file);
      return owner ? { ...w, item: owner } : w;
    });
  const sel = selected && items.find((i) => i.kind === selected.kind && i.name === selected.name);
  return {
    app: model.app.name,
    items,
    ...(sel ? { selected: sel } : {}),
    ok: check.ok,
    summary: check.summary,
    groups,
    warnings,
  };
}

/** Text form of the studio screen (D-044). */
export function renderStudio(vm: StudioViewModel): string {
  const lines = [
    `[studio ${vm.app}]${vm.selected ? ` ${vm.selected.kind} ${vm.selected.name}` : ''}`,
  ];
  for (const kind of ['object', 'view', 'page', 'app'] as const) {
    const of = vm.items.filter((i) => i.kind === kind);
    if (!of.length) continue;
    lines.push(
      `${kind === 'app' ? 'app' : `${kind}s`}: ${of
        .map(
          (i) =>
            `${i.name}${i.package ? ` [${i.package}, ${i.source}]` : ''}${i.errors ? ` (${i.errors} error${i.errors === 1 ? '' : 's'})` : ''}`,
        )
        .join(', ')}`,
    );
  }
  if (vm.selected) lines.push(`file: ${vm.selected.file}`);
  lines.push(`check: ${vm.summary}`);
  for (const g of vm.groups)
    for (const d of g.diagnostics) lines.push(`  ${d.file}:${d.line} ${d.code} ${d.message}`);
  for (const w of vm.warnings) lines.push(`  warning ${w.file}:${w.line} ${w.code} ${w.message}`);
  return lines.join('\n');
}
