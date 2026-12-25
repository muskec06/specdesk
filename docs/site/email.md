# Email

Workflow rules and hooks notify users in the app. With a mail server configured, every
notification is also sent by email to each recipient.

## Setting up

```bash
SMTP_URL=smtp://user:password@mail.example.com:587 \
MAIL_FROM=erp@example.com \
PUBLIC_URL=https://erp.example.com \
specdesk serve my-app
```

`specdesk serve` then prints `mail: smtp://user:***@mail.example.com:587 from erp@example.com`.
Use `smtps://…:465` for a TLS port; on `smtp://` the sender upgrades with STARTTLS when the
server offers it. Without `SMTP_URL` no email is queued and only in-app notifications are made.

## What is sent

- **Subject:** the notification title, e.g. `PO-2026-00001 (12.00) needs approval`.
- **Body:** the title and a link to the record (`Open: https://erp.example.com/purchase_order/…`),
  in the recipient's language (`Aç:` in Turkish). Plain text.
- **Foot:** name and contact of [your organisation](people.md#your-organisation), once filled in.

- **Password links:** with `PUBLIC_URL` also set, invitations and new-password links ([People](people.md)).
  The link's secret is removed from the queue once the email is sent.

## Reports by email

A report has an "Email me" button when a mail server is set: every morning, every Monday or on
the first of the month, with the filter as it is set at that moment, and if you like not when the
report is empty. The same window lists your own report emails, with when the next one comes and
why the last one was not sent; stop one there. "Attach it as an Excel file" sends the whole report along,
with numbers as numbers; the file leaves the queue once the email is sent.

- They are made at 05:00 in the app's [time zone](concepts.md#time-zone). After a server was down, one email comes, not one per missed day.
- The report is built when it is sent, with the rights its reader has then: two people get only
  their own rows. Somebody deactivated gets none; somebody who may no longer read the report sees
  that in the window.
- The email holds the table (up to 200 rows, as text and HTML) and a link to the report. The
  numbers are removed from the queue once it is sent.
- Only people of the app, up to 20 each. API: `GET`, `POST /api/v1/_report_mails`,
  `DELETE /api/v1/_report_mails/<id>`; an API key may only read the list.

## Delivery

Emails wait in a queue in the database (`sd_core.outbox`) and every serve process sends due
ones about every 10 seconds; a row is leased, so two processes never send it twice. A failed
attempt is retried after 1, 2, 4, 8 minutes; after 5 attempts the email is `failed` and
keeps its last error.

```bash
specdesk admin outbox --status failed --pglite data/app   # newest 50, with the last error
specdesk admin outbox-retry failed --pglite data/app      # or one email id
```

If emails are queued while `SMTP_URL` is not set, `serve` warns at start.
