# Phase 48 / 01a — What a view may do

**Goal:** the view of a component reads, saves and runs steps of a workflow, with the rights of the person in front of it.

**Tasks**

- Hooks of `@specdesk/ui` for views: records of an object by a query, one record, and what can be done with them: create, change, delete and run a transition (proposals are made by keys of agents, never on a screen: left out). They go through the source of the app, so rights, rules, versions, drafts and demo mode hold as on every screen.
- What was read stays fresh with `live`; a save shows at once in every block that shows the record.
- A refusal comes as issues with their words in the person's language, by field; a ready piece shows them. A dangerous step asks as the button of the form does.
- What a view gets is documented and nothing else: `useApp` hands out the whole source today and is either narrowed or said to be inside.
- A component that writes says so in its `.ts` (`writes: [object]`); `check` names an object that is not there.
- A test helper that draws a view over sample records without a browser.
- First of all: `docs/DECISIONS.md` is close to its 20 KB; the rows of phase 47 go to the archive and into the summary.

**Done when:** a component of an example approves a record and says why it may not, tested without a browser; a person without the right sees no button.

**Out of scope:** whole pages (01b); calls to other servers from the browser (the CSP stays).
