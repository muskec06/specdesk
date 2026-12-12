

### 03-render-text — done (49b95ef)
- Has: packages/ui/src/text/render.ts (`renderList`, `renderForm`, `renderNav`, `table`); packages/cli/src/render.ts (`renderCommand`); core data/sample.ts (`sampleData`, `creationOrder`, `SAMPLE_NOW`); goldens packages/cli/fixtures/render/*.txt
- Next step uses: `navigation(model, {lang, roles})`, `createHttpSource()`, `/_auth/login|me|logout`; serve built UI from packages/ui/dist-app
- Run: `pnpm specdesk render --text examples/purchasing /purchase_order/@1`
- Decision: D-046
- Open: create form does not show defaults yet (today/now) — handle in 06-form-view
