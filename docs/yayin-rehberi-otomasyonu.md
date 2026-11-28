# Yayın rehberi otomasyonu ("Bugün hangi maç hangi kanalda")

## Neden "Yayın bilgisi bekleniyor" kalıyordu?

1. **Cron hiç çalışmıyordu.** 8 Kasım'dan beri `/api/cron/[job]` alt adımlarının
   tamamı ~60 ms'de `Exited with code 1` ile bitiyor (`cron_runs`: `broadcast-schedule`
   80/80 başarısız). Neden: `vercel.json` cron işlevinin paketinden `data/**`'yı çıkarıyor,
   servisler ise `require("../data/competitions.json")` ile açılırken `MODULE_NOT_FOUND`
   atıyor. Bu PR genel motoru DÜZELTMEZ (düzeltme API-Football çağrılarını yeniden başlatır,
   ücretli bütçe riski — ayrı karar). Yayın izleyicisi bu yüzden `data/`'yı paketleyen
   `api/[...route].js` üzerinden çalışır.
2. Eski tarayıcı yalnızca beIN'in varsayılan sayfasını açıyor, kanalı sayfadaki ilk regex
   eşleşmesinden alıyor, kısaltılmış adları ("Amed SF") eşleyemiyor, tekrar yayınları
   ayıklamıyor ve yalnızca 11/15/19'da koşuyordu; ssportplus.com izinli listede yoktu.

## Akış

```
Vercel cron */10 → GET /api/broadcast-watch (CRON_SECRET)
  ├─ 06:00 (Europe/Istanbul) sonrası günün ilk koşusu: bugünün TÜM maçları taranır
  ├─ kanalı eksik/tek kaynaklı maç: maça >3 saat → 30 dk'da bir, ≤3 saat → 10 dk'da bir
  ├─ elle girilmiş maç (admin / broadcast-verifications.json): HİÇ aranmaz, ezilmez
  ├─ kaynaklar (yalnızca services/sourceLinks.js izinli listesi, 10 sn zaman aşımı,
  │   FutbolRadarBot UA, maç başına değil gün başına tek istek):
  │     beIN SPORTS (resmî, kanal başına haftalık akış) · S Sport Plus (resmî)
  │     TRT 1 (resmî, tekrar yayınlar elenir) · Fotomaç günlük maç programı (ikincil)
  ├─ karar (services/broadcastSources.js#decideBroadcast):
  │     ≥2 kaynak aynı kanal → yayımlanır
  │     1 kaynak → "(doğrulanmamış)" notuyla gösterilir, schema'ya girmez
  │     çelişki → tek resmî kaynak varsa onun kanalı "(doğrulanmamış)", yoksa hiçbiri
  ├─ her deneme kütüğe: data/broadcast-watch-log.json (maç, kaynak, sonuç, zaman; 3 gün)
  ├─ maça ≤60 dk ve hâlâ kanal yok → bir kez uyarı (Telegram / e-posta, env ile açılır)
  └─ değişiklik varsa: Supabase veri eserleri yazılır + cron_runs'a "yeniden derle" satırı
```

## Sayfa nasıl güncelleniyor (revalidate)?

Site derleme anında üretilen statik HTML; Vercel'de ISR yok. İki katman:

- **Anında (≤60 sn):** `/api/broadcast-status` (herkese açık, `s-maxage=60`) güncel durumu
  döner; bugün/yarın yayın sayfalarındaki `broadcast-live.js` yalnızca
  `[data-broadcast-key]` satırlarının metnini değiştirir. Tasarım/URL aynı kalır.
- **Kalıcı (HTML + SportsEvent `publication` → BroadcastEvent):** izleyici
  `cron_runs` tablosuna `changed=true` satırı ekler; mevcut saatlik `/api/cron/deploy`
  Deploy Hook'u tetikler, prebuild hydrate veri eserlerini `data/*.json` üzerine uygular.
  Yani schema bir sonraki derlemede (≈1–1,5 saat) güncellenir.

Yedek metin: **"Yayıncı kuruluş henüz açıklamadı, son kontrol: SS:DD"** (EN: "Broadcaster not
announced yet, last checked: HH:MM"). Saat, maçın son denemesidir (Europe/Istanbul).

## Elle giriş

`/admin-yayin-rehberi.html` (noindex, robots'ta `/admin-` kapalı) → `EDITOR_TOKEN` ile
`GET/POST/DELETE /api/broadcast-override`. Kayıt `data/broadcast-overrides.json` veri
eserine yazılır; biçimi `broadcast-verifications.json` ile aynıdır, en yüksek önceliklidir ve
otomatik izleyici bu dosyaya hiçbir zaman yazmaz. Kaynak adresi verilirse izinli listede
olmalıdır (Wikipedia/fan/bahis reddedilir).

## Dosyalar

| Dosya | Görev |
|---|---|
| `services/broadcastSources.js` | ayrıştırıcılar, takım eşleme, oylama (saf) |
| `services/broadcastWatch.js` | zamanlama (06:00, 30/10 dk), karar, kütük, uyarı |
| `services/broadcastFetch.js` | izinli liste + zaman aşımı + boş yanıt koruması |
| `services/broadcastStore.js` | Supabase veri eseri okuma/yazma, yeniden derleme isteği |
| `services/broadcastAlerts.js` | Telegram / Resend uyarısı (varsayılan kuru çalıştırma) |
| `server/broadcastRoutes.js` | `/api/broadcast-watch`, `-status`, `-override` |
| `broadcast-live.js` | sayfadaki yayın satırlarının canlı güncellemesi |
| `admin-yayin-rehberi.html` | elle giriş paneli |
| `scripts/scan-broadcast-schedule.mjs` | yerel CLI (`--apply`, `--full`, `--days=N`) |
| `scripts/test-broadcast-watch.mjs` | testler (bulundu / bulunamadı / çelişki + kurallar) |

## Ortam değişkenleri

| Değişken | Zorunlu mu | Not |
|---|---|---|
| `CRON_SECRET` | mevcut | cron uç noktası |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | mevcut | veri eserleri |
| `EDITOR_TOKEN` | admin için | mevcutsa yeniden kullanılır |
| `BROADCAST_ALERTS_ENABLED=1` | uyarı için | yoksa uyarılar yalnızca kütüğe yazılır |
| `BROADCAST_ALERT_TELEGRAM_CHAT_ID` (+ mevcut `TELEGRAM_BOT_TOKEN`) | biri | Telegram |
| `BROADCAST_ALERT_EMAIL` (+ mevcut `RESEND_API_KEY`, `NEWSLETTER_FROM`) | biri | e-posta |

Migration gerekmez (mevcut `cron_data_artifacts` ve `cron_runs` tabloları kullanılır).

## Yerel deneme

```bash
node scripts/scan-broadcast-schedule.mjs --full --days=2   # yazmadan dener, özet basar
node scripts/scan-broadcast-schedule.mjs --apply            # data/ dosyalarına yazar
node scripts/test-broadcast-watch.mjs
```
