# App components

When no built-in block fits, an app adds its own UI pieces, the way hooks add logic. A
component is two files in `components/`:

- `<name>.ts`: the declared `props`, the text form `text()` and optionally `data()`.
  `check`, `render --text`, tests and agents use only this file.
- `<name>.tsx`: the React view. `specdesk serve` bundles it for the browser.

Start one with:

```sh
specdesk scaffold component my-app order_steps            # a page block
specdesk scaffold component my-app hall_plan --page       # a page that is code
specdesk scaffold component my-app status_steps --widget  # shows a field
specdesk scaffold component my-app shelf_plan --edits     # shows and edits a field
specdesk scaffold component my-app heat_wall --signal heat # shows a signal as it changes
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
- `data(props)` reads one object and, by names of your own, others: `{ object: 'berth', query: 'sort=place', also: { stays: { object: 'stay',
  query: 'status[ne]=gone&limit=200' } } }`. They come as `data.rows` and `data.also.stays.rows`; `ctx.of('stay').format('status', r.status)`
  says values of the other one. Who may not read `object` does not see the component; what they may not read of `also` is empty.
- A link in `rows` is the id of its record: match it with the rows of `also`, or have its title copied by a `fetch` field.
- `text(props, data, ctx)` is required. `data` holds `rows`, `total`, `also` and
  `signals`, the values that `signals(props, data)` asked for ([signals](signals.md#in-a-component-of-the-app)); `ctx` gives `lang`,
  `object`, `label()`, `format(field, value)` and `tone(field, value)` (the color meaning of a
  select value: `success`, `warning`, …) and `href()` ([links](#links)). `text` and `data` never get more than that; a
  view reads and changes records as [below](#reading-and-changing-records).
- The view gets the same `props`, `data` and `ctx`. Its Tailwind classes may use the theme
  tokens (`bg-accent`, `border-border`, `text-muted`, `rounded-sd`).
- A view that throws does not take its screen down: its text form stands there, for a field that
  is being edited the plain field.
- Components may share code: `import { machines } from './machine_wall.js'` takes what another `.ts` exports. Name it `.js`, as in
  the view, or `.ts`.
- `react`, `react-dom` and `@specdesk/ui` come from the served UI, so the view shares its
  React; other imports are bundled with the view.
- `@specdesk/ui` gives the models of lists, forms and pages, the components and the formats as
  values. Of calendars, boards, reports, prints, people and integrations it gives the types only:
  their code loads with their screen.
- When the bundle does not build or load, the UI shows the text form and `serve` prints a
  warning. `serve` bundles a changed file of `components/` anew by itself. Open pages then say that a new version is ready, and a
  page over the whole window takes it alone (over https or on localhost). `props` and new components count from the next start.
- Codes: CM001 unknown component, CM002 broken component file, CM003 wrong props, CM004 not
  a widget, CM005 an object or a route it reaches for wrongly.

## A page that is code

A page of `views/_app.yaml` may be one component instead of blocks. It has its address, title, icon, roles, filters and place in the menu
like every page; what stands on it is yours:

```yaml
pages:
  heat:
    type: component
    label: { en: Temperatures, tr: Sıcaklıklar }
    icon: chart
    window: true                      # without menu and top bar: a screen on a wall
    filters:
      hall: { on: { machine: hall } }
    component: { name: heat_lines, props: { minutes: 10 } }
