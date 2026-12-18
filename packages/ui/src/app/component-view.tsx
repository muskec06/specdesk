// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentType } from 'react';
import { t } from '../i18n.js';
import {
  contextOf,
  type ComponentContext,
  type ComponentData,
  type WidgetProps,
} from '../model/components.js';
import type { DocLike } from '../model/source.js';
import { fmtOf } from '../model/views.js';
import { componentContext, type ComponentBlockModel } from '../model/dashboard.js';
import { useApp } from './context.js';

/** Props of an app component's view: components/<name>.tsx default-exports one (faz-12/04a). */
export interface ComponentViewProps<P = Record<string, unknown>> {
  props: P;
  data: ComponentData;
  ctx: ComponentContext;
}

const views = new Map<string, ComponentType<ComponentViewProps>>();

/** Registers the React view of an app component. */
export function registerComponentView<P>(
  name: string,
  view: ComponentType<ComponentViewProps<P>>,
): void {
  views.set(name, view as unknown as ComponentType<ComponentViewProps>);
}

export function clearComponentViews(): void {
  views.clear();
}

/** A component block: the app's view, or its text form while no view is loaded. */
export function ComponentBlock({ b, card }: { b: ComponentBlockModel; card: string }) {
  const { model, lang, me } = useApp();
  const View = views.get(b.name);
  const ctx = componentContext(model, b.object, { lang, roles: me.roles, userId: me.user.id });
  return (
    <section className={card} aria-label={b.label ?? b.name} data-component={b.name}>
      {b.label ? <h2 className="mb-2 text-sm font-semibold">{b.label}</h2> : null}
      {View ? (
        <View props={b.props} data={b.data} ctx={ctx} />
      ) : b.missing ? (
        <p className="text-sm text-muted">{t('dash.noComponent', lang, { name: b.name })}</p>
      ) : (
        <pre className="text-xs whitespace-pre-wrap">{b.text}</pre>
      )}
    </section>
  );
}

const NO_DATA: ComponentData = { rows: [], total: 0 };

/** A field value shown by its widget component (faz-12/04b); `text` while no view is loaded. */
export function WidgetView({
  name,
  object,
  field,
  value,
  record,
  text,
}: {
  name: string;
  object: string;
  field: string;
  value: unknown;
  record: DocLike | undefined;
  text: string;
}) {
  const { model, lang } = useApp();
  const View = views.get(name);
  if (!View) return <>{text}</>;
  const def = model.objects.find((d) => d.name === object);
  const props: WidgetProps = { value, field, record };
  return (
    <span data-widget={name} className="inline-block max-w-full">
      <View props={props} data={NO_DATA} ctx={contextOf(def, fmtOf(model, { lang }, new Map()))} />
    </span>
  );
}
