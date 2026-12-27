/**
 * X (TWITTER) HABER PAYLAŞIMI — `/api/cron/x-news` ve `scripts/social-x-news.mjs`.
 *
 * Mevcut X otomatik paylaşımını (services/xAutopost, PR #541) GENİŞLETİR:
 * aynı OAuth 1.0a imzası + `POST /2/tweets` (postTweet), aynı Supabase tablosu
 * `x_autopost_posts` (kind = "news", anahtar `news:<slug>`). Ayrı bayrak:
 * X_NEWS_ENABLED=1 değilse (ya da X anahtarları / Supabase yoksa) KURU KOŞU.
 *
 * SON DAKİKA (Aralık 2026): kaynak data/news.json + data/news-ticker.json
 * (`confirmed`). Yalnızca resmî kaynaklı, iki farklı yayında geçen ya da tek
 * ama yüksek güvenli yayından (ajans/ulusal spor basını) gelen haber; iddia,
 * söylenti ve "aktarıldı" gibi kesinleşmemiş ifade içeren hiçbir kayıt yok.
 * X_NEWS_MIN_TRUST=strict yalnızca resmî ya da iki kaynaklıya izin verir.
 *
 * SPAM KONTROLÜ:
 *  - Koşu başına en fazla 1 haber tweeti.
 *  - Son 1 saatte en fazla X_NEWS_MAX_PER_HOUR (varsayılan 2, 1-6).
 *  - Son 24 saatte en fazla X_NEWS_MAX_PER_DAY (varsayılan 10, 1-30).
 *  - İki haber tweeti arasında en az X_NEWS_MIN_GAP_MINUTES (varsayılan 20 dk).
 *  - Sessiz saatler X_NEWS_QUIET_HOURS (varsayılan "1-8": 01:00–07:59 İstanbul; "off" kapatır).
 *  - Haber en fazla X_NEWS_WINDOW_HOURS (varsayılan 3) saatlik olmalı.
 *  - Aynı haber (`news:<slug>` / `news:t:<id>`) asla ikinci kez paylaşılmaz
 *    (ilk INSERT kazanır); son 24 saatte paylaşılanla benzer metin de atılmaz.
 *  - Dört farklı başlık kalıbı dönüşümlü; her tweette #futbolradar.
 *  - Bağlantı varsayılan KAPALI (X_NEWS_INCLUDE_LINKS=1 açar): bağlantılı gönderi ~13 kat pahalı.
 * Not: haber tweetleri `x_autopost_posts` tablosuna yazıldığı için mevcut
 * X_MAX_PER_DAY (maç sonucu vb.) günlük sayımına da dahildir.
 */
const { postTweet, config: xConfig } = require("../xAutopost");
const { createStore } = require("../xAutopost/store");
const { weightedLength, MAX_WEIGHT } = require("../xAutopost/compose");
const news = require("./news");
const { on, int, istanbulHour, loadJsonFromSite, supabaseConfigured } = require("./common");

const FILES = { news: news.NEWS_FILE, newsTicker: news.TICKER_FILE };
const KIND = "news";

function config(env = process.env) {
  const x = xConfig(env);
  const enabled = on(env.X_NEWS_ENABLED);
  return {
    creds: x.creds, missing: x.missing, enabled,
    live: enabled && x.missing.length === 0,
    maxPerHour: int(env.X_NEWS_MAX_PER_HOUR, 2, 1, 6),
    maxPerDay: int(env.X_NEWS_MAX_PER_DAY, 10, 1, 30),
    minGapMinutes: int(env.X_NEWS_MIN_GAP_MINUTES, 20, 10, 720),
    windowHours: int(env.X_NEWS_WINDOW_HOURS, 3, 1, 72),
    quiet: quietHours(env.X_NEWS_QUIET_HOURS),
    minTrust: /^strict$/i.test(String(env.X_NEWS_MIN_TRUST || "").trim()) ? "strict" : "high",
    includeLinks: on(env.X_NEWS_INCLUDE_LINKS)
  };
}

/** "1-8" → { from: 1, to: 8 } (İstanbul saati, [from, to)); "off" → sessiz saat yok; geçersizse 01-08. */
function quietHours(value) {
  const v = String(value || "").trim();
  if (/^(off|none|0)$/i.test(v)) return null;
  const m = v.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
  if (m && Number(m[1]) <= 23 && Number(m[2]) <= 24 && Number(m[1]) !== Number(m[2])) return { from: Number(m[1]), to: Number(m[2]) };
  return { from: 1, to: 8 };
}

