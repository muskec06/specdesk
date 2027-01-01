# faz-46: handoff notes

### 04-in-their-language — done (02bdd4d)
- What exists: `writesIn` (cli/src/emails.ts), `FormatOptions.locale` (ui/src/model/format.ts), `emailLanguages` and `screenLanguages` (spec/src/email-check.ts, IN003).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/cli/src/emails.test.ts`
- Decision: D-405: the words of the platform and the PDF are in English for a language no screen is in.
