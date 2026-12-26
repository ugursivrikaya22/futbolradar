# Dünya Yıldızları / World Stars

Altı ligin (Premier Lig, La Liga, Serie A, Bundesliga, Ligue 1, Süper Lig) en etkili
50 oyuncusu için kalıcı TR + EN analiz sayfaları.

| Ne | Nerede |
| --- | --- |
| Liste (config) | `config/world-stars.json` |
| Aylık seçim | `node scripts/select-world-stars.mjs --apply` |
| Haftalık analiz paragrafı | `node scripts/refresh-world-star-analyses.mjs --apply` → `data/world-stars-analysis.json` |
| Sayfa üretimi | `node scripts/generate-world-stars-pages.mjs` (son işlem zincirinde) |
| Otomatik bağlantı | `node scripts/inject-world-star-links.mjs` (son işlem zincirinde) |
| Ortak model | `services/worldStars.js` |
| Zamanlama | `.github/workflows/world-stars.yml` (ayın 1'i liste, Pazartesi analiz) |
| Test | `node scripts/test-world-stars.mjs` |

## Adresler

- `dunya-yildizlari.html`, `dunya-yildizlari/<id>.html`
- `en/world-stars.html`, `en/world-stars/<id>.html`

Başlık: TR `Oyuncu Adı istatistikleri ve analizi 2026-27`, EN `Player Name stats and analysis 2026-27`.
JSON-LD: `ProfilePage` + `Person` + `BreadcrumbList`. Sitemap: `sitemap.xml`, `sitemaps/sitemap-players.xml`, `sitemaps/sitemap-en.xml`.

## Seçim ölçütü

`gol × 1 + asist × 0,75 + büyük kulüp (+3) + Search Console payı (en fazla +6)`; her ligden en az 6 oyuncu.
Aday havuzu yalnızca lig gol/asist listelerinde satırı olan oyunculardır (sezon istatistiği olmayan
oyuncuya sayfa açılmaz). Search Console bağlı değilse (`data/search-demand/search-console-report.json`
yoksa) bu bileşen 0'dır ve config'te `criteria.searchConsole: "not-connected"` yazar.

Elle düzeltme: `nameOverrides` / `positionOverrides` (sağlayıcı kimliğiyle), oyuncu kaydında
`aliases` (otomatik bağlantı için ad biçimleri) ve `locked: true`. Bunlar aylık koşuda korunur.
Listeden düşen oyuncu `alumni`ye taşınır: sayfası (kalıcı adres) üretilmeye devam eder, merkezde görünmez.

## Kurallar

- Her bölüm yalnız gerçek veriden; veri yoksa bölüm çizilmez. İstatistik ve son maç yoksa sayfa
  `noindex,follow` olur ve site haritasından düşer.
- Veri kaynağının adı sayfada geçmez.
- EN sayfalarda "soccer".
- Otomatik bağlantı yalnızca `<main>` içindeki düz metne dokunur; başlık, H1, meta ve JSON-LD değişmez.
  Tek sözcüklük adlar ancak 8+ harfse bağlanır; kısaltmalı adlar ("H. Kane") bağlanmaz.
