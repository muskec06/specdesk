

### 04-app-shell — done (ddbca91)
- Has: ui/src/app (App, Root sign-in gate, Shell nav/header, LoginPage, CommandPalette, useApp context); main.tsx; createHttpSource is AppSource (login/logout/spec); @specdesk/spec/browser; server `uiDir` (@fastify/static + SPA fallback); serve finds ui dist-app (`--api-only`)
- Next step uses: ObjectPage placeholder in app.tsx → replace with list/form screens; useApp() gives model, source, me, lang; QueryClient 401 → login
- Run: pnpm vitest run --project ui packages/ui/src/app
- Decision: D-047 (SPA served by serve, prefs in localStorage, browser-only spec entry)
- Open: 401-from-query path untested until 05 adds queries; `/_auth/me` now returns tenant {id,name}
