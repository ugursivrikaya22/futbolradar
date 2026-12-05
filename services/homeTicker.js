/**
 * ANA SAYFA KAYAN YAZISI (data/ticker.json) — KURAL KATMANI.
 *
 * Sitenin üst şeridindeki "Son Dakika" bandından (data/news-ticker.json,
 * services/newsTicker.js) AYRI bir bileşen. O bant 72 saatlik raf ömrüyle
 * saatlik otomatik işler tarafından yeniden yazılır; burada ise haftalarca
 * geçerli kalan, elle girilen transfer/gündem notları (tescil dönemi
 * tarihleri, FIFA tescil yasakları) tutulur ve otomatik hiçbir iş bu dosyaya
 * yazmaz. Belge: docs/ticker.md.
 *
 * Kurallar:
 *   • Zorunlu alanlar: id, text, date (ISO, saat dilimli), category,
 *     sourceUrl (http/https), sourceName. Eksik ya da hatalı öğe banda
 *     GİRMEZ ve testte kırmızı yanar (scripts/test-home-ticker.mjs).
 *   • category ∈ transfer | mac | haber | iddia.
 *   • category "iddia" (Transfer Radarı söylentisi): metin "iddia" sözcüğünü
 *     taşımalı (ör. "Fanatik'in iddiasına göre …") ve expiresAt ZORUNLU, en
 *     fazla date + 72 saat. Söylenti kesin bilgi gibi bantta kalamaz.
 *   • sourceUrl alan adı services/sourceLinks.js beyaz listesinde olmalı.
 *   • url isteğe bağlı; verilirse site içi olmalı ("/..." ya da
 *     futbolradar.com). Dış bağlantı yalnızca kaynak künyesidir.
 *   • breaking isteğe bağlı (boolean). true ise öğe kırmızı "Son dakika"
 *     vurgusuyla ve listenin başında basılır; yalnızca resmî kaynağı olan
 *     gerçekten acil gelişmeler için kullanılır, mutlaka expiresAt taşır.
 *   • expiresAt isteğe bağlı; geçmişse öğe gizlenir. Geleceğe tarihli `date`
 *     (yanlış giriş) reddedilir.
 */
const fs = require("node:fs");
const path = require("node:path");
const { hostOf, isAllowedSourceHost, isSiteHost } = require("./sourceLinks.js");
const {
  STRIP_MAX_AGE_MS,
  applyStripRules,
  fold,
  stripExpiresAt
} = require("./tickerFreshness.js");

const DATA_PATH = path.join(process.cwd(), "data", "ticker.json");
const CATEGORIES = Object.freeze({
  transfer: "Transfer",
  mac: "Maç",
  haber: "Haber",
  iddia: "İddia"
});
const MAX_ITEMS = 16;
/** Söylenti (category "iddia") en fazla 72 saat bantta kalır. */
const RUMOUR_MAX_AGE_MS = 72 * 60 * 60 * 1000;
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
/** Saat farkı / ufak giriş hataları için tolerans: tarih en fazla 1 saat ileride olabilir. */
const FUTURE_TOLERANCE_MS = 60 * 60 * 1000;

