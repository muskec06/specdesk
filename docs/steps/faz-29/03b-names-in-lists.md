# Phase 29 / 03b — Names in lists

**Goal:** Lists, boards, calendars, page charts and emails show the name behind a link without a copy.

**Tasks**

- Columns of lists and cards of boards may be `session.course.name` (`fillFar`, as in prints).
- A chart on a page groups by a value over links, as reports do (`joinFar`; `parseAggregate` must take the path).
- A list view can stand in groups (`group_by`), with a count for each.
- Calendar entries name more than the title, also fields over links.
- Emails take a second link: `{session.course.name}`.
- The studio offers them.

**Done when:** both acceptance apps are written without `course_name`, `category` and `starts_at` copies.

**Out of scope:** filters that people type over links; sorting a list by them.
