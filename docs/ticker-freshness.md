# Kayan şeritlerin tazelik kuralı (48 saat)

Ana sayfadaki iki kayan şerit — **Manşetler / Son Dakika** (`news-ticker`,
[news-ticker.md](news-ticker.md)) ve **Transfer Radarı** (`home-ticker`,
[ticker.md](ticker.md)) — TR ve EN sayfalarda aynı kuralı paylaşır. Kural tek
yerde: `services/tickerFreshness.js`.

## Kurallar

1. **Yalnızca son 48 saat.** Şeritte yalnızca son 48 saatte yayımlanmış
   haber durur (`STRIP_MAX_AGE_HOURS`). Kategori raf ömrü, `important`
   (isFeatured) işareti, uzun `expiresAt`, tarihli maç programı istisnası ya
   da transferlerin eski 21 günlük penceresi bu süreyi UZATAMAZ, yalnızca
   kısaltabilir. Süresi geçen haber yalnızca şeritten düşer; haber sayfası,
   arşiv ve `data/ticker.json` kaydı yerinde kalır.
2. **Oynanmış maçın ön izlemesi düşer.** "Maça doğru", "hazırlıklar
   tamamlandı", "saat kaçta, hangi kanalda", "muhtemel 11", maç programı
   (`category: "fixture"`), "preview", "dónde ver" gibi öğeler fikstürdeki
   maçla eşleştirilir (`data/matches.json` + `data/fixture-calendar.json`,
   metindeki takım adları ve öğenin `team` alanı; altyapı maçı ayrı tutulur).
   Maç `FINISHED` olduysa ya da başlama saatinden bu yana 3 saat geçtiyse öğe
   düşer. Maçın skoru kayıttaysa **yerine sonuç satırı** girer ("Beşiktaş
   1-2 Galatasaray", kaynak: maç kaydının sağlayıcısı). Skor yoksa sonuç
   uydurulmaz. Ertelenen/iptal maç oynanmış sayılmaz.
3. **Eskiyle doldurma yok.** Yeterli yeni haber yoksa şerit daha az öğe
   taşır. Manşetlerin "son doğrulanmış listeyi koru" yedeği de 48 saate
   tabidir; Transfer Radarında hiç öğe kalmazsa bant basılmaz.
4. **EN sayfada Türkçe madde yok.** EN Manşetler yalnızca İngilizce cümleli
   öğeleri taşır ve her bağlantı İngilizce sayfaya ya da İngilizce yayın
   yapan kaynağa (BBC, Sky Sports, Premier League, UEFA…) gider. Türkçe
   kaynaklı öğe kategorisinin İngilizce sayfasına bağlanır (`en/results.html`,
   `en/fixtures.html`, `en/transfer-radari.html`, `en/news.html`); kaynak adı
   künye olarak görünmeye devam eder. EN Transfer Radarı yalnızca `en.text`
   taşıyan öğeleri, `/en/` bağlantısıyla basar.
5. **Kaynak zorunlu, uydurma yok, ücretli API yok.** Şerit yalnızca depodaki
   mevcut akışları okur (resmî kulüp/lig/TFF/UEFA siteleri, açık RSS,
   editör kayıtları). Derleme ağ isteği atmaz.

## Transfer Radarı akış öğeleri

`data/ticker.json` (editör notları) artık tek kaynak değil.
`services/homeTicker.js#feedTransferItems` son 48 saatin transfer
haberlerini mevcut akıştan ekler:

| Kaynak | Koşul | Etiket |
|---|---|---|
| `data/news-ticker.json` | `category: "transfer-rumour"`, metinde "iddia", kaynak bağlantısı | İddia |
| `data/transfers.json` | `status: "confirmed"`, `sourceUrl` | Transfer |
| `data/news.json` | `status: "verified"`, kategori Transfer, haber sayfası var, `sources` içinde beyaz listedeki kaynak | Transfer / İddia |

İngilizce metin yalnızca kayıtta varsa (`en.text`, `en.title`) eklenir;
çeviri yapılmaz.

`data/ticker.json` kaydına isteğe bağlı İngilizce alan eklenebilir:

```json
"en": { "text": "FIFA bans Eyüpspor from registering players", "url": "/en/transfer-radari.html" }
```

`en.url` site içi ve `/en/...` olmalı.

## İstemci

Transfer Radarı öğelerinin `data-expires` değeri, yayım + 48 saat (ön
izlemede maç başlangıcı + 3 saat) ile kendi bitişinin erkenidir;
`home-ticker.js` sayfa açıkken de süresi dolanı gizler. Manşetler saatlik
derlemede tazelenir.

## Testler

- `scripts/test-ticker-freshness.mjs` — 48 saat, ön izleme tanıma/eşleştirme,
  sonuçla değiştirme, eskiyle doldurmama, EN bağlantı kuralı, gerçek veri.
- `scripts/test-home-ticker.mjs`, `scripts/test-news-ticker.mjs`,
  `scripts/test-ticker-feed.mjs`, `scripts/test-ticker-refresh.mjs`.
