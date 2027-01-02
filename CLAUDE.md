# specdesk — Claude Code kuralları

specdesk, iş uygulamaları için spec-öncelikli bir platform: nesne, alan, izin, görünüm
ve iş akışı veri dosyalarında (spec) tanımlanır; platform bunlardan veritabanı, API ve
güçlü bir web arayüzü üretir. Hedef: Frappe düzeyinde işlev, çok daha iyi GUI ve yapay
zekâ ajanlarının az token ile hatasız uygulama kurabilmesi. Ayrıntı: docs/PROJECT.md
(baştan sona okunmaz, bkz. aşağı).

## Temel kurallar
- Spec tek doğruluk kaynağıdır. Veritabanı şeması, API ve arayüz spec'ten türetilir;
  elle ayrı tanım yazılmaz.
- Spec veridir (YAML), kod değildir: stüdyo ve ajan aynı dosyayı okuyup yazabilmeli (D-002).
  İş mantığı (hook) TypeScript dosyasındadır ve spec'ten adla çağrılır.
- Her hata mesajı kısa ve konumludur: `dosya:satır kod mesaj` + mümkünse tek satır öneri.
  Ajanın okuyacağı her çıktı (check, test, render) varsayılan olarak özet verir.
- Her ekran tarayıcısız metne dökülebilir (`specdesk render --text`); arayüz testleri
  önce bu dökümle yapılır, tarayıcı testi yalnız gecelik CI'da.
- Çekirdek alana özgü kavram içermez (satınalma, CRM yok); bunlar examples/ altındadır.
- Her kayıtta tenant_id (çok kiracılı). Zaman damgaları UTC.
- Testler yalnızca bu oturumun konteynerinde veya GitHub Actions'ta koşar; kullanıcının
  bilgisayarına bağımlı adım tasarlanmaz (D-011).
- Gizli bilgiler (.env) repoya girmez.

## Araçlar (D-001, D-003..D-006)
- Node 22, pnpm workspace, TypeScript strict, Vitest, ESLint + Prettier
- Spec doğrulama: Zod. Sunucu: Fastify. Veritabanı: PostgreSQL; testlerde PGlite (süreç içi)
- Web: React + Vite + Tailwind + Radix tabanlı bileşenler, TanStack Query
- Paketler: packages/spec, core, server, ui, cli; örnek uygulama: examples/purchasing