function readTickerFile(file = DATA_PATH) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(parsed && parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

function isInternalUrl(value) {
  const url = String(value || "");
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  if (/^https?:\/\//i.test(url)) return isSiteHost(hostOf(url));
  return false;
}

/** Bir öğenin sorunlarını döner; boş dizi = geçerli. `now` yalnızca tarih denetimi için. */
function validateTickerEntry(item, options = {}) {
  const nowMs = Number.isFinite(options.now) ? options.now : Date.now();
  const errors = [];
  if (!item || typeof item !== "object") return ["öğe nesne değil"];
  for (const key of ["id", "text", "date", "category", "sourceUrl", "sourceName"]) {
    if (typeof item[key] !== "string" || !item[key].trim()) errors.push(`${key} eksik`);
  }
  if (errors.length) return errors;
  if (!/^[a-z0-9-]+$/.test(item.id)) errors.push("id yalnızca küçük harf, rakam ve tire içermeli");
  if (item.text.length > 160) errors.push("text 160 karakteri aşıyor");
  if (!Object.prototype.hasOwnProperty.call(CATEGORIES, item.category)) errors.push(`category geçersiz: ${item.category}`);
  if (!ISO_WITH_ZONE.test(item.date) || !Number.isFinite(Date.parse(item.date))) errors.push("date saat dilimli ISO 8601 olmalı");
  else if (Date.parse(item.date) > nowMs + FUTURE_TOLERANCE_MS) errors.push("date gelecekte");
  if (!/^https?:\/\//i.test(item.sourceUrl)) errors.push("sourceUrl http(s) olmalı");
  else if (!isAllowedSourceHost(hostOf(item.sourceUrl))) errors.push(`sourceUrl alan adı beyaz listede değil: ${hostOf(item.sourceUrl)}`);
  if (item.url !== undefined && item.url !== null && item.url !== "" && !isInternalUrl(item.url)) errors.push("url site içi olmalı");
  if (item.breaking !== undefined && typeof item.breaking !== "boolean") errors.push("breaking boolean olmalı");
  if (item.breaking === true && !item.expiresAt) errors.push("breaking öğe expiresAt taşımalı");
  if (item.category === "iddia") {
    if (!/iddia/.test(fold(item.text))) errors.push("iddia öğesinin metni 'iddia' sözcüğünü taşımalı");
    if (item.breaking === true) errors.push("iddia öğesi breaking olamaz");
    if (!item.expiresAt) errors.push("iddia öğesi expiresAt taşımalı");
    else if (ISO_WITH_ZONE.test(item.date) && ISO_WITH_ZONE.test(item.expiresAt)
      && Date.parse(item.expiresAt) - Date.parse(item.date) > RUMOUR_MAX_AGE_MS) errors.push("iddia öğesi en fazla 72 saat yayında kalabilir");
  }
  if (item.en !== undefined && item.en !== null) {
    if (typeof item.en !== "object") errors.push("en nesne olmalı");
    else {
      if (typeof item.en.text !== "string" || !item.en.text.trim()) errors.push("en.text eksik");
      else if (item.en.text.length > 160) errors.push("en.text 160 karakteri aşıyor");
      if (item.en.url !== undefined && item.en.url !== null && item.en.url !== "") {
        if (!isInternalUrl(item.en.url)) errors.push("en.url site içi olmalı");
        else if (!/^(?:\/|https?:\/\/(?:www\.)?futbolradar\.com\/)en(?:\/|$)/i.test(item.en.url)) errors.push("en.url İngilizce sayfa (/en/...) olmalı");
      }
    }
  }
  if (item.expiresAt !== undefined && item.expiresAt !== null && item.expiresAt !== "") {
    if (!ISO_WITH_ZONE.test(item.expiresAt) || !Number.isFinite(Date.parse(item.expiresAt))) errors.push("expiresAt saat dilimli ISO 8601 olmalı");
    else if (ISO_WITH_ZONE.test(item.date) && Date.parse(item.expiresAt) < Date.parse(item.date)) errors.push("expiresAt, date'ten önce");
  }
  return errors;
}

function isExpired(item, nowMs) {
  if (!item || !item.expiresAt) return false;
  const expires = Date.parse(item.expiresAt);
  return Number.isFinite(expires) && expires <= nowMs;
}

/**
 * Banda girecek öğeler: geçerli + süresi dolmamış + id tekil + SON 48 SAATTE
 * yayımlanmış (services/tickerFreshness.js), en yeni önce, en fazla
 * MAX_ITEMS. Oynanmış maçın ön izlemesi (`options.matches` verilirse) düşer.
 * Yeterli yeni öğe yoksa bant DAHA AZ öğe taşır; eskiyle doldurulmaz.
 * Dönen öğelerin `expiresAt` alanı şeritten düşme anıdır (yayım + 48 saat ile
 * kendi bitişinin erkeni): home-ticker.js sayfa açıkken de bunu uygular.
 * Geçersiz öğeler `rejected` içinde gerekçesiyle döner; pencere dışında
 * kalanlar `stale` içinde (hata değil, yalnızca şeritte değil).
 */
function selectHomeTickerItems(items, options = {}) {
  const nowMs = Number.isFinite(options.now) ? options.now : Date.now();
  const limit = Number.isFinite(options.limit) ? options.limit : MAX_ITEMS;
  const seen = new Set();
  const rejected = [];
  const active = [];
  for (const item of Array.isArray(items) ? items : []) {
    const errors = validateTickerEntry(item, { now: nowMs });
    if (!errors.length && seen.has(item.id)) errors.push("id yinelenmiş");
    if (errors.length) {
      rejected.push({ id: item && item.id, errors });
      continue;
    }
    seen.add(item.id);
    if (isExpired(item, nowMs)) continue;
    active.push(item);
  }
  const strip = applyStripRules(active, {
    now: nowMs,
    matches: options.matches,
    atOf: (item) => item.date
  });
  const fresh = strip.items.map((item) => {
    const previewEnd = strip.previewExpiry.get(item);
    const end = stripExpiresAt(item.date, previewEnd && (!item.expiresAt || Date.parse(previewEnd) < Date.parse(item.expiresAt)) ? previewEnd : item.expiresAt);
    return end ? { ...item, expiresAt: end } : { ...item };
  });
  // Son dakika (breaking) öğeleri önce, sonra en yeni önce.
  fresh.sort((left, right) => (Number(right.breaking === true) - Number(left.breaking === true))
    || (Date.parse(right.date) - Date.parse(left.date)));
  return {
    items: fresh.slice(0, limit),
    rejected,
    stale: strip.dropped.map((row) => ({ id: row.item.id, reason: row.reason }))
  };
}

/**
 * MEVCUT HABER AKIŞINDAN TRANSFER RADARI ÖĞELERİ.
 *
 * Bant yalnızca elle girilen data/ticker.json ile beslendiğinde haftalarca
 * aynı (ve bayatlamış) notları taşıyordu. Artık sitenin ZATEN topladığı,
 * kaynağı belli ve son 48 saatte yayımlanmış transfer haberleri de girer:
 *
 *   • data/news-ticker.json → category "transfer-rumour" (açık RSS'ten ya da
 *     editörden; kaynak adı + bağlantısı kayıtta). "iddia" olarak basılır.
 *   • data/transfers.json   → status "confirmed" + sourceUrl.
 *   • data/news.json        → status "verified", kategori "Transfer", sayfası
 *     olan haber; kaynak bağlantısı `sources` listesinden.
 *
 * Hiçbir metin üretilmez ya da çevrilmez: Türkçe metin kaynağın/editörün
 * cümlesidir, İngilizce metin yalnızca kayıtta `en` alanı varsa eklenir.
 * Ücretli API çağrısı yok; yalnızca depodaki dosyalar okunur.
 */
function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function listOf(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) if (payload && Array.isArray(payload[key])) return payload[key];
  return [];
}

function slugId(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function plusWindow(date) {
  const ms = Date.parse(date);
  return Number.isFinite(ms) ? new Date(ms + STRIP_MAX_AGE_MS).toISOString() : undefined;
}

function isoOf(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function feedTransferItems(options = {}) {
  const rootDir = options.root || process.cwd();
  const nowMs = Number.isFinite(options.now) ? options.now : Date.now();
  const recent = (date) => {
    const ms = Date.parse(date);
    return Number.isFinite(ms) && ms <= nowMs + 60 * 60 * 1000 && nowMs - ms <= STRIP_MAX_AGE_MS;
  };
  const out = [];

  // 1) Transfer iddiaları (küratörlü/RSS gündem dosyası).
  const curated = listOf(readJsonFile(path.join(rootDir, "data", "news-ticker.json")), "items");
  for (const row of curated) {
    if (!row || row.category !== "transfer-rumour" || !row.source || !row.source.url) continue;
    if (!recent(row.timestamp)) continue;
    const text = String(row.text || "").trim();
    if (!text || !/iddia/.test(fold(text))) continue;
    const enText = row.en && String(row.en.text || "").trim();
    out.push({
      id: `feed-${slugId(row.id)}`,
      text,
      url: "/transfer-radari.html",
      date: isoOf(row.timestamp),
      category: "iddia",
      sourceUrl: row.source.url,
      sourceName: row.source.publisher || row.source.name,
      expiresAt: plusWindow(row.timestamp),
      ...(enText ? { en: { text: /\b(rumou?r|claim|report|eye|linked|want)/i.test(enText) ? enText : `Report: ${enText}`, url: "/en/transfer-radari.html" } } : {})
    });
  }

  // 2) Kesinleşen transferler.
  const transfers = listOf(readJsonFile(path.join(rootDir, "data", "transfers.json")), "transfers");
  for (const row of transfers) {
    if (!row || String(row.status || "").toLowerCase() !== "confirmed") continue;
    if (!row.playerName || !row.toTeam || !row.sourceUrl || !recent(row.date)) continue;
    const date = /T/.test(String(row.date)) ? row.date : `${row.date}T12:00:00+03:00`;
    out.push({
      id: `feed-transfer-${slugId(`${row.playerName}-${row.toTeam}`)}`,
      text: `${row.playerName}, ${row.toTeam} kadrosuna katıldı`,
      url: "/super-lig-transferleri-2026-2027.html",
      date: isoOf(date),
      category: "transfer",
      sourceUrl: row.sourceUrl,
      sourceName: row.sourceName || hostOf(row.sourceUrl),
      en: { text: `${row.playerName} joins ${row.toTeam}`, url: "/en/transfer-radari.html" }
    });
  }

  // 3) Doğrulanmış transfer haberleri (kendi haber sayfamız + birincil kaynak).
  const news = listOf(readJsonFile(path.join(rootDir, "data", "news.json")), "news", "items");
  for (const row of news) {
    if (!row || String(row.status || "").toLowerCase() !== "verified") continue;
    if (!/transfer/i.test(String(row.category || "")) || !row.title || !recent(row.publishedAt)) continue;
    const slug = String(row.slug || "").trim();
    if (!slug || !fs.existsSync(path.join(rootDir, "haber", `${slug}.html`))) continue;
    const source = (Array.isArray(row.sources) ? row.sources : [])
      .find((entry) => entry && /^https?:\/\//i.test(String(entry.url || "")) && isAllowedSourceHost(hostOf(entry.url)) && !isSiteHost(hostOf(entry.url)));
    if (!source) continue;
    const rumour = /iddia/.test(fold(row.title));
    const enTitle = row.en && String(row.en.title || "").trim();
    const enPage = fs.existsSync(path.join(rootDir, "en", "news", `${slug}.html`));
    out.push({
      id: `feed-news-${slugId(slug)}`,
      text: row.title,
      url: `/haber/${slug}`,
      date: isoOf(row.publishedAt),
      category: rumour ? "iddia" : "transfer",
      sourceUrl: source.url,
      sourceName: source.name || hostOf(source.url),
      expiresAt: plusWindow(row.publishedAt),
      ...(enTitle && enPage ? { en: { text: enTitle, url: `/en/news/${slug}.html` } } : {})
    });
  }

  return out.filter((item) => item.date && item.text.length <= 160);
}

/** Elle girilen notlar + akıştan gelen transfer haberleri (id ve metin tekil). */
function homeTickerCandidates(options = {}) {
  const rootDir = options.root || process.cwd();
  const manual = readTickerFile(path.join(rootDir, "data", "ticker.json"));
  const seen = new Set(manual.map((item) => fold(item && item.text)));
  const feed = feedTransferItems(options).filter((item) => {
    const key = fold(item.text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...manual, ...feed];
}

/**
 * İngilizce sayfanın öğeleri: YALNIZCA İngilizce metni (`en.text`) olanlar.
 * Metin İngilizce, bağlantı İngilizce sayfa (`en.url`, yoksa Transfer Radar
 * İngilizce sayfası). Türkçe madde İngilizce şeride geçmez.
 */
/**
 * AYNI HABER ŞERİTTE İKİ KEZ GÖRÜNMEZ. Aynı kimlik ya da aynı metin (büyük/küçük
 * harf, boşluk ve noktalama farkı gözetilmeden) ikinci kez gelirse ilk kayıt
 * kalır. İngilizce şeritte karşılaştırma İngilizce metin üzerinden yapılır.
 */
function tickerTextKey(value) {
  return String(value || "").toLocaleLowerCase("en").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function dedupeTickerItems(items) {
  const ids = new Set();
  const texts = new Set();
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue;
    const id = String(item.id || "");
    const key = tickerTextKey(item.text);
    if ((id && ids.has(id)) || (key && texts.has(key))) continue;
    if (id) ids.add(id);
    if (key) texts.add(key);
    out.push(item);
  }
  return out;
}

function englishHomeTickerItems(items) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && item.en && typeof item.en.text === "string" && item.en.text.trim())
    .map((item) => ({ ...item, text: item.en.text.trim(), url: item.en.url || "/en/transfer-radari.html", lang: "en" }));
}

module.exports = {
  CATEGORIES,
  DATA_PATH,
  MAX_ITEMS,
  RUMOUR_MAX_AGE_MS,
  isExpired,
  englishHomeTickerItems,
  dedupeTickerItems,
  feedTransferItems,
  homeTickerCandidates,
  isInternalUrl,
  readTickerFile,
  selectHomeTickerItems,
  validateTickerEntry
};