```

- The view gets the whole page without a card or padding. Its box has a height: `className="h-full"` fills it, and what is taller scrolls.
- With `window: true` a small button in the corner brings the menu back, and with it the filters; the address keeps them, so
  `/p/heat?hall=south` is the screen of one hall. The browser's own full screen is F11.
- A plan, a map of a site or a line of stations is such a page: `components/hall_plan.tsx` of `examples/workshop` stands machines at
  the metres two fields of the record say, fits the halls to a desk, a wall or a phone, and opens a panel with the open work of a machine.
- What you draw as a picture needs controls too: make what can be chosen a `<button>` with its name and state in words (the text in it, or an `aria-label` that begins with it), move the
  focus into a panel that opens and back to the button when it closes.
- A view that breaks, or whose code does not come, leaves its text form and the menu.
- The code comes when the page is opened, with the libraries it imports; the start of the app does not grow. This holds for a component that
  is used as a page only.
- The studio sets its title, icon, roles and filters, shows it, and names the files to edit.

### Libraries of your own

Put a `package.json` in the app's folder, run `npm install` there, import the library in the view. `serve` bundles it with its style sheets,
fonts and pictures; the container needs `node_modules` in the mounted folder. `components/heat_lines.tsx` of `examples/workshop` draws
with uPlot this way.

The page may load from your server only (Content-Security-Policy). So these work: canvas, SVG, WebGL, pictures and fonts of the library,
`data:` and `blob:` pictures. These do not:

| Not allowed | Instead |
| --- | --- |
| Scripts, styles, fonts from another address (a CDN) | install the library |
| Map tiles and API calls to another address | serve them from your own, or read them with a hook |
| `eval`, `new Function`, WebAssembly | the build of the library without it |
| Workers made from a `blob:` | the library's setting without workers, or with a worker file |
| Frames | |

### The look of the app

Classes with the theme's tokens follow the app, its dark mode and its own colors. What draws by itself takes them as values:

```tsx
const look = useLook(); // again when something of it changes
chart.stroke = look.series[0];
if (!look.still) animate();
```

| | |
| --- | --- |
| `look.dark` | dark mode is on |
| `look.still` | the person asked their device for less motion: move nothing by yourself |
| `look.dense`, `look.font` | compact rows; the font family |
| `look.series` | eight colors for series, in a fixed order |
| `look.colors` | `background`, `surface`, `surface2`, `text`, `muted`, `border`, `accent`, `accentText`, `accentSoft`, `danger`, `dangerSoft`, `success`, `successSoft`, `warning`, `warningSoft` |

The classes are the same words: `bg-bg`, `bg-surface`, `bg-surface-2`, `text-text`, `text-muted`, `border-border`, `bg-accent`,
`text-accent-text`, `bg-danger-soft`. What a color means is also said in a word, for those who do not see it.

## Reading and changing records

`data(props)` gives the text form and the first drawing. A view that does more uses these, from `@specdesk/ui`. They go the way of
every other screen: the rights of the person who looks, the rules, versions and steps of the spec. What a view saves the other
blocks of the page show at once, and what others save comes in by itself.

| Call | Gives |
| --- | --- |
| `useRecords('fault', 'status[ne]=done&sort=created_at&limit=20')` | `rows`, `total`, `loading`, `problems` and a `ctx` whose `format` shows links by their titles |
| `useRecord('fault', id)` | `record`, `title`, `steps`, `approvals`, `may.change`, `may.remove`, `loading`, `problems`, `ctx`; with `undefined` for the id nothing is read |
| `useActions('fault')` | `create(values)`, `change(record, values)`, `run(record, step)`, `remove(record)`, `mayCreate`, `busy`, `problems`, `clear()` |
| `<Steps object="fault" record={r} />` | the buttons of the next steps of a record, and under them what was refused |
| `<Problems of={problems} />` | what was refused, in words, read out by a screen reader |

What a component changes it says in its `.ts`, by the name of an object or of a prop that names one. `check` tells what is missing
(CM005), and a view that changes something else is stopped:

```ts
export const writes = ['fault'] as const;
```

`components/repairs.tsx` of `examples/workshop`, shortened:

```tsx
export default function Repairs({ props }: ComponentViewProps<Props>) {
  const { rows, problems, ctx } = useRecords('fault', query(props));
  if (problems.length) return <Problems of={problems} />;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((r) => (
        <li key={r.id} className="rounded-sd-sm border border-border p-3">
          <Link to={ctx.href('fault', r.id)}>{String(r.title)}</Link>
          <p className="text-xs text-muted">{ctx.format('machine', r.machine)}</p>
          <Steps object="fault" record={r} />
        </li>
      ))}
    </ul>
  );
}
```

- An action gives the saved record, or `undefined` when it was refused. `problems` says why, each with `text` and, where it is about
  a field, `field` and `short`, the same without the field's name. Values are those of the API: `'2027-01-31'`, `'12.50'`, an id for a link.
- `change`, `run` and `remove` take the record as it was read. Somebody else saved it since: it is refused, and read again.
- `run` and `remove` ask first where the form and My work do: before a step that sets fields or ends the record, and before deleting.
- A step for other roles is not among `steps`. One that may not run now has `allowed: false` and a `reason`. One that leads on to an email
  is left out: it is run on the record.
- Rest your own buttons while `busy`; a second action waits for none and does nothing meanwhile.
- A person who may not read an object gets no rows, without an error. The filters of the page narrow `data`
  and `useRecords` as they do other blocks.
- They work in blocks of a page. A field widget gives its value to the form and saves nothing (CM004).
- `useApp` and the other functions of `@specdesk/ui` that this page does not name belong to the UI itself and change without notice.

### Asking a route of the app

Where records are not enough, a view asks [a route of the app](routes.md). `useRoute` is for one with `method: get`, `useCall` for one
with `method: post`. The component names them in its `.ts`, as what it `writes`; `check` tells a wrong name or method (CM005):

```ts
export const calls = ['next_repairs', 'inspect_hall'] as const;
```

```tsx
import type { Routes } from '../hooks/_types.d.ts'; // written by: specdesk types <dir>

