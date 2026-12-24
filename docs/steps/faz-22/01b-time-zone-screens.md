# Phase 22 / 01b — Time zone of an app: screens

**Goal:** What a person sees and types is in the app's time zone, wherever their browser is.

**Tasks**

- Datetime inputs (form, table rows, public form, filters, studio) read and write its clock; the "UTC" hint names the zone instead.
- Defaults of a new form, calendar (today, the day of a datetime), boards, periods of dashboards and their links use it.
- Prints, the text form (`render --text`) and the activity of a record show its hours.
- The browser's own zone is never used for a date of the app.

**Done when:** a browser test in another zone than the app creates, filters and reads a record at 22:30 UTC with the app's date; the golden files of apps without the key stay as they are.

**Out of scope:** a time zone per person or tenant.
