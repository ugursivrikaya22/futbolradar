# Sosyal paylaşım: X haber tweeti + Telegram bildirimi

Kod: `services/socialAutopost/` (news.js, xNews.js, telegram.js, common.js).
Betikler: `scripts/social-x-news.mjs`, `scripts/social-telegram.mjs`. Test: `scripts/test-social-autopost.mjs`.
Yeni npm bağımlılığı yok, yeni API-Football isteği yok: yayımlanmış `SITE_URL/data/news.json`,
`data/fixture-calendar.json`, `data/match-seo-index.json` okunur.

## Ne paylaşılır
| Kanal | İçerik | Anahtar | Tavan |
|---|---|---|---|
| X ("son dakika") | `data/news.json` doğrulanmış haberler **ve** `data/news-ticker.json` kesin (`confirmed`) bant kayıtları (yalnızca kulüp gündemi, resmî açıklama, kadro, teknik direktör/oyuncu sözü; maç sonucu/program hariç). Kaynak şartı aşağıda. Son `X_NEWS_WINDOW_HOURS` (3) saat | `news:<slug>` / `news:t:<bant id>` (`x_autopost_posts`, kind `news`) | koşu başına 1; son 1 sa `X_NEWS_MAX_PER_HOUR` (2); son 24 sa `X_NEWS_MAX_PER_DAY` (10); iki tweet arası `X_NEWS_MIN_GAP_MINUTES` (20); sessiz saat `X_NEWS_QUIET_HOURS` (01–08 İstanbul) |
| Telegram | aynı haberler + biten maç sonuçları (mevcut X otomatik paylaşımının `buildCandidates#results`'ı) | `news:<slug>`, `result:af:<id>` (`telegram_posts`) | koşu başına `TELEGRAM_MAX_PER_RUN` (3); son 24 sa `TELEGRAM_MAX_PER_DAY` (15) |

Maç analizleri/sonuçları X'te zaten `/api/cron/x-autopost` (PR #541) tarafından paylaşılıyor; bu iş onu tekrar etmez.

### X son dakika: kaynak şartı ve spam önlemleri (Aralık 2026)
Kod: `services/socialAutopost/news.js#breakingCandidates`, `composeBreakingTweet`; koşu `xNews.js`.
- **Kaynak şartı** (`X_NEWS_MIN_TRUST`): varsayılan `high` → resmî kaynak (kulüp/federasyon/UEFA alan adı ya da bandın
  `source.publisher` beyanı) **veya** beyaz listedeki iki farklı yayın **veya** tek ama yüksek güvenli yayın
  (`services/sourceTrust.js` HIGH_TRUST: AA, DHA, Habertürk, Fanatik…). `strict` → yalnızca resmî ya da iki kaynak.
  Muhabir/düşük kademeli tek kaynak (ör. yerel site) hiçbir modda geçmez.
- **Asla paylaşılmaz:** `transfer-rumour`, `reported`, `claim` kayıtları; metninde "iddia", "öne sürüldü", "söylenti",
  "aktarıldı", "kulis" geçen her kayıt.
- **Tekrar yok:** aynı anahtar ikinci kez gitmez; son 24 saatte paylaşılanla sözcük benzerliği ≥ %50 olan haber de gitmez;
  bant ile haber aynı olayı taşırsa yalnızca biri (kendi `/haber/` sayfası olan) aday olur.
- **Metin:** haberin kendi cümlesi; dört başlık kalıbı dönüşümlü (🚨 SON DAKİKA / 📌 / ⚡ / 🗞️ Gündem), vefat/yas haberinde
  kalıpsız düz metin. Sonda takım etiketi + her zaman `#futbolradar`.
- **Bağlantı varsayılan KAPALI** (`X_NEWS_INCLUDE_LINKS=1` açar). X fiyatı: bağlantılı gönderi $0.20, bağlantısız $0.015.
  Saatte 2 / günde 10 tavanla bağlantısız en fazla ~$0.15/gün (~$4.5/ay); bağlantılı ~$2/gün (~$60/ay).
- **Takvim:** Vercel cron `*/30 * * * *` (yarım saatte bir koşu × koşu başına 1 tweet = saatte en fazla 2).

Yerel önizleme: `node scripts/social-x-news.mjs --local --dry-run [--now=…]` (`X_NEWS_WINDOW_HOURS=24` ile son günün tamamı).

Eski biçim (`composeNewsTweet`, Telegram ile ortak): `başlık` + boş satır + `https://www.futbolradar.com/haber/<slug>` + boş satır + 1–3 hashtag.
Hashtag yalnızca haberin `team`, `category` ve (haber listesinde takım/kategori olarak geçen) `tags`
değerlerinden türetilir; genel bölüm adları ("Transfer Gündemi" vb.) ve kişi adları etiket yapılmaz.

## Zamanlama
- **Birincil: Vercel cron** (`vercel.json` → `crons`, CRON_SECRET korumalı `api/cron/[job].js`):
  `/api/cron/x-news` `*/30 * * * *` (UTC) ve `/api/cron/telegram-notify` `35 * * * *` (UTC).
- **Yedek: GitHub Actions** `docs/github-workflows/social-x-news.yml` ve `social-telegram.yml` (elle `.github/workflows/`a taşınmalı, aşağıya bak) aynı takvimle.
  Zamanlanmış koşu yalnızca depo değişkeni `SOCIAL_AUTOPOST_RUNNER=actions` ise çalışır; elle tetikleme her zaman
  (varsayılan kuru koşu). Actions bu depoda ~21 Ekim'den beri başarısız (muhtemelen faturalama) — bu yüzden birincil değil.
- İkisi aynı anda açık olsa da Supabase anahtarları aynı içeriğin iki kez gitmesini engeller.

## Kurulum
1. Supabase SQL Editor: `0014_x_autopost.sql` (henüz uygulanmadıysa) ve `0016_telegram_posts.sql`.
2. X: `docs/x-autopost.md` adım 1–4 (aynı X anahtarları). Ek bayrak: `X_NEWS_ENABLED=1`.
3. Telegram: @BotFather → `/newbot` → token. Botu kanala **yönetici** (mesaj gönderme izni) olarak ekle.
   Chat ID: herkese açık kanal için `@kanaladi`; özel kanal/grup için `-100…` ile başlayan sayısal ID
   (bota/kanala mesaj attıktan sonra `https://api.telegram.org/bot<TOKEN>/getUpdates` yanıtındaki `chat.id`).
4. Ortam değişkenleri (Vercel Production ya da Actions secrets): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
   `TELEGRAM_ENABLED=1`, `X_NEWS_ENABLED=1`, + mevcut `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`,
   `X_ACCESS_TOKEN_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`.
5. Önce bayraklar kapalıyken loglarda `[x-news] KURU KOŞU` / `[telegram] KURU KOŞU` çıktısını kontrol et.

Yerel kuru koşu: `npm run social:x-news:dry-run`, `npm run social:telegram:dry-run`.

### Actions iş akışı dosyaları neden `docs/github-workflows/` altında?
Otomasyonun GitHub token'ında `workflow` yetkisi olmadığı için `.github/workflows/` altına dosya push edilemedi.
Actions yedeğini kullanmak istersen iki dosyayı elle taşı:
`git mv docs/github-workflows/social-*.yml .github/workflows/` (içerik hazır, değişiklik gerekmez).

## Canlı maç tweetleri (`services/socialAutopost/xLive.js`)
Varsayılan KAPALI / kuru koşu: `X_LIVE_ENABLED=1` + X anahtarları + Supabase gerekir.

**Yeni API-Football isteği YOK.** Kaynaklar:
| Tür | Kaynak | Durum |
|---|---|---|
| Gol, penaltı golü | `data/fixture-calendar.json` olayları (`match-notifications-core.js#events`) | ✅ |
| Kırmızı kart | aynı | ✅ |
| Kaçan penaltı ("pozisyon") | aynı (`Missed Penalty`) | ✅ |
| Penaltı kararı, VAR gol iptali | aynı | ✅ |
| Devre arası (HT) | maç durumu | ✅ |
| Maç sonu (FT) | mevcut x-autopost `result:` tweeti (tekrar edilmez) | ✅ (mevcut) |
| Korner, isabetli şut ("pozisyon") | Supabase `live_pulse_samples` iki kümülatif ölçüm farkı — **yalnızca** `X_LIVE_STATS_ENABLED=1` ve maç detay sayfası canlıyken ziyaret edildiyse | ⚠️ kısmi |
| Dakikalı korner / şut / pozisyon OLAYI | sağlayıcı olay akışında yok; ek istek gerekir | ❌ |

**Gecikme:** Vercel Pro dakikalık cron'a izin veriyor (vercel.com/docs/cron-jobs/usage-and-pricing), ama
`data/fixture-calendar.json` sitede saatlik iş + deploy ile yenileniyor (doğrulanacak) ve 33 MB. Bu yüzden ayrı ve
sık bir cron eklenmedi: canlı tweetler mevcut `/api/cron/x-autopost` (her 15 dk) koşusunda, **aynı indirilen
veriyle** üretilir. Gerçek "dakika dakika" için yeni veri kaynağı (ek sağlayıcı isteği) gerekir — kapsam dışı.

**Dedup:** anahtar = maç kimliği + olay türü + dakika + oyuncu/takım (sağlayıcı olay kimliği varsa o).
Goller x-autopost'la aynı `goal:<olay>` anahtarını kullanır → çift gol tweeti yok. Diğerleri `live:<olay>`,
korner/şut `live:<maç>:corner|chance:<dakika>:<home|away>`, devre arası `live:<maç>:ht`.

**Tavanlar:** `X_LIVE_MAX_PER_RUN` (3), `X_LIVE_MAX_PER_MATCH` (6; x-autopost golleri dahil),
`X_LIVE_MAX_PER_DAY` (15). Kapsam: `X_LIVE_FAVORITES_ONLY` (varsayılan 1: favori takımlar + Türkiye;
0 → tüm Süper Lig takımları). Canlı tweetler `x_autopost_posts`'a yazıldığı için x-autopost'un `X_MAX_PER_DAY`
sayımına da girer (x-autopost koşuda önce çalışır). X API katmanı/kotası ve tweet başı ücret: **doğrulanacak**.
`live_pulse_samples.fixture_id` = API-Football maç kimliği varsayımı: **doğrulanacak**.

Actions yedeği: `docs/github-workflows/social-x-live.yml` (her 15 dk, yalnızca `SOCIAL_AUTOPOST_RUNNER=actions`).

## X gündem (trend) paylaşımı — `/api/cron/x-trends` (Aralık 2026)
Kod: `services/socialAutopost/xTrends.js`, betik `scripts/social-x-trends.mjs`, test `npm run test:x-trends`.
- **Gündem kaynağı:** X API v2 `GET /2/users/personalized_trends` (hesabın Türkiye gündemi; **X Premium hesap gerekir**).
  Kimlik mevcut X anahtarlarıyla aynı (OAuth 1.0a ya da OAuth 2.0 — 2.0 belirtecinde `users.read` + `tweet.read` var).
- **Eşleşme şartı:** futbolla ilgili gündem başlığı sitede yayımlanmış bir içerikte geçmeli: köşe yazısı (son 72 sa)
  → doğrulanmış haber (son 48 sa) → kesin kayan yazı (süresi dolmamış). `transfer-rumour`/kesinleşmemiş kayıt kullanılmaz.
  Eşleşme yoksa **gönderi yok** — gündem etiketine içerik uydurulmaz, ilgisiz popüler etiketlere gönderi basılmaz.
  Maç etiketleri (`#KASvFB`) `TEAM_CODES` ile iki takıma çözülür; ikisini de taşıyan içerik aranır.
- **Metin:** `📈 #<gündem> gündemde` + içeriğin kendi cümlesi + (köşe yazısında) yönlendirme + `#futbolradar`.
- **Tavanlar:** koşu başına 1; son 1 sa `X_TRENDS_MAX_PER_HOUR` (2); son 24 sa `X_TRENDS_MAX_PER_DAY` (8);
  arada en az `X_TRENDS_MIN_GAP_MINUTES` (25); sessiz saat `X_TRENDS_QUIET_HOURS` (01–08 İstanbul).
  Aynı gündem başlığına günde bir (`trend:<gün>:<başlık>`), aynı içeriğe bir kez (`trend-item:<içerik>`);
  son 24 saatte atılmış her türden gönderiyle benzer metin atılmaz.
- **Maliyet:** gündem isteği $0.010 — yalnızca tavanlar izin verdiğinde yapılır (yarım saatte bir koşu → en fazla ~$0.40/gün,
  sessiz saatlerde istek yok). Gönderi bağlantısız $0.015; `X_TRENDS_INCLUDE_LINKS=1` → bağlantılı $0.20.
- **Açmak:** Vercel (Production) `X_TRENDS_ENABLED=1`. Kapalıyken / anahtar ya da Supabase yokken KURU KOŞU.
- **Takvim:** Vercel cron `20,50 * * * *`.
- Yerel önizleme: `node scripts/social-x-trends.mjs --local --dry-run --trends="#KASvFB,Dia Saba"`.
