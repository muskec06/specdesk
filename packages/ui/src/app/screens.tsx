// SPDX-License-Identifier: AGPL-3.0-or-later
import { Navigate, useParams } from 'react-router';
import { t } from '../i18n.js';
import { findView } from '../model/views.js';
import { useApp } from './context.js';
import { lazyPage } from './lazy-page.js';
import { BulkBar, ListPage } from './list.js';

// Loaded when first opened (D-247), but for a list. A form and a page of blocks are what people open
// next or start with: `aheadOf` fetches them early.
const DashboardPage = lazyPage(() => import('./dashboard.js').then((m) => m.DashboardPage), 'rows');
const FormPage = lazyPage(() => import('./form.js').then((m) => m.FormPage), 'rows');
const BoardPage = lazyPage(() => import('./board.js').then((m) => m.BoardPage));
const CalendarPage = lazyPage(() => import('./calendar.js').then((m) => m.CalendarPage));
const MasterDetailPage = lazyPage(() =>
  import('./master-detail.js').then((m) => m.MasterDetailPage),
);
const ReportPage = lazyPage(() => import('./report.js').then((m) => m.ReportPage));
const TreePage = lazyPage(() => import('./tree.js').then((m) => m.TreePage));
const GanttPage = lazyPage(() => import('./gantt.js').then((m) => m.GanttPage));

/** Fetches the part a path needs while the app still asks who is there. */
export function aheadOf(path: string): void {
  if (path === '/' || path.startsWith('/p/')) void DashboardPage.ahead();
  else if (/^\/[a-z][a-z0-9_]*\/[^/]+$/.test(path)) void FormPage.ahead();
}

/** The parts of the daily work, fetched when the first screen is there. */
export const dailyParts = (): Promise<unknown> =>
  Promise.all([DashboardPage.ahead(), FormPage.ahead(), BulkBar.ahead()]);

/** Start screen: the app's `home` page when views/_app.yaml has one (D-061), else a greeting. */
export function Home() {
  const { me, lang, model } = useApp();
  const home = model.pages?.find((p) => p.name === 'home');
  if (home) return <DashboardPage key={home.name} page={home} />;
  return (
    <section className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold">
        {t('home.title', lang, { name: me.user.full_name ?? me.user.email })}
      </h1>
      <p className="text-sm text-muted">{t('home.hint', lang, { keys: 'Ctrl/⌘ K' })}</p>
    </section>
  );
}

/** An app page from views/_app.yaml (`/p/<name>`). */
export function Page() {
  const { model } = useApp();
  const { page = '' } = useParams();
  const def = model.pages?.find((p) => p.name === page);
  if (!def) return <Navigate to="/" replace />;
  return <DashboardPage key={def.name} page={def} />;
}

/** Object screens: list, or form for one record (`new` = create). */
export function ObjectPage({ mode }: { mode: 'list' | 'form' }) {
  const { model } = useApp();
  const { object = '', id, view = 'list' } = useParams();
  const def = model.objects.find((o) => o.name === object);
  if (!def) return <Navigate to="/" replace />;
  if (mode === 'list') {
    const v = findView(model, object, view);
    if (v?.type === 'master_detail')
      return <MasterDetailPage key={`${def.name}/${view}`} def={def} view={view} id={id} />;
    if (v?.type === 'tree') return <TreePage key={`${def.name}/${view}`} def={def} view={view} />;
    if (v?.type === 'gantt') return <GanttPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (v?.type === 'calendar')
      return <CalendarPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (v?.type === 'report')
      return <ReportPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (v?.type === 'kanban')
      return <BoardPage key={`${def.name}/${view}`} def={def} view={view} />;
    if (view !== 'list' && v?.type !== 'list') return <Navigate to={`/${object}`} replace />;
    return <ListPage key={`${def.name}/${view}`} def={def} view={view} />;
  }
  return <FormPage key={`${def.name}/${id ?? ''}`} def={def} id={id} />;
}
