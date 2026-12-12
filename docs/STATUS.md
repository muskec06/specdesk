# Durum

Her oturum aşağıdaki tabloda ilk "bekliyor" veya "yarım" adımı uygular.
Kurallar: CLAUDE.md → "Oturum düzeni".

**Sıradaki adım:** faz-0/01-monorepo-iskelet
**Rapor sayacı:** 0/4 tamamlanan adım (4'te ara rapor; faz sonunda faz raporu)
**Son rapor:** yok
**Tamamlanan fazlar:** yok

## Fazlar

| Faz | Ad | Durum |
| --- | --- | --- |
| 0 | Temel (araç zinciri, spec v0, doğrulayıcı) | aktif |
| 1 | Veri katmanı (spec → şema, CRUD) | bekliyor |
| 2 | API ve yetki | bekliyor |
| 3 | Arayüz çekirdeği (kabuk, liste, form) | bekliyor |
| 4 | Görünüm dili (kanban, ana-detay, pano, özel sayfa) | bekliyor |
| 5 | İş mantığı (hook, iş akışı, hesaplanan alan) | bekliyor |
| 6 | Ajan araçları (MCP, scaffold, eval) | bekliyor |
| 7 | Low-code stüdyo | bekliyor |
| 8 | Rapor, baskı, dosya, i18n | bekliyor |
| 9 | Ürünleşme (Docker, belgeler, demo) | bekliyor |

## Faz 0 — Temel

| Adım | Durum | Commit |
| --- | --- | --- |
| [01-monorepo-iskelet](steps/faz-0/01-monorepo-iskelet.md) | bekliyor | |
| [02-spec-semasi-v0](steps/faz-0/02-spec-semasi-v0.md) | bekliyor | |
| [03-dogrulayici-cli](steps/faz-0/03-dogrulayici-cli.md) | bekliyor | |
| [04-ornek-uygulama-spec](steps/faz-0/04-ornek-uygulama-spec.md) | bekliyor | |
| [05-faz-1-plani](steps/faz-0/05-faz-1-plani.md) | bekliyor | |

## Son devir notları

### planlama — tamam
- Ne var: CLAUDE.md, docs/ (PROJECT, DECISIONS, STATUS, steps/faz-0), LICENSE, NOTICE.md, CI iskeleti
- Sonraki adımın kullanacağı: D-001..D-011
- Açık/sorun: Lisans (D-007) kullanıcı kesinleştirene kadar geçici

## Denenip alınmayanlar
- (boş)
