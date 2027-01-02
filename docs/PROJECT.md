# specdesk — proje tanımı

Oturumlar bu dosyayı baştan sona okumaz; ilgili bölüm grep ile okunur.

## 1. Amaç
İş uygulamaları (ERP benzeri: satınalma, stok, sözleşme, saha takibi...) için
spec-öncelikli, low-code bir platform. Üç hedef birlikte:
1. **İşlev:** Frappe düzeyi — nesne modeli, izin, iş akışı, rapor, baskı, eklenti.
2. **GUI:** Otomatik formdan fazlası — iş akışına göre birleştirilebilen, cilalı ekranlar.
3. **Ajan dostu:** Yapay zekâ ajanı az token ile, hatasız, tarayıcı görmeden uygulama kurabilir.

## 2. Konumlandırma (2026-12 araştırması)
- Frappe/ERPNext: güçlü çekirdek; Desk arayüzü otomatik üretim sınırlarında, modern ürünleri
  ayrı Vue uygulamaları. Ajan desteği genel veri erişimi (MCP) düzeyinde.
- Odoo: en cilalı arayüz; görsel özelleştirme ücretli sürümde.
- NocoBase, ToolJet, Budibase, Appsmith: iyi arayüz/editör; tanımlar veritabanında, editör odaklı.
- Twenty: metadata tabanlı, çok iyi arayüz; CRM odaklı.
- Steedos/ObjectStack, Zenku: "AI-native metadata" yaklaşımı; en yakın rakipler.
- Fark: (a) spec dosyada/git'te, (b) derleyici gibi kısa hata veren doğrulayıcı,
  (c) birleştirilebilir görünüm dili, (d) tarayıcısız ekran dökümü ve ajan evali.

## 3. Mimari
```
spec (YAML) ──► packages/spec  (yükle, doğrula, kanonik JSON)
                    │
        ┌───────────┼───────────────┐
        ▼           ▼               ▼
   packages/core  packages/server  packages/ui
   şema farkı,    REST/OpenAPI,    kabuk + görünüm
   göç, CRUD,     kimlik, yetki,   yorumlayıcısı
   doğrulama,     denetim kaydı    (liste, form, kanban,
   hook, iş akışı                  ana-detay, pano, sayfa)
        ▲                               ▲
        └──────── packages/cli ─────────┘
          check, explain, schema, render --text, scaffold, dev
```
- Çalışma anı yorumlama: arayüz spec'i okur ve çizer; kod üretilmez (D-005).
- Kaçış kapısı: özel alan bileşeni, özel sayfa ve hook'lar TypeScript ile yazılır,
  spec'ten adla bağlanır.
- Çok kiracılı: her kayıtta tenant_id; izinler rol × nesne × işlem + satır koşulu.

