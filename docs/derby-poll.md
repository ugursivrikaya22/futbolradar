# Beşiktaş - Galatasaray derbi anketi (30 Kasım 2026)

Soru: **"Derbiyi kim kazanır?"** / *"Who wins the derby?"* — Beşiktaş · Beraberlik / Draw · Galatasaray.

- **Nerede:** TR ve EN ana sayfa (hero'nun altı), derbinin TR (`/mac/besiktas-galatasaray-30-kasim-2026`) ve EN (`/en/match/besiktas-galatasaray-november-30-2026`) maç sayfası. Bloklar `scripts/inject-derby-poll.mjs` ile (postprocess zinciri, `derby-poll` adımı) derleme sırasında basılır.
- **Uç nokta:** mevcut `api/[...route].js` → `match-winner-vote` rotası (`server/matchWinnerVoteRoute.js`), `?poll=bjk-gs-derby&locale=tr|en`. Yeni `api/` dosyası yok. Parametresiz çağrı eski Fenerbahçe-Beşiktaş anketini döndürür.
- **Oy deposu:** mevcut `home_poll_votes` tablosu (`supabase/migrations/0009_poll_votes_and_shares.sql`), `poll_id = bjk-gs-derby-2026-11-30`. **Yeni tablo, göç ya da ortam değişkeni gerekmez.**
- **Kapanış:** 2026-11-30T21:00:00+03:00 (= 18:00 UTC). Sunucu bu andan sonra oyu `409 POLL_CLOSED` ile reddeder; sayfa oy kutusunu kapatıp sonuçları yüzde olarak göstermeye devam eder (kapanışta bölüm gizlenmez).
- **Tek oy:** `(poll_id, voter_key)` benzersiz kısıtı. `voter_key` = tuzlu IP karması (`HOME_POLL_IP_SALT` tanımlıysa) yoksa HttpOnly çerez kimliği. Sınır: çerezi silip IP'si değişen (ya da tuz tanımsızsa yalnızca çerezi silen) biri tekrar oy verebilir; aynı IP'yi paylaşanlar (ortak ağ) tek kişi sayılır. Hesap tabanlı değildir.
- **Yüzdeler:** toplamı 100 olan en büyük kalan yöntemi; ham oy sayısı ve katılımcı sayısı istemciye gönderilmez.
- **Geri alma:** `scripts/inject-derby-poll.mjs` içindeki `SURFACES` listesini boşaltıp deploy etmek bloğu sayfalardan siler.
- **Paylaşım:** Anket bloğunun altında Facebook, X ve WhatsApp düğmeleri vardır. Dört yüzeyde de paylaşılan adres, o dilin maç sayfasının kanonik adresi + `#derby-anket` çapasındır (ana sayfadan paylaşılsa bile alıcı anketin durduğu maç sayfasına iner). Bağlantılar sabit intent adresleridir; oylama verisine bağlı değildir.
- **Test:** `node scripts/test-derby-poll.mjs`.
