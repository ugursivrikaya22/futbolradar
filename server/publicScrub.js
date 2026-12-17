"use strict";

/**
 * VERİ KAYNAĞINI GİZLEME — TEK DÖNÜŞÜM, TEK YER.
 *
 * Sitenin verisi tek bir ücretli sağlayıcıdan geliyor. İç kod, veri dosyaları
 * ve Supabase satırları o sağlayıcının adını kimlik olarak taşımaya devam
 * eder (`source: "<sağlayıcı>"`, `providerIds.<sağlayıcı>` …); bunları her
 * yerde yeniden adlandırmak yüzlerce dosyaya, depolanmış satırlara ve
 * testlere dokunmak demekti. Onun yerine ziyaretçiye giden HER ÇIKTI bu
 * modüldeki aynı, belirlenimci dönüşümden geçer:
 *
 *   • statik çıktı (HTML, istemci JS, sitemap, `veri/` kopyaları) —
 *     scripts/scrub-public-output.mjs, yalnızca Vercel derlemesinin sonunda;
 *   • /api/* yanıtları — server/publicResponse.js.
 *
 * Dönüşüm hem veride hem istemci kodunda aynı olduğu için istemcinin kimlik
 * karşılaştırmaları (`=== "<sağlayıcı>"`, `providerIds.<sağlayıcı>`) yayında
 * nötr adlarla eşleşmeye devam eder: kaynak kod ve testler değişmez, yayında
 * görünen her yer tutarlı biçimde nötrdür.
 *
 *   kimlik (değer/anahtar)  → "veri-merkezi" / veriMerkezi / VERI_MERKEZI
 *   görünen metin           → services/providerName.js künyesi ("lisanslı veri
 *                             sağlayıcı" / "licensed data provider"); sitenin tek
 *                             metin kuralı orada, burada yalnızca geri kalan yazımlar
 *   görsel adresi           → https://www.futbolradar.com/medya/<tür>/<dosya>
 *   sağlayıcı API adresi    → https://www.futbolradar.com/veri-notu.html
 *   /data/<dosya>           → /veri/<dosya>  (nötrleştirilmiş kopya)
 *
 * Bu dosya `server/` altında olduğu için yayında sunulmaz (vercel.json
 * yönlendirmeleri iç klasörleri 404'e gönderir).
 */

const SITE_ORIGIN = "https://www.futbolradar.com";
const SITE_HOST = "www.futbolradar.com";
const IDENTITY = "veri-merkezi";
// Görünen künye services/providerName.js ile aynı (sitenin ortak metin kuralı).
const providerName = require("../services/providerName.js");
const DISPLAY = Object.freeze({
  tr: "lisanslı veri sağlayıcı",
  en: "licensed data provider"
});
const DATA_NOTE_URL = `${SITE_ORIGIN}/veri-notu.html`;

/** Ad ailesi: tire, alt çizgi, boşluklu ya da bitişik her yazım. */
const NAME_CORE = String.raw`(?:api[\s_-]?football|api[\s_-]?sports|rapid[\s_-]?api)`;
/** Denetim için: bu desen bir metinde hâlâ eşleşiyorsa sızıntı var demektir. */
const LEAK_PATTERN = new RegExp(`${NAME_CORE}|api-sports\\.io|api-football\\.com`, "i");
const QUICK_CANDIDATES = ["api", "API", "Api", "APIFOOTBALL", "APISPORTS", "rapid", "Rapid", "RAPID"];

/** Görsel sunucusundaki klasörler → kendi alan adımızdaki kısa yollar. */
const MEDIA_FOLDERS = Object.freeze([
  ["football/teams", "takim"],
  ["football/players", "oyuncu"],
  ["football/leagues", "lig"],
  ["football/coachs", "teknik-direktor"],
  ["football/venues", "stad"],
  ["flags", "bayrak"]
]);
const MEDIA_UPSTREAM_ORIGIN = "https://media.api-sports.io";

function hasCandidate(text) {
  if (typeof text !== "string" || !text) return false;
  for (const candidate of QUICK_CANDIDATES) {
    if (text.includes(candidate)) return LEAK_PATTERN.test(text) || /APIFOOTBALL|APISPORTS|API_FOOTBALL|API_SPORTS/.test(text);
  }
  return false;
}

function containsSourceName(text) {
  return typeof text === "string" && (LEAK_PATTERN.test(text) || /APIFOOTBALL|APISPORTS|API_FOOTBALL|API_SPORTS/.test(text));
}

