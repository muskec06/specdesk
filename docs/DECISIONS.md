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
