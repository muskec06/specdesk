// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The installable app (faz-18/04, D-205): the page with the app's name, icon and color, a web
 * manifest and a service worker that keeps the app's own files. All of it comes from the spec
 * and the built UI; no records are kept on the device here.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { accentHex, themeTokens, type SpecModel } from '@specdesk/spec';
import { API_PREFIX, APP_ASSETS, APP_COMPONENTS, PACKAGE_ASSETS } from './constants.js';

/** Version of the files behind an answer: the worker keeps only a set of one version. */
export const SHELL_HEADER = 'x-specdesk-shell';
export const MANIFEST_PATH = '/manifest.webmanifest';
/** The page of the studio's preview frame: its headers differ from the app's page. */
export const PREVIEW_PAGE = '/_preview';
export const WORKER_PATH = '/sw.js';
export const ICON_PATH = '/_app-icon.svg';

export interface ShellOptions {
  model: SpecModel;
  uiDir: string;
  assetsDir?: string | undefined;
  componentsDir?: string | undefined;
}

export interface Shell {
  /** Changes with the UI build, the app's name, theme and component views; equal on replicas. */
  version: string;
  html: string;
  manifest: string;
  worker: string;
  icon: string;
  /** What the worker keeps: `/` first, then the page's files. */
  files: string[];
}

const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** The app's initial on its accent color: the icon of an app without `theme.icon`. */
function letterIcon(name: string, color: string): string {
  const letter = escape((Array.from(name.trim())[0] ?? 'S').toUpperCase());
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
    `<rect width="512" height="512" fill="${color}"/>` +
    `<text x="256" y="256" dy="0.36em" text-anchor="middle" fill="#fff" font-size="280" ` +
    `font-weight="700" font-family="system-ui, sans-serif">${letter}</text></svg>`
  );
}

/** `<width>x<height>` of a PNG; `any` for a drawing. */
function sizesOf(file: string, bytes: Buffer): string {
  if (!file.endsWith('.png')) return 'any';
  return bytes.length > 24 ? `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}` : 'any';
}

