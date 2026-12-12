# Phase 3 / 01 — UI package, design tokens and base components

**Goal:** packages/ui exists with the toolchain, a token-based theme and the first components (D-005, D-041).

**Tasks**
- packages/ui: React 19 + Vite + Tailwind v4 (CSS variables), Vitest with jsdom and Testing Library; built by `pnpm build`, checked by `pnpm check`.
- Design tokens in one CSS file: color roles (bg, surface, text, muted, accent, danger, border), spacing, radius, font sizes; light and dark; density "comfortable/compact".
- i18n: `t(key, lang)` with TR + EN dictionaries for UI strings; spec labels already carry languages.
- Base components on Radix primitives: Button, IconButton, Input, Textarea, Select, Checkbox, Dialog, DropdownMenu, Tooltip, Badge, Spinner, EmptyState, ErrorState.
- Component tests (render, keyboard focus, aria).

**Done when:** `pnpm check` and `pnpm test` green with the UI package; push.

**Out of scope:** Data fetching, screens.
