# Beşiktaş - Galatasaray derbi anketi (30 Kasım 2026)

Soru: **"Derbiyi kim kazanır?"** / *"Who wins the derby?"* — Beşiktaş · Beraberlik / Draw · Galatasaray.

- **Nerede:** TR ve EN ana sayfa (hero'nun altı), derbinin TR (`/mac/besiktas-galatasaray-30-kasim-2026`) ve EN (`/en/match/besiktas-galatasaray-november-30-2026`) maç sayfası. Bloklar `scripts/inject-derby-poll.mjs` ile (postprocess zinciri, `derby-poll` adımı) derleme sırasında basılır.
- **Uç nokta:** mevcut `api/[...route].js` → `match-winner-vote` rotası (`server/matchWinnerVoteRoute.js`), `?poll=bjk-gs-derby&locale=tr|en`. Yeni `api/` dosyası yok. Parametresiz çağrı eski Fenerbahçe-Beşiktaş anketini döndürür.
- **Oy deposu:** mevcut `home_poll_votes` tablosu (`supabase/migrations/0009_poll_votes_and_shares.sql`), `poll_id = bjk-gs-derby-2026-11-30`. **Yeni tablo, göç ya da ortam değişkeni gerekmez.**
- **Kapanış:** 2026-11-30T21:00:00+03:00 (= 18:00 UTC). Sunucu bu andan sonra oyu `409 POLL_CLOSED` ile reddeder; sayfa oy kutusunu kapatıp sonuçları yüzde olarak göstermeye devam eder (kapanışta bölüm gizlenmez).
- **Tek oy:** `(poll_id, voter_key)` benzersiz kısıtı. `voter_key` = tuzlu IP karması (`HOME_POLL_IP_SALT` tanımlıysa) yoksa HttpOnly çerez kimliği. Sınır: çerezi silip IP'si değişen (ya da tuz tanımsızsa yalnızca çerezi silen) biri tekrar oy verebilir; aynı IP'yi paylaşanlar (ortak ağ) tek kişi sayılır. Hesap tabanlı değildir.
- **Yüzdeler:** toplamı 100 olan en büyük kalan yöntemi; ham oy sayısı ve katılımcı sayısı istemciye gönderilmez.
- **Geri alma:** `scripts/inject-derby-poll.mjs` içindeki `SURFACES` listesini boşaltıp deploy etmek bloğu sayfalardan siler.
- **Paylaşım:** anket bloğunun altında; ayrıntılar aşağıda "Paylaşım satırı" bölümünde.
- **Test:** `node scripts/test-derby-poll.mjs`.

## Paylaşım satırı

Anket kutusunun hemen altında, harici betik olmadan düz paylaşım bağlantıları:

| Cihaz | Ne görünür |
|---|---|
| Masaüstü (ve `navigator.share` olmayan telefon) | X · Facebook · WhatsApp · Telegram · Linki kopyala |
| Dokunmatik telefon (`hover: none` + `pointer: coarse`) ve `navigator.share` var | Yalnızca tek **Paylaş** düğmesi — telefonun kendi paylaşım menüsünü açar. Menü reddedilirse (izin/destek yok) beş düğme geri gelir. |

- **Metin:** "Derbiyi kim kazanır? Tahminini yap" + link (EN: "Who wins the derby? Make your prediction"). X ve WhatsApp'ta metin önce, link sonra gelir. Facebook paylaşım penceresi metin parametresi kabul etmez, yalnızca linki alır; Telegram linki metnin üstünde gösterir (ağın kendi biçimi).
- **Hedef:** derbinin **maç sayfası** (`/mac/besiktas-galatasaray-30-kasim-2026`, EN `/en/match/besiktas-galatasaray-november-30-2026`) + `#derby-anket`. Ana sayfadan paylaşılsa da aynı adres kullanılır: bağlantı kartını hedef sayfanın `og:title`/`og:image` etiketleri çizer ve maç sayfasınınki derbinin kendisidir (ana sayfanınki genel site başlığı).
- **UTM:** `utm_source` = `x` · `facebook` · `whatsapp` · `telegram` · `native` · `copy`; `utm_medium=social`; `utm_campaign=poll_bjk_gs_derby_2026_11_30` (anket kimliğinden türer, ana sayfa anketiyle aynı kural); `utm_content` = `home` ya da `match` (paylaşımın hangi sayfadan yapıldığı). Ayrıca `window.dataLayer`a `poll_share` olayı itilir.
- **Bağlantı kartı:** maç sayfaları `og:title`, `og:image` (1200×630 PNG, <300 KB), `og:image:type/width/height/alt`, `twitter:card=summary_large_image`, `twitter:image(:alt)` bildirir (`scripts/generate-match-seo-pages.mjs`). Ölçünün açıkça yazılması WhatsApp/Facebook'un görseli ilk taramada karta koyması için gerekli.
- **Anket kapanınca** satır gizlenir: "Tahminini yap" oy kabul etmeyen bir ankete davet olurdu.
- **SEO parmak izi değişmez:** bağlantılar statik HTML'de `href`siz basılır, adresi `site.js` kurar (bölüm zaten JS ile açılıyor). `compare-html-seo-fingerprint.mjs` dört yüzeyde fark bulmuyor.
- **Görsel:** mevcut `.poll-share` bileşeni + yalnızca mevcut belirteçler; dokunma hedefi ≥ 44 px. Önce/sonra ekran görüntüleri: `docs/derbi-paylasim/`.
- **Test:** `node scripts/test-derby-poll.mjs` (işaretleme, hedef sayfanın og etiketleri) ve `npm run test:derby-share` (gerçek tarayıcıda 390×844 ve 1440×900: bağlantılar, UTM'ler, kopyalama, tek Paylaş düğmesi, kapanış).
