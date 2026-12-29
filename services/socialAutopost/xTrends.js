/**
 * X GÜNDEM (TREND) PAYLAŞIMI — `/api/cron/x-trends` ve `scripts/social-x-trends.mjs`.
 *
 * NE YAPAR: Hesabın Türkiye gündemini (X API v2 `GET /2/users/personalized_trends`,
 * Premium hesap gerekir) okur; FUTBOLLA İLGİLİ bir başlık sitede zaten
 * yayımlanmış bir içerikle eşleşirse o içerikten tek bir gönderi atar:
 *   köşe yazısı (data/columns.json, son 72 sa) → doğrulanmış haber
 *   (data/news.json, son 48 sa) → kesin kayan yazı (data/news-ticker.json, süresi dolmamış).
 * Eşleşen içerik YOKSA HİÇBİR ŞEY ATILMAZ: gündem etiketine içerik uydurulmaz,
 * konuyla ilgisiz popüler etiketlere gönderi basılmaz (X spam kuralı).
 *
 * VARSAYILAN: KURU KOŞU. X_TRENDS_ENABLED=1 + X anahtarları + Supabase yoksa
 * yalnızca loglar. Gündem çağrısı kimlik ister: anahtar yoksa gündem de okunmaz
 * (yerel önizleme: `--trends="#KASvFB,Dia Saba"`).
 *
 * SPAM / MALİYET KONTROLÜ:
 *  - Koşu başına en fazla 1 gönderi; son 1 saatte X_TRENDS_MAX_PER_HOUR (2, 1-4);
 *    son 24 saatte X_TRENDS_MAX_PER_DAY (8, 1-20); iki gönderi arası
 *    X_TRENDS_MIN_GAP_MINUTES (25 dk); sessiz saat X_TRENDS_QUIET_HOURS (01–08 İstanbul).
 *  - Aynı gündem başlığına günde bir kez (`trend:<gün>:<başlık>`), aynı içeriğe
 *    bir kez (`trend-item:<içerik>`); son 24 saatte atılmış (her türden) gönderiyle
 *    benzer metin de atılmaz.
 *  - Gündem isteği ($0.01) YALNIZCA tavanlar izin verdiğinde yapılır.
 *  - Bağlantı varsayılan AÇIK değil: X_TRENDS_INCLUDE_LINKS=1 (bağlantılı gönderi $0.20, bağlantısız $0.015).
 */
const { postTweet, config: xConfig } = require("../xAutopost");
const { createStore } = require("../xAutopost/store");
const { createTokenStore, getUserAccessToken } = require("../xAutopost/oauth2");
const { authorizationHeader } = require("../xAutopost/oauth1");
const { SITE, weightedLength, MAX_WEIGHT, fitText } = require("../xAutopost/compose");
const news = require("./news");
const { quietHours, inQuietHours } = require("./xNews");
const { on, int, istanbulHour, loadJsonFromSite } = require("./common");

const KIND = "trend";
const TRENDS_URL = "https://api.x.com/2/users/personalized_trends";
const FILES = { news: news.NEWS_FILE, newsTicker: news.TICKER_FILE, columns: "data/columns.json" };
const COLUMN_WINDOW_H = 72;
const NEWS_WINDOW_H = 48;

/** Maç etiketi kısaltmaları (#KASvFB → Kasımpaşa + Fenerbahçe). Yalnızca içerik eşleştirmede kullanılır. */
const TEAM_CODES = {
  FB: "Fenerbahçe", GS: "Galatasaray", BJK: "Beşiktaş", BJ: "Beşiktaş", TS: "Trabzonspor",
  KAS: "Kasımpaşa", AMD: "Amedspor", AMED: "Amedspor", GÖZ: "Göztepe", GOZ: "Göztepe",
  SAM: "Samsunspor", BŞK: "Başakşehir", BSK: "Başakşehir", IBFK: "Başakşehir", KON: "Konyaspor",
  ANT: "Antalyaspor", ALN: "Alanyaspor", KAY: "Kayserispor", RİZ: "Rizespor", RIZ: "Rizespor",
  GFK: "Gaziantep", GZT: "Gaziantep", EYP: "Eyüpspor", KOC: "Kocaelispor", GEN: "Gençlerbirliği",
  GB: "Gençlerbirliği", ERZ: "Erzurumspor", ÇOR: "Çorum", COR: "Çorum", KAR: "Karagümrük", FKG: "Karagümrük"
};

/** Futbol dışı olduğu belli kategoriler: bu başlıklara hiç bakılmaz. */
const NON_FOOTBALL_CATEGORY = /politic|siyaset|music|müzik|entertain|eğlence|gaming|oyun|crypto|kripto|business|ekonomi|basketball|basketbol|nba|nfl|tennis|tenis|volleyball|voleybol|formula|f1/i;

