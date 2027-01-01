# Email

Workflow rules and hooks notify users in the app. With a mail server configured, every
notification is also sent by email to each recipient, in the language they have chosen.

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

Without a mail server yet, `SMTP_URL=file:./mails` writes each email as an `.eml` file into that
folder, which any mail program opens; `MAIL_FROM` is optional then. The files can hold links to
choose a password: keep the folder to yourself.

## What is sent

- **Subject:** the notification title, e.g. `PO-2026-00001 (12.00) needs approval`.
- **Body:** the title and a link to the record (`Open: https://erp.example.com/purchase_order/…`),
  in the recipient's language (`Aç:` in Turkish). Plain text. The platform's own notices (an assignment,
  a mention, a proposal) are in that language too, titles written in the spec or a hook as they are there. Who
  chose no language gets the first of the app's `languages`.
- **Foot:** name and contact of [your organisation](people.md#your-organisation), once filled in.

- **Password links:** with `PUBLIC_URL` also set, invitations and new-password links ([People](people.md)).
  The link's secret is removed from the queue once the email is sent.

## Sending a record to somebody outside

An order goes to its supplier from its own page. Say in the print view where it goes:

```yaml
order_print:
  type: print
  # ...
  send:
    to: supplier.email # or a text field of the record; up to 5 in a list
    subject: 'Purchase order {record_name}'
    text: |
      Dear {supplier.supplier_name},
      please find our order of {grand_total} attached.
```

The record gets a **Send** button. Its window shows the addresses, the subject, the message and the
PDF; everything can be changed before it goes. `{field}`, `{link.field}`,
`{link.link.field}` and `{company.name}` are filled
with what the person may see. `send: order_print` on a transition opens the window right after it.

- **Who:** a signed-in person who may update the record. API keys cannot send. An agent can only
  [propose](proposals.md) a message (`operation: send`): whoever approves it sends it as themselves.
- **Studio:** a print view has "Sending it by email", a transition "Then send".
- **Answers** go to that person's address, not to `MAIL_FROM`.
- **The activity** of the record says who sent which file to whom, and whether it left. When the mail
  server refuses it for good, its person gets a notification.
- **Limit:** 50 messages per person in 24 hours. The subject and text are kept with the record; the
  PDF is removed from the queue once it is sent.
- `specdesk render --text <app> /purchase_order/@1/send` shows the message.

## Emails that go by themselves

The attendee hears that the booking is confirmed without anybody pressing "Send". `emails` in the object
file says when, to whom and what:

```yaml
emails:
  confirmed:
    on: confirm # a transition, or create for a new record
    to: attendee_email # or customer.email through a link; up to 5 in a list
    subject: 'Booking {record_name}'
    text: |
      Dear {attendee_name},
      we expect you on {session.starts_at}.
      {company.name}
    print: confirmation # optional: a print view, attached as a PDF
  soon:
    date: starts_on # instead of on: so many days before or after a date
    before: 3
    where: status=confirmed
    to: attendee_email
    subject: 'See you on {starts_on}'
    text: 'Dear {attendee_name}, do not forget your papers.'
```

- **Nothing leaves until an admin turns it on** under **Automatic emails** (`/admin/emails`). The screen
  shows when it goes, to which field and the whole text, and warns when it tells something not everybody
  here may read. When the app changes the email or its print, it stops and the admins are told; they
  read it again and turn it on. API keys and agents cannot turn one on. By command:
  [`specdesk admin emails`](deploy.md#setting-up-by-commands).
- It goes each time the transition runs, once. A record without an address gets none; neither do
  imported records and corrected copies (`on: create`), nor a change that did not go through.
- **In two languages:** `subject: { en: 'Booking {record_name}', tr: 'Rezervasyon {record_name}' }`, and the same for
  `text`. A member of your organisation with this address gets it in the language they have chosen, with its numbers,
  dates and PDF. Everybody else gets the first of the app's `languages`; so does everybody when one of the two is a plain text.
- **A language for somebody who is no member:** `lang: lessee.language` names a select (or text) field whose value is a
  language (`en`, `tr`, `de`), of the record or over a link as in `to`. Empty means the first of the app's `languages`.
- **Any language:** `subject: { en: ..., tr: ..., de: ... }` with `lang` saying `de` goes out in German, with German
  dates, numbers and names of options (`label: { en: Open, de: Offen }`). The PDF and the few words of the platform
  (yes, no, 2 files) are in English then. `check` warns (IN003) of a language `lang` may say without a text, and of a
  text in one nobody gets.
- It is written a few seconds after the change. Answers go to the
  email of [your organisation](people.md#your-organisation).
- **Limit:** `EMAILS_PER_HOUR` (100) for each organisation. The others wait for the next hour, and the
  admins are told, in case something went wrong: turning the email off drops the ones that wait. What waits
  longer than three days is not sent; the admins are told that too.
- **Emails that a public form makes go** use at most half of the limit, so that strangers never hold up your other
  emails. Each goes to one address, and one address gets five a day at most, because anybody can type anybody's
  address. Keep what the visitor typed out of the text where you can.
- **The activity** of the record shows it; who may not read the address field does not see the address.
  One that could not be delivered is told to the person whose work made it go, else to the admins, without the address.
- Dates are looked at every morning with the [reminders](concepts.md#reminders): once for each date.
- On an object people fill in over a [public form](forms.md), `on: create` writes to whatever address
  somebody typed there. Keep names and free text out of such a message.
- **To read one before it is turned on:** `specdesk render --text <dir> /booking/@1/email/confirmed` writes it for a
  record of the seeds and sends nothing. The studio has them at the object, below the reminders.
- API: `GET /api/v1/_admin/emails`, `PUT /api/v1/_admin/emails/<object>/<name>`.

## Reports by email

A report has an "Email me" button when a mail server is set: every morning, every Monday or on
the first of the month, with the filter as it is set at that moment, and if you like not when the
report is empty. The same window lists your own report emails, with when the next one comes and
why the last one was not sent; stop one there. "Attached file" sends the whole report along, as a PDF or
as an Excel file with numbers as numbers; the file leaves the queue once the email is sent.

- They are made at 05:00 in the app's [time zone](concepts.md#time-zone). After a server was down, one email comes, not one per missed day.
- The report is built when it is sent, with the rights its reader has then: two people get only
  their own rows. Somebody deactivated gets none; somebody who may no longer read the report sees
  that in the window.
- The email holds the table (up to 200 rows, as text and HTML) and a link to the report. The
  numbers are removed from the queue once it is sent.
- "Send now" in that window, or `specdesk data saved <dir> --show <id> --user <email>`, shows the email before its first day: it asks for the
  period it will ask for then, with the numbers there are today. Set up in December with `order_date[gte]=$month-1&order_date[lt]=$month`, every
  month, it shows December, as the email of 1 January will (`--at 2027-03-01`: as on another day); the report on the screen shows November that day.
- Only people of the app, up to 20 each. API: `GET`, `POST /api/v1/_report_mails`, `POST /api/v1/_report_mails/<id>/_send`,
  `DELETE /api/v1/_report_mails/<id>`; an API key may only read the list.

## Delivery

Emails wait in a queue in the database (`sd_core.outbox`) and every serve process sends due
ones about every 10 seconds; a row is leased, so two processes never send it twice. A failed
attempt is retried after 1, 2, 4, 8 minutes; after 5 attempts the email is `failed` and
keeps its last error.

```bash
specdesk admin outbox --pglite data/app                   # also automatic emails that wait to be written
specdesk admin outbox --status failed --pglite data/app   # newest 50, with the last error
specdesk admin outbox --show <id> --pglite data/app        # one email as it reads
specdesk admin outbox-retry failed --pglite data/app      # or one email id
```

If emails are queued while `SMTP_URL` is not set, `serve` warns at start.

What a day will bring is seen before it comes: `specdesk jobs run my-app reminders --at 2026-10-05`
prints every reminder and dated email of that day, also of rules an admin has not turned on, and
sends nothing ([Trying another day](concepts.md#trying-another-day)).
