# Phase 40 / 03 — What only a screen does

**Goal:** an app can be set up from the command line to the last step.

**Why:** the emails of an object, off until an admin turns them on, had no command; the same holds for keeping times. An installation
script or an agent on a test database cannot finish.

**Tasks**

- List what an admin decides on a screen, and which of it a command does already.
- `specdesk admin emails` and `admin keep`: list, turn on and off, with the same questions a screen asks (how many would go today), and
  `--user` so that the history says who decided.
- Agents do not get these over MCP (D-176).
- The first admin gets the roles that were asked for, not all: `admin init` says which notices that brings.

**Done when:** a new app sends its first email, into a folder, by commands alone.

**Out of scope:** settings of one person (language, second step).
