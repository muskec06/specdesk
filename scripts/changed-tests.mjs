// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Which tests a change can touch (faz-38/01). The packages import each other through `dist` and
 * their index files, so Vitest's own `--changed` stops at the package, and a graph of whole files
 * would lead through `index.ts` to nearly everything. This one follows each imported name through
 * the index files to the module that has it.
 *
 * Tests also read files nobody imports (apps, fixtures, documents): a path written in a test counts
 * for the file or folder it names.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';

const CODE = /\.(tsx?|mjs)$/;
const TEST = /\.test\.(tsx?|mjs)$/;
/** Everything stands on these. */
const EVERY = [
  /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|vitest\.config\.ts|tsconfig[^/]*\.json)$/,
  /^packages\/[^/]+\/(package|tsconfig)\.json$/,
  // The spec language and the table of codes: most tests go through them without naming them.
  /^packages\/spec\/src\/(schema|codes)\.ts$/,
];

const git = (root, ...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter(Boolean);

/** Files changed since a commit is shared with `ref`, committed or not, new or gone. */
export function changedFiles(root, ref = 'origin/main') {
  const [base] = git(root, 'merge-base', ref, 'HEAD');
  return [
    ...new Set([
      // Both names of a moved file.
      ...git(root, 'diff', '--name-only', '--no-renames', base),
      ...git(root, 'ls-files', '--others', '--exclude-standard'),
    ]),
  ];
}

/** Imports, re-exports, own names and texts of one file. */
function read(path, text) {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, kind);
  const out = { imports: [], named: new Map(), stars: [], own: new Set(), texts: [] };
  const own = (n) => {
    if (ts.isIdentifier(n)) out.own.add(n.text);
    else for (const e of n.elements) if (e.name) own(e.name);
  };
  for (const s of file.statements) {
    const from = s.moduleSpecifier?.text;
    if (ts.isImportDeclaration(s)) {
      const c = s.importClause;
      // Types are gone when it runs; the compiler looks after them.
      if (c?.isTypeOnly) continue;
      const b = c?.namedBindings;
      const names = b && ts.isNamedImports(b) ? b.elements.filter((e) => !e.isTypeOnly) : [];
      if (b && ts.isNamedImports(b) && b.elements.length && !names.length && !c.name) continue;
      out.imports.push({
        from,
        names:
          !c || (b && ts.isNamespaceImport(b))
            ? undefined
            : [
                ...(c.name ? ['default'] : []),
                ...names.map((e) => (e.propertyName ?? e.name).text),
              ],
      });
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue;
      const c = s.exportClause;
      if (!c) out.stars.push(from);
      else if (ts.isNamedExports(c)) {
        for (const e of c.elements)
          if (e.isTypeOnly) continue;
          else if (from)
            out.named.set(e.name.text, { from, name: (e.propertyName ?? e.name).text });
          else out.own.add(e.name.text);
      } else out.named.set(c.name.text, { from });
    } else if (s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) own(d.name);
      else if (s.name) out.own.add(s.name.text);
      if (s.modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) out.own.add('default');
    } else if (ts.isExportAssignment(s)) out.own.add('default');
  }
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const a = n.arguments[0];
      if (a && ts.isStringLiteralLike(a)) out.imports.push({ from: a.text });
    } else if (ts.isStringLiteralLike(n)) out.texts.push(n.text);
    // The part before the first value: `../fixtures/${name}` is a folder.
    else if (ts.isTemplateHead(n)) out.texts.push(n.text.replace(/[^/]*$/, ''));
    ts.forEachChild(n, visit);
  };
  visit(file);
  return out;
}

/** `packages/x/src/y` for what an import names, or undefined for what is not ours. */
function resolver(root, files) {
  const packages = new Map();
  for (const dir of readdirSync(join(root, 'packages'))) {
    const file = join(root, 'packages', dir, 'package.json');
    if (!existsSync(file)) continue;
    const p = JSON.parse(readFileSync(file, 'utf8'));
    for (const [sub, to] of Object.entries(p.exports ?? {}))
      if (to.default)
        packages.set(
          p.name + sub.slice(1),
          join('packages', dir, to.default.replace('/dist/', '/src/')),
        );
  }
  return (from, spec) => {
    const at = packages.get(spec) ?? (spec.startsWith('.') ? join(dirname(from), spec) : undefined);
    if (!at) return undefined;
    const bare = at.replace('/dist/', '/src/').replace(/\.jsx?$/, '');
    return [at, `${bare}.ts`, `${bare}.tsx`, `${bare}/index.ts`].find((f) => files.has(f));
  };
}

