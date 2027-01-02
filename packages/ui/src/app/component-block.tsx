// SPDX-License-Identifier: AGPL-3.0-or-later
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '../components/feedback.js';
import { t } from '../i18n-more.js';
import { componentContext } from '../model/dashboard.js';
import type { ComponentBlockModel } from '../model/dashboard-models.js';
import { componentView, Guarded } from './component-view.js';
import { useApp } from './context.js';
import { FirstSignals } from './follow-signals.js';
import { ViewHostProvider } from './view-host.js';

import { PageText } from './window-page.js';

const NONE: never[] = [];

/** A component block: the app's view, or its text form while no view is loaded. */
export function ComponentBlock({ b, card }: { b: ComponentBlockModel; card: string }) {
  const { lang } = useApp();
  return (
    <section className={card} aria-label={b.label ?? b.name} data-component={b.name}>
      {b.label ? <h2 className="mb-2 text-sm font-semibold">{b.label}</h2> : null}
      {b.missing ? (
        <p className="text-sm text-muted">{t('dash.noComponent', lang, { name: b.name })}</p>
      ) : (
        <Drawn b={b} instead={<pre className="text-xs whitespace-pre-wrap">{b.text}</pre>} />
      )}
    </section>
  );
}

/** The view with what stands around it, or `instead` while there is none or when it breaks. */
function Drawn({ b, instead }: { b: ComponentBlockModel; instead: ReactNode }) {
  const { model, lang, me } = useApp();
  const View = componentView(b.name);
  if (!View) return instead;
  const ctx = componentContext(model, b.object, { lang, roles: me.roles, userId: me.user.id });
  return (
    <Guarded instead={instead} of={b.data}>
      <FirstSignals value={b.first ?? NONE}>
        <ViewHostProvider name={b.name} props={b.props} narrowed={b.narrowed} chosen={b.chosen}>
          {/* The code of a page comes when it is opened (D-418). */}
          <Suspense fallback={<Spinner label={t('state.loading', lang)} />}>
            <View props={b.props} data={b.data} ctx={ctx} />
          </Suspense>
        </ViewHostProvider>
      </FirstSignals>
    </Guarded>
  );
}

/** A page that is this component alone. */
export function ComponentPage({ b }: { b: ComponentBlockModel }) {
  const { lang } = useApp();
  return (
    <div data-component={b.name} className="relative min-h-0 flex-1">
      <Drawn
        b={b}
        instead={
          <PageText text={b.missing ? t('dash.noComponent', lang, { name: b.name }) : b.text} />
        }
      />
    </div>
  );
}
