# Veri kaynağını gizleme

Amaç: sitenin ziyaretçiye giden hiçbir yüzeyinde (görünen metin, sayfa kaynağı,
meta/JSON-LD, ağ sekmesi, konsol, hata mesajı) veri sağlayıcısının adı, API
adresi ya da görsel sunucusu görünmesin.

## Nasıl çalışıyor

İç kod, `data/` dosyaları ve Supabase satırları sağlayıcı adını **kimlik** olarak
taşımaya devam ediyor (yüzlerce dosya ve depolanmış satır buna bağlı). Onun yerine
ziyaretçiye giden her çıktı **tek bir dönüşümden** geçiyor: `server/publicScrub.js`.

| Yüzey | Nerede dönüşür | Not |
|---|---|---|
| HTML, istemci JS/CSS, sitemap, manifest | `scripts/scrub-public-output.mjs` (postbuild'in son adımı) | **Yalnızca Vercel derlemesinde** (`VERCEL=1`). Depodaki kaynak ve CI'nin commit'lediği dosyalar ham kalır. |
| `/data/*.json` | Aynı betik `veri/` altına nötr kopya yazar | Tarayıcılar `/data/*` → `/veri/*` yönlendirilir (vercel.json, `sec-fetch-site` ya da `Mozilla` UA koşulu). Cron motoru ve Node betikleri ham `/data/` okumaya devam eder. |
| `/api/*` yanıtları (JSON, SSE, HTML) | `server/publicResponse.js` (her `api/*.js` sarılı) | Yalnızca gerçek Vercel isteğinde (`x-vercel-id`). `?ham=1` ya da geçerli `CRON_SECRET` ham yanıt döner. |
| Logolar, oyuncu fotoğrafları, bayraklar | `/medya/<tür>/<dosya>` → `server/mediaProxyRoute.js` | CDN'de 1 yıl önbellek; sağlayıcının başlıkları ve hata gövdeleri ziyaretçiye geçmez. |
| `scripts/`, `services/`, `server/`, `lib/`, `docs/`, `tests/`, `supabase/`, `package.json`… | vercel.json yönlendirmesi → 404 | Bu klasörler eskiden yayında indirilebiliyordu. |

Dönüşüm kuralları:

- kimlik değeri `"<sağlayıcı>"` → `"veri-merkezi"`; anahtar `providerIds.<sağlayıcı>` → `providerIds.veriMerkezi`
- görünen ad → **futbolradar veri merkezi** (İngilizce sayfalarda *futbolradar data center*), Türkçe ekler uyumlu
- görsel adresi → `https://www.futbolradar.com/medya/{takim|oyuncu|lig|bayrak|…}/<dosya>`
- sağlayıcı API bağlantıları → düz metin (HTML) ya da `https://www.futbolradar.com/veri-notu.html` (veri)
- `preconnect` / `dns-prefetch` ipuçları kaldırılır
- içeriği değişen varlıkların `?v=` damgası yenilenir, service worker sürümü `-vm` eki alır

Dönüşüm hem istemci kodunda hem veride aynı olduğu için istemcideki kimlik
karşılaştırmaları yayında nötr adlarla eşleşmeye devam eder.

## Denetim

`scrub-public-output.mjs` dönüşümden sonra yayın çıktısını tarar; ad, sağlayıcı
adresi, kaynak haritası (`.map`, `sourceMappingURL`) kalırsa **derleme düşer**.

Yerelde önizleme (depoya dokunmadan):

```bash
rsync -a --exclude .git --exclude node_modules --exclude public ./ /tmp/fr-kopya/
node scripts/scrub-public-output.mjs --root=/tmp/fr-kopya
```

Sözleşme testi: `node scripts/test-public-source-scrub.mjs`.

## API anahtarı

Anahtar yalnızca ortam değişkeninde (`APIFOOTBALL_API_KEY`: Vercel proje
ayarları ve GitHub Actions secrets). Depoda izlenen tek env dosyası
`.env.example` ve anahtar alanları boş. Test, depoda 32 onaltılık karakterlik
(anahtar biçiminde) bir değer bulursa düşer. Geçmiş commit'ler de tarandı
(29 Kasım 2026): gerçek anahtar hiç commit'lenmemiş.

## Sınırlar

- GitHub deposu **herkese açık**: kaynak kodu okuyan herkes sağlayıcıyı görebilir.
  Bu katman yalnızca sitenin kendisini kapsar.
- Tarayıcı dışı istemciler (curl, Node betikleri) `/data/*` ve `?ham=1` ile ham veriye
  erişebilir; cron motoru ve izleme betikleri buna bağlı.
