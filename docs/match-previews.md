# Maç Önü Analizi (zorunlu, her maç için)

## Kural

Kapsamdaki **her** maçın maç önü analizi sitede yayında olur; istisna yok.
Kapsam: Süper Lig, Premier Lig, La Liga, Serie A, Bundesliga, Ligue 1,
Şampiyonlar Ligi, Avrupa Ligi, Konferans Ligi
(`scripts/lib/matchPreviewPage.mjs#PREVIEW_COMPETITIONS`).

| Yüzey | Adres | Dosya |
|---|---|---|
| TR | `/mac-onu-analiz/<slug>` | `mac-onu-analiz/<slug>.html` |
| EN | `/en/match-preview/<enSlug>` | `en/match-preview/<enSlug>.html` |

Slug, kalıcı maç sicilindeki (`data/match-seo-pages.json`) maç sayfası
slug'ıyla aynıdır. Uzantısız adresler `vercel.json` rewrite'larıyla dosyaya
çözülür.

## Başlıklar

- TR: `Takım A – Takım B maç önü analizi: saat kaçta, hangi kanalda?`
- EN: `Team A vs Team B preview: kick-off time, where to watch`

Aynı eşleşme sezonda aynı sırayla iki kez varsa (lig + Avrupa) başlığa tarih
eki girer: `… (6 Aralık 2026)`. Sayfalar sitemap'e ve TR↔EN hreflang
eşlemesine (`data/en-route-map.json`, `kind: match-preview`) eklenir.

## İçerik ve veri eksikliği

Bölümler yalnızca verisi varsa basılır; olmayan bölüm **gizlenir** ("açıklanmadı"
yazısı yok, uydurma yok):

1. Maç bilgileri: tarih, maç saati (TSİ), organizasyon/hafta, stadyum.
   Yayın kanalı ayrı kutudadır; kanal bilgisi yoksa kutu basılmaz.
2. Maçın hikâyesi: kısa yorum paragrafı, yalnızca sayfadaki doğrulanmış
   sayılardan (sıra, puan, form serisi, ikili rekabet, eksik sayısı) kurulur.
3. Puan durumundaki yerler ve maçın sıralamaya etkisi ("kazanırsa N puana
   yükselir, en iyi ihtimalle X. sıraya çıkabilir"; UEFA lig aşamasında
   ilk 8 / 9-24 kuralı).
4. Son 5 maç formu, attığı ve yediği goller.
5. Aralarındaki son maçlar (maç gününden önceki).
6. Sakat ve cezalı oyuncular, muhtemel / resmî 11'ler — yalnızca maça 3 saat
   kala başlayan "final" aşamasında.

Veri kaynağının adı sayfada hiçbir yerde görünmez.

## Zamanlama

Analiz, maç sicile girdiği anda üretilir (takvim penceresi ~35 gün), yani maçtan
en geç 24 saat önce yayında olur. Aşamalar (`previewPhase`):

| Aşama | Ne zaman | İçerik |
|---|---|---|
| `early` | maça >3 saat | saat, kanal, puan durumu, form, ikili rekabet |
| `final` | maça ≤3 saat | + sakat-cezalı, muhtemel 11 |
| `frozen` | maç başladı | son maç öncesi hâli korunur, yeniden yazılmaz |

Hiç üretilmemiş geçmiş bir maçın analizi istendiğinde yalnızca maç öncesine ait
güvenli veri basılır (bugünkü puan durumu geçmiş maça uydurulmaz).

## Üretim

`scripts/generate-match-seo-pages.mjs` maç sayfalarıyla aynı koşuda, aynı veri
yardımcılarıyla (form, ikili rekabet, puan durumu, sakat-cezalı, muhtemel 11,
kanal) analizleri de üretir. Her maç sayfasına analiz kartı
(`matchPagePreviewLinkHtml`) eklenir; analiz de maç sayfasına bağlanır. Maç
sayfasının adresi, başlığı, H1'i ve JSON-LD'si değişmez; yalnızca gövdeye kart
eklenir.

`data/match-preview-index.json` istemci dizinidir: `mac-detay.html?id=…`
bağlantısı analiz kaydı bulamadığında artık "Maç öncesi analiz bulunamadı"
demez, bu dizinden kalıcı analize (ya da kapsam dışıysa maç sayfasına)
bağlanır; hiç kayıt yoksa bölüm gizlenir (`app.js#renderMatchPreviewFallback`).

## Saatlik denetim

`scripts/audit-match-previews.mjs` önümüzdeki 48 saatteki kapsam maçlarını tarar.
Beklenen maç listesi sicildeki kapsam maçları **ve** kaynakta (TFF fikstürü,
takvim, editoryal kayıt) olup sicile henüz girmemiş maçlardır; slug, derlemenin
vereceğiyle aynı kuraldan (`trSlugFor`/`enSlugFor`) hesaplanır.

### Canlı denetim — `.github/workflows/match-preview-audit.yml` (her saat :37, gece dahil)

Site her `main` commit'inde Vercel derlemesiyle (`npm run build`) yeniden
üretilir; esas olan depodaki HTML değil YAYINDAKİ sayfadır. İş her maç için TR ve
EN analiz adresini okur (`--live`):

| Bulgu | Sınıf | Ne olur |
|---|---|---|
| 404 / analiz işareti yok | `missing` | `pending` (saat damgalı) yazılır |
| `data-preview-phase` beklenenden farklı | `stale-phase` | `pending` yazılır |
| ağ hatası / 5xx | `unreachable` | yalnızca uyarı |

