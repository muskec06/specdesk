# Kalıcı kararlar

Her oturum okur. Tek satır: `D-NNN | tarih | adım | karar | gerekçe`.
Değişen karar silinmez, sonuna "→ D-MMM ile değişti" eklenir.

| No | Tarih | Adım | Karar | Gerekçe |
| --- | --- | --- | --- | --- |
| D-001 | 2026-12-12 | planlama | Uçtan uca TypeScript: Node 22, pnpm workspace monorepo | Spec tipleri sunucu ve arayüzde ortak; tek araç zinciri; tsc ajan için hızlı geri bildirim |
| D-002 | 2026-12-12 | planlama | Spec = YAML veri dosyaları, Zod ile doğrulanır, kanonik JSON'a derlenir; iş mantığı ayrı TS hook dosyalarında | Stüdyo ve ajan aynı dosyayı yazabilmeli; hata mesajları bizim kontrolümüzde |
| D-003 | 2026-12-12 | planlama | PostgreSQL tek veritabanı; testlerde PGlite (süreç içi) | Servis gerektirmeden konteyner ve Actions'ta aynı test |
| D-004 | 2026-12-12 | planlama | Sunucu Fastify; REST + OpenAPI spec'ten üretilir; MCP sunucusu Faz 6 | Hafif, şema tabanlı |
| D-005 | 2026-12-12 | planlama | Arayüz: React + Vite + Tailwind + Radix tabanlı bileşenler; ekranlar spec'i çalışma anında yorumlar (kod üretimi yok) | Spec değişince derleme gerekmez; tutarlı tasarım |
| D-006 | 2026-12-12 | planlama | Arayüz testi önce metin dökümü (`render --text`) + Vitest/jsdom; Playwright yalnız gecelik CI | Tarayıcısız, az token |
| D-007 | 2026-12-12 | planlama | Lisans AGPL-3.0-or-later; telif Mustafa Keceli; dış katkı CLA ile; ticari lisans hakkı saklı. Kullanıcı kesinleştirene kadar geçici | Hak koruma + çift lisans imkânı |
| D-008 | 2026-12-12 | planlama | Kod/commit/README İngilizce; süreç belgeleri Türkçe; arayüz TR+EN | Açık kaynak görünürlüğü | → D-012 ile değişti
| D-009 | 2026-12-12 | planlama | runbrief kullanılmaz | Kullanıcı tercihi |
| D-010 | 2026-12-12 | planlama | Referans uygulama: examples/purchasing (tedarikçi, talep, sipariş, onay) | Platformu gerçek bir akışla sınamak |
| D-011 | 2026-12-12 | planlama | Tüm testler oturum konteynerinde veya GitHub Actions'ta | Kullanıcı bilgisayarından bağımsız |
| D-012 | 2026-12-12 | faz-0/02 | All repository text in English (incl. STATUS, handoff notes, decisions, step files, reports); chat with the user in Turkish | User request; one language in the repo |
| D-013 | 2026-12-12 | faz-0/02 | Spec diagnostics: codes SDxxx (packages/spec/src/codes.ts), each with a one-line default hint; loader reports all problems in one pass (salvage after schema errors) | Agent fixes everything in one round |
| D-014 | 2026-12-12 | faz-0/02 | Spec layout: <app>/app.yaml + <app>/objects/<object>.yaml; file name must equal object name; field shorthand `name: <type>`; permissions `role: all` | Predictable paths, fewer tokens |
| D-015 | 2026-12-12 | faz-0/03 | CLI contract: results on stdout, usage errors on stderr; exit 0 ok, 1 spec errors, 2 usage; `check` prints at most 20 diagnostics (--all for every one) then one summary line; `--json` = {ok, summary, diagnostics[]} with hint always filled | Stable, short output for agents |
| D-016 | 2026-12-12 | faz-0/04 | Spec additions from the example: object `title_field` (SD041), text `format: email|phone|url`; example spec YAML is not reformatted by Prettier | Needed by real apps; keep compact flow style |
| D-017 | 2026-12-12 | faz-0/05 | Query layer: own thin SQL helpers (quoted identifiers, parameterized values) over a `Db` interface with PGlite and `pg` adapters; no ORM or typed query builder | Tables are defined at runtime from the spec, so compile-time query typing gives little; full control of SQL |
| D-018 | 2026-12-12 | faz-0/05 | Migrations: diff the last applied physical-schema snapshot (stored in `sd_meta`) against the new spec; renames only via explicit `renamed_from`; destructive ops need opt-in. System columns: id (uuid v7), tenant_id, record_name, created_at/by, updated_at/by, version, deleted_at; child rows add parent_id, idx | Predictable, reviewable plans; no guessing of renames |
| D-019 | 2026-12-12 | faz-0/05 | Type mapping: text/longtext→text (+CHECK length), int→bigint, decimal→numeric(p,s) default (18,6), money→numeric(18,4) with one app-level `currency`, bool→boolean, date→date, datetime→timestamptz, select→text+CHECK, link→uuid FK, table→child table `<object>__<field>`, attachment→jsonb (until Phase 8); one PG schema per app `app_<app>` | Simple, exact numerics; per-record currency deferred |
| D-020 | 2026-12-12 | faz-0/05 | Tenancy in Phase 1 is enforced by the data layer (every query filters tenant_id); PostgreSQL row-level security considered in Phase 2 | One code path, testable on PGlite |
| D-021 | 2026-12-12 | faz-0/05 | Platform user object comes in Phase 2; `to: user` is reserved until then | Auth decides the user model |
| D-022 | 2026-12-12 | faz-1/01 | Db value types are the same in every adapter: int8→number (error beyond 2^53), numeric→string, date→'YYYY-MM-DD', timestamptz→ISO UTC string, jsonb→JSON; session time zone UTC; nested transactions use savepoints | Exact money, JSON-ready values, no time zone surprises |
| D-023 | 2026-12-12 | faz-1/02 | Physical schema details: spec defaults are applied by the data layer, not as DB defaults; required → NOT NULL (except computed); CHECKs for length/range/options; links get FK ON DELETE RESTRICT + index; unique = partial unique index on (tenant_id, field) for live rows; constraint names <table>_<col>_<chk|fk|uq|idx>, hashed past 63 bytes; app `currency` required when money fields exist (SD043) | Simple diffs, DB enforces what it can |
| D-024 | 2026-12-12 | faz-1/03 | Migration rules: whole plan applies in one transaction or not at all; any refused destructive change (MG001 drop table, MG002 drop column, MG003 narrowing type) blocks apply unless --allow-destructive; a new NOT NULL column is filled from the spec default; snapshot in sd_meta.schema_snapshot keyed by schema name; app rename unsupported (MG004) | Safe by default, reviewable plan text |
| D-025 | 2026-12-12 | faz-1/04 | Data layer contract: createRecordService(db, model) with ctx {tenantId, userId}; errors DataError `object.field DAxxx message` (PG constraint errors mapped to fields); ids UUIDv7 made in the app; update/remove use version for optimistic locking; child rows are replaced as a whole (given row ids kept); list returns parent rows only, default 50, max 500, newest first; soft delete | One predictable API for server and agents |