/** Denetim raporu için eşleşmeleri bağlamıyla döndürür. */
function findSourceNames(text, limit = 5) {
  const out = [];
  if (typeof text !== "string") return out;
  const pattern = new RegExp(`${NAME_CORE}|api-sports\\.io|api-football\\.com|APIFOOTBALL|APISPORTS|API_FOOTBALL|API_SPORTS`, "gi");
  let match;
  while ((match = pattern.exec(text)) && out.length < limit) {
    out.push(text.slice(Math.max(0, match.index - 40), match.index + match[0].length + 40).replace(/\s+/g, " "));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Türkçe ek uyumu: "X'dan" → "veri sağlayıcıdan" (providerName.js ile aynı) */
/* ------------------------------------------------------------------ */

const TR_SUFFIX = [
  [/^(?:d|t)(?:a|e)ki$/i, "veri sağlayıcıdaki"],
  [/^(?:d|t)(?:a|e)n$/i, "veri sağlayıcıdan"],
  [/^(?:d|t)(?:a|e)$/i, "veri sağlayıcıda"],
  [/^y?(?:a|e)$/i, "veri sağlayıcıya"],
  [/^n?(?:ın|in|un|ün)$/i, "veri sağlayıcının"],
  [/^y?(?:ı|i|u|ü)$/i, "veri sağlayıcıyı"],
  [/^y?l(?:a|e)$/i, "veri sağlayıcıyla"],
  [/^(?:d|t)(?:ır|ir|ur|ür)$/i, "veri sağlayıcıdır"]
];

function displayWithSuffix(locale, suffix) {
  const base = DISPLAY[locale] || DISPLAY.tr;
  if (!suffix) return base;
  if (locale === "en") return /^s$/i.test(suffix) ? "the data provider's" : base;
  for (const [pattern, replacement] of TR_SUFFIX) {
    if (pattern.test(suffix)) return replacement;
  }
  return base;
}

/* ------------------------------------------------------------------ */
/* Adresler                                                            */
/* ------------------------------------------------------------------ */

// `/` ya da JSON içinde kaçışlı `\/` ayırıcıları aynı kuralla ele alınır.
const MEDIA_URL = /(https?:)?(\\?\/)\2media\.api-sports\.io(?:\2(football\2(?:teams|players|leagues|coachs|venues)|flags)(?![a-z]))?/gi;
const PROVIDER_URL = /(?:https?:)?(\\?\/)\1(?:[a-z0-9-]+\.)*(?:api-sports\.io|api-football\.com|rapidapi\.com)(?:\\\/|[^\s"'`<>\\)\]}|])*/gi;
const PROVIDER_ANCHOR = /<a\b[^>]*?\bhref\s*=\s*(["'])(?:https?:)?\/\/(?!media\.)(?:[a-z0-9-]+\.)*(?:api-sports\.io|api-football\.com|rapidapi\.com)[^"']*\1[^>]*>([\s\S]*?)<\/a>/gi;
const MEDIA_HINT_LINK = /[ \t]*<link\b[^>]*>[ \t]*(?:\r?\n)?/gi;
const BARE_MEDIA_HOST = /\bmedia\.api-sports\.io\b/gi;
const BARE_PROVIDER_HOST = /\b(?:[a-z0-9-]+\.)*(?:api-sports\.io|api-football\.com|rapidapi\.com)\b/gi;

function mediaFolderFor(upstreamFolder) {
  const normalized = String(upstreamFolder || "").replace(/\\\//g, "/").toLowerCase();
  const hit = MEDIA_FOLDERS.find(([folder]) => folder === normalized);
  return hit ? hit[1] : null;
}

function rewriteMediaUrls(text) {
  return text.replace(MEDIA_URL, (all, protocol, sep, folder) => {
    const mapped = folder ? mediaFolderFor(folder) : null;
    const head = protocol === undefined ? `${sep}${sep}${SITE_HOST}` : `https:${sep}${sep}${SITE_HOST}`;
    return mapped ? `${head}${sep}medya${sep}${mapped}` : `${head}${sep}medya`;
  });
}

function rewriteProviderUrls(text) {
  return text.replace(PROVIDER_URL, (all, sep) => DATA_NOTE_URL.replace(/\//g, sep));
}

function isMediaHintLink(tag) {
  return /\brel\s*=\s*["']?(?:preconnect|dns-prefetch)\b/i.test(tag) && /api-sports\.io|api-football\.com|rapidapi\.com/i.test(tag);
}

/* ------------------------------------------------------------------ */
/* Kimlikler ve görünen ad                                             */
/* ------------------------------------------------------------------ */

// Yalnızca ayraçlı yazımlar ("api-football", "API-Football", "api sports"):
// `"apiFootball"` gibi bitişik yazımlar bir nesne ANAHTARIDIR ve istemci
// kodundaki `providerIds.apiFootball` ile aynı kurala (IDENTIFIER_RULES)
// girmeli, yoksa anahtar ile erişim ayrışır.
const EXACT_IDENTITY = /(\\?["'`])\s*(?:api[\s-]football|api[\s-]sports|rapid[\s-]api)\s*\1/gi;
const IDENTIFIER_RULES = [
  [/APIFOOTBALL|API_FOOTBALL|APISPORTS|API_SPORTS|RAPIDAPI|RAPID_API/g, "VERI_MERKEZI"],
  [/ApiFootball|APIFootball|ApiSports|APISports/g, "VeriMerkezi"],
  [/apiFootball|apiSports|rapidApi/g, "veriMerkezi"],
  [/apifootball|apisports|rapidapi/g, "verimerkezi"],
  [/api_football|api_sports|rapid_api/g, "veri_merkezi"],
  [/api-football|api-sports|rapid-api/g, IDENTITY]
];
const DISPLAY_NAME = new RegExp(`\\b${NAME_CORE}(?:(['’]|&#39;|&#x27;|&apos;|&rsquo;)(\\p{L}+))?`, "giu");
const RESIDUAL = /api.?football|api.?sports|rapid.?api/gi;

/** Statik `/data/<dosya>` başvuruları nötr kopyaya (`/veri/`) çevrilir. */
const DATA_PATH_REF = /(["'`(=]|https?:(?:\\?\/){2}(?:www\.)?futbolradar\.com)(\\?\/)data\2/g;

/**
 * Metni yayına uygun hâle getirir.
 *
 * @param {string} text
 * @param {{ locale?: "tr"|"en", html?: boolean, rewriteDataPaths?: boolean }} [options]
 */
function scrubText(text, options = {}) {
  if (typeof text !== "string" || !text) return text;
  const locale = options.locale === "en" ? "en" : "tr";
  const rewriteDataPaths = options.rewriteDataPaths !== false;
  let out = text;

  if (hasCandidate(out)) {
    if (options.html) {
      out = out.replace(MEDIA_HINT_LINK, (tag) => (isMediaHintLink(tag) ? "" : tag));
      out = out.replace(PROVIDER_ANCHOR, (all, quote, inner) => inner);
    }
    out = rewriteMediaUrls(out);
    out = rewriteProviderUrls(out);
    out = out.replace(BARE_MEDIA_HOST, SITE_HOST);
    out = out.replace(BARE_PROVIDER_HOST, SITE_HOST);
    // Önce kimlikler (tırnak içindeki tam değer, anahtar, küçük harfli etiket):
    // istemci kodu ve veri aynı nötr adı taşısın diye görünen metinden ayrı.
    out = out.replace(EXACT_IDENTITY, (all, quote) => `${quote}${IDENTITY}${quote}`);
    for (const [pattern, replacement] of IDENTIFIER_RULES) out = out.replace(pattern, replacement);
    // Görünen ad: sitenin ortak künye kuralları, sonra onların yakalamadığı yazımlar.
    out = providerName.scrubProviderName(out, locale);
    out = out.replace(DISPLAY_NAME, (all, apostrophe, suffix) => displayWithSuffix(locale, suffix));
    out = out.replace(RESIDUAL, "veri sağlayıcı");
  }

  if (rewriteDataPaths && out.includes("data")) {
    out = out.replace(DATA_PATH_REF, (all, head, sep) => `${head}${sep}veri${sep}`);
  }
  return out;
}

/** Dosya yolundaki adları da aynı kuralla nötrleştirir (`veri/` kopyaları için). */
function scrubPath(relPath) {
  let out = String(relPath || "");
  for (const [pattern, replacement] of IDENTIFIER_RULES) out = out.replace(pattern, replacement);
  return out.replace(RESIDUAL, IDENTITY);
}

/** HTML belgesinin dilini `<html lang>` özniteliğinden okur. */
function htmlLocale(html, relPath = "") {
  const head = String(html || "").slice(0, 2000);
  const lang = head.match(/<html\b[^>]*\blang\s*=\s*["']?([a-z]{2})/i);
  if (lang) return lang[1].toLowerCase() === "en" ? "en" : "tr";
  return /^(?:public\/)?en\//.test(String(relPath).replace(/\\/g, "/")) ? "en" : "tr";
}

/* ------------------------------------------------------------------ */
/* Görsel vekili için yol eşleme                                       */
/* ------------------------------------------------------------------ */

const MEDIA_FILE = {
  takim: /^\d{1,9}\.png$/,
  oyuncu: /^\d{1,9}\.png$/,
  lig: /^\d{1,9}\.png$/,
  "teknik-direktor": /^\d{1,9}\.png$/,
  stad: /^\d{1,9}\.png$/,
  bayrak: /^[a-z]{2}(?:-[a-z]{2,4})?\.svg$/
};

/**
 * `/medya/<tür>/<dosya>` → sağlayıcının görsel adresi. Yalnızca bilinen
 * tür + dosya biçimleri kabul edilir; vekil açık bir yönlendirici olmaz.
 */
function mediaUpstreamUrl(publicPath) {
  const clean = String(publicPath || "")
    .split(/[?#]/)[0]
    .replace(/^\/+/, "")
    .replace(/^api\//, "")
    .replace(/^medya\//, "");
  const parts = clean.split("/").filter(Boolean);
  if (parts.length !== 2) return null;
  const [kind, file] = parts;
  const pattern = MEDIA_FILE[kind];
  if (!pattern || !pattern.test(file)) return null;
  const folder = MEDIA_FOLDERS.find(([, alias]) => alias === kind)[0];
  return `${MEDIA_UPSTREAM_ORIGIN}/${folder}/${file}`;
}

module.exports = {
  DATA_NOTE_URL,
  DISPLAY,
  IDENTITY,
  LEAK_PATTERN,
  MEDIA_FOLDERS,
  SITE_ORIGIN,
  containsSourceName,
  findSourceNames,
  hasCandidate,
  htmlLocale,
  mediaUpstreamUrl,
  scrubPath,
  scrubText
};