export function buildShell({ model, uiDir, assetsDir, componentsDir }: ShellOptions): Shell {
  const { app } = model;
  const lang = app.languages?.[0] ?? 'en';
  const name = app.label[lang] ?? Object.values(app.label)[0] ?? app.name;
  const color = accentHex(app.theme?.accent) ?? '#3b5bdb';
  const background = themeTokens(app.theme ?? {}).light['--sd-bg'] ?? '#ffffff';
  const hash = createHash('sha256');

  /** An image of the app's assets/ folder, as served; undefined when the file is not there. */
  const asset = (path: string | undefined) => {
    if (!path || !assetsDir) return undefined;
    const file = path.replace(/^assets\//, '');
    const full = join(resolve(assetsDir), file);
    if (!existsSync(full)) return undefined;
    const bytes = readFileSync(full);
    hash.update(path).update(bytes);
    return { url: `${APP_ASSETS}/${file}`, sizes: sizesOf(file, bytes) };
  };

  const own = asset(app.theme?.icon);
  const icon = letterIcon(name, color);
  const src = own?.url ?? ICON_PATH;
  const type = src.endsWith('.png') ? 'image/png' : 'image/svg+xml';
  const sizes = own?.sizes ?? 'any';
  const manifest = JSON.stringify({
    id: '/',
    name,
    short_name: name,
    ...(app.description ? { description: app.description } : {}),
    lang,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: color,
    background_color: background,
    icons: [
      { src, type, sizes, purpose: 'any' },
      // The letter fills its square, so a system may cut it to its own shape.
      ...(own ? [] : [{ src, type, sizes, purpose: 'maskable' }]),
    ],
  });

  const head = [
    `<title>${escape(name)}</title>`,
    `<link rel="manifest" href="${MANIFEST_PATH}" />`,
    `<meta name="theme-color" content="${color}" />`,
    `<link rel="icon" type="${type}" href="${escape(src)}" />`,
    // iOS reads neither the manifest's drawing nor an SVG here: only a PNG is worth a link.
    ...(type === 'image/png' ? [`<link rel="apple-touch-icon" href="${escape(src)}" />`] : []),
  ].join('\n    ');
  const html = readFileSync(join(uiDir, 'index.html'), 'utf8')
    .replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
    .replace(/\s*<title>[^<]*<\/title>/, '')
    .replace('</head>', () => `  ${head}\n  </head>`);

  const assets = join(uiDir, 'assets');
  const built = existsSync(assets)
    ? readdirSync(assets)
        .filter((f) => !f.startsWith('gallery'))
        .sort()
        .map((f) => `/assets/${f}`)
    : [];
  const components = ['components.js', 'components.css'].filter(
    (f) => componentsDir && existsSync(join(componentsDir, f)),
  );
  for (const f of components) hash.update(f).update(readFileSync(join(componentsDir!, f)));
  const logos = [app.theme?.logo, app.theme?.logo_dark].flatMap((p) => asset(p)?.url ?? []);
  const files = [
    '/',
    ...new Set([...built, ...components.map((f) => `${APP_COMPONENTS}/${f}`), src, ...logos]),
  ];
  // The names in assets/ carry a hash of their content.
  hash.update(JSON.stringify([html, manifest, icon, files, WORKER]));
  const version = hash.digest('hex').slice(0, 16);
  const worker = `const VERSION = '${version}';\nconst FILES = ${JSON.stringify(files)};\n${WORKER}`;
  return { version, html, manifest, worker, icon, files };
}

/**
 * The service worker. The page and its files come from one kept set, so they always fit each
 * other, also while an upgrade replaces the server processes one by one: a set whose parts come
 * from two versions is refused, and the browser tries again later. A new set waits until the
 * user reloads (or closes the last tab); the set before it stays for tabs still open on it.
 */
const WORKER = `const PREFIX = 'sd-shell-';
const NAME = PREFIX + VERSION;
const VERSIONED = ['/', '${APP_COMPONENTS}/'];
// Not pages of the app: the browser asks the server.
const SERVER = ['/api/', '${APP_ASSETS}/', '${PACKAGE_ASSETS}/', '${APP_COMPONENTS}/', '/assets/', '/metrics', '${PREVIEW_PAGE}'];

async function keep() {
  const cache = await caches.open(NAME);
  if ((await cache.keys()).length >= FILES.length) return; // kept earlier, e.g. a step back
  const answers = await Promise.all(
    FILES.map(async (url) => {
      const res = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
      if (!res.ok) throw new Error(url + ': ' + res.status);
      const versioned = url === VERSIONED[0] || url.startsWith(VERSIONED[1]);
      if (versioned && res.headers.get('${SHELL_HEADER}') !== VERSION)
        throw new Error(url + ' is of another version');
      return res;
    }),
  );
  await Promise.all(FILES.map((url, i) => cache.put(url, answers[i])));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    keep().catch(async (e) => {
      await caches.delete(NAME); // never half a set
      throw e;
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const others = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== NAME);
      await Promise.all(others.slice(0, -1).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

async function kept(key, request) {
  const own = await (await caches.open(NAME)).match(key);
  return own || (await caches.match(key)) || fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (!SERVER.some((p) => url.pathname.startsWith(p))) event.respondWith(kept('/', request));
  } else if (url.pathname.startsWith('/assets/') || (url.pathname !== '/' && FILES.includes(url.pathname))) {
    event.respondWith(kept(url.pathname, request));
  }
});
`;

/** Paths the server answers itself: a missing file there is a 404, not the app's page. */
export const NOT_PAGES = [
  `${API_PREFIX}/`,
  `${APP_ASSETS}/`,
  `${PACKAGE_ASSETS}/`,
  `${APP_COMPONENTS}/`,
  '/assets/',
];
