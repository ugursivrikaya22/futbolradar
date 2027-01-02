/**
 * SON İŞLEM ZİNCİRİ — TEK KAYNAK.
 *
 * Sayfa üreticileri ham HTML basar; sayfayı YAYINA HAZIR hâle getiren şey
 * bu zincirdir. Ortak yerleşim, tema önyüklemesi, ölçüm etiketi, site
 * doğrulaması, şema, hreflang ve varlık sürümü — hepsi üretimden SONRA,
 * her sayfaya tek geçişte yazılır.
 *
 * Zincir NEDEN burada duruyor: iki ayrı çalıştırıcı vardı ve ikisi de
 * adımları elle sayıyordu — `package.json`'daki `postprocess` betiği ve
 * `scripts/run-scheduled-update.mjs` içindeki saatlik derleme kuyruğu.
 * Saatlik kuyruk zamanla geride kaldı: `inject-hreflang` ve
 * `inject-asset-version` oraya hiç eklenmedi. Saatlik koşu maç sayfalarını
 * yeniden ürettiği için her koşu, tam derlemenin yazdığı bu iki bloğu
 * sildi ve yerine hiçbir şey koymadı. Sonuç sessizdi ve iki yerden
 * vurdu:
 *
 *   • 306 Türkçe maç sayfası hreflang'sız kaldı. İngilizce eşleri Türkçe
 *     sayfayı gösteriyordu ama karşılık yoktu; Google tek yönlü bildirimi
 *     yok sayar, yani İngilizce maç yüzeyinin tamamı indekslenmeme
 *     riskindeydi.
 *   • ~1.100 sayfa `page.css`/`site.js`/`app.js` adreslerini sürümsüz
 *     verdi. Bu varlıklar `max-age=31536000, immutable` ile sunuluyor:
 *     sürümsüz bir adres, okuyucuyu bir yıl boyunca eski CSS'e kilitler.
 *
 * Bu yüzden zincir artık TEK yerde tanımlı. İki çalıştırıcı da bu listeyi
 * okur; `scripts/test-postprocess-chain.mjs` ikisinin de listeden
 * ayrılmadığını CI'da doğrular. Yeni bir son-işlem adımı eklemek için
 * yalnızca buraya bir satır yazmak yeterli ve YETERLİ OLMAK ZORUNDA.
 *
 * Sıra rastgele değil:
 *   1. `refresh-news-ticker` — bant verisini (data/news-ticker.json) tazeler.
 *      Sayfalara GÖMME artık `apply-shared-layout` içinde: iç sayfalara sabit
 *      iskelet, öğeler `data/ticker-feed.json` ile istemcide (bkz. layout.mjs).
 *   2. `apply-shared-layout` — ortak başlık/altlık, `<head>`i yeniden yazar.
 *   3-6. Enjektörler — `<head>` içine kendi işaretli bloklarını koyar.
 *   7. `inject-asset-version` EN SONDA: kendinden önceki adımlar sayfaya
 *      yeni varlık başvurusu ekleyebilir, damga hepsini görmek zorunda.
 */

