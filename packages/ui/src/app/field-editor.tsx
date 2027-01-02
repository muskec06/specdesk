// SPDX-License-Identifier: AGPL-3.0-or-later
/** The editor of a field on a form: the app's own component, or the built-in one (D-324). */
import { useRef, useState } from 'react';
import { contextOf, widgetEdits, type WidgetProps } from '../model/components.js';
import type { DocLike } from '../model/source.js';
import { fmtOf } from '../model/views.js';
import { NO_DATA } from '../model/components.js';
import { componentView, Guarded } from './component-view.js';
import { useApp } from './context.js';
import { Widget, type WidgetProps as EditorProps } from './widgets.js';

/**
 * So many changes that nobody made (no key, no pointer): a component that sets its value again and
 * again on its own. React stops that only while it draws, not in effects.
 */
const ALONE = 300;

export function FieldEditor({
  object,
  record,
  said,
  ...rest
}: EditorProps & {
  object: string;
  /** The record with what is typed so far. */
  record: Record<string, unknown>;
  /** The error in the user's language. */
  said?: string | undefined;
}) {
  const { model, lang, me } = useApp();
  const { field, value, onChange, id, label, error } = rest;
  const plain = <Widget {...rest} />;
  const View = widgetEdits(field) ? componentView(field.widget!) : undefined;
  const alone = useRef(0);
  const [stuck, setStuck] = useState(false);
  const touched = () => {
    alone.current = 0;
  };
  if (!View || stuck) return plain;
  const props: WidgetProps = {
    value: value ?? null,
    field: field.name,
    record: record as DocLike,
    readonly: false,
    onChange(next) {
      // Numbers go as text, as they are typed; the same value again changes nothing, so that a
      // component that tells its value on every drawing does not go round for ever.
      const v = typeof next === 'number' ? String(next) : (next ?? null);
      if (JSON.stringify(v) === JSON.stringify(value ?? null)) return;
      if (++alone.current > ALONE) {
        console.error(`component '${field.widget}' keeps changing '${field.name}' by itself`);
        setStuck(true);
      } else onChange(v);
    },
    id,
    label,
    required: field.required === true,
    ...(error ? { error: said ?? error, describedBy: `${id}-error` } : {}),
  };
  const def = model.objects.find((d) => d.name === object);
  return (
    <Guarded instead={plain}>
      {/* Its name and what is wrong are the component's to say: it gets both. */}
      <div
        data-widget={field.widget}
        data-edits
        onKeyDownCapture={touched}
        onInputCapture={touched}
        onPointerDownCapture={touched}
        onPointerMoveCapture={touched}
      >
        <View
          props={props}
          data={NO_DATA}
          ctx={contextOf(
            def,
            fmtOf(model, { lang, roles: me.roles }, new Map()),
            record,
            model.objects,
          )}
        />
      </div>
    </Guarded>
  );
}
