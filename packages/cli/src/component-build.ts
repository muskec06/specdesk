// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

export interface ComponentBundle {
  /** Folder holding components.js and, when a view uses classes, components.css. */
  dir: string;
  css: boolean;
}

/**
 * Bundles components/<name>.ts(x) of an app for the browser (faz-12/04c): one ES module that
 * registers each component's module and view. React and @specdesk/ui come from the served
 * UI (globalThis.__specdesk), so hooks and context work across the two bundles; Tailwind
 * classes of the views go to components.css. Undefined when no component has a view.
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
  comps.forEach((c, i) => {
    lines.push(
      `import * as m${i} from ${JSON.stringify(join(src, `${c.name}.ts`))};`,
      `import v${i} from ${JSON.stringify(join(src, `${c.name}.tsx`))};`,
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
      lib: { entry, formats: ['es'], fileName: () => 'components.js', cssFileName: 'components' },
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
