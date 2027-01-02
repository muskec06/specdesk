// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SpecModel } from '@specdesk/spec';

/** Where the served UI asks for the bundle (D-153). */
export const COMPONENTS_PREFIX = '/_app-components/';

/** Modules the bundle takes from the served UI instead of carrying its own copy. */
const SHARED = ['react', 'react/jsx-runtime', 'react-dom', '@specdesk/ui'] as const;
const SHIM = '\0sd-shared:';
const IDENT = /^[A-Za-z_$][\w$]*$/;

const require = createRequire(import.meta.url);
// React is a dependency of the UI package, not of the CLI: resolve it from there.
const uiRequire = createRequire(require.resolve('@specdesk/ui/package.json'));

/** Export names of a shared module, read from the copy installed next to the CLI. */
async function exportNames(id: string): Promise<string[]> {
  const file = id === '@specdesk/ui' ? require.resolve(id) : uiRequire.resolve(id);
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  // CommonJS (React): the names are the keys of module.exports.
  const names = id.startsWith('react') ? Object.keys(mod['default'] as object) : Object.keys(mod);
  return names.filter((n) => n !== 'default' && IDENT.test(n));
}

/** The @theme block and own variants of the UI's tokens: the same colors, radii and `touch:`. */
function themeBlock(): string {
  const ui = dirname(require.resolve('@specdesk/ui/package.json'));
  const css = readFileSync(join(ui, 'src/styles/tokens.css'), 'utf8');
  // A variant ends with the first brace at the start of a line.
  const variants = css.match(/^@custom-variant [\s\S]*?^\}/gm) ?? [];
  return [...variants, /@theme inline \{[^}]*\}/.exec(css)?.[0] ?? ''].join('\n');
}

/** Components that are pages and nothing else: their code comes when one is opened (D-418). */
function pageOnly(model: SpecModel): Set<string> {
  const pages = new Set<string>();
  const others = new Set<string>();
  const walk = (x: unknown, into: Set<string>): void => {
    if (typeof x !== 'object' || x === null) return;
    const o = x as Record<string, unknown>;
    if (o['kind'] === 'component') into.add(String(o['name']));
    for (const v of Object.values(o)) walk(v, into);
  };
  for (const p of model.pages ?? []) walk(p.blocks, p.full ? pages : others);
  for (const o of model.objects) for (const f of o.fields) if (f.widget) others.add(f.widget);
  return new Set([...pages].filter((n) => !others.has(n)));
}

export interface ComponentBundle {
  /** Folder holding components.js and, when a view uses classes, components.css. */
  dir: string;
  css: boolean;
}

/**
 * Bundles components/<name>.ts(x) of an app for the browser (faz-12/04c): one ES module that
 * registers each component's module and view. React and @specdesk/ui come from the served
 * UI (globalThis.__specdesk), so hooks and context work across the two bundles; Tailwind
 * classes of the views go to components.css, and the code of pages with its styles to parts/. Undefined when no component has a view.
 */