/** Zincir; `scripts/` altına göreli betik adı + argümanlar. */
export const POSTPROCESS_CHAIN = [
  // Canlı puan durumu çekirdeğinin tarayıcı kopyası, kaynağından yeniden
  // üretilir. EN BAŞTA: varlık damgası (`inject-asset-version`) bu dosyayı
  // da damgalıyor, yani içerik damgadan önce kesinleşmiş olmalı.
  // Tarayıcının ana sayfada indirdiği büyük veri dosyalarının hafif kopyaları
  // (data/slim/, git'e girmez). Ham dosyalardan okur; HTML'e dokunmaz, yani
  // sırası damgadan bağımsızdır, ama kaynaklar kesinleşmeden önce çalışmasın
  // diye zincirin başında durur. Ayrıntı: services/slimData.js.
  { id: "slim-data", script: "build-slim-data.mjs", args: [], timeoutMinutes: 2 },
  { id: "live-standings-core", script: "build-live-standings-client.mjs", args: [], timeoutMinutes: 2 },
  // Maç merkezi çekirdeğinin tarayıcı kopyası ve maç sayfasının hafif haber
  // dizini. İkisi de kaynağından üretiliyor ve varlık damgasından ÖNCE
  // kesinleşmek zorunda (bkz. build-match-hub-client.mjs).
  { id: "match-hub-core", script: "build-match-hub-client.mjs", args: [], timeoutMinutes: 2 },
  // Maç anlatımı çekirdeği de aynı gerekçeyle burada: `/mac/<slug>`
  // sayfaları bu dosyayı yüklüyor ve damgadan önce kesinleşmeli.
  { id: "match-timeline-core", script: "build-match-timeline-client.mjs", args: [], timeoutMinutes: 2 },
  { id: "match-news-index", script: "build-match-news-index.mjs", args: [], timeoutMinutes: 2 },
  // Resolve English links after match registries and Turkish pages exist.
  // Scheduled postprocessing must refresh these links as well as full builds.
  { id: "en-team-pages", script: "generate-en-team-pages.mjs", args: [], timeoutMinutes: 5 },
  // İngilizce Türkiye Kupası sayfası `en-pages`ten ÖNCE: o adım rota haritasındaki
  // (turkishCup) dosyanın üretilmiş olmasını şart koşuyor.
  { id: "en-turkish-cup-page", script: "generate-en-turkish-cup-page.mjs", args: [], timeoutMinutes: 2 },
  // İngilizce "Where to Watch" yayın rehberi (ABD / İngiltere / Türkiye kanalı).
  // Arama dizininden ve ortak yerleşimden ÖNCE: dizin bu sayfanın maç
  // satırlarını, şerit ve menü ise dosyanın varlığını kullanıyor.
  { id: "en-where-to-watch-page", script: "generate-en-where-to-watch-page.mjs", args: [], timeoutMinutes: 2 },
  { id: "en-pages", script: "generate-en-pages.mjs", args: [], timeoutMinutes: 5 },
  // İngilizce haber sayfaları (`/en/news/<slug>`). ZİNCİRDE OLMAK ZORUNDA,
  // derleme kuyruğunda değil: sayfa yeni doğuyor ve ortak yerleşim,
  // favicon, tema, hreflang ve varlık damgası adımlarının hepsini görmesi
  // gerekiyor. Kuyrukta durduğunda bu adımların hiçbirini görmüyordu ve
  // test-favicon / test-asset-version / test-live-scores-ticker üçü birden
  // düştü. `en-pages`ten SONRA: haber listesi sayfası da aynı akıştan
  // besleniyor, iki üretici aynı veriyi aynı koşuda okusun.
  { id: "en-news-pages", script: "generate-en-news-pages.mjs", args: [], timeoutMinutes: 5 },
  // İngilizce maç raporları: Türkçe `mac-raporu/` sayfalarının tamamı için
  // arşivden üretilir. `hreflang` adımından ÖNCE koşmalı (çiftleri o basar).
  { id: "en-match-report-pages", script: "generate-en-match-report-pages.mjs", args: [], timeoutMinutes: 5 },
  // İngilizce oyuncu karşılaştırmaları ve arşiv sayfaları: Türkçe eşleri
  // diskten okunur, bu yüzden Türkçe üreticilerden SONRA koşar. Arşiv,
  // maç raporu bağlantıları için bir üstteki adımın çıktısına bakar.
  // Dünya Yıldızları (TR + EN): istatistik/son maç/sıradaki maç her koşuda
  // tazelenir. İngilizce maç raporlarından SONRA (rapor bağlantısı diskteki
  // dosyaya bakar), `en-pages`ten ÖNCE (rota sahibi denetimi dosyayı arar),
  // ortak yerleşim ve hreflang adımlarından ÖNCE.
  { id: "world-stars-pages", script: "generate-world-stars-pages.mjs", args: [], timeoutMinutes: 3 },
  { id: "en-comparison-pages", script: "generate-en-player-comparison-pages.mjs", args: [], timeoutMinutes: 5 },
  { id: "en-archive-pages", script: "generate-en-archive-pages.mjs", args: [], timeoutMinutes: 5 },
  { id: "match-focus-pages", script: "generate-match-focus.mjs", args: [], timeoutMinutes: 5 },
  // Anketin kendi paylaşılabilir sayfaları (`/anket/<slug>`, `/en/poll/<slug>`).
  // ORTAK YERLEŞİMDEN ÖNCE: sayfa yeni doğuyor ve başlık/altlık, favicon,
  // tema, ölçüm, hreflang ve varlık damgası adımlarının hepsini görmek
  // zorunda. Ayrıca takvime bağlı: anket kapanınca sayfanın durumu ve site
  // haritası kaydı saatlik koşuda kendiliğinden güncelleniyor.
  { id: "poll-pages", script: "generate-poll-pages.mjs", args: [], timeoutMinutes: 4 },
  // Türkiye A Millî Takım merkezi (`/milli-takim`, `/en/turkey-national-team`).
  // ZİNCİRDE OLMAK ZORUNDA, derleme kuyruğunda değil: sayfa saate bağlı —
  // yaklaşan maç yaklaşır, maç canlıya döner, sonuç sayfaya düşer — ve
  // ortak yerleşim, favicon, tema, hreflang ve varlık damgası adımlarının
  // hepsini görmesi gerekiyor. Maç sicili (`generate-match-seo-pages.mjs`)
  // zincirden ÖNCE koşuyor, dolayısıyla adresler her koşuda taze.
  // `shared-layout`ten ÖNCE: sayfa kendi başlığını basıyor, zincir onu
  // normalleştiriyor.
  { id: "national-team-pages", script: "generate-national-team-pages.mjs", args: [], timeoutMinutes: 3 },
  // Ücretsiz Tahmin Ligi sayfası (/tahmin-ligi): açık maç listesi saate bağlı
  // (data/prediction-league-fixtures.json saatlik güncellemede tazelenir).
  // `shared-layout`ten ÖNCE: sayfa kendi başlığını basıyor, zincir normalleştiriyor.
  { id: "prediction-league-page", script: "generate-prediction-league-page.mjs", args: [], timeoutMinutes: 2 },
  { id: "transfer-period-page", script: "generate-transfer-period-page.mjs", args: [], timeoutMinutes: 2 },
  // Kalıcı transfer radarı (`transfer-radari.html` + `en/transfer-radari.html`).
  // Ortak yerleşimden önce: sayfa kendi başlığını basar, zincir normalleştirir.
  { id: "transfer-radar-page", script: "generate-transfer-radar-page.mjs", args: [], timeoutMinutes: 2 },
  // /takip-ettiklerim (kişisel sayfa, noindex): statik kabuk; içerik tarayıcıda yerel favorilerden çizilir.
  { id: "following-page", script: "generate-following-page.mjs", args: [], timeoutMinutes: 2 },
  // /puan-durumu-simulator: resmî tablo + kalan fikstür gömülü; saatlik tablo güncellemesini izlemeli.
  { id: "standings-simulator-page", script: "generate-standings-simulator-page.mjs", args: [], timeoutMinutes: 2 },
  // /super-lig-puan-durumu-simulatoru.html: TFF fikstür + skorları gömülü (ağ isteği yok);
  // puan durumu/fikstür sayfalarına bağlantı kutusu da yazar → o sayfalar üretildikten,
  // ortak yerleşimden ÖNCE.
  { id: "league-simulator-pages", script: "generate-league-simulator-pages.mjs", args: [], timeoutMinutes: 2 },
  // /yilin-11i-2026.html + /en/team-of-the-year-2026.html: okur kendi 11'ini kurar; aday listesi
  // data/year-xi-2026.json, ağ isteği yok. Anketler sayfasına bağlantı kutusu da yazar.
  { id: "year-xi-pages", script: "generate-year-xi-pages.mjs", args: [], timeoutMinutes: 2 },
  // /uefa-ulke-puani-siralamasi: UEFA ülke tablosu data/uefa-country-coefficients.json'dan; API çağrısı yok.
  { id: "uefa-country-table", script: "inject-uefa-country-table.mjs", args: [], timeoutMinutes: 2 },
  // /tarihte-bugun + /en/on-this-day: tarihe bağlı, her koşuda yeniden üretilir (yalnız yerel arşiv verisi).
  { id: "on-this-day-pages", script: "generate-on-this-day-pages.mjs", args: [], timeoutMinutes: 2 },
  // API-Football snapshots only; also refresh contextual links and sitemap on scheduled builds.
  { id: "league-statistics", script: "generate-league-statistics-pages.mjs", args: [], timeoutMinutes: 3 },
  // Türkçe eşleri (takım puan durumu, lig, lig istatistikleri, kurumsal
  // sayfalar) bu noktada diskte; İngilizce eşler onlardan SONRA ve ortak
  // düzen ile hreflang adımlarından ÖNCE üretilir.
  { id: "en-team-standings-pages", script: "generate-en-team-standings-pages.mjs", args: [], timeoutMinutes: 3 },
  { id: "en-league-pages", script: "generate-en-league-pages.mjs", args: [], timeoutMinutes: 3 },
  { id: "en-league-statistics-pages", script: "generate-en-league-statistics-pages.mjs", args: [], timeoutMinutes: 3 },
  { id: "en-info-pages", script: "generate-en-info-pages.mjs", args: [], timeoutMinutes: 2 },
  // Rehber / soru-cevap / maç rehberi / transfer merkezi sayfalarının İngilizcesi
  // (/en/guides/): Türkçe sayfalar generate-search-demand-pages ile yazılmış olmalı,
  // ortak düzen ve hreflang adımlarından ÖNCE üretilmeli.
  { id: "en-guide-pages", script: "generate-en-guide-pages.mjs", args: [], timeoutMinutes: 2 },
  // Oyuncu listeleri kulüp/form sayfalarından ÖNCE: ikincisi ilkine
  // bağlantı verir ve yalnızca diskte bulduğu hedefe bağlanır.
  { id: "en-player-list-pages", script: "generate-en-player-list-pages.mjs", args: [], timeoutMinutes: 3 },
  { id: "en-hub-pages", script: "generate-en-hub-pages.mjs", args: [], timeoutMinutes: 3 },
  { id: "en-market-values-page", script: "generate-en-market-values-page.mjs", args: [], timeoutMinutes: 2 },
  { id: "search-index", script: "generate-search-index.mjs", args: [], timeoutMinutes: 4 },
  { id: "news-ticker", script: "refresh-news-ticker.mjs", args: ["--apply"], timeoutMinutes: 5 },
  // Kaynaklı karşılaştırma sayfaları ortak yerleşimden ÖNCE doğar ki başlık,
  // favicon, hreflang ve varlık damgası onları da görsün.
  { id: "stat-comparison", script: "generate-stat-comparison-module.mjs", args: [], timeoutMinutes: 4 },
  { id: "shared-layout", script: "apply-shared-layout.mjs", args: [], timeoutMinutes: 12 },
  // Maç dosyası tanıtım kutusu da saate bağlı: penceresi kapanınca kutu
  // kendiliğinden düşsün diye her derlemede yeniden değerlendirilir.
  { id: "match-special", script: "inject-match-special.mjs", args: [], timeoutMinutes: 5 },
  { id: "match-focus-ticker", script: "inject-match-focus-ticker.mjs", args: [], timeoutMinutes: 5 },
  // Ana sayfa maç vitrini. Saate bağlı: kutu maçtan 48 saat önce açılır ve
  // GERÇEK bitiş düdüğünden 2 saat sonra kendiliğinden düşer, bu yüzden her
  // koşuda yeniden değerlendirilmek ZORUNDA. Maç sayfasına dokunmaz;
  // yalnızca ana sayfadaki geçici öne çıkarmayı ve takım/lig sayfasındaki
  // iç bağlantı şeridini yazar. `match-special`den SONRA: ikisi de hero'nun
  // ardına yazıyor ve vitrin en üstte kalmalı.
  { id: "featured-match-spotlight", script: "generate-featured-match-spotlight.mjs", args: [], timeoutMinutes: 5 },
  // Favicon bildirimi kök-mutlak ve tek biçimli olmalı: 16 üretici kendi
  // göreli satırını basıyor, bu adım onları söküp tek bloğu koyuyor.
  { id: "favicon", script: "inject-favicon.mjs", args: [], timeoutMinutes: 8 },
  // Service worker kaydı + "ana ekrana ekle" bandı + favori takım/push
  // widget'ı: tek betik (`pwa.js`), tüm sayfalarda. VAPID genel anahtarı
  // burada `<meta>` olarak gömülür — bu yüzden asset-version'dan ÖNCE
  // çalışmalı ki damga adımı yeni eklenen `<script>` etiketini de görsün
  // pwa.js içerik damgası alır; bu yüzden önce sayfaya bağlanmalıdır.
  { id: "pwa", script: "inject-pwa.mjs", args: [], timeoutMinutes: 8 },
  { id: "theme-boot", script: "inject-theme-boot.mjs", args: [], timeoutMinutes: 5 },
  // Kulüp armaları tek bir dış kaynaktan geliyor ve sayfada 240'ı aşıyor;
  // bağlantı önden ısıtılmazsa ilk arma DNS + TLS el sıkışmasını bekliyor.
  { id: "preconnect", script: "inject-preconnect.mjs", args: [], timeoutMinutes: 8 },
  { id: "analytics", script: "inject-ga4.mjs", args: [], timeoutMinutes: 5 },
  { id: "site-verification", script: "inject-site-verification.mjs", args: [], timeoutMinutes: 5 },
  { id: "core-page-schema", script: "inject-core-page-schema.mjs", args: [], timeoutMinutes: 5 },
  { id: "hreflang", script: "inject-hreflang.mjs", args: [], timeoutMinutes: 5 },
  // Aynı maçın kopya adresleri (tur sayfası, maç raporu, kök dizindeki eski
  // `-mac-analizi` deseni) tek kanonik `/mac/<slug>` adresine bağlanır.
  // Zincirde olmak ZORUNDA: hedef sayfayı `generate-match-seo-pages.mjs`
  // üretiyor ve kopyaları basan iki üretici de ondan ÖNCE koşuyor — kendi
  // kanoniğini yazarken hedefin var olup olmadığını bilemiyorlar. Burada
  // disk gerçeği bellidir. `inject-hreflang`den SONRA: hreflang bildirimleri
  // bu geçişin dışında tutuluyor, önce yazılmış olmaları gerekiyor.
  { id: "match-canonicals", script: "unify-match-canonicals.mjs", args: [], timeoutMinutes: 8 },
  // Maç sayfasından yayımlanmış maç sonu köşe yazısına "MAÇ SONU ANALİZİ"
  // köprüsü. Maç sayfaları her derlemede yeniden üretildiği için köprü de her
  // koşuda yeniden basılmalı; aksi hâlde ilk saatlik koşu onu siler. Yalnızca
  // `generated.matchId` taşıyan YAYIMLANMIŞ yazılar için iş yapar, yoksa no-op.
  { id: "match-column-link", script: "inject-match-column-link.mjs", args: [], timeoutMinutes: 3 },
  // Maç raporu / maç sayfası / köşe yazısı gövdesinde Dünya Yıldızı adı
  // geçince ilk geçiş oyuncu sayfasına bağlanır. Sayfalar her derlemede
  // yeniden üretildiği için bağlantı da her koşuda basılır; `<head>`,
  // başlıklar ve JSON-LD'ye dokunmaz. İdempotent.
  { id: "world-star-links", script: "inject-world-star-links.mjs", args: [], timeoutMinutes: 6 },
  // Ana sayfa anketi: canlı skor kahramanının hemen ardına, vitrin kartları
  // maç/transfer bölümlerinin arasına, sabit kutu altlığın ardına.
  // `shared-layout`ten SONRA koşar (blok gövdeye yazılıyor, `<head>`e değil)
  // ve damga adımından ÖNCE.
  { id: "home-poll", script: "inject-home-poll.mjs", args: [], timeoutMinutes: 5 },
  // Beşiktaş-Galatasaray derbi anketi (30 Kasım 2026): TR/EN ana sayfa ve
  // derbinin TR/EN maç sayfası. İşaretli blok, idempotent; kapanıştan sonra da
  // yerinde kalır (sonuçlar yüzde olarak gösterilir).
  { id: "derby-poll", script: "inject-derby-poll.mjs", args: [], timeoutMinutes: 3 },
  { id: "motm-poll", script: "inject-motm-poll.mjs", args: [], timeoutMinutes: 5 },
  // Şablondan sızan artıklar (ters tırnak, "${...}", "undefined", etiketsiz
  // "Veri kapsamı `") görünür metinden temizlenir; meta kısaltmasından ÖNCE,
  // böylece açıklama onarılmış metinden kesilir. İdempotent.
  { id: "template-leaks", script: "clean-template-leaks.mjs", args: [], timeoutMinutes: 8 },
  // Meta uzunlukları üreticiler ne yazarsa yazsın son sözü burada bulur;
  // damga adımından ÖNCE koşmalı (içeriği değiştirir).
  { id: "normalize-meta", script: "normalize-meta.mjs", args: [], timeoutMinutes: 5 },
  // Search Console CTR deneyi: seçili sayfaların yalnızca <title> ve meta
  // açıklaması (data/ctr-meta-overrides.json). normalize-meta'dan SONRA ki
  // üreticiler ve kısaltma ne yazarsa yazsın son söz bu kayıtta olsun.
  { id: "ctr-meta-overrides", script: "apply-ctr-meta-overrides.mjs", args: [], timeoutMinutes: 2 },
  // Demetler app.js'ten TÜRETİLİR; app.js değiştiyse önce yeniden üretilmeli,
  // sonra sayfalara bağlanmalı. İkisi de damga adımından ÖNCE: damga
  // sayfadaki adresi okuyup sürümlüyor, adres önce doğru olmalı.
  { id: "app-bundles", script: "build-app-bundles.mjs", args: [], timeoutMinutes: 5 },
  { id: "app-bundle-link", script: "inject-app-bundle.mjs", args: [], timeoutMinutes: 8 },
  // `/en` eğik çizgisiz sunulur; dosya yoluna göre yazılmış göreli href'ler
  // kök dizine düşüp 404 verir (bkz. scripts/lib/servedLinks.mjs). Önceki
  // enjektörlerin eklediği bağlantıları da kapsamak için en sona yakın.
  // Dil kutusu hreflang eşine bağlanır (eş yoksa ana sayfa fallback'i kalır).
  // `hreflang`tan SONRA: eşi o adım yazıyor.
  { id: "lang-switch", script: "sync-lang-switch.mjs", args: [], timeoutMinutes: 5 },
  { id: "organic-growth", script: "apply-organic-growth.mjs", args: [], timeoutMinutes: 2 },
  // Sık kullanılan sayfalar şeridi (düz bağlantılar): `served-links`ten ÖNCE,
  // çünkü yazdığı göreli adresler orada sunulan adrese göre doğrulanıyor.
  { id: "quick-links", script: "inject-quick-links.mjs", args: [], timeoutMinutes: 2 },
  // Takım↔haber↔köşe↔istatistik↔arşiv contextual iç bağlantılar (üreticilere dokunmaz).
  { id: "related-pages", script: "inject-related-pages.mjs", args: [], timeoutMinutes: 5 },
  // Gizlilik sayfasına "Favoriler ve yerel depolama" bildirimi (işaretli blok, idempotent).
  { id: "privacy-notice", script: "inject-privacy-notice.mjs", args: [], timeoutMinutes: 2 },
  // Sitemap ↔ robots tutarlılığı: noindex URL sitemap'e girmez, köşe yazıları lastmod ile girer.
  { id: "sitemap-indexability", script: "sync-sitemap-indexability.mjs", args: [], timeoutMinutes: 2 },
  // /rss.xml ve haber/köşe sayfalarındaki besleme bağlantısı (Discover "Takip et").
  { id: "rss-feed", script: "generate-rss-feed.mjs", args: [], timeoutMinutes: 2 },
  // Birleşik urlset → türe göre çocuk haritalar + sitemap-index.xml (üretici sırasına dokunulmaz).
  { id: "sitemap-index", script: "sync-sitemap-index.mjs", args: [], timeoutMinutes: 2 },
  // Google Discover: haber/köşe yazısı sayfalarına 16:9 öne çıkan görsel,
  // og:image + JSON-LD image/publisher.logo, `max-image-preview:large`
  // (bkz. scripts/lib/discoverMedia.mjs). Üreticilerden ve paylaşım
  // enjektörlerinden (organic-growth) SONRA: son sözü bu adım söyler.
  { id: "discover-media", script: "inject-discover-media.mjs", args: [], timeoutMinutes: 3 },
  { id: "served-links", script: "normalize-served-links.mjs", args: [], timeoutMinutes: 2 },
  // Veri sağlayıcının ticari adı yayımlanan sayfalarda görünmez. Bütün
  // üretici ve enjektörlerden SONRA (hangi şablon basmış olursa olsun),
  // damgadan ÖNCE. Kurallar: services/providerName.js.
  { id: "provider-name", script: "scrub-provider-name.mjs", args: [], timeoutMinutes: 5 },
  { id: "asset-version", script: "inject-asset-version.mjs", args: [], timeoutMinutes: 5 }
];

/** `node scripts/<script> <args…>` biçiminde okunabilir komut dizisi. */
export function postprocessCommandLine(step) {
  return ["node", `scripts/${step.script}`, ...step.args].join(" ");
}