/** All code of the repository, with the modules each file needs when it runs. */
export function readGraph(root) {
  const listed = git(root, 'ls-files', '--cached', '--others', '--exclude-standard');
  const code = listed.filter((f) => CODE.test(f) && existsSync(join(root, f)));
  const files = new Map(code.map((f) => [f, read(f, readFileSync(join(root, f), 'utf8'))]));
  const resolve = resolver(root, files);

  /** The modules that have `name` as `file` exports it; undefined: nobody does. */
  const found = (file, name, seen = new Set()) => {
    const f = files.get(file);
    if (!f || seen.has(file)) return undefined;
    seen.add(file);
    if (f.own.has(name)) return [file];
    const via = f.named.get(name);
    if (via) {
      const to = resolve(file, via.from);
      return to ? (via.name ? (found(to, via.name, seen) ?? [to]) : [to]) : [file];
    }
    for (const star of f.stars) {
      const to = resolve(file, star);
      const hit = to && found(to, name, seen);
      if (hit) return hit;
    }
    return undefined;
  };

  const needs = new Map();
  for (const [file, f] of files) {
    const to = new Set();
    for (const { from, names } of f.imports) {
      const target = resolve(file, from);
      if (!target) continue;
      if (names) for (const n of names) for (const t of found(target, n) ?? [target]) to.add(t);
      else to.add(target);
    }
    // Who takes the whole file takes what it hands on; who takes a name has its module above.
    for (const from of [...f.stars, ...[...f.named.values()].map((v) => v.from)]) {
      const target = resolve(file, from);
      if (target && !f.own.size) to.add(target);
    }
    needs.set(file, to);
  }

  const setups = (file) =>
    !file.startsWith('packages/ui/')
      ? []
      : [
          'packages/ui/src/test-setup.ts',
          ...(file.includes('/e2e/') ? ['packages/ui/src/e2e/global-setup.ts'] : []),
        ];
  /** Tests that start the command line as a program need all of it. */
  const program = (file) =>
    files.get(file).texts.some((t) => t.includes('bin/specdesk.js'))
      ? ['packages/cli/src/index.ts']
      : [];

  const tests = new Map();
  for (const test of code.filter((f) => TEST.test(f))) {
    const all = new Set([test, ...setups(test), ...program(test)]);
    for (const f of all) for (const n of needs.get(f) ?? []) all.add(n);
    tests.set(test, { needs: all, paths: pathsOf(root, files, all) });
  }
  return { root, tests, uses: appsWithPackages(root) };
}

/** Files and folders named in the test itself and in what only tests use. */
function pathsOf(root, files, all) {
  const paths = new Set();
  for (const file of all) {
    // The test of this selection names files without reading them.
    if (file.startsWith('scripts/')) continue;
    if (!TEST.test(file) && !/\/e2e\/|^packages\/evals\//.test(file)) continue;
    for (const text of files.get(file).texts) {
      if (!text || text.length > 200 || /[\n:*<>]/.test(text)) continue;
      const candidates = text.startsWith('.')
        ? [join(dirname(file), text)]
        : /^[\w.-]+(\/|$)/.test(text)
          ? [normalize(text), join(packageOf(file), text)]
          : [];
      for (const c of candidates) {
        const path = c.replace(/\/$/, '');
        // The root or a whole package says nothing about which file is read.
        if (/^(\.\.?(\/.*)?|packages(\/[^/]+(\/src)?)?)$/.test(path)) continue;
        if (existsSync(join(root, path))) paths.add(path);
      }
    }
  }
  return paths;
}

const packageOf = (file) => file.split('/').slice(0, 2).join('/');

/** App packages, with the examples that use them. */
function appsWithPackages(root) {
  const uses = new Map();
  for (const app of readdirSync(join(root, 'examples'))) {
    const file = join(root, 'examples', app, 'app.yaml');
    if (!existsSync(file)) continue;
    const list = /^use: *\[(.*)\]/m.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
    for (const name of list
      .split(',')
      .map((x) => x.trim().split('@')[0])
      .filter(Boolean))
      uses.set(name, [...(uses.get(name) ?? []), app]);
  }
  return uses;
}

const under = (path, folder) => path === folder || path.startsWith(`${folder}/`);

/** The tests that `changed` can touch, or 'all' with the file that asks for all of them. */
export function selectTests(graph, changed) {
  const every = changed.find((f) => EVERY.some((p) => p.test(f)));
  if (every) return { all: every, tests: [...graph.tests.keys()] };
  const tests = new Set();
  for (const file of changed) {
    // An app that uses a changed package may differ in every file.
    const users = (graph.uses.get(/^packages-apps\/([^/]+)\//.exec(file)?.[1]) ?? []).map(
      (app) => `examples/${app}`,
    );
    // The tests of an app stand in it.
    const apps = [...users, ...(/^examples\/[^/]+/.exec(file) ?? [])];
    let hit = false;
    for (const [test, t] of graph.tests) {
      const reads = [...t.paths].some(
        (p) => under(file, p) || users.some((app) => under(p, app) || under(app, p)),
      );
      if (!t.needs.has(file) && !reads && !apps.some((app) => under(test, app))) continue;
      tests.add(test);
      hit = true;
    }
    // Data of a package that no test names: the tests of that package.
    if (!hit && /^packages\//.test(file) && !CODE.test(file) && !/\.(md|jsonl)$/.test(file))
      for (const test of graph.tests.keys())
        if (packageOf(test) === packageOf(file)) tests.add(test);
  }
  return { tests: [...tests].sort() };
}
