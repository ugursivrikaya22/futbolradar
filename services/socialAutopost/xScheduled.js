/**
 * X TEK SEFERLİK ZAMANLI GÖNDERİ — `/api/cron/x-news` koşusunun başında çalışır (30 dk'da bir).
 *
 * Kaynak: data/x-scheduled-posts.json (sahibin onayladığı metinler). Önce depodan
 * (main), olmazsa siteden okunur. Her kayıt: { key, text, notBefore, notAfter,
 * requireUrl, requireText }.
 *  - `notBefore`den önce ve `notAfter`den sonra ASLA gönderilmez (ikisi de zorunlu).
 *  - `requireUrl` 200 dönmeden ve sayfada `requireText` görünmeden gönderilmez:
 *    bağlantı kırık olmasın, X kartı görseli bulsun.
 *  - Anahtar `scheduled:<key>` ile bir kez (x_autopost_posts, ilk INSERT kazanır).
 * Bayrak: X_NEWS_ENABLED=1 (haber botuyla aynı); X_SCHEDULED_ENABLED=0 yalnızca bunu kapatır.
 */
const { postTweet, config: xConfig } = require("../xAutopost");
const { createStore } = require("../xAutopost/store");
const { weightedLength, MAX_WEIGHT, SITE } = require("../xAutopost/compose");
const { on, supabaseConfigured } = require("./common");

const FILE = "data/x-scheduled-posts.json";
const KIND = "scheduled";
const REPO_RAW = "https://raw.githubusercontent.com/ugursivrikaya22/futbolradar/main";

async function loadPosts({ siteUrl = process.env.SITE_URL || SITE, fetcher = fetch } = {}) {
  for (const base of [REPO_RAW, String(siteUrl).replace(/\/+$/, "")]) {
    try {
      const res = await fetcher(`${base}/${FILE}`, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(20_000) });
      if (res.ok) return await res.json();
    } catch { /* sıradaki kaynak */ }
  }
  return { posts: [] };
}

/** Saf: şu an gönderilebilecek kayıtlar. */
function duePosts(data, now) {
  const t = now.getTime();
  return ((data && data.posts) || []).filter((p) => p && p.key && p.text
    && t >= Date.parse(p.notBefore) && t < Date.parse(p.notAfter)
    && weightedLength(p.text) <= MAX_WEIGHT);
}

async function pageReady(post, fetcher) {
  if (!post.requireUrl) return true;
  try {
    const res = await fetcher(post.requireUrl, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return false;
    return !post.requireText || (await res.text()).includes(post.requireText);
  } catch { return false; }
}

async function runXScheduled({ env = process.env, now = new Date(), data, store, fetcher = fetch, log = console.log } = {}) {
  const x = xConfig(env);
  const off = /^(0|false|no|off)$/i.test(String(env.X_SCHEDULED_ENABLED || "").trim());
  const live = on(env.X_NEWS_ENABLED) && !off && x.missing.length === 0 && Boolean(store || supabaseConfigured());
  const due = duePosts(data || await loadPosts({ fetcher }), now);
  const summary = { mode: live ? "live" : "dry-run", due: due.length, posted: [], skipped: [] };
  if (!due.length) return summary;
  if (!live) { for (const p of due) log(`[x-scheduled] KURU KOŞU ${p.key}\n${p.text}\n---`); return summary; }

  const db = store || createStore();
  const seen = await db.existing(due.map((p) => `${KIND}:${p.key}`));
  for (const post of due) {
    const key = `${KIND}:${post.key}`;
    if (seen.has(key)) continue;
    if (!(await pageReady(post, fetcher))) { summary.skipped.push({ key, reason: "page-not-ready" }); continue; }
    if (!(await db.claim({ key, kind: KIND, text: post.text }))) { summary.skipped.push({ key, reason: "already-claimed" }); continue; }
    try {
      const id = await postTweet(post.text, x.creds, { fetcher });
      await db.finish({ key, status: "posted", tweetId: id });
      summary.posted.push({ key, id });
      log(`[x-scheduled] paylaşıldı ${key} → ${id}`);
    } catch (error) {
      // Yalnızca X'in gönderiyi kesin reddettiği durumda yeniden dene; zaman
      // aşımı ve 5xx'te gönderi çıkmış olabilir, çift paylaşım riski alınmaz.
      if (error.status === 429 || error.status === 401) await db.release(key);
      else await db.finish({ key, status: "failed", error: error.message });
      summary.skipped.push({ key, reason: error.message });
      log(`[x-scheduled] hata ${key}: ${error.message}`);
    }
    break; // koşu başına en fazla 1
  }
  return summary;
}

module.exports = { FILE, KIND, loadPosts, duePosts, runXScheduled };
