# App components

When no built-in block fits, an app adds its own UI pieces, the way hooks add logic. A
component is two files in `components/`:

- `<name>.ts`: the declared `props`, the text form `text()` and optionally `data()`.
  `check`, `render --text`, tests and agents use only this file.
- `<name>.tsx`: the React view. `specdesk serve` bundles it for the browser.

Start one with:

```sh
specdesk scaffold component my-app order_steps            # a page block
specdesk scaffold component my-app status_steps --widget  # a field widget
```

## Worked example: an order pipeline

`components/order_steps.ts` counts orders per status, in the order of the field's options:

```ts
import type { ComponentContext, ComponentData } from '@specdesk/ui';

export const props = { object: 'object', field: 'string', skip: 'string[]?' } as const;

export interface Props {
  object: string;
  field: string;
  skip?: string[];
}

// The records the component reads; the user must be allowed to read the object.
export function data(p: Props) {
  return { object: p.object, query: 'limit=500' };
}

export function steps(p: Props, d: ComponentData, ctx: ComponentContext) {
  const field = ctx.object?.fields.find((f) => f.name === p.field);
  return (field?.options ?? [])
    .filter((o) => !p.skip?.includes(o.value))
    .map((o) => ({
      value: o.value,
      label: ctx.label(o.label),
      count: d.rows.filter((r) => r[p.field] === o.value).length,
    }));
}

export function text(p: Props, d: ComponentData, ctx: ComponentContext): string {
  return steps(p, d, ctx)
    .map((s) => `${s.label} ${s.count}`)
    .join(' → ');
}
```

`components/order_steps.tsx` draws the same steps; it reuses `steps()` so the view and the
text form cannot disagree:

```tsx
import type { ComponentViewProps } from '@specdesk/ui';
import { steps, type Props } from './order_steps.js';

export default function OrderSteps({ props, data, ctx }: ComponentViewProps<Props>) {
  return (
    <ol className="flex gap-2">
      {steps(props, data, ctx).map((s) => (
        <li key={s.value} className="rounded-sd border border-border px-3 py-2">
          <span className="text-xs text-muted">{s.label}</span> {s.count}
        </li>
      ))}
    </ol>
  );
}
```

A page uses it like any block:

```yaml
- component:
    name: order_steps
    label: Order pipeline
    props: { object: purchase_order, field: status, skip: [cancelled] }
    span: 3
```

`specdesk render --text my-app /p/activity` prints the block's label and its text form:
`Draft 5 → Pending approval 0 → Approved 0 → …`.

## Rules

- `props` is an object literal of type strings: `string`, `number`, `boolean`, `object` (an
  object name), `string[]`; `?` makes a prop optional. `check` reads it as text.
- `text(props, data, ctx)` is required. `data` holds `rows` and `total`; `ctx` gives `lang`,
  `object`, `label()`, `format(field, value)` and `tone(field, value)` (the color meaning of a
  select value: `success`, `warning`, …). Components never get the data source.
- The view gets the same `props`, `data` and `ctx`. Its Tailwind classes may use the theme
  tokens (`bg-accent`, `border-border`, `text-muted`, `rounded-sd`).
- `react`, `react-dom` and `@specdesk/ui` come from the served UI, so the view shares its
  React; other imports are bundled with the view.
- `@specdesk/ui` gives the models of lists, forms and pages, the components and the formats as
  values. Of calendars, boards, reports, prints, people and integrations it gives the types only:
  their code loads with their screen.
- When the bundle does not build or load, the UI shows the text form and `serve` prints a
  warning. The studio does not rebuild the bundle: restart `serve` after editing a view.
- Codes: CM001 unknown component, CM002 broken component file, CM003 wrong props, CM004 not
  a widget.

## Field widgets

A field can be shown by a component on forms and lists:

```yaml
status: { type: select, options: [...], readonly: true, widget: status_steps }
```

A widget declares `value` in its props and no other required prop. It gets `value`, `field`
(the field name) and `record`, and its `text` replaces the formatted value in the text form.
Widgets show values; editing still uses the built-in editor. CM004 reports a component that
is not a widget, or a widget on a table's child field.