const { data, loading, problems, ctx } = useRoute<Routes['next_repairs']>('next_repairs', { limit: 5 });
const inspect = useCall<Routes['inspect_hall']>('inspect_hall');
// ...
const done = await inspect.call({ hall: 'north', title: 'Check the guard' });
if (done) setSaid(`${done.written} written`);
```

| Call | Gives |
| --- | --- |
| `useRoute(name, takes)` | `data`, `may`, `loading`, `problems` and a `ctx` whose `format` says the values it gives, links by their titles |
| `useCall(name)` | `call(takes)`, which gives the answer or `undefined` when it was refused, and `may`, `busy`, `problems`, `clear()` |

- `may` is false for who may not call it: nothing is asked then, and `problems` is empty.
- What `useRoute` does not send and a filter of the page has under the same name comes from there: with `hall` chosen on the page the route
  above gets `hall` too. `useCall` sends what you give it and nothing else.
- Nobody can say which records a function touches. So an answer is asked again when any record of the app changes, and after a `call` all
  that shows records is read again.
- A problem names the value it is about in `field`, as with `useActions`. A `label` at a value in `takes` gives it its name.
- For the text form and the first drawing `asks` says what to ask, and the answers come in `data.answers`; the filters of the page fill what it leaves out too:

```ts
export const asks = (p: Props) => ({ next_repairs: { limit: p.limit ?? 5 } });

export function text(p: Props, d: ComponentData, ctx: ComponentContext): string {
  const rows = (d.answers['next_repairs'] ?? []) as Routes['next_repairs']['gives'];
  return rows.map((r) => `${r.name}: ${r.open}`).join('\n');
}
```

`components/hall_round` of `examples/workshop` does all of it.

### Testing a view

`drawView` draws it over sample records, without a server and without a browser. It needs a `document`, as Vitest gives with
`environment: 'jsdom'`:

```tsx
import { loadSpecDir } from '@specdesk/spec';
import { drawView } from '@specdesk/ui/testing';
import * as module from './repairs.ts';
import view from './repairs.tsx';

