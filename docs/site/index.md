# specdesk

specdesk builds business applications from a spec. You describe objects, fields,
permissions, views and workflows in YAML files; specdesk derives the database, a REST
API, MCP tools for AI agents and a web interface from them. Business rules that do not
fit in data are small TypeScript functions (hooks) that the spec calls by name.

```yaml
# objects/book.yaml
object: book
fields:
  title: { type: text, required: true }
  author: { type: text }
  status: { type: select, options: [available, lent], default: available }
permissions:
  librarian: all
  member: [read]
```

That file is enough for a table in PostgreSQL, `GET/POST/PATCH/DELETE /api/v1/book`,
a list and a form in the browser, and an MCP tool an agent can call.

## Why a spec

- **One source of truth.** The database, the API and the screens are derived from the
  same files, so they cannot disagree.
- **Agents can build apps.** Specs are short, every error is one line with a location
  and a hint, and every screen can be printed as text. An agent checks its work without
  a browser.
- **People can too.** The studio edits the same YAML files in the browser.

## Where next

- [Install](install.md) with Docker or from source.
- [Your first app](first-app.md): scaffold, check, serve and edit in the studio.
- [Your first app in the studio](first-app-studio.md): the same without opening a file.
- [Concepts](concepts.md): the spec, views, workflows, hooks and permissions.
- [Deploying](deploy.md): settings, logs, health, backups and upgrades.
