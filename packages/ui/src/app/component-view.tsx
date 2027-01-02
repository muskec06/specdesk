// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, type ComponentType, type ReactNode } from 'react';
import {
  contextOf,
  NO_DATA,
  type ComponentContext,
  type ComponentData,
  type WidgetProps,
} from '../model/components.js';
import type { DocLike } from '../model/source.js';
import { fmtOf } from '../model/views.js';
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

export const componentView = (name: string): ComponentType<ComponentViewProps> | undefined =>
  views.get(name);

export function clearComponentViews(): void {
  views.clear();
}

/**
 * Keeps a component that throws from taking its screen down (D-324): `instead` stands in its
 * place, until `of` is another value. React writes the error to the console.
 */
export class Guarded extends Component<
  { children: ReactNode; instead: ReactNode; of?: unknown },
  { broken: boolean }
> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override componentDidUpdate(prev: { of?: unknown }) {
    if (this.state.broken && !Object.is(prev.of, this.props.of)) this.setState({ broken: false });
  }
  override render() {
    return this.state.broken ? this.props.instead : this.props.children;
  }
}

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
  const { model, lang, me } = useApp();
  const View = views.get(name);
  if (!View) return <>{text}</>;
  const def = model.objects.find((d) => d.name === object);
  const props: WidgetProps = { value, field, record, readonly: true };
  return (
    <Guarded instead={text} of={value}>
      <span data-widget={name} className="inline-block max-w-full">
        <View
          props={props}
          data={NO_DATA}
          ctx={contextOf(
            def,
            fmtOf(model, { lang, roles: me.roles }, new Map()),
            undefined,
            model.objects,
          )}
        />
      </span>
    </Guarded>
  );
}
