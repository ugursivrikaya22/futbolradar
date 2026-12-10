# Ücretsiz sonuç kaynakları ve maç sonu otomatik güncelleme

Ücretli maç verisi servisi kapalı (`data/operations-policy.json` →
`externalSources.paidProvider: disabled`). Sağlayıcıya bağlı saatlik
"FutbolRadar Scheduled Updates" işi de 30 Kasım 2026'da durduruldu. O tarihten
sonra sağlayıcı takvimi (`data/fixture-calendar.json`) donmuş durumda; maç ve
takım sayfaları sonuçları aşağıdaki ücretsiz kaynaklardan alır.

## Kaynaklar

| Kaynak | Kapsam | Yazan | Okuyan |
|---|---|---|---|
| `data/super-lig-fixtures.json` | Süper Lig fikstürü ve sonuçları (TFF) | `sync-super-lig-fixtures-tff.mjs` | maç sayfaları, takım sayfaları |
| `data/match-result-ledger.json` | Süper Lig, 1. Lig, Türkiye Kupası skorları (TFF taraması) | `sync-free-match-results.mjs` (`services/freeMatchResults.js`) | maç sayfaları |
| `data/tff-match-details.json` | Süper Lig gol, kart, değişiklik, ilk 11, hakem (TFF maç sayfası) | `sync-tff-match-details.mjs` | maç sayfaları (olay akışı, kadrolar) |
| `data/matches.json` | elle doğrulanmış editoryal kayıtlar | editoryal | maç sayfaları, takım sayfaları |
| `data/columns.json` | maç sonu köşe yazılarının skoru (`services/editorialResults.js`) | editoryal | maç sayfaları (yalnızca var olan sayfa), takım sayfaları |

Köşe yazısından skor iki yolla okunur: yazının açık `match` alanı
(`{ homeTeam, awayTeam, kickoff, league, competitionId, score }`) ya da
başlıktaki tek skorun bilinen bir fikstüre bağlanması ("Lille 2-4
Galatasaray"). Başlık yolu muhafazakârdır: skor iki takım adının ARASINDA
değilse yalnızca beraberlik kabul edilir; birden çok fikstür eşleşirse hiçbiri
kullanılmaz; alt yaş/kadın takımları aday sayılmaz. **Maç sonu yazısı
yayımlanırken `match` alanını doldurmak, sonucun takım sayfalarına ve maç
sayfasına kesin geçmesini sağlar** — özellikle sicilde/takvimde bulunmayan
Avrupa kupası maçları için (ör. Galatasaray 1-0 Aston Villa).

## Maç bittiğinde ne olur?

1. `Official data refresh (TFF)` işi (saatte bir, 09:23–01:23 TSİ ve 04:23 TSİ)
   TFF'den sonucu (`super-lig-fixtures.json`) ve ardından maç detayını
   (`tff-match-details.json`) çeker; değişiklik varsa `main`'e commit atar.
2. Commit Vercel derlemesini başlatır. `npm run build`:
   - `generate-match-seo-pages.mjs` sicili TFF / editoryal / köşe yazısı
     sonuçlarıyla birleştirir; maç sayfası "sonuç" hâline geçer (title, meta,
     H1, JSON-LD `name` skorla), olay akışı ve ilk 11 TFF detayından basılır.
   - `generate-team-match-pages.mjs` takım sayfalarındaki son maç, son 5 maç,
     lig formu, ilgili analizler ve SSS'yi tek defterden
     (`scripts/lib/teamResultLedger.mjs`) kurar.
3. Derleme sonunda `scrub-provider-name.mjs` ve `scrub-provider-traces.mjs`
   eski sağlayıcının adını ve izini yayımlanan çıktıdan temizler.

## Sonucu bulunamayan maç

Başlama saatinden 150 dk sonra doğrulanmış sonuç yoksa sayfa `pending`
hâlindedir: "Sonuç bilgisi yok" kutusu basılır, açıklama ve SSS "oynandı"
DEMEZ ("planlanmıştı"). Skor hiçbir koşulda tahmin edilmez. Kaynak
geldiğinde sayfa bir sonraki derlemede kendiliğinden sonuç hâline geçer.

## JSON-LD `eventStatus`

Schema.org `EventStatusType` "tamamlandı" değeri tanımlamaz
(EventScheduled, EventCancelled, EventPostponed, EventRescheduled,
EventMovedOnline). Oynanmış maç için doğru değer `EventScheduled`'dır
("planlandığı gibi gerçekleşti"); sonuç bilgisi `name` alanındaki skorla
verilir. Ertelenen/iptal edilen maç kendi değerini taşır.
