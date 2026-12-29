# faz-36: handoff notes

### faz-36/01 — done (90653b8)

- What: `parseFlow` (spec flow.ts, also in spec/browser) reads `draft > send:sent > accept:accepted | decline:declined`; `scaffold workflow`, MCP `scaffold` and the studio (`newWorkflowOps(field, states, default, drawn)`) take it
- For the next step: nothing depends on it
- Run: `npx vitest run packages/spec/src/flow.test.ts packages/cli/src/scaffold.test.ts packages/ui/src/app/access-editor.test.tsx`
- Decision: D-353
- Checked: the bakery's orders come from one line, in a test