## Komutlar (Faz 0'da kurulur)
- pnpm install                      (konteyner geçici: HER oturumun başında)
- pnpm check                        (tsc + eslint, sessiz)
- pnpm test                         (vitest, hızlı testler: push'tan önce hepsi)
- pnpm test:changed                 (adım içinde: origin/main'den beri değişenin dokunduğu testler; --since HEAD yalnız
                                     commit'lenmemişler, --list yalnız liste)
- pnpm specdesk check examples/purchasing   (spec doğrulama)
- python3 scripts/progress.py       (ilerleme özeti; rapor için ham veri)

## Oturum düzeni

### Okuma sırası (yalnızca bunlar)
1. docs/STATUS.md — sıradaki adım ve son devir notları
2. docs/DECISIONS.md — kalıcı kararlar
3. docs/steps/<faz>/<NN>-*.md — adımın tanımı
4. Devir notunda adı geçen kod dosyaları ve dokunacağın dosyalar
docs/PROJECT.md'yi baştan sona okuma; gerekirse grep ile ilgili bölümü oku. Tüm repoyu tarama.

### Tek adım
- Her oturum TEK adım yapar. Adım dosyasındaki "Kapsam dışı"na dokunma.
- Adım bir oturuma sığmayacak kadar büyükse adım dosyasını NNa/NNb diye böl,
  STATUS'a ekle, yalnızca NNa'yı yap.
- Belirsizlikte en makul seçimi yap, devir notuna yaz, devam et. Kalıcı
  etkisi olan seçimi DECISIONS.md'ye ekle.
- Ürün, maliyet, lisans veya dış hizmet (hesap, ücretli API) kararı gereken yerde dur ve sor.

### Token disiplini
- Dosyaları hedefli oku (grep, satır aralığı); aynı dosyayı tekrar okuma.
- Komutları sessiz çalıştır; uzun çıktıyı dosyaya yaz, yalnızca son satırlarına veya
  hatalara bak. runbrief kullanılmaz (D-009).
- Büyük dosyaları (lock dosyaları, build çıktısı, LICENSE) okuma.
- Kullanıcıya son mesaj en fazla 10 satır: ne yapıldı, test durumu, commit
  hash'i, sıradaki adım. Kod veya dosya içeriği tekrar etme.

### main her zaman yeşil
- main'e yalnızca `pnpm check` ve `pnpm test` temizken push edilir. PR açılmaz.
- Adım bitince: test + lint → commit → `git push origin main`; ardından CI sonucuna bak.

### Yarım kalan adım
Bağlam dolmak üzereyse veya çözülemeyen bir sorun varsa durmadan önce:
- Testler yeşilse: commit + push main; adımı STATUS'ta "yarım" yap.
- Testler kırmızıysa: `wip/<adım-adı>` branch'ine commit + push; main'de
  yalnızca STATUS'u güncelle ("yarım, kod wip/<adım-adı>'nda").
- Her iki durumda devir notuna "Kalan" listesini yaz.

### Devir notu (her adım sonunda, STATUS.md'ye, en fazla 8 satır)
```
### <adım-adı> — tamam|yarım (<commit-hash>)
- Ne var: <dosya/modül> (<önemli fonksiyon/sınıf>), ...
- Sonraki adımın kullanacağı: <arayüz/imza>
- Çalıştır: <tek komut>
- Karar: <varsa; kalıcıysa DECISIONS.md'ye de>
- Açık/sorun: <varsa>
- Kalan: <yalnızca yarım adımda>
```

### STATUS.md bakımı (büyümeyi sınırla)
- STATUS.md'de yalnızca mevcut fazın tablosu, SON 3 devir notu ve "Denenip alınmayanlar"
  (en fazla 5 satır: işe yaramayan yaklaşım + neden) durur.
- Eski devir notları docs/history/<faz>.md'ye taşınır; faz bitince tablosu da.
- Her fazın son adımı "sonraki faz planı"dır: PROJECT.md'deki faz tanımından
  docs/steps/<sonraki-faz>/ adım dosyalarını yazar ve STATUS tablosunu kurar.

### DECISIONS.md
- Bugün geçerli olanın konuya göre özetidir; kararların tam metni ve gerekçesi docs/history/decisions-archive.md'dedir.
  Bir kararın kapsadığı şeyi değiştirmeden önce tam metnini oku (grep "D-NNN ").
- Yeni karar dosyanın sonundaki tabloya tek satır: `D-NNN | tarih | adım | karar | gerekçe (kısa)`.
- Karar değişirse arşivdeki satır silinmez; "→ changed by D-MMM" eklenir, özet düzeltilir.
- Fazın son adımı yeni satırları arşive taşır ve özete işler; dosya 20 KB'ı geçmez.

### Raporlama
- Her faz sonunda (zorunlu), her 4 tamamlanan adımda bir veya kullanıcı "rapor" isterse.
- docs/reports/YYYY-MM-DD-<faz>-<ara|faz-sonu>.md, en fazla 40 satır, Türkçe,
  docs/reports/TEMPLATE.md formatında.
- Rapor ayrı oturum değildir; tetiklendiği adımın sonunda aynı push'a girer.

### Dil
- Repodaki her şey İngilizce: kod, yorumlar, commit, README, hata mesajları, STATUS,
  devir notları, kararlar, adım dosyaları ve raporlar (D-012). Eski Türkçe belgeler
  dokunuldukça çevrilir.
- Kullanıcıyla sohbet Türkçe.
- Arayüz metinleri i18n ile TR + EN.

### Lisans başlığı
- Her kaynak dosyanın ilk satırı: `// SPDX-License-Identifier: AGPL-3.0-or-later`
  (telif: Mustafa Keceli; bkz. NOTICE.md). Lisansı uyumsuz bağımlılık ekleme (D-007).

## Mevcut faz
Faz 47 — Pilot (kullanıcının gerçek bir işi yayımlanmış sürümde bir ay çalışır; işin kendisi bu repoya girmez); 03a'dan itibaren kullanıcının bilgisini bekler.
Faz 48 — Kodla genişletme (özel ekran, özel uç, bağlayıcı, ölçüm geçmişi; D-416): pilot beklerken yürür.
