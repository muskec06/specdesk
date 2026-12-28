# examples/training — sessions with seats

Courses, their sessions and who is booked. The list of sessions opens as cards (docs/site/concepts.md, "Views"): the picture, where and when, how many seats are taken and how full it is. The seats are counted from the
bookings, and a booking too many is refused.

```bash
pnpm specdesk check examples/training
pnpm specdesk serve examples/training --demo
pnpm specdesk render --text examples/training /session
```
