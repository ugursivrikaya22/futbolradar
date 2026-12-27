/**
 * SOSYAL PAYLAŞIM — HABER ADAYLARI VE METİNLER (saf fonksiyonlar; ağ/saat yok).
 *
 * KAYNAK: `data/news.json` (kayan yazı / "son dakika" bandı bu dosyadaki
 * doğrulanmış haberlerden türetilir; bkz. data/news-ticker.json `_comment`).
 * Yalnızca `status: "verified"`, `includeInTicker !== false`, sitede kalıcı
 * `/haber/<slug>` adresi olan ve son `windowHours` saatte yayımlanmış haberler.
 *
 * HASHTAG: YALNIZCA haberin kendi `team`, `category` ve `tags` alanlarından
 * türetilir (en fazla 3). Hiçbir takım/turnuva adı uydurulmaz; genel
 * kategori adları (ör. "Transfer Gündemi") etiket yapılmaz.
 */
const { SITE, MAX_WEIGHT, weightedLength, fitText } = require("../xAutopost/compose");
const { hasOfficialSource, trustTierOf, TRUST_TIER, hostOf, sourceUrlsOf } = require("../sourceTrust");
const { isAllowedSourceUrl } = require("../sourceLinks");

const NEWS_FILE = "data/news.json";
const TICKER_FILE = "data/news-ticker.json";
const DEFAULT_WINDOW_HOURS = 24;
const MAX_HASHTAGS = 3;
// Takım/turnuva olmayan, sitenin kendi bölüm adları: etiket yapılmaz.
const GENERIC = new Set([
  "futbolradar", "son dakika", "son dakika transfer", "transfer", "transfer gündemi", "transfer haberleri",
  "kulüp gündemi", "maç dosyası", "maç sonucu", "hazırlık maçı", "kamp programı", "hakemler dosyası",
  "avrupa futbolu", "dünya futbolu", "futbol gündemi", "teknik direktör"
]);

function trLower(s) { return String(s || "").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim(); }

/** "Türkiye Milli Takımı" → "#TürkiyeMilliTakımı". Harf/rakam dışı her şey atılır. */
function toHashtag(label) {
  const clean = String(label || "").normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "");
  if (clean.length < 2 || clean.length > 30 || /^\d+$/.test(clean)) return null;
  return `#${clean}`;
}

/**
 * Takım/turnuva sözlüğü: haber listesinin kendi `team` + `category` değerleri
 * (genel bölüm adları hariç). `tags` içinden yalnızca bu sözlükte geçenler
 * etiket olur → kişi adları ya da serbest etiketler hashtag yapılmaz.
 */
function vocabularyOf(list) {
  const v = new Set();
  for (const n of list) for (const label of [n && n.team, n && n.category]) {
    if (typeof label === "string" && label.trim() && !GENERIC.has(trLower(label))) v.add(trLower(label));
  }
  return v;
}

