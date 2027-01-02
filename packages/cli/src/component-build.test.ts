// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSpecDir } from '@specdesk/spec';
import * as ui from '@specdesk/ui';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildComponents, followComponents, serveComponents } from './component-build.js';
import { run } from './index.js';

const root = mkdtempSync(join(tmpdir(), 'specdesk-cbuild-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const uiRequire = createRequire(
  createRequire(import.meta.url).resolve('@specdesk/ui/package.json'),
);
const load = (id: string) => import(pathToFileURL(uiRequire.resolve(id)).href);

describe('component bundle (faz-12/04c)', () => {
  it('bundles the example views on the shared React with their classes', async () => {
    const dir = resolve(import.meta.dirname, '../../../examples/purchasing');
    const model = (await loadSpecDir(dir)).model!;
    const out = join(root, 'example');
    expect(await buildComponents(dir, model, out)).toEqual({ dir: out, css: true });
    const js = readFileSync(join(out, 'components.js'), 'utf8');
    expect(js).toContain('globalThis.__specdesk.modules');
    expect(js).toMatch(/["`]order_steps["`][\s\S]*["`]status_steps["`]/);
    // React itself is not in the bundle, only the views.
    expect(js).not.toMatch(/react\.production|__CLIENT_INTERNALS/);
    expect(js.length).toBeLessThan(12_000);
    const css = readFileSync(join(out, 'components.css'), 'utf8');
    expect(css).toMatch(/\.bg-accent\b/);
    // The sheet loads after the UI's: it has the UI's classes too, variants after the plain
    // ones, so the phone menu button stays hidden on wide screens (faz-17/04c1).
    expect(css.indexOf('.inline-flex')).toBeGreaterThan(0);
    expect(css.indexOf('.md\\:hidden')).toBeGreaterThan(css.indexOf('.inline-flex'));
  });

  it('builds an app folder copied away from the repo (its tsconfig extends a missing file)', async () => {
    const app = join(root, 'alone');
    cpSync(resolve(import.meta.dirname, '../../../examples/purchasing'), app, { recursive: true });
    expect(readFileSync(join(app, 'components', 'tsconfig.json'), 'utf8')).toContain('extends');
    const model = (await loadSpecDir(app)).model!;
    const out = join(root, 'alone-out');
    expect(await buildComponents(app, model, out)).toEqual({ dir: out, css: true });
    expect(readFileSync(join(out, 'components.js'), 'utf8')).toMatch(/["`]order_steps["`]/);
  });

  it('scaffolds a component that checks, builds and registers', async () => {
    const app = join(root, 'app');
    await run(['scaffold', 'app', app]);
    const r = await run(['scaffold', 'component', app, 'hello_card']);
    expect(r.code).toBe(0);
    expect(r.stdout.split('\n')[0]).toMatch(/^wrote components\/hello_card\.ts, .*hello_card\.tsx/);
    expect((await run(['scaffold', 'component', app, 'tag', '--widget'])).code).toBe(0);
    const place = await run(['scaffold', 'component', app, 'place', '--edits']);
    expect(place.stdout).toMatch(/use it: widget: place on a text field/);
    expect(readFileSync(join(app, 'components/place.ts'), 'utf8')).toContain("edits = ['text']");
    expect((await run(['scaffold', 'component', app, 'tag'])).stderr).toMatch(/already exists/);
    expect((await run(['scaffold', 'component', app, 'Bad'])).stderr).toMatch(/bad component/);

    const model = (await loadSpecDir(app)).model!;
    const notes: string[] = [];
    const out = await serveComponents(app, model, notes);
    expect(notes).toEqual(['components: 3 view(s)']);
    // Run the bundle the way the served UI does: shared modules on globalThis.
    ui.clearComponents();
    ui.clearComponentViews();
    const g = globalThis as { __specdesk?: unknown };
    g.__specdesk = {
      modules: {
        react: await load('react'),
        'react/jsx-runtime': await load('react/jsx-runtime'),
        'react-dom': await load('react-dom'),
        '@specdesk/ui': ui,
      },
    };
    try {
      await import(pathToFileURL(join(out!, 'components.js')).href);
    } finally {
      delete g.__specdesk;
    }
    expect(
      ui
        .componentModule('hello_card')
        ?.text(
          { title: 'Hi' },
          { rows: [], total: 0, also: {}, signals: [], answers: {} },
          {} as never,
        ),
    ).toBe('Hi');
    expect(ui.componentModule('tag')).toBeDefined();
    rmSync(out!, { recursive: true, force: true });
  });

  it('scaffolds a component that shows a signal (D-332)', async () => {
    const app = join(root, 'signal');
    await run(['scaffold', 'app', app, '--roles', 'chief,sensor']);
    const add = (...a: string[]) => run(['scaffold', 'component', app, ...a]);
    expect((await add('wall', '--signal', 'heat')).stderr).toMatch(
      /unknown signal 'heat'; app.yaml has none/,
    );
    await run(['scaffold', 'object', app, 'room', '--fields', 'name:text!']);
    appendFileSync(
      join(app, 'app.yaml'),
      'signals:\n  heat: { type: decimal, unit: °C, of: room, read: [chief], write: [chief], sample: [20.5, 30] }\n' +
        '  queue: { type: int, read: [chief], write: [chief], sample: [4, 7] }\n',
    );
    expect((await add('wall', '--signal', 'heta')).stderr).toMatch(/signals: heat, queue/);
    expect((await add('wall', '--signal', 'heat', '--widget')).stderr).toMatch(/page block/);
    const wall = await add('wall', '--signal', 'heat');
    expect(wall.stdout).toContain('- component: { name: wall } in a page');
    expect(wall.code).toBe(0);
    mkdirSync(join(app, 'views'), { recursive: true });
    writeFileSync(
      join(app, 'views/_app.yaml'),
      'pages:\n  now:\n    type: dashboard\n    blocks:\n      - component: { name: wall, props: { limit: 2 } }\n      - component: { name: line }\n',
    );
    // The page names it before it is there (faz-34/09).
    expect((await add('line', '--signal', 'queue')).code).toBe(0);
    const text = (await run(['render', '--text', app, '/p/now'])).stdout;
    expect(text).toMatch(/(\w+ \d: (20\.5|30) °C\n){2}queue 1: 4\nqueue 2: 7/);
    const notes: string[] = [];
    const out = await serveComponents(app, (await loadSpecDir(app)).model!, notes);
    expect(notes).toEqual(['components: 2 view(s)']);
    rmSync(out!, { recursive: true, force: true });
  });

  it('leaves apps without views alone and reports a failed build', async () => {
    const dir = resolve(import.meta.dirname, '../../../examples/purchasing');
    const model = (await loadSpecDir(dir)).model!;
    expect(await serveComponents(dir, { ...model, components: [] }, [])).toBeUndefined();
    const notes: string[] = [];
    const broken = { ...model, components: [{ name: 'nope', props: {}, data: false, view: true }] };
    expect(await serveComponents(dir, broken, notes)).toBeUndefined();
    expect(notes[0]).toMatch(/^warning: components did not build: /);
  });

  it('scaffolds a page; its code and the libraries of the app come when it is opened (D-418)', async () => {
    const app = join(root, 'page');
    await run(['scaffold', 'app', app]);
    await run(['scaffold', 'object', app, 'room', '--fields', 'name:text!']);
    const add = (...a: string[]) => run(['scaffold', 'component', app, ...a]);
    expect((await add('hall', '--page', '--widget')).stderr).toMatch(/--page goes alone/);
    const made = await add('hall', '--page');
    expect(made.stdout).toContain(
      'use it in views/_app.yaml: pages: { hall: { type: component, component: { name: hall, ',
    );
    expect(made.code).toBe(0);
    await add('note');
    mkdirSync(join(app, 'views'), { recursive: true });
    const page = (name: string) =>
      `  ${name}: { type: component, component: { name: hall, props: { object: room } } }\n`;
    writeFileSync(
      join(app, 'views/_app.yaml'),
      `pages:\n${page('hall')}  more: { type: page, blocks: [{ component: { name: note, props: { title: Hi } } }] }\n`,
    );
    expect((await run(['render', '--text', app, '/p/hall'])).stdout).toMatch(
      /^\[page hall\] .*\nwhole page, drawn by code\n\w+/,
    );

    // A library of the app's own, with a style sheet and a picture.
    const lib = join(app, 'node_modules/tiny-chart');
    mkdirSync(lib, { recursive: true });
    writeFileSync(
      join(lib, 'package.json'),
      '{"name":"tiny-chart","version":"1.0.0","type":"module","exports":{".":"./i.js","./c.css":"./c.css"}}',
    );
    writeFileSync(join(lib, 'i.js'), "export const draw = () => 'drawn by tiny-chart';");
    writeFileSync(join(lib, 'c.css'), '.tiny-chart { color: red; background: url(./big.png) }');
    writeFileSync(join(lib, 'big.png'), Buffer.alloc(9000, 7));
    const view = join(app, 'components/hall.tsx');
    writeFileSync(
      view,
      `import { draw } from 'tiny-chart';\nimport 'tiny-chart/c.css';\n${readFileSync(view, 'utf8').replace('{i.name}', '{i.name} {draw()}')}`,
    );
    const model = (await loadSpecDir(app)).model!;
    const out = join(root, 'page-out');
    await buildComponents(app, model, out);
    const start = readFileSync(join(out, 'components.js'), 'utf8');
    expect(start).not.toContain('drawn by tiny-chart');
    expect(readFileSync(join(out, 'components.css'), 'utf8')).not.toContain('tiny-chart');
    const parts = readdirSync(join(out, 'parts')).sort();
    expect(parts.map((f) => f.replace(/-[\w-]{8}\./, '.'))).toEqual([
      'big.png',
      'hall.css',
      'hall.js',
    ]);
    for (const f of parts.filter((x) => !x.endsWith('.png'))) expect(start).toContain(`parts/${f}`);
    expect(readFileSync(join(out, 'parts', parts[1]!), 'utf8')).toContain(
      `/_app-components/parts/${parts[0]}`,
    );

    // In a block of a start page too, or as a widget, it is there from the start.
    writeFileSync(
      join(app, 'views/_app.yaml'),
      `pages:\n${page('hall')}  more: { type: page, blocks: [{ component: { name: hall, props: { object: room } } }] }\n`,
    );
    const both = join(root, 'page-both');
    await buildComponents(app, (await loadSpecDir(app)).model!, both);
    expect(readFileSync(join(both, 'components.js'), 'utf8')).toContain('drawn by tiny-chart');
  });

  it('bundles a changed view anew, and keeps the last one that was whole (D-418)', async () => {
    const app = join(root, 'follow');
    await run(['scaffold', 'app', app]);
    await run(['scaffold', 'component', app, 'card']);
    const model = (await loadSpecDir(app)).model!;
    const first = (await serveComponents(app, model, []))!;
    const swapped: string[] = [];
    const said: string[] = [];
    const stop = followComponents(
      app,
      () => model,
      first,
      (d) => Promise.resolve(void swapped.push(d)),
      (l) => said.push(l),
    );
    try {
      const view = join(app, 'components/card.tsx');
      const text = readFileSync(view, 'utf8');
      writeFileSync(view, text.replace('text-lg', 'text-lg tracking-wide'));
      await vi.waitFor(() => expect(swapped).toHaveLength(1), 10_000);
      expect(readFileSync(join(swapped[0]!, 'components.js'), 'utf8')).toContain('tracking-wide');
      expect(said).toEqual(['components: 1 view(s)']);
      writeFileSync(view, 'export default function (');
      await vi.waitFor(
        () => expect(said.at(-1)).toMatch(/^warning: components did not build/),
        10_000,
      );
      expect(swapped).toHaveLength(1);
    } finally {
      stop();
      for (const d of [first, ...swapped]) rmSync(d, { recursive: true, force: true });
    }
  });
});