## 4. Spec dili (taslak; Faz 0/02'de kesinleşir)
```yaml
# objects/purchase_order.yaml
object: purchase_order
label: { tr: Satınalma Siparişi, en: Purchase Order }
naming: "PO-{YYYY}-{####}"
fields:
  supplier: { type: link, to: supplier, required: true }
  date:     { type: date, default: today }
  status:   { type: select, options: [draft, approved, received], default: draft }
  lines:
    type: table
    fields:
      item:  { type: link, to: item, required: true }
      qty:   { type: decimal, min: 0 }
      price: { type: money }
  total:    { type: money, computed: "sum(lines.qty * lines.price)" }
permissions:
  buyer:    [read, create, update]
  approver: [read, update]
```
Görünümler ayrı dosyada (views/*.yaml): list, form, kanban, master_detail, dashboard, page.
Tanımlanmamış görünüm için makul varsayılan üretilir.

## 5. Fazlar
- **Faz 0 — Temel:** monorepo, spec şeması v0, `specdesk check`, örnek uygulama spec'i.
- **Faz 1 — Veri katmanı:** spec → PostgreSQL şeması, şema farkı ve göç, CRUD servisi,
  alan doğrulama, adlandırma serileri, alt tablolar; PGlite ile test.
- **Faz 2 — API ve yetki:** REST + OpenAPI, oturum/kimlik, rol ve satır düzeyi izin,
  denetim kaydı, filtre/sıralama/sayfalama dili.
- **Faz 3 — Arayüz çekirdeği:** tasarım token'ları, uygulama kabuğu, gezinme, liste ve form
  görünümü, link/alt tablo editörleri, `render --text`.
- **Faz 4 — Görünüm dili:** kanban, ana-detay, pano (KPI + grafik), takvim, özel sayfa,
  kayıtlı filtreler, toplu işlemler.
- **Faz 5 — İş mantığı:** hook'lar, hesaplanan alanlar, durum makinesi/onay akışı,
  bildirim, zamanlanmış iş.
- **Faz 6 — Ajan araçları:** MCP sunucusu, `scaffold`, ajan kılavuzu (llms.txt), eval takımı:
  ajan görevlerinde token ve başarı oranı ölçümü (hedef metrik).
- **Faz 7 — Low-code stüdyo:** tarayıcıda nesne/görünüm editörü; aynı YAML'ı yazar.
- **Faz 8 — Rapor ve çevresi:** rapor oluşturucu, baskı/PDF, dosya ekleri, i18n, içe/dışa aktarım.
- **Faz 9 — Ürünleşme:** Docker, belgeler sitesi, canlı demo, eklenti paketleme.

### Roadmap after 0.1.0 (faz-9/09; Phases 10–45 done, Phase 46 in docs/steps/faz-46)
- **Phase 10 — Spec language v2:** the gaps the second reference app and the eval rerun
  found: reports over child-table rows with conditional (signed) measures, links by title or
  unique key in data tools and imports, transitions without a version, report views in the
  menu, exclusive bounds, studio editing of `extend:` files, package assets. Proof: a true
  stock balance in examples/inventory.
- **Phase 11 — Integrations:** an email sender for the outbox (SMTP), outgoing webhooks,
  incoming API keys per integration, the OpenRouter eval baseline across model families.
  Needs user decisions on outside services.
- **Phase 12 — UI flexibility:** app theme in the spec (colors, shape, type, logo; checked
  contrast), page grid with sections, tabs and headers, more blocks (timeline, progress,
  image, embedded record, period compare), custom React components by name (like hooks, with
  a text form), a visual quality pass with nightly screenshots and accessibility checks.
- **Phase 13 — Production hardening:** sign-in with OIDC/SSO, scheduled backups, metrics and
  tracing, running more than one server process, upgrade path between releases.
- **Phase 14 — Release 0.2:** release notes and version, product acceptance re-check
  (speed, eval), a security pass, OIDC/metrics/tracing against real open-source servers in
  the nightly e2e, a release candidate build. Publishing waits for the user's decisions.
- **Phase 15 — Collaboration (D-175):** comments with mentions, assignments with due dates,
  one activity timeline per record, live updates across server processes; agents only read real data
  and propose changes that people approve (D-176). Other candidates, for later or instead: search and saved views (full-text
  search, per-user views, bulk edit, import UI), mobile/offline (installable PWA), a third
  reference app (helpdesk or CRM) with a weaker-model eval.
- **Phase 16 — Search and views (D-185):** search within an object and across the app,
  personal list views, the Phase 15 follow-ups (approver notices, token live updates, bulk
  decide), a search eval.
- **Phase 17 — Third reference app (D-192):** an agent builds a helpdesk from a brief; the gaps
  it finds are fixed in the platform; a "my work" page; fewer calls for smaller models. Result: 14
  gaps found, 12 closed; the rebuild took 59 calls instead of 109.
- **Phase 18 — Mobile (D-199):** shares and durations in reports, the leftovers of Phase 17, phone
  layout, an installable app, reading offline (opt-in per app). Result: 86 phone screens without
  a small or covered control (before, all 82 failed), and the app opens and reads without a network.
- **Phase 19 — Studio (D-207):** the studio catches up with the spec language: a test that lists
  keys without a field, the missing editors, an app built only in the studio, and the agent
  evals again after the language grew. Result: every spec key has a field or a reason to stay in
  YAML; a loan app takes 118 actions and no file; evals pass as before.
- **Phase 20 — People and daily use (D-213):** an admin adds colleagues in the app, builders see an
  app as each role, selects sort by their options, a field for several choices, fewer steps in the
  studio. Result: people are added and tried out as a role in the app; the loan app takes 82 actions
  with its people instead of 128; the helpdesk build passes with 62 calls.
- **Phase 21 — Everyday records (D-221):** copy a record, bring back a deleted one, reports by
  email, forms for people without an account, the last typed settings of the studio. Result: all of
  it built, with a quieter look, a security review and a load test of 200 people at once.
- **Phase 22 — Time and structure (D-239):** an app has its own time zone, the studio looks like the
  app and previews the real screen, records shown as a tree and on a time line (Gantt). Result:
  all of it built; dates are right in the app's zone, and 500 bars scroll at 60 frames a second.
- **Phase 23 — Money and routine (D-245):** amounts in more than one currency, records that come
  back by themselves, correcting a closed record. Result: all three built, on every screen and in
  the studio; the Excel files moved to Phase 24.
- **Phase 24 — Deadlines and approvals (D-251):** reminders from dates, approval by more than one person
  with stand-ins, drafts without a network, a calendar feed. Result: all four built, and locked
  states; a small model builds an app with them at the first try. The Excel files moved to Phase 25.
- **Phase 25 — Moving in (D-258):** what an organisation needs to start with its own data and paper: Excel
  files, imports from other programs that can be taken back, an app from a sheet, its own letterhead,
  sending an order to a supplier. Result: all of it built, without a new library in what ships.
- **Phase 26 — Safe and private (D-265):** a second step at sign-in, own sessions, finding and erasing
  what an app keeps about somebody, keeping times, taking everything out. Result: all of it built; its
  security review found that an admin's open screen was enough to take an account over, now closed.
- **Phase 27 — Ready for 0.3 (D-274):** no new features: upgrades with data, speed at size, docs and API
  description, security and access for everybody, acceptance runs. Result: 0.3.0 is a
  release candidate; the tag waits for the decisions in docs/RELEASE.md.
- **Phase 28 — Fewer hooks (D-276):** what both models of the acceptance run had to write around: emails to
  people outside, counts and row rules over links, choices on public forms; plain words on every screen.
  Result: all of it built. The same two models needed 4 hook functions instead of 7, and 1 instead of 5.
- **Phase 29 — Values that stay right (D-282):** what is left to write around: rules between fields, copies
  that follow their source, names over links in lists, reports, prints and public choices.
- **Phase 30 — Living dashboards (D-290):** a page answers questions: filters for all its blocks, a click that
  narrows the others, cross tables, running totals and the year before, colours by rule. Result: all of it built, in
  the studio, in Excel and in emails too; the small model builds such a page after its error texts were mended.
- **Phase 31 — From what is there (D-301):** a first app and its rows from an existing PostgreSQL database; editing and
  totals in the list, patterns and fields unique together, stacked charts down to months, a notice at a limit, codes. Result: all of it built.
  Two models moved an old shop with all its rows in and built its daily views, with sums equal to the old ones.
- **Phase 32 — At a glance (D-314):** what matters shows without looking for it: how many records are where, cards, what
  needs attention, heat maps, funnels; two pairs of eyes, labels on paper, components that edit, a history that shows
  tampering, tests of what breaks. Result: all of it built; a model built a repair shop with it from a customer's words. A
  lost database connection used to end the server: found by breaking it on purpose.
- **Phase 33 — Live values (D-322):** values that change often and are not kept, from machines or other programs: named
  signals in the spec, one call that sends many, the open stream carries those a screen shows, tiles and charts that say when
  a value is old, a hook for own components. Result: all of it built and measured; 1,000 values a second reach 20 clients
  within a quarter of a second for an eighth of a processor core.
- **Phase 34 — Rounded off:** what acceptance runs, reviews and evals left open: drafts by a condition, pictures of
  linked records, marks against peers, links in components, a live value that tells somebody, labels for label printers, and a
  server that unread answers cannot fill. Result: all of it built; labels were never tried on a printer. The acceptance run
  found that two programs could break a local database; that is refused now.
- **Phase 35 — In real hands:** what those who tried it missed: limits of live values that belong to the record,
  small pictures, funnels and heat maps that lead to their records, what stands out on pages too, views for some roles, more
  from the command line, a history that tells of changes made beside it. Result: all of it built; a customer's app came from the docs without curl.
- **Phase 36 — The first hour:** where the acceptance run of phase 35 stumbled: a workflow from the words one draws it
  with, records with a name instead of a UUID, the command line beside a running server, filters over a link, reports as PDF, one
  voice of many servers. Result: all of it built; the acceptance run needed curl in two places and found that notices about live
  values without a record came without a word.
- **Phase 37 — To the last mile:** where the acceptance run of phase 36 stumbled: every word of an app in every
  language, a report that can be signed, records written at a running server from the command line, pages filtered by any
  field, a workflow drawn again, silence for one key. Result: all of it built; the acceptance run got every wish but one: titles
  of notices and names of removed steps are still in one language.
- **Phase 38 — Sure by itself:** four ideas taken from the language Blood: only the tests a change touches, hooks that ask
  the platform and not the machine, hooks that know the fields of the spec, migrations tried on specs nobody wrote; and two from the acceptance run
  of phase 37: notices and history in the reader's language, records that follow a changed workflow. Result: all of it built; the acceptance run found that refusals still speak English and
  that nobody is made to use the types of hooks.
- **Phase 39 — Told in time:** where the acceptance run of phase 38 stumbled: hooks checked where they are written, refusals in
  the reader's language, a change of an app in use in one go, emails and reminders seen before they are sent, days in rules. Result: all of it
  built; the acceptance run got every wish, two of them with a hook for want of a weekday and of `$today` in counts.
- **Phase 40 — Less code for the usual:** rules that know the week, a value worked out unless typed, commands for what only a
  screen does, the last words of programs on the screens. Result: all of it built;
  the acceptance run took one hook, and found that a new name of an object loses the history of its records.
- **Phase 41 — To be relied on:** a new name keeps everything, a change says all it will do, lines that know their record,
  smaller source files. Result: built but for the release, which waits for the user; the acceptance run took two hooks and
  changed names, options and fields of an app in use with one command.
- **Phase 42 — What the clinic missed:** times and days in rules, saved lists that fit after a change, `data` by hand, a week with
  hours and a day by person. Result: built but for the release, which waits for the user; the acceptance run needed code where a day
  moves a workflow, and found that a job cannot do it.
- **Phase 43 — Moving in and moving on:** code that moves a workflow, words where people stumbled, reminders for data
  that came late, saved lists by command. Result: built but for the release, which waits for the user; a contractor with four months of
  open work moved in, and found that a table has no columns for some roles only and that records come in as new.
- **Phase 44 — Work taken over halfway:** words for who types, records that come in the state they are in, columns of a table for some
  roles, reports seen before they go. Result: built but for the release, which waits for the user; a translation bureau moved in with its jobs
  under way, needed one hook, and found that records which belong together are not closed or removed together.
- **Phase 45 — What belongs together:** records that are closed and removed as one, copies that know their link, rows that say who
  sees a record, emails in the customer's language, imports put right by command. Result: built but for the release, which waits for the user; a
  tour operator moved in, needed one hook, and found that corrected records look live in lists and exports.
- **Phase 46 — Nothing taken for what it is not:** replaced records that are seen as such, row rules over a linked record's rows, imports that
  say what they left out, limits told in words. Result: 0.3.0 is out since 2027-01-01 with image, tarball and docs; the review after it found
  that an export with closed links could not be read in again.
- **Phase 47 — A pilot (D-407):** a real piece of work of the user runs on the released version for a month; what is missing there is the
  plan, no feature besides. Before that an app that exists elsewhere is built once more on specdesk and both are held against each other.
  Steps in docs/steps/faz-47; the work itself stays out of this repository.
- **Phase 48 — Room for code (D-416):** the spec carries records, rights, workflow and reports; what is special is code that goes through the
  same rights: screens of an app's own, routes, connectors to devices beside the server, and a past for signals. No new word in the
  spec for each wish, no protocol in the core. Steps in docs/steps/faz-48; runs while the pilot waits for its answers.

## 6. Kabul ölçütleri (ürün düzeyi)
- Bir ajan, examples/purchasing benzeri 5 nesneli bir uygulamayı tek oturumda,
  elle düzeltme olmadan kurabilir (Faz 6 evali).
- Varsayılan liste/form ekranı ek ayar olmadan "kullanılabilir" düzeydedir
  (klavye ile gezinme, mobil uyum, boş/hata/yükleniyor durumları).
- 100 bin kayıtlı listede sayfa yanıtı < 200 ms (sunucu), ilk boyama < 1,5 sn.

## 7. Open questions
- Query layer and migration approach (decided in Phase 0/05).
- Computed field expression language: decided — own mini language (D-063), built in Phase 5/01.
- License confirmation (D-007).

Gaps found while writing examples/purchasing (Phase 0/04):
- User reference: fields like `approved_by` need a link to a platform user object
  (`to: user` with a built-in, reserved object). Phase 1/2.
- Currency: `money` has no currency; decide per-field, per-record currency field, or app default. Phase 1.
- Link filters (only active suppliers/items) and fetch-from (copy `item.unit` or
  `item.last_price` into a line). Phase 4/5.
- Row-level permissions (requester sees own requests only): role × operation is not enough. Phase 2.
- Status transitions and who may change `status` (workflow). Phase 5; status fields are `readonly` for now.
- `required: true` on a table field should mean "at least one row"; not enforced yet. Phase 1.
- Conditional visibility/requiredness (`depends_on`). Phase 4.