function hashtagsFor(item, max = MAX_HASHTAGS, vocabulary = null) {
  const out = []; const seen = new Set();
  const tags = ((item && Array.isArray(item.tags)) ? item.tags : []).filter((t) => !vocabulary || vocabulary.has(trLower(t)));
  const labels = [item && item.team, item && item.category, ...tags];
  for (const label of labels) {
    if (typeof label !== "string" || !label.trim() || GENERIC.has(trLower(label))) continue;
    if (label.trim().split(/\s+/).length > 3) continue;
    const tag = toHashtag(label);
    if (!tag || seen.has(trLower(tag))) continue;
    seen.add(trLower(tag)); out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

function newsUrl(item) {
  const url = String(item && item.url || "");
  const slug = item && item.slug;
  if (slug && /^[a-z0-9-]+$/i.test(slug)) {
    const expected = `${SITE}/haber/${slug}`;
    // Haber kaydında yazılı adres sitenin kendi /haber/ adresi değilse paylaşılmaz.
    if (!url || url === expected) return expected;
  }
  return null;
}

function newsList(data) {
  return Array.isArray(data) ? data : (data && Array.isArray(data.items) ? data.items : []);
}

/** Paylaşılabilir haberler, eskiden yeniye. `key` = `news:<slug>`. */
function newsCandidates(news, { now = new Date(), windowHours = DEFAULT_WINDOW_HOURS } = {}) {
  const t = now.getTime();
  const all = newsList(news);
  const vocabulary = vocabularyOf(all);
  return all
    .filter((n) => n && n.status === "verified" && n.includeInTicker !== false && n.title)
    // Kayan yazıda "kesinleşmemiş" işaretli haber (iddia/söylenti) paylaşılmaz.
    .filter((n) => !(n.ticker && n.ticker.confidence && n.ticker.confidence !== "confirmed"))
    .map((n) => ({ n, at: Date.parse(n.publishedAt), url: newsUrl(n) }))
    .filter(({ at, url }) => url && Number.isFinite(at) && at <= t && t - at <= windowHours * 3600e3)
    .sort((a, b) => a.at - b.at)
    .map(({ n, at, url }) => ({ key: `news:${n.slug}`, kind: "news", at, url, title: String(n.title).trim(), summary: String(n.summary || n.spot || "").trim(), hashtags: hashtagsFor(n, MAX_HASHTAGS, vocabulary), item: n }));
}

/** Tweet: başlık + site bağlantısı + 2-3 etiket. 280 ağırlığı aşarsa başlık kısaltılır. */
function composeNewsTweet(c) {
  const tags = c.hashtags.join(" ");
  const build = (title) => [title, c.url, tags].filter(Boolean).join("\n\n");
  let text = fitText(build, c.title);
  if (weightedLength(text) > MAX_WEIGHT) text = fitText((title) => [title, c.url].join("\n\n"), c.title);
  return text;
}

/* ------------------------- son dakika (X) ------------------------- */

/** Bant kategorilerinden "haber" sayılanlar (maç sonucu/program X'te ayrı işlerde). */
const BREAKING_CATEGORIES = new Set(["official", "club-agenda", "squad-update", "manager-quote", "player-quote"]);
/** Kesinleşmemiş bilgiyi ele veren ifadeler: varsa paylaşılmaz. */
const UNCONFIRMED_RE = /iddia|öne sürül|söylenti|aktarıldı|aktarımına göre|kulis|ileri sürül|\bclaim|rumou?r/i;
/** Son 24 saatte paylaşılanla bu kadar örtüşen haber tekrar sayılır (Jaccard). */
const SIMILARITY_THRESHOLD = 0.5;

/**
 * Kaynak güveni. Geçer: resmî kaynak (kulüp/federasyon/UEFA alan adı ya da
 * editörün beyan ettiği publisher) YA DA beyaz listedeki en az İKİ farklı
 * yayın YA DA (minTrust "high" iken) tek ama yüksek güvenli yayın (ajans /
 * ulusal spor basını; services/sourceTrust.js HIGH_TRUST_DOMAINS).
 * Muhabir/düşük kademeli tek kaynak asla geçmez.
 */
function sourceEligibility(record, { minTrust = "high" } = {}) {
  const urls = sourceUrlsOf(record).concat(record && record.source && record.source.publisher ? [record.source.publisher] : []);
  if (urls.some((u) => trustTierOf(u) === TRUST_TIER.OFFICIAL) || hasOfficialSource(record)) return { ok: true, basis: "official" };
  const hosts = new Set(urls.filter((u) => isAllowedSourceUrl(u)).map((u) => String(hostOf(u) || "").replace(/^www\./, "")).filter(Boolean));
  hosts.delete("futbolradar.com");
  if (hosts.size >= 2) return { ok: true, basis: "two-sources" };
  if (minTrust === "high" && urls.some((u) => isAllowedSourceUrl(u) && trustTierOf(u) === TRUST_TIER.HIGH)) return { ok: true, basis: "high-trust" };
  return { ok: false, reason: hosts.size ? "tek-kaynak-düşük-güven" : "kaynaksız" };
}

function topicTokens(text) {
  return new Set(String(text || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").toLowerCase()
    .replace(/https?:\/\/\S+/g, " ").replace(/#\S+/g, " ")
    .split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
}

/** İki metnin sözcük benzerliği (Jaccard, 0–1). */
function topicSimilarity(a, b) {
  const A = topicTokens(a); const B = topicTokens(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common += 1;
  return common / (A.size + B.size - common);
}

/**
 * SON DAKİKA ADAYLARI (X): doğrulanmış haberler (data/news.json) + kayan
 * yazının kesin kayıtları (data/news-ticker.json `confirmed`). Kaynak güveni
 * ve "kesinleşmemiş ifade" süzgecinden geçer; aynı olay iki dosyada varsa
 * yalnızca biri (kendi /haber/ sayfası olan) kalır. Eskiden yeniye sıralı.
 */
function breakingCandidates({ news, newsTicker }, { now = new Date(), windowHours = 3, minTrust = "high" } = {}) {
  const t = now.getTime();
  const out = []; const rejected = [];
  for (const c of newsCandidates(news, { now, windowHours })) {
    if (UNCONFIRMED_RE.test(`${c.title} ${c.summary}`)) { rejected.push({ key: c.key, reason: "kesinleşmemiş-ifade" }); continue; }
    const e = sourceEligibility({ sources: c.item.sources });
    if (!e.ok) { rejected.push({ key: c.key, reason: e.reason }); continue; }
    out.push({ ...c, basis: e.basis, topic: c.title });
  }
  const items = newsTicker && Array.isArray(newsTicker.items) ? newsTicker.items : [];
  for (const it of items) {
    if (!it || !it.id || !it.text || it.confidence !== "confirmed" || !BREAKING_CATEGORIES.has(it.category)) continue;
    if (it.origin === "news.json") continue; // haberin yansıması: haberin kendisi zaten aday
    const at = Date.parse(it.timestamp);
    if (!Number.isFinite(at) || at > t || t - at > windowHours * 3600e3) continue;
    const key = `news:t:${it.id}`;
    if (UNCONFIRMED_RE.test(it.text)) { rejected.push({ key, reason: "kesinleşmemiş-ifade" }); continue; }
    const e = sourceEligibility(it, { minTrust });
    if (!e.ok) { rejected.push({ key, reason: e.reason }); continue; }
    const team = typeof it.team === "string" ? it.team.trim() : "";
    const tag = team ? toHashtag(team) : null;
    out.push({ key, kind: "news", at, url: null, title: String(it.text).trim(), summary: "", hashtags: tag ? [tag] : [], team, basis: e.basis, topic: it.text, item: it });
  }
  // Benzer olaylardan biri: sayfası olan önce, sonra en yeni.
  out.sort((a, b) => (Number(Boolean(b.url)) - Number(Boolean(a.url))) || (b.at - a.at));
  const unique = [];
  for (const c of out) if (!unique.some((u) => topicSimilarity(u.topic, c.topic) >= SIMILARITY_THRESHOLD)) unique.push(c);
  unique.sort((a, b) => a.at - b.at);
  return { items: unique, rejected };
}

/** Aynı kalıp art arda tekrarlanmasın: anahtardan seçilen dört başlık kalıbı. */
const BREAKING_TEMPLATES = [
  (team, body) => `🚨 SON DAKİKA${team ? ` | ${team}` : ""}\n${body}`,
  (team, body) => `📌 ${body}`,
  (team, body) => `⚡ ${team ? `${team} | ` : ""}${body}`,
  (team, body) => `🗞️ Gündem${team ? ` | ${team}` : ""}\n${body}`
];

function templateFor(key) {
  let h = 0;
  for (const ch of String(key)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return BREAKING_TEMPLATES[h % BREAKING_TEMPLATES.length];
}

/**
 * Son dakika tweeti: kalıp + haberin kendi cümlesi + (isteğe bağlı) bağlantı +
 * etiketler (#futbolradar her zaman). Bağlantı varsayılan KAPALI: X'te
 * bağlantılı gönderi ~13 kat pahalı.
 */
/** Vefat/yas haberinde "SON DAKİKA"/⚡ gibi heyecanlı kalıp kullanılmaz. */
const SOMBER_RE = /hayatını kaybet|yaşamını yitir|vefat|başsağlığı|cenaze|taziye/i;

function composeBreakingTweet(c, { includeLink = false } = {}) {
  const tpl = SOMBER_RE.test(String(c.title || "")) ? ((team, body) => body) : templateFor(c.key);
  const team = c.team || (c.item && typeof c.item.team === "string" ? c.item.team.trim() : "");
  const tags = [...new Set([...(c.hashtags || []), "#futbolradar"])].join(" ");
  const link = includeLink && c.url ? c.url : "";
  const build = (body) => [tpl(team, body), link, tags].filter(Boolean).join("\n\n");
  const raw = String(c.title).replace(/\s+/g, " ").trim();
  const body = /[.!?…”"»]$/.test(raw) ? raw : `${raw}.`;
  let text = fitText(build, body);
  if (weightedLength(text) > MAX_WEIGHT) text = fitText((b) => [tpl(team, b), link, "#futbolradar"].filter(Boolean).join("\n\n"), body);
  return text;
}

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Telegram (parse_mode HTML): kalın başlık, özet, bağlantı, etiketler. 4096 sınırı. */
function composeNewsTelegram(c) {
  const summary = c.summary.length > 600 ? `${c.summary.slice(0, 597).replace(/\s+\S*$/, "")}…` : c.summary;
  return [
    `📰 <b>${escapeHtml(c.title)}</b>`,
    summary ? escapeHtml(summary) : null,
    `<a href="${escapeHtml(c.url)}">FutbolRadar'da oku →</a>`,
    c.hashtags.length ? escapeHtml(c.hashtags.join(" ")) : null
  ].filter(Boolean).join("\n\n");
}

/** Maç sonucu (X otomatik paylaşımının düz metni) → Telegram HTML. */
function plainToTelegram(text) {
  return escapeHtml(text).replace(/(https:\/\/www\.futbolradar\.com\/\S+)/g, (u) => `<a href="${u}">${u}</a>`);
}

module.exports = { breakingCandidates, composeBreakingTweet, sourceEligibility, topicSimilarity, SIMILARITY_THRESHOLD, BREAKING_CATEGORIES, TICKER_FILE, vocabularyOf, NEWS_FILE, DEFAULT_WINDOW_HOURS, MAX_HASHTAGS, GENERIC, toHashtag, hashtagsFor, newsUrl, newsCandidates, composeNewsTweet, composeNewsTelegram, plainToTelegram, escapeHtml };
