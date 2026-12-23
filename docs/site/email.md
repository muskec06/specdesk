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
  in the recipient's language (`Aç:` in Turkish). Plain text only.

- **Password links:** with `PUBLIC_URL` also set, invitations and new-password links ([People](people.md)).
  The link's secret is removed from the queue once the email is sent.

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