export async function buildComponents(
  dir: string,
  model: SpecModel,
  outDir: string,
): Promise<ComponentBundle | undefined> {
  const comps = (model.components ?? []).filter((c) => c.view);
  if (!comps.length) return undefined;
  const src = resolve(dir, 'components');
  const work = join(outDir, '.work');
  mkdirSync(work, { recursive: true });
  const tw = dirname(require.resolve('tailwindcss/package.json'));
  const cssFile = join(work, 'components.css');
  writeFileSync(
    cssFile,
    [
      `@import ${JSON.stringify(join(tw, 'theme.css'))} layer(theme);`,
      `@import ${JSON.stringify(join(tw, 'utilities.css'))} layer(utilities) source(none);`,
      `@source ${JSON.stringify(src)};`,
      // This sheet loads after the UI's own: with only the views' classes its `.inline-flex`
      // would beat the UI's `md:hidden`. With both sets the order is right for every element.
      `@source ${JSON.stringify(dirname(require.resolve('@specdesk/ui')))};`,
      themeBlock(),
    ].join('\n'),
  );
  const lines = [
    `import { registerComponent, registerComponentView } from '@specdesk/ui';`,
    `import ${JSON.stringify(cssFile)};`,
  ];
  const late = pageOnly(model);
  if (comps.some((c) => late.has(c.name))) lines.push(`import { lazy } from 'react';`);
  comps.forEach((c, i) => {
    const view = JSON.stringify(join(src, `${c.name}.tsx`));
    lines.push(
      `import * as m${i} from ${JSON.stringify(join(src, `${c.name}.ts`))};`,
      late.has(c.name)
        ? `const v${i} = lazy(() => import(${view}));`
        : `import v${i} from ${view};`,
      `registerComponent(${JSON.stringify(c.name)}, m${i});`,
      `registerComponentView(${JSON.stringify(c.name)}, v${i});`,
    );
  });
  const entry = join(work, 'entry.js');
  writeFileSync(entry, lines.join('\n'));
  // Our own compiler settings: the app's tsconfig may extend a file that is not there once
  // the app folder is mounted alone (e.g. at /app in the image), which fails the build.
  const tsconfig = join(work, 'tsconfig.json');
  writeFileSync(
    tsconfig,
    JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', target: 'ES2022', module: 'ESNext', strict: true },
    }),
  );
  const names = new Map<string, string[]>();
  for (const id of SHARED) names.set(id, await exportNames(id));

  const { build } = await import('vite');
  const tailwind = (await import('@tailwindcss/vite')).default;
  await build({
    configFile: false,
    root: src,
    base: COMPONENTS_PREFIX,
    tsconfig,
    logLevel: 'silent',
    mode: 'production',
    plugins: [
      tailwind(),
      {
        name: 'specdesk-components',
        enforce: 'pre',
        resolveId(id) {
          if ((SHARED as readonly string[]).includes(id)) return SHIM + id;
          return null;
        },
        load(id) {
          if (!id.startsWith(SHIM)) return null;
          const name = id.slice(SHIM.length);
          const m = `globalThis.__specdesk.modules[${JSON.stringify(name)}]`;
          const list = names.get(name) ?? [];
          return [
            `const m = ${m};`,
            `const get = (k) => m[k];`,
            `export default m.default ?? m;`,
            // One pure export per name, so the bundle keeps only those the views use.
            ...list.map((n) => `export const ${n} = /* @__PURE__ */ get('${n}');`),
          ].join('\n');
        },
      },
    ],
    // The production JSX runtime, whatever NODE_ENV the CLI runs under (tests set 'test').
    oxc: { jsx: { runtime: 'automatic', importSource: 'react', development: false } },
    build: {
      outDir,
      emptyOutDir: false,
      minify: true,
      copyPublicDir: false,
      // The browsers of the UI have it, and the policy of the page refuses inline scripts.
      modulePreload: { polyfill: false },
      rolldownOptions: {
        input: { components: entry },
        output: {
          format: 'es',
          entryFileNames: 'components.js',
          chunkFileNames: 'parts/[name]-[hash].js',
          // The sheet of the start has a fixed name, like its code.
          assetFileNames: (a) =>
            a.names[0] === 'components.css' ? 'components.css' : 'parts/[name]-[hash][extname]',
        },
      },
    },
  });
  return { dir: outDir, css: existsSync(join(outDir, 'components.css')) };
}

/**
 * Builds the bundle for `serve` into a fresh temporary folder; a failed build is a warning
 * in `notes` and the views fall back to their text form.
 */
export async function serveComponents(
  dir: string,
  model: SpecModel,
  notes: string[],
): Promise<string | undefined> {
  if (!(model.components ?? []).some((c) => c.view)) return undefined;
  try {
    const out = mkdtempSync(join(tmpdir(), 'specdesk-components-'));
    const built = await buildComponents(dir, model, out);
    if (built) notes.push(`components: ${model.components!.filter((c) => c.view).length} view(s)`);
    return built?.dir;
  } catch (e) {
    notes.push(`warning: components did not build: ${(e as Error).message.split('\n')[0]}`);
    return undefined;
  }
}

/** Saves of an editor come in bursts. */
const SETTLE_MS = 200;
const CODE =
  /^(?!.*(^|[/\\])(node_modules|\.)).*(?<!\.test)\.(tsx?|jsx?|css|json|svg|png|jpe?g|webp|glsl)$/;

/**
 * Bundles the components anew when a file in components/ changes, and hands the new folder to
 * `swap` (D-418). One that does not build is said and the bundle before it stays. Only the code
 * is taken: what a component says of itself in its props counts from the next start or apply.
 */
export function followComponents(
  dir: string,
  model: () => SpecModel,
  first: string,
  swap: (built: string) => Promise<void>,
  say: (line: string) => void = (l) => console.log(l),
): () => void {
  let timer: NodeJS.Timeout | undefined;
  let work = Promise.resolve();
  let now = first;
  let over = false;
  const build = async () => {
    if (over) return;
    const notes: string[] = [];
    const next = await serveComponents(dir, model(), notes);
    for (const n of notes) say(n);
    if (!next) return;
    if (over) return rmSync(next, { recursive: true, force: true });
    await swap(next);
    const old = now;
    now = next;
    // Requests of the server before it may still read there.
    setTimeout(() => rmSync(old, { recursive: true, force: true }), 5000).unref();
  };
  let watcher: FSWatcher | undefined;
  try {
    watcher = watch(join(dir, 'components'), { recursive: true }, (_event, file) => {
      if (file && !CODE.test(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        work = work.then(build).catch((e: unknown) => say(`components: ${(e as Error).message}`));
      }, SETTLE_MS);
    });
    // A file system without notices: the next start takes the change.
    watcher.on('error', () => watcher?.close());
  } catch {
    // The same.
  }
  return () => {
    over = true;
    clearTimeout(timer);
    watcher?.close();
  };
}
