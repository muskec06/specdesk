# Data protection

Where specdesk keeps what it knows about people, how it is found and removed, and what the operator
decides. specdesk gives no legal advice.

## Where personal data is

| Where | What | How long |
| --- | --- | --- |
| Records | whatever the app asks for; the app marks fields with `personal: true` | until erased, deleted for good or past their [keeping time](people.md#keeping-times) |
| Deleted records | the same: deleting hides a record so that it can be restored | as above |
| History | old and new values of each change, with who and when | as long as the record; erasing empties marked fields and [leaves no trace in the hashes](timeline.md#when-somebody-changes-it-in-the-database) |
| Comments, notifications | their text and author | as above; those that name the person go |
| Attachments | the files in `FILES_DIR` | with their record; files in marked fields go when erasing |
| Emails | address, subject and text of what was sent | until erased or their record is deleted for good; one with a file or report that failed: a week |
| Accounts | email address, name, roles, language, a hash of the password | stays, also when [deactivated](people.md#deactivating), because old records name it |
| Sessions and sign-ins | browser and system, times; no network address, no location | the newest 50 sign-ins and 50 refused tries of a person |
| Wrong passwords | email address with the network address, to slow down guessing | removed by a clean-up after a day; on a quiet server the clean-up comes later |
| Server log | method and path of a request, no query, no body | your log settings |
| File with everything of an organisation | all of the above but passwords and sessions | two days on the server |
| Backups | everything, also what was erased later | `BACKUP_KEEP` files, or as long as you keep copies |
| The browser | drafts, and answers when the app works [offline](offline.md) | until sign-out |

Data leaves the server only where somebody set it up: [email](email.md), [webhooks](webhooks.md),
[integrations](integrations.md) with an API key, calendar addresses, the identity provider, and
agents that connect over MCP. specdesk itself sends nothing anywhere.

## When somebody asks

An admin opens **Personal data** in the side menu:

1. **What do you have about me?** Search the name, email address and phone number, pick the records
   that are about the person, **Take out**. Read the file before you pass it on.
2. **Correct it.** Change the record; the history keeps the old value until it is erased.
3. **Delete it.** **Erase** says what goes and what stays before it does anything. Deactivate the
   account as well when there is one.
4. Think of the copies: backups, exported files, and the programs that got the data.

The steps in detail, with what is left: [People](people.md#personal-data).

## For who builds the app

- Mark every field that says something about a person: `personal: true`. An unmarked field is not
  searched and not erased. `specdesk check` warns when a marked value is copied to an unmarked field
  (SD052); it cannot know what a field means.
- Give fields to the roles that need them (`read: [hr]`). For the others it is
  left out of the API, exports and prints.
- Write down how long records are needed: `keep: { after: …, for: …, then: erase }`.
- Keep names out of record names and file names: both end up in emails, links and other programs.

## For who runs the server

- Serve over HTTPS, on an encrypted disk: specdesk does not encrypt the database or the files.
- Choose `BACKUP_KEEP` and how long copies are kept elsewhere. After restoring a backup, erase again
  who was erased since. Note the date and the record, not the name.
- A keeping time does nothing until an admin turns it on under **Personal data**.
- Ask for the second step of the roles that see personal data ([Sign-in](sign-in.md#the-second-step)).
- Tell people about the services you connect, the email sender first.
