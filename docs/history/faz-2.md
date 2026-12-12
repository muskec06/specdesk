# Phase 2 — handoff notes (archived)

### 01-platform-tables — done (2310c5d)
- Has: packages/core/src/platform — schema.ts (`PLATFORM_DDL`, `ensurePlatformSchema`, run by applyMigration), password.ts (scrypt), service.ts (`createPlatform(db)`: createTenant/createUser/addMember/checkPassword/issueToken/resolveToken/revokeToken)
- Next step uses: `Ctx.roles` (from `resolveToken`); spec permissions map in `ObjectDef.permissions`
- Run: `pnpm test`
- Decision: within D-029 — token prefixes sds_/sdk_, session TTL 14 days, key roles ∩ member roles at use time
- Open: platform errors use PL00x codes (no catalog/explain yet)

### 02-permissions — done (50d4e19)
- Has: packages/core/src/data/permissions.ts (`access`, `can`, `demand` → PE001); records.ts applies them (row scope `created_by = userId` for `own`); spec `Permission = {ops, only?: 'own'}` in model.ts, parsed per role in load.ts (`parsePermissions`)
- Next step uses: write paths in records.ts insert/update/remove (one tx each) for audit rows; `Ctx.userId`
- Run: `pnpm test`
- Decision: D-034 (roles combine; Ctx without roles = trusted code)
- Open: link targets are not permission-checked (only tenant, DV010)
