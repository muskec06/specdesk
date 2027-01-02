// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from '../i18n-more.js';
import { componentContext } from '../model/dashboard.js';
import type { ComponentBlockModel } from '../model/dashboard-models.js';
import { componentView, Guarded } from './component-view.js';
import { useApp } from './context.js';
import { FirstSignals } from './follow-signals.js';
import { ViewHostProvider } from './view-host.js';

const NONE: never[] = [];

/** A component block: the app's view, or its text form while no view is loaded. */
export function ComponentBlock({ b, card }: { b: ComponentBlockModel; card: string }) {
  const { model, lang, me } = useApp();
  const View = componentView(b.name);
  const ctx = componentContext(model, b.object, { lang, roles: me.roles, userId: me.user.id });
  return (
    <section className={card} aria-label={b.label ?? b.name} data-component={b.name}>
      {b.label ? <h2 className="mb-2 text-sm font-semibold">{b.label}</h2> : null}
      {View ? (
        <Guarded instead={<pre className="text-xs whitespace-pre-wrap">{b.text}</pre>} of={b.data}>
          <FirstSignals value={b.first ?? NONE}>
            <ViewHostProvider name={b.name} props={b.props} narrowed={b.narrowed}>
              <View props={b.props} data={b.data} ctx={ctx} />
            </ViewHostProvider>
          </FirstSignals>
        </Guarded>
      ) : b.missing ? (
        <p className="text-sm text-muted">{t('dash.noComponent', lang, { name: b.name })}</p>
      ) : (
        <pre className="text-xs whitespace-pre-wrap">{b.text}</pre>
      )}
    </section>
  );
}