function inQuietHours(hour, q) {
  if (!q) return false;
  return q.from < q.to ? hour >= q.from && hour < q.to : hour >= q.from || hour < q.to;
}

/** Saf karar fonksiyonu (test edilir): şu an tweet atılabilir mi? */
function gate({ postedLast24h, postedLastHour = 0, postedInGap, hour, cfg }) {
  if (inQuietHours(hour, cfg.quiet)) return "quiet-hours";
  if (postedLast24h >= cfg.maxPerDay) return "day-cap";
  if (postedLastHour >= cfg.maxPerHour) return "hour-cap";
  if (postedInGap > 0) return "min-gap";
  return null;
}

async function runXNews({ env = process.env, now = new Date(), data, loader = (o) => loadJsonFromSite(FILES, o), store, fetcher = fetch, log = console.log } = {}) {
  const cfg = config(env);
  const live = cfg.live && Boolean(store || supabaseConfigured());
  const input = data || await loader({ fetcher });
  const built = news.breakingCandidates({ news: input.news, newsTicker: input.newsTicker }, { now, windowHours: cfg.windowHours, minTrust: cfg.minTrust });
  const candidates = built.items.map((c) => ({ ...c, text: news.composeBreakingTweet(c, { includeLink: cfg.includeLinks }) }));
  const summary = { mode: live ? "live" : "dry-run", reason: live ? null : (!cfg.enabled ? "X_NEWS_ENABLED kapalı" : cfg.missing.length ? `eksik: ${cfg.missing.join(",")}` : "Supabase yapılandırılmamış"), candidates: candidates.length, rejected: built.rejected, posted: [], skipped: [], dryRun: [] };

  if (!live) {
    for (const c of candidates.slice(-cfg.maxPerDay)) {
      summary.dryRun.push({ key: c.key, length: weightedLength(c.text), text: c.text });
      log(`[x-news] KURU KOŞU (${summary.reason}) ${c.key} (${weightedLength(c.text)}/280)\n${c.text}\n---`);
    }
    return summary;
  }

  const db = store || createStore();
  const day = new Date(now.getTime() - 24 * 3600e3).toISOString();
  const gapStart = new Date(now.getTime() - cfg.minGapMinutes * 60e3).toISOString();
  const hourStart = new Date(now.getTime() - 3600e3).toISOString();
  const blocked = gate({ postedLast24h: await db.countSince(day, KIND), postedLastHour: await db.countSince(hourStart, KIND), postedInGap: await db.countSince(gapStart, KIND), hour: istanbulHour(now), cfg });
  if (blocked) { summary.skipped.push({ reason: blocked }); log(`[x-news] bekleniyor: ${blocked}`); return summary; }

  const seen = await db.existing(candidates.map((c) => c.key));
  // En yeni paylaşılmamış haber önce: gecikmiş eski haber yerine güncel olan.
  const queue = candidates.filter((c) => !seen.has(c.key)).reverse();
  // Son 24 saatte paylaşılan haber metinleri: aynı olayın başka kayıtla tekrarı engellenir.
  const recentTexts = typeof db.recent === "function" ? (await db.recent(day, KIND)).map((r) => r && r.text).filter(Boolean) : [];
  for (const item of queue) {
    if (weightedLength(item.text) > MAX_WEIGHT) { summary.skipped.push({ key: item.key, reason: "too-long" }); continue; }
    if (recentTexts.some((txt) => news.topicSimilarity(txt, item.topic || item.title) >= news.SIMILARITY_THRESHOLD)) { summary.skipped.push({ key: item.key, reason: "similar-24h" }); continue; }
    if (!(await db.claim({ key: item.key, kind: KIND, text: item.text }))) { summary.skipped.push({ key: item.key, reason: "already-claimed" }); continue; }
    try {
      const id = await postTweet(item.text, cfg.creds, { fetcher });
      await db.finish({ key: item.key, status: "posted", tweetId: id });
      summary.posted.push({ key: item.key, id });
      log(`[x-news] paylaşıldı ${item.key} → ${id}`);
    } catch (error) {
      const transient = error.status === 429 || error.status === 401 || !error.status || error.status >= 500;
      if (transient) await db.release(item.key);
      else await db.finish({ key: item.key, status: "failed", error: error.message });
      summary.skipped.push({ key: item.key, reason: error.message });
      log(`[x-news] hata ${item.key}: ${error.message}`);
    }
    break; // koşu başına en fazla 1 tweet
  }
  return summary;
}

module.exports = { FILES, KIND, config, gate, quietHours, inQuietHours, runXNews };