const { model } = await loadSpecDir('.');
const drawn = await drawView({
  model: model!,
  name: 'repairs',
  module,
  view,
  roles: ['fitter'],
  records: { fault: [{ id: 'f1', record_name: 'F-1', version: 1, title: 'Belt slips', status: 'reported' }] },
});
// signals: { temperature: { m1: 61.5 } } gives a signal its values, by the id of the record or the key.
// drawn.element is in the page; drawn.source.writes lists what was saved.
drawn.close();
```

A route is answered by the test: `routes: { next_repairs: (takes) => [...] }`. The function may throw a `SourceError`; a `call` stands in
`drawn.source.writes`.

What a person does a testing library does for the test, here `@testing-library/react` and `user-event`:

```tsx
await userEvent.type(screen.getByLabelText('What to do'), 'Check the guard');
await userEvent.click(screen.getByRole('button', { name: 'Write the tasks' }));
await screen.findByText('12 written'); // waits until the view is drawn again
```

The sample records know the rights of the roles, not the rules: `drawn.source.failures.set(id, error)` refuses what you say. A test may
stand beside the component as `repairs.test.tsx`; `check` and `serve` leave it out.

## Links

`ctx.href(to, id?)` gives the address of a screen, and `Link` of `@specdesk/ui` goes there without loading the page anew:

```tsx
<Link to={ctx.href('machine', row.id)} className="hover:underline">{row.name}</Link>
```

| Call | Opens |
| --- | --- |
| `ctx.href('machine', id)` | a record |
| `ctx.href('machine')`, `ctx.href('machine?hall=north&sort=name')` | a list, with its filter |
| `ctx.href('page:home')`, `ctx.href('page:home?hall=north')` | a page |

- Where the reader may not open it there is no address, and `Link` shows its text alone.
- `Link` leads to screens of the app only; for another site use `<a href>`.
- To make a whole tile a link give the tile `relative` and the link `after:absolute after:inset-0`: it stays one stop of
  the keyboard, named by its text.
- In the text form write the address of a list or page behind the text, `-> /machine`, as the blocks do. A record is
  named by its title.
- A field widget in a list stands in a row that opens the record already: put no link in it there (`readonly`).

## Field widgets

A field can be shown by a component on forms and lists:

```yaml
status: { type: select, options: [...], readonly: true, widget: status_steps }
```

A widget declares `value` in its props and no other required prop. It gets `value`, `field`
(the field name) and `record`, and its `text` replaces the formatted value in the text form.
CM004 reports a component that is not a widget, or a widget on a table's child field.

### Widgets that edit

A widget that names field types in `edits` also edits them on forms and in record
blocks of a page. This one, from `examples/inventory`, picks a place on a plan of
the shelves:

```ts
import type { WidgetProps } from '@specdesk/ui';

export const props = { value: 'string?' } as const;
export const edits = ['text'] as const;

export type Props = WidgetProps & { value: string | null };

export function text(p: Props): string {
  return p.value ?? '';
}
```

| Prop                       | What it is                                                                      |
| -------------------------- | ------------------------------------------------------------------------------- |
| `readonly`                 | only show the value: in lists, and for people who may not change the field      |
| `onChange(value)`          | the new value, `null` for none; missing where `readonly`                        |
| `error`, `describedBy`     | what is wrong, in the user's language, and the id of the text under the field   |
| `id`, `label`, `required`  | for the element that takes the value                                            |
| `record`                   | the record with what is typed so far                                            |

`edits` takes `text`, `longtext`, `select`, `multiselect` (a list of values), `bool`, `int`,
`decimal`, `money`, `date` (`2027-01-31`), `datetime` (UTC) and `link` (the id of a record); `check`
compares it with the type of the field (CM004). The value goes the way of every other: rules and
live checks, saving, and drafts kept offline. The component does not save, and does not
show the error: the form does.

What the component has to do itself:

- **Label:** the element that takes the value gets `id={props.id}`; the form's label points at it.
  A group of buttons gets `role="radiogroup"` or `role="group"` and `aria-label={props.label}`.
- **Keyboard:** everything a pointer does works with the keyboard. A group is one tab stop: the
  chosen button has `tabIndex={0}`, the others `-1`, and the arrow keys move.
- **State:** `aria-required={props.required}`, `aria-describedby={props.describedBy}` and, for an
  input, `aria-invalid`. Colour alone says nothing.
- **Phones:** a touch area of 44 pixels: `touch:min-h-11`.
- **Values:** call `onChange` when the user did something, never while drawing. A component that
  keeps changing its value by itself is replaced by the plain field.

The plain field stands there when the component's code did not load or broke, with what was typed.
Editing in list cells, bulk changes, table rows and public forms always use the plain field.