`pending` değiştiyse `data/match-preview-audit.json` commit'lenir; commit Vercel
derlemesini tetikler ve analiz üretilip yayınlanır. Bir saat sonra (ve arada
dağıtım tamamlanmışken) hâlâ sorunlu maç **üretilemedi** sayılır: `failures`,
`log` ve Actions özetine `::error` olarak yazılır. Son commit'in dağıtımı
sürüyorsa (`--check-deployment`) yeniden tetikleme yapılmaz. Üretilemeyen maç
için en fazla `MAX_RETRIES` (3) saatlik yeniden deneme yapılır, sonra kayıt
donar (sonsuz derleme yok) ve raporda kalır. Pencereye giren/çıkan maç listesi
tek başına commit sebebi değildir.

### Kapsam boşluğu

Denetim kaynağında hiç olmayan maçı göremez. Kapsamdaki bir yarışmanın önümüzdeki
7 gününde hiçbir kaynakta maç yoksa `coverage` listesine girer ve uyarı basılır
(ara dönem de olabilir).

## Avrupa fikstürü (Premier Lig, La Liga, Bundesliga, Serie A, Ligue 1, UEFA kupaları)

Kendi iş akışı: `.github/workflows/european-fixtures.yml` (iki saatte bir).
Anahtar kullanan adımlar TFF iş akışında **durmaz**: o iş sözleşme gereği
anahtarsızdır (`scripts/test-superlig-standings-guard.mjs`).

`scripts/sync-european-fixtures.mjs` beş ligin maçlarını
`data/fixture-calendar.json` takvimine yazar; sicil ve analizler oradan beslenir.
Kurallar `scripts/lib/europeanFixtures.mjs` içinde:

| Kaynak | Rol | Saat |
|---|---|---|
| football-data.org ücretsiz plan (`FOOTBALL_DATA_API_KEY`) | birincil; yarışma başına tek sezon isteği | kesin (`TIMED`); `SCHEDULED` → saat kesinleşmedi |
| openfootball/football.json (CC0) | yedek; yalnızca birincilin vermediği gelecek maçlar | her zaman kesinleşmedi |

- Saati kesinleşmemiş maç (`providerStatus: "TBD"`) sicile girer, analizi yayımlanır;
  sayfada **saat basılmaz**, yalnızca tarih; site haritasına alınmaz. Saat
  kesinleşince aynı adreste güncellenir.
- Lig maçı `providerIds.leaguePair` (`lig:sezon:ev|deplasman`) taşır: sezonda tek
  maç olduğu için tarih değişse de sicil kaydı yeni adres açmaz.
- Kulüp adları `data/european-team-names.json` ile sitenin kanonik adına çevrilir;
  eşlenemeyen lig kulübü yazılmaz ve iş akışı uyarısı basılır.
- Kaynak anahtarları `data/operations-policy.json#externalSources`:
  `footballDataFixtures`, `openfootballFixtures`. Ziyaretçi isteğiyle çalışan
  uçlar `footballData` anahtarına bağlıdır ve kapalıdır.
- **Şampiyonlar Ligi, Avrupa Ligi ve Konferans Ligi** depoda bağlı olan ücretli
  sağlayıcıdan (API-Football) gelir (site sahibinin onayı):
  `scripts/sync-uefa-cup-fixtures.mjs`, lig başına tek sezon isteği (toplam 3),
  12 saatte bir. Kapı `paidProvider`; anahtar yoksa istek atılmaz ve takvim
  korunur. Sağlayıcı lig kimliği (2 / 3 / 848) katalogla doğrulanır; saat
  belirsizse sağlayıcının "TBD" durumu taşınır. AL ve KL'nin ücretsiz kaynağı
  yok. ŞL football-data'da var ama oradan **çekilmez**
  (`EUROPEAN_COMPETITIONS["sampiyonlar-ligi"].paidProvider`): iki kaynak aynı
  maçı iki satır yazardı. Önceden ŞL yalnızca `match-analysis.yml` içindeki
  günlük eşitlemeyle geliyordu. O iş kapatılınca ŞL takvimden düşmüştü
  (son satır 4 Kasım 2026).
- Yayıncı akışı (TRT/tabii) fikstür kaynağı olarak **kullanılmaz**: tekrar ve
  arşiv yayınları canlı maçtan ayırt edilemiyor (Aralık 2026'da denendi).

### Ana güncelleme koşusu (`match-analysis.yml`, şu an elle kapatılmış)

Yeniden açılırsa `run-scheduled-update.mjs` derlemeden önce `--apply` (plan) ile
depodaki dosyaları denetler; sorun varsa `pending` yazar ve aynı koşuda
derlemeyi tetikler. Derlemeden sonra `--verify --apply` üretilemeyenleri
`failures`/`log` alanlarına ve `outputs/match-preview-audit.log` dosyasına yazar.

### Günlük rapor

`scripts/monitor-operations.mjs` (Daily Health Check iş akışı): maça 24 saatten
az kalmış ve analizi üretilemeyen maç varsa kritik `match-preview-missing`
(operasyon uyarı kaydı açılır), daha uzaktaysa uyarı `match-preview-pending`.
`scripts/daily-health-check.mjs` raporunda da `matchPreviews` bölümü var.

## Test

```bash
node scripts/test-match-previews.mjs
```
