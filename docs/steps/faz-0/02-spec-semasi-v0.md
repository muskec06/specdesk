# Faz 0 / 02 — Spec şeması v0

**Amaç:** Nesne tanımının dili (docs/PROJECT.md "Spec dili").

**Yapılacaklar**
- packages/spec: Zod şemaları — app, object, field (text, longtext, int, decimal, money, bool,
  date, datetime, select, link, table/child, attachment), naming, basit permissions (rol × işlem).
- YAML yükleyici: satır/sütun bilgisini koruyarak ayrıştırır; kanonik JSON üretir.
- Çapraz doğrulama: link hedefi var mı, alan adı çakışması, ayrılmış adlar.
- Altın testler: geçerli ve hatalı spec örnekleri → beklenen hata listesi.

**Bitti sayılır:** Testler yeşil; her hata `dosya:satır kod mesaj` biçiminde; push.

**Kapsam dışı:** Görünüm (view) ve iş akışı şemaları; CLI; veritabanı.
