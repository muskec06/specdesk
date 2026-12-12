# Faz 0 / 01 — Monorepo iskeleti

**Amaç:** Çalışan, boş ama yeşil bir araç zinciri.

**Yapılacaklar**
- pnpm workspace: packages/spec, packages/core, packages/cli (şimdilik boş birer paket + birer örnek test).
- TypeScript strict (project references), Vitest, ESLint + Prettier; kök betikler: `pnpm check`, `pnpm test`.
- `specdesk` CLI girişi (yalnız `--version`).
- CI (.github/workflows/ci.yml) gerçek komutlara bağlanır; push sonrası yeşil olduğu doğrulanır.
- scripts/progress.py: STATUS.md'den tamamlanan adım sayısı + test sayısı özeti.
- README'ye "Development" bölümü.

**Bitti sayılır:** `pnpm check && pnpm test` yeşil; Actions yeşil; push.

**Kapsam dışı:** Spec şeması, sunucu, arayüz paketleri.
