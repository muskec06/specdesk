# Forms without an account

A public form lets somebody who has no account send a record: a support request, an application, an
order inquiry. Forms are off unless `app.yaml` names one:

```yaml
roles: [agent, lead, website]
forms:
  contact:
    object: ticket
    role: website
    label: Contact support
    intro: Tell us what happened.
    thanks: We will answer by email.
    fields: [subject, description, from_email, attachments]
    required: [from_email]        # needed here although the object does not need it
    labels: { from_email: Your email } # what this form calls a field
    set: { channel: web }         # the same in every record sent here
```

`serve` reads the file when it starts: start it again after an edit by hand. The form is then at
`/f/contact`.

The role may only create: no reading, changing or deleting anywhere in the app, and no `where`.
`specdesk check` refuses any other role (FM004):

```yaml
# objects/ticket.yaml
permissions:
  agent: [read, create, update]
  website: [create]
```

`examples/helpdesk` has this form. People open it at `/f/contact`; staff who may read the object find
the address in the command palette (`Ctrl/⌘ K`, "Public form"). With several tenants on a server the
address needs `?tenant=<id>`; the palette adds it.

The page shows the app's name, logo and colors, and speaks the visitor's language when the form has
it. A field has the label of the object unless `labels` gives it another one here. `specdesk render --text <app> /f/contact` prints it.
The page cannot be shown in a frame of another site: link to it.

## In the studio

Studio → App → **Public forms** makes one from a title and an object: it adds a role that may only
create (`website`, or the one there is), its right on the object and the form, which first asks the
fields the object needs. Then choose the fields, their names on the form, fixed values and texts, and
copy the address. A field that cannot be asked says why, and so does an object that cannot have a
form.

## What a form can ask

Text, numbers, dates, yes/no, choices and files, and links with a list you open to everybody (below).
Not tables and unique fields: "this number is taken" would tell a stranger what is in the app
(FM002). The same goes for a list of customers: ask for the email instead and find the customer in a hook, as `fill_ticket` in the helpdesk does. A field the
object requires must be asked, set or have a default (FM003), and an object with `naming` needs a
counter in it (`{####}`), as two records cannot have the same name.

Hooks, checks, workflow, webhooks and notifications run as for any new record. In a hook
`ctx.userId` is not set and `created_by` stays empty. What `ctx.fail` says about a field on the form
reaches the visitor, so do not let it tell whether a record exists; a failure on any other field
shows as "the form could not be accepted" with the reason in the server log. A hook that copies
what was typed into a unique field gives the same thing away: the second record is refused.

## Choosing a linked record

A visitor who books a place must see the sessions there are. `offer` says which records of a link are on the
list and which of their fields everybody may see:

```yaml
forms:
  book:
    object: booking
    role: website
    label: Book a place
    fields: [session, attendee, email]
    offer:
      session:
        where: status=open&left[gt]=0        # which ones; without it all of them
        show: [course_name, starts_at, left] # what is seen, the first one as its name
```

- Only these values leave the server, with the id of the record, which also tells when it was made. The
  other fields, the condition and the records it leaves out do not.
- The condition, and the `filter` of the link itself, are checked again when the form is sent. A visitor
  whose choice is gone reads that it is no longer available and gets the new list; what they typed stays.
- **The last place:** a condition alone does not stop two visitors at the same moment. A limit does: with
  `left: { type: int, computed: seats - taken, min: 0 }` and `taken` a [count](concepts.md) of the
  bookings, one of them gets the place and the other one the message above. Count requested bookings too
  if a request is to hold the place.
- `where` is written like the `where` of a permission, without `$user`. `show` takes no links, long texts,
  tables, hidden or personal fields, nor fields only some roles may read (FM002). For the name of a
  linked record give the object a field that fetches it: `course_name: { type: text, fetch: course.name }`.
- The list has at most 200 records, sorted by the first date shown, else by the first field.
- Reading the list counts too, apart from sending: 60 times per address in 10 minutes and 5000 per form
  in an hour, then 429 `AP008`.

In the studio add the link to the fields of the form; its list appears below, with a condition and the
fields that are seen. A new form for an object that needs a link asks first whether its list may be public.

## Sending without the page

```bash
curl https://desk.example.com/api/v1/_forms/contact        # what to ask
curl https://desk.example.com/api/v1/_forms/contact \
  -H 'content-type: application/json' \
  -d '{"subject": "Help", "description": "It stopped", "from_email": "ann@acme.example"}'
```

The answer is always `{"data":{"sent":true}}`, without a number or id. With files, send
`multipart/form-data`: one part per file, named after its field, and the values as JSON in the part
`_values`. A server with several tenants needs `?tenant=<id>`.

## What is protected

| Against | What the platform does |
| --- | --- |
| Reading or changing records | The form's role can only create; the answer names no record |
| Setting other fields | Only the fields asked are taken; anything else is refused with the same words, whether the field exists or not |
| Finding out what exists | No unique fields; of linked records only what `offer` names; clashes, hook errors and picks that are not on the list get one general answer |
| Flooding | 20 tries per address (IPv6: per /64) in 10 minutes and 500 per form in an hour, refused ones included, then 429 `AP008`; each tenant has its own 500 |
| Other sites sending for their visitors | Refused in browsers (403 `AU011`) |
| Simple spam programs | The hidden field `_website`: when it is filled in, the record is dropped and the answer is the usual one |
| Large files | 10 MB per submission, 5 files per field, and the field's own `max_size` and `accept`; at most 20 submissions with files at a time |
| Using a visitor's session | The form never reads it |

## What is not protected

- There is no captcha: a program written for your form can send within the limits. Somebody with many
  addresses can use up the 500 per hour, and the form then waits for the next hour.
- Nobody checks who the visitor is. An email address they typed is a claim, not a proof: do not send
  confidential things to it only because it matches a customer.
- Files are not scanned for viruses. Set `accept`, and be careful with what you open.
- Text comes from strangers. The app shows it as text, never as HTML, but a webhook, or an AI agent
  that reads the record, must treat it as untrusted too.
- Behind a proxy set `TRUST_PROXY` (see [Deploy](deploy.md)); otherwise every visitor has the
  proxy's address and shares one limit.