function config(env = process.env) {
  const x = xConfig(env);
  const enabled = on(env.X_TRENDS_ENABLED);
  return {
    creds: x.creds, missing: x.missing, enabled,
    live: enabled && x.missing.length === 0,
    maxPerHour: int(env.X_TRENDS_MAX_PER_HOUR, 2, 1, 4),
    maxPerDay: int(env.X_TRENDS_MAX_PER_DAY, 8, 1, 20),
    minGapMinutes: int(env.X_TRENDS_MIN_GAP_MINUTES, 25, 10, 720),
    quiet: quietHours(env.X_TRENDS_QUIET_HOURS),
    includeLinks: on(env.X_TRENDS_INCLUDE_LINKS)
  };
}

/* ----------------------------- metin ------------------------------- */

const fold = (s) => String(s || "").normalize("NFC").toLocaleLowerCase("tr-TR")
  .replace(/[çc]/g, "c").replace(/[ğg]/g, "g").replace(/[ıi̇i]/g, "i").replace(/[öo]/g, "o").replace(/[şs]/g, "s").replace(/[üu]/g, "u")
  .replace(/[^\p{L}\p{N}]+/gu, "");

/** "#AzizYıldırımİstifa" → "Aziz Yıldırım İstifa" (büyük harf sınırından böl). */
function splitHashtag(name) {
  return String(name || "").replace(/^#/, "").replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").replace(/_/g, " ").trim();
}

/** Gündem başlığını eşleşme terimlerine çevirir. Maç etiketi ise iki takım. */
function trendTerms(name) {
  const raw = String(name || "").trim().replace(/^#/, "");
  const m = raw.match(/^([A-ZÇĞİÖŞÜ]{2,4})(?:v|vs|-|_)([A-ZÇĞİÖŞÜ]{2,4})$/);
  if (m && TEAM_CODES[m[1]] && TEAM_CODES[m[2]]) return { kind: "match", all: [TEAM_CODES[m[1]], TEAM_CODES[m[2]]] };
  const words = splitHashtag(raw).split(/\s+/).filter(Boolean);
  if (!words.length || fold(raw).length < 4) return null;
  return { kind: "phrase", all: [raw], words };
}

/** İçerik metni bu terimleri taşıyor mu? Kelime öbeği: tamamı bitişik ya da en az iki özel ad sözcüğü. */
function matches(text, terms) {
  const hay = fold(text);
  if (!hay) return false;
  if (terms.kind === "match") return terms.all.every((t) => hay.includes(fold(t)));
  if (hay.includes(fold(terms.all[0]))) return true;
  // "#AzizYıldırımİstifa": "Aziz Yıldırım … istifa" ayrı geçebilir → her sözcük metinde olmalı (en az 2 sözcük).
  const w = terms.words.filter((x) => fold(x).length >= 3);
  return w.length >= 2 && w.every((x) => hay.includes(fold(x)));
}

/* ---------------------------- içerik ------------------------------- */

function columnItems(columns, now) {
  const list = (columns && Array.isArray(columns.columns)) ? columns.columns : [];
  return list
    .filter((c) => c && c.slug && c.title && (!c.status || c.status === "published"))
    .map((c) => ({ c, at: Date.parse(c.date || c.publishedAt || "") }))
    .filter(({ at }) => Number.isFinite(at) && at <= now && now - at <= COLUMN_WINDOW_H * 3600e3)
    .map(({ c, at }) => ({
      key: `column:${c.slug}`, source: "column", at,
      text: [c.title, c.seoTitle, c.spot, c.excerpt, c.metaDescription, ...(Array.isArray(c.keywords) ? c.keywords : []), ...(Array.isArray(c.tags) ? c.tags : [])].filter(Boolean).join(" "),
      headline: `✍️ Köşe yazısı: ${String(c.title).trim()}`,
      url: `${SITE}/kose-yazilari/${c.slug}`
    }));
}

function newsItems(input, now) {
  const out = [];
  for (const c of news.newsCandidates(input.news, { now: new Date(now), windowHours: NEWS_WINDOW_H })) {
    out.push({ key: c.key, source: "news", at: c.at, text: `${c.title} ${c.summary}`, headline: c.title, url: c.url });
  }
  const ticker = (input.newsTicker && Array.isArray(input.newsTicker.items)) ? input.newsTicker.items : [];
  for (const it of ticker) {
    if (!it || it.confidence !== "confirmed" || !it.text || /transfer-rumour/.test(it.category || "")) continue;
    const at = Date.parse(it.timestamp || ""); const exp = Date.parse(it.expiresAt || "");
    if (!Number.isFinite(at) || at > now || (Number.isFinite(exp) && exp < now) || now - at > NEWS_WINDOW_H * 3600e3) continue;
    out.push({ key: `news:t:${it.id}`, source: "ticker", at, text: `${it.text} ${it.team || ""}`, headline: String(it.text).trim(), url: null });
  }
  return out;
}

/** Tüm eşleşebilir içerik: önce köşe yazıları, sonra haber/kayan yazı; her grupta en yeni önce. */
function contentPool(input, now) {
  const byNew = (a, b) => b.at - a.at;
  return [...columnItems(input.columns, now).sort(byNew), ...newsItems(input, now).sort(byNew)];
}

/** Gündem listesinden futbol adayları: kategori futbol dışıysa atlanır; eşleşen içerik şart. */
function trendCandidates(trends, input, { now = new Date() } = {}) {
  const t = now.getTime();
  const pool = contentPool(input, t);
  const out = []; const rejected = [];
  for (const tr of trends || []) {
    const name = String(tr && (tr.trend_name || tr.name) || "").trim();
    if (!name) continue;
    if (tr.category && NON_FOOTBALL_CATEGORY.test(tr.category)) { rejected.push({ trend: name, reason: "category" }); continue; }
    const terms = trendTerms(name);
    if (!terms) { rejected.push({ trend: name, reason: "too-short" }); continue; }
    const item = pool.find((p) => matches(p.text, terms));
    if (!item) { rejected.push({ trend: name, reason: "no-site-content" }); continue; }
    out.push({ trend: name, terms, item, postCount: tr.post_count || null });
  }
  return { items: out, rejected };
}

/** Gündem etiketi: başlık zaten #'liyse o; değilse harf/rakamdan etiket (ör. "Dia Saba" → #DiaSaba). */
function trendHashtag(name) {
  const raw = String(name || "").trim();
  if (raw.startsWith("#")) return raw.replace(/\s+/g, "");
  return news.toHashtag(raw);
}

function dayKey(now) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
}

/** Gönderi: "<gündem etiketi> gündemde" + içerik cümlesi + (isteğe bağlı) bağlantı + etiketler. */
function composeTrendTweet(c, { includeLink = false, now = new Date() } = {}) {
  const tag = trendHashtag(c.trend);
  const head = tag ? `📈 ${tag} gündemde` : "📈 Gündemde";
  const link = includeLink && c.item.url ? c.item.url : "";
  // Bağlantısız köşe yazısı: düz alan adı da X'te bağlantı sayılır (pahalı) → yalnızca yönlendirme cümlesi.
  const pointer = !link && c.item.source === "column" ? "Yazının tamamı futbolradar'da." : "";
  const tags = [...new Set([tag && !head.includes(tag) ? tag : null, "#futbolradar"].filter(Boolean))].join(" ");
  const raw = String(c.item.headline).replace(/\s+/g, " ").trim();
  const body = /[.!?…”"»]$/.test(raw) ? raw : `${raw}.`;
  const text = fitText((b) => [head, b, pointer, link, tags].filter(Boolean).join("\n\n"), body);
  return {
    key: `trend:${dayKey(now)}:${fold(c.trend).slice(0, 60)}`,
    itemKey: `trend-item:${c.item.key}`,
    text
  };
}

/* ----------------------------- X API ------------------------------- */

/** Hesabın kişiselleştirilmiş gündemi. Kimlik: OAuth 2.0 kullanıcı belirteci ya da OAuth 1.0a imzası. */
async function fetchTrends(creds, { fetcher = fetch, tokenStore = null } = {}) {
  const url = `${TRENDS_URL}?personalized_trend.fields=category,post_count,trend_name,trending_since`;
  let auth;
  if (creds.oauth2) {
    auth = `Bearer ${await getUserAccessToken({ cfg: creds.oauth2, store: tokenStore || createTokenStore(), fetcher })}`;
  } else {
    auth = authorizationHeader({ method: "GET", url, ...creds });
  }
  const response = await fetcher(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(15_000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`x-trends-http-${response.status}: ${String(body && (body.detail || body.title) || "").slice(0, 160)}`);
    error.status = response.status;
    throw error;
  }
  return Array.isArray(body && body.data) ? body.data : [];
}

/* ------------------------------ koşu ------------------------------- */

function gate({ postedLast24h, postedLastHour, postedInGap, hour, cfg }) {
  if (inQuietHours(hour, cfg.quiet)) return "quiet-hours";
  if (postedLast24h >= cfg.maxPerDay) return "day-cap";
  if (postedLastHour >= cfg.maxPerHour) return "hour-cap";
  if (postedInGap > 0) return "min-gap";
  return null;
}

async function runXTrends({ env = process.env, now = new Date(), data, trends, loader = (o) => loadJsonFromSite(FILES, o), store, fetcher = fetch, log = console.log } = {}) {
  const cfg = config(env);
  const live = cfg.live && Boolean(store || require("./common").supabaseConfigured());
  const summary = { mode: live ? "live" : "dry-run", reason: live ? null : (!cfg.enabled ? "X_TRENDS_ENABLED kapalı" : cfg.missing.length ? `eksik: ${cfg.missing.join(",")}` : "Supabase yapılandırılmamış"), trends: 0, candidates: 0, rejected: [], posted: [], skipped: [], dryRun: [] };

  let db = null;
  if (live) {
    db = store || createStore();
    const day = new Date(now.getTime() - 24 * 3600e3).toISOString();
    const blocked = gate({
      postedLast24h: await db.countSince(day, KIND),
      postedLastHour: await db.countSince(new Date(now.getTime() - 3600e3).toISOString(), KIND),
      postedInGap: await db.countSince(new Date(now.getTime() - cfg.minGapMinutes * 60e3).toISOString(), KIND),
      hour: istanbulHour(now), cfg
    });
    // Tavan doluysa gündem isteği ($0.01) hiç yapılmaz.
    if (blocked) { summary.skipped.push({ reason: blocked }); log(`[x-trends] bekleniyor: ${blocked}`); return summary; }
  }

  let list = trends;
  if (!list) {
    if (cfg.missing.length) { summary.skipped.push({ reason: "no-credentials-for-trends" }); log("[x-trends] gündem okunamadı: X anahtarı yok (yerel önizleme için --trends kullan)"); return summary; }
    try { list = await fetchTrends(cfg.creds, { fetcher }); }
    catch (error) { summary.skipped.push({ reason: error.message }); log(`[x-trends] gündem hatası: ${error.message}`); return summary; }
  }
  summary.trends = list.length;

  const input = data || await loader({ fetcher });
  const built = trendCandidates(list, input, { now });
  summary.rejected = built.rejected;
  const candidates = built.items.map((c) => ({ ...c, ...composeTrendTweet(c, { includeLink: cfg.includeLinks, now }) }));
  summary.candidates = candidates.length;

  if (!live) {
    for (const c of candidates) {
      summary.dryRun.push({ key: c.key, trend: c.trend, source: c.item.source, length: weightedLength(c.text), text: c.text });
      log(`[x-trends] KURU KOŞU (${summary.reason}) ${c.trend} ← ${c.item.key} (${weightedLength(c.text)}/280)\n${c.text}\n---`);
    }
    return summary;
  }

  const seen = await db.existing(candidates.flatMap((c) => [c.key, c.itemKey]));
  const recentTexts = typeof db.recent === "function" ? (await db.recent(new Date(now.getTime() - 24 * 3600e3).toISOString())).map((r) => r && r.text).filter(Boolean) : [];
  for (const c of candidates) {
    if (seen.has(c.key) || seen.has(c.itemKey)) { summary.skipped.push({ key: c.key, reason: "already-posted" }); continue; }
    if (weightedLength(c.text) > MAX_WEIGHT) { summary.skipped.push({ key: c.key, reason: "too-long" }); continue; }
    if (recentTexts.some((txt) => news.topicSimilarity(txt, c.item.headline) >= news.SIMILARITY_THRESHOLD)) { summary.skipped.push({ key: c.key, reason: "similar-24h" }); continue; }
    if (!(await db.claim({ key: c.key, kind: KIND, text: c.text }))) { summary.skipped.push({ key: c.key, reason: "already-claimed" }); continue; }
    try {
      const id = await postTweet(c.text, cfg.creds, { fetcher });
      await db.finish({ key: c.key, status: "posted", tweetId: id });
      // İçerik anahtarı: aynı yazı/haber başka bir gündem başlığıyla tekrar atılmasın.
      if (await db.claim({ key: c.itemKey, kind: `${KIND}-item`, text: c.trend })) await db.finish({ key: c.itemKey, status: "posted", tweetId: id });
      summary.posted.push({ key: c.key, id });
      log(`[x-trends] paylaşıldı ${c.trend} → ${id}`);
    } catch (error) {
      const transient = error.status === 429 || error.status === 401 || !error.status || error.status >= 500;
      if (transient) await db.release(c.key);
      else await db.finish({ key: c.key, status: "failed", error: error.message });
      summary.skipped.push({ key: c.key, reason: error.message });
      log(`[x-trends] hata ${c.key}: ${error.message}`);
    }
    break; // koşu başına en fazla 1 gönderi
  }
  return summary;
}

module.exports = { KIND, FILES, TEAM_CODES, config, gate, fold, splitHashtag, trendTerms, matches, contentPool, trendCandidates, trendHashtag, composeTrendTweet, fetchTrends, runXTrends };
