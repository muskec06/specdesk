# Faz 0 / 03 — Doğrulayıcı CLI

**Amaç:** Ajanın ve insanın kullanacağı ilk araç: `specdesk check <dizin>`.

**Yapılacaklar**
- `specdesk check`: dizindeki spec'leri yükler, doğrular; hata yoksa tek satır özet.
- Çıktı biçimleri: varsayılan kısa metin, `--json`. Çıkış kodu 0/1.
- Hata kodları kataloğu (SDxxx) + her kod için tek satır "nasıl düzeltilir" önerisi.
- `specdesk explain <kod>` ve `specdesk schema` (spec dilinin kısa özeti; ajan için).
- Token ölçümü: örnek hatalı spec için çıktı uzunluğu testle sınırlandırılır.

**Bitti sayılır:** CLI testleri yeşil; push.

**Kapsam dışı:** Veritabanı, sunucu, scaffold komutu.
