# Phase 12 / 04b — Custom field widgets

**Goal:** A field can be shown by an app component on forms and lists.

**Tasks**
- `widget: <name>` on a field; the component gets `{value, field, record}` props.
- Form and list views (UI and text form) use the component's view and `text`.
- `check` reports unknown widgets and components without the widget props (CM codes).
- Example: a status timeline widget in purchasing, with a text golden and a UI test.

**Done when:** the example widget shows in the UI test and the text render; push.

**Out of scope:** bundling (04c), editing through a widget.
