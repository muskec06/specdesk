# Phase 21 / 03 — Reports by email

**Goal:** People get a report without opening the app.

**Tasks**

- On a report: "Send me this" daily, weekly or monthly, with the filter as it is set; a list of one's own subscriptions.
- Sent through the outbox and SMTP that exist (D-139) as a table in the mail, with a link; built with the rights of the receiver at the time of sending.
- A deactivated person gets none; an empty report says so or is skipped, as chosen.
- Without a mail server the button is not shown.

**Done when:** a test mail server gets the report of two people with different row rules, each with only their rows; missed runs are not sent twice.

**Out of scope:** PDF attachments; sending to people outside the app.
