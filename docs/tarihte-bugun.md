# Tarihte Bugün

## Yüzeyler
- `/tarihte-bugun`: kanonik, bugünün sayfası. Kaynaklı olaylar ve arşivdeki geçmiş yıl maçları burada listelenir.
- `/tarihte-bugun/<gün>-<ay>` (ör. `/tarihte-bugun/8-aralik`): yılın 366 günü için kalıcı sayfa. Başlık: "8 Aralık'ta Futbol Tarihinde Bugün | futbolradar"; tek H1, meta açıklama, Article + BreadcrumbList + ItemList JSON-LD, imza "futbolradar". Kaydı olmayan gün `noindex,follow` olur ve site haritasına girmez.
- `/en/on-this-day/<month>-<day>` (ör. `/en/on-this-day/december-8`): İngilizce eşi ("soccer" kullanılır).
- Eski adresler 301 ile yönlenir: `/tarih/<gün>-<ay>` → `/tarihte-bugun/<gün>-<ay>`, `/en/on-this-day/<day>-<month>` → `/en/on-this-day/<month>-<day>` (`vercel.json`).
- `/tarihte-bugun` gece yarısından sonra yeni derleme gelmese bile, sayfadaki küçük betik İstanbul gününe bakıp o günün kalıcı sayfasını çeker ve gövdeyi değiştirir.
- Olaydaki `teams` adları sitede sayfası olan takıma/millî takıma iç bağlantı olur (sayfa yoksa bağlantı çizilmez).
- Üreten betik `scripts/generate-on-this-day-pages.mjs`. Son-işlem zincirinde `on-this-day-pages` adımında çalışır. Üretilen HTML elle düzenlenmez.

## Veri
- `data/on-this-day.json`: elle doğrulanmış olaylar. Her olayda `source_url` (https) bulunmalı ve `verified: true` olmalı. Aralık 2026'dan itibaren eklenen her kayıt `sources` dizisinde **en az iki farklı alan adından** doğrulama bağlantısı ve `added_at` (YYYY-AA-GG) taşır; tek kaynaklı yeni kayıt yayına çıkmaz. Emin olunmayan tarih/skor eklenmez; o gün az olayla kalır.
- Doğrulama bağlantıları yalnız bu dosyada durur: sayfada, JSON-LD'de ve `data/on-this-day-today.json`'da hiçbir kaynak adı ya da bağlantısı görünmez.
- `data/on-this-day-today.json`: türetilmiş günlük özet.
- `supabase/migrations/0012_on_this_day.sql`: `on_this_day` tablosu. RLS açık, herkes yalnız doğrulanmış satırları okuyabilir, yazma politikası yok. **Henüz uygulanmadı.**
- Tohumlama: önce `npm run seed:on-this-day` ile kuru koşu yapın, sonra `node scripts/seed-on-this-day.mjs --apply` çalıştırın (`SUPABASE_URL` ve `SUPABASE_SERVICE_ROLE_KEY` gerekir).

## Günlük cron
- `vercel.json` içinde `crons` → `GET /api/cron-on-this-day`, her gün `0 0 * * *` (00:00 UTC = 03:00 İstanbul). İsteği `api/[...route].js` üzerinden `server/onThisDayCronRoute.js` karşılar.
- Cron, bugünün olaylarını önce Supabase'den okur, okuyamazsa JSON'a düşer. Web'den hiçbir şey çekmez ve hiçbir yere yazmaz.
- Yenileme: depoda ISR ya da deploy hook yok; site statik derleniyor. `ON_THIS_DAY_DEPLOY_HOOK_URL` tanımlıysa Vercel Deploy Hook'una POST atılır, tanımlı değilse yanıt bunu açıkça bildirir.
- **Dikkat:** `scripts/lib/buildDecision.mjs` (ignoreCommand), önceki dağıtımla aynı commit için derlemeyi atlayabilir; bu durumda hook tetiklense bile derleme yapılmaz. Hook kullanılacaksa hook tetiklemelerinin derlemeyi atlamaması için ayrı bir karar gerekir. Ayrıca her derleme yaklaşık 13 dakika sürer ve build dakikası tüketir.

## Ortam değişkenleri (Vercel'de elle tanımlanır)
| Ad | Gerekli | Not |
|---|---|---|
| `CRON_SECRET` | evet | Yoksa uç nokta 503 döner. Vercel cron bu değeri `Authorization: Bearer` başlığıyla gönderir. |
| `SUPABASE_URL` | hayır | Yoksa JSON yedeği kullanılır. |
| `SUPABASE_SERVICE_ROLE_KEY` veya `SUPABASE_ANON_KEY` | hayır | Okuma için. RLS anon kullanıcıya yalnız doğrulanmış satırları gösterir. |
| `ON_THIS_DAY_DEPLOY_HOOK_URL` | hayır | Vercel Deploy Hook adresi. |

## Test
`npm run test:on-this-day`
