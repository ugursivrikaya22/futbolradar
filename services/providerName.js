"use strict";
/**
 * VERİ SAĞLAYICININ TİCARİ ADI SİTEDE GÖRÜNMEZ.
 *
 * Maç, kadro ve puan verisi lisanslı bir sağlayıcıdan geliyor; ancak
 * sağlayıcının ticari adı okuyucuya gösterilmiyor. Künyeler "lisanslı veri
 * sağlayıcı" / "licensed data provider" olarak yazılır.
 *
 * Bu modül TEK kural kaynağıdır:
 *   • scripts/scrub-provider-name.mjs derlemenin sonunda yayımlanan her
 *     HTML/XML sayfasına ve istemcinin okuduğu JSON'ların görünen
 *     alanlarına uygular;
 *   • api/_utils.js sunucu yanıtlarının görünen alanlarına uygular;
 *   • scripts/test-provider-name.mjs yayımlanan dosyalarda adın kalmadığını
 *     denetler.
 *
 * KİMLİK DEĞERLERİNE DOKUNULMAZ. Kodun sağlayıcıyı tanımak için okuduğu
 * küçük harfli kimlik (`"api-football"`) ve `provider`/`providerName`/
 * `source` gibi alanlar mantık taşıyor; bunlar görünen metin değil.
 * Desenler yalnızca markanın yazılı biçimlerini ("API-Football",
 * "API Football", "API-FOOTBALL") ve sağlayıcının alan adını yakalar.
 */

const BRAND = "(?:API[-\\s]?Football|API-FOOTBALL|Api-Football)";
const APOS = "(?:'|’|&#39;|&#x27;|&apos;)";

const COPY = {
  tr: { full: "lisanslı veri sağlayıcı", short: "veri sağlayıcı" },
  en: { full: "licensed data provider", short: "data provider" }
};

/** Cümlenin ilk harfini büyütür (Türkçe i → İ dahil). */
function capitalize(word, locale) {
  if (!word) return word;
  return word.charAt(0).toLocaleUpperCase(locale === "en" ? "en" : "tr") + word.slice(1);
}

/** Eşleşmenin cümle başında olup olmadığı: metin başı, etiket sonu ya da nokta. */
function atSentenceStart(source, offset) {
  const before = source.slice(Math.max(0, offset - 6), offset);
  if (offset === 0) return true;
  return /(?:^|>|[.!?:]\s|"\s?|\(\s?)$/.test(before) && !/,\s$/.test(before);
}

function rule(pattern, replacement, flags = "g") {
  return { re: new RegExp(pattern, flags), replacement };
}

/** Dile özgü ifade kuralları. Sıra önemli: özel ifadeler genel kuraldan önce. */
const RULES = {
  tr: [
    rule(`FutbolRadar\\s*/\\s*${BRAND}`, "FutbolRadar"),
    rule(`${BRAND}\\s*·\\s*FutbolRadar Player Data Layer`, "Lisanslı veri sağlayıcı · FutbolRadar Player Data Layer"),
    rule(`FutbolRadar Player Data Layer\\s*·\\s*${BRAND}`, "FutbolRadar Player Data Layer · lisanslı veri sağlayıcı"),
    rule(`FutbolRadar ${BRAND} Live API`, "FutbolRadar canlı veri API'si"),
    rule(`Bu kulüp için kayıtlı ${BRAND} maçı yok`, "Bu kulüp için kayıtlı maç yok"),
    rule(`Bu kulüp için kayıtlı ${BRAND} fikstürü`, "Bu kulüp için kayıtlı fikstür"),
    rule(`sezonun ${BRAND} oyuncu listesi`, "sezonun oyuncu listesi (lisanslı veri sağlayıcı)"),
    rule(`${BRAND} puan satırı`, "Puan satırı (lisanslı veri sağlayıcı)"),
    rule(`${BRAND} kadrosu, kayıt`, "Kadro (lisanslı veri sağlayıcı), kayıt"),
    rule(`${BRAND} kadro uç noktasından`, "veri sağlayıcının kadro verisinden"),
    rule(`${BRAND} kadro verisinden`, "veri sağlayıcının kadro verisinden"),
    rule(`${BRAND} oyuncu verisinde`, "oyuncu verisinde"),
    rule(`${BRAND} lig gol ve asist tablosu`, "veri sağlayıcının lig gol ve asist tablosu"),
    rule(`${BRAND} sakatlık/ceza bildirimleri`, "veri sağlayıcının sakatlık/ceza bildirimleri"),
    rule(`${BRAND} tarafından bildirilen`, "veri sağlayıcının bildirdiği"),
    rule(`${BRAND} puanı`, "sağlayıcı puanı"),
    rule(`${BRAND} kaydı`, "sağlayıcı kaydı"),
    rule(`${BRAND} fikstür kimliği`, "Sağlayıcı fikstür kimliği"),
    rule(`${BRAND} kimliği`, "sağlayıcı kimliği"),
    rule(`${BRAND}\\s*(?:/[a-z][a-z/_-]*)`, "lisanslı veri sağlayıcı"),
    rule(`\\(${BRAND}\\)`, "(lisanslı veri sağlayıcı)"),
    rule(`\\(${BRAND} (kaynaklı|verisi)`, "(lisanslı veri sağlayıcı $1"),
    rule(`${BRAND} sağlayıcısından`, "lisanslı veri sağlayıcısından"),
    rule(`${BRAND}${APOS}(?:ın|in|un|ün|nın|nin)`, "veri sağlayıcının"),
    rule(`${BRAND}${APOS}(?:dan|den|tan|ten)`, "veri sağlayıcıdan"),
    rule(`${BRAND}${APOS}(?:da|de|ta|te)`, "veri sağlayıcıda"),
    rule(`${BRAND}${APOS}(?:a|e|ya|ye)\\b`, "veri sağlayıcıya"),
    rule(`${BRAND}${APOS}(?:ı|i|u|ü|yı|yi)\\b`, "veri sağlayıcıyı"),
    rule(`(Veri|Kaynak|Veri kaynağı|Skor/olay kaynağı|kaynak|veriler):\\s*${BRAND}`, "$1: lisanslı veri sağlayıcı"),
    rule(`(veriler) ${BRAND}`, "$1 lisanslı veri sağlayıcıdan"),
    rule(`(<b>|<span>)${BRAND}(</b>|</span>)`, "$1Lisanslı veri sağlayıcı$2")
  ],
  en: [
    rule(`FutbolRadar\\s*/\\s*${BRAND}`, "FutbolRadar"),
    rule(`${BRAND}\\s*·\\s*FutbolRadar Player Data Layer`, "Licensed data provider · FutbolRadar Player Data Layer"),
    rule(`FutbolRadar Player Data Layer\\s*·\\s*${BRAND}`, "FutbolRadar Player Data Layer · licensed data provider"),
    rule(`FutbolRadar ${BRAND} Live API`, "FutbolRadar live data API"),
    rule(`No stored ${BRAND} fixture for this club`, "No stored fixture for this club"),
    rule(`${BRAND} fixtures already stored for this club`, "Fixtures already stored for this club"),
    rule(`${BRAND} player lists for`, "Player lists from the licensed data provider for"),
    rule(`${BRAND} standings, season`, "Standings row (licensed data provider), season"),
    rule(`${BRAND} squad, recorded`, "Squad (licensed data provider), recorded"),
    rule(`The stored ${BRAND} player record`, "The stored player record"),
    rule(`(?:sourced |taken |data )?from ${BRAND}${APOS}s own`, (m) => m.replace(new RegExp(`${BRAND}${APOS}s`), "the data provider's")),
    rule(`(sourced from|data from|from) ${BRAND}`, "$1 a licensed data provider"),
    rule(`against the ${BRAND} record`, "against the data provider's record"),
    rule(`${BRAND}${APOS}s`, "the data provider's"),
    rule(`${BRAND}\\s*(?:/[a-z][a-z/_-]*)`, "licensed data provider"),
    rule(`\\(${BRAND}\\)`, "(licensed data provider)"),
    rule(`(Data|Source|source|Data source):\\s*${BRAND}`, "$1: licensed data provider"),
    rule(`(<b>|<span>)${BRAND}(</b>|</span>)`, "$1Licensed data provider$2")
  ]
};

const GENERIC = new RegExp(BRAND, "g");
const HTML_LINK = /<a\b[^>]*\bhref="https?:\/\/(?:www\.|dashboard\.)?api-football\.com[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
const BARE_DOMAIN = /\b(?:https?:\/\/)?(?:www\.)?api-football\.com\b[^\s"'<)]*/gi;

function normalizeLocale(locale) {
  return String(locale || "tr").toLowerCase().startsWith("en") ? "en" : "tr";
}

function hasProviderName(value) {
  if (typeof value !== "string" || !value) return false;
  GENERIC.lastIndex = 0;
  const found = GENERIC.test(value) || /api-football\.com/i.test(value);
  GENERIC.lastIndex = 0;
  return found;
}

/** Düz metin ya da HTML parçası içindeki sağlayıcı adını nötr künyeyle değiştirir. */
function scrubProviderName(value, locale = "tr") {
  if (!hasProviderName(value)) return value;
  const lang = normalizeLocale(locale);
  const copy = COPY[lang];
  // Sağlayıcının sitesine giden bağlantı açılır: metin kalır, bağlantı gider.
  let out = value.replace(HTML_LINK, "$1");
  for (const { re, replacement } of RULES[lang]) {
    re.lastIndex = 0;
    out = out.replace(re, replacement);
  }
  out = out.replace(GENERIC, (match, offset, source) =>
    atSentenceStart(source, offset) ? capitalize(copy.full, lang) : copy.full
  );
  out = out.replace(BARE_DOMAIN, copy.short);
  // Kural çıktısı cümle başına düştüyse büyük harfle başlasın.
  out = out.replace(/(^|>|[.!?]\s+)(lisanslı veri sağlayıcı|veri sağlayıcının|veri sağlayıcıdan|sağlayıcı puanı|oyuncu verisinde|licensed data provider|the data provider's)/g,
    (all, lead, word) => lead + capitalize(word, lang));
  return out;
}

/** Bir HTML belgesinin dilini <html lang> özniteliğinden okur. */
function htmlLocale(html) {
  const match = /<html\b[^>]*\blang="([^"]+)"/i.exec(String(html || "").slice(0, 2000));
  return normalizeLocale(match ? match[1] : "tr");
}

/** Tam HTML belgesi: dili belgeden okunur. */
function scrubHtmlDocument(html) {
  if (!hasProviderName(html)) return html;
  return scrubProviderName(html, htmlLocale(html));
}

/**
 * JSON değerlerinde YALNIZCA görünen metin alanları temizlenir; kimlik ve
 * mantık alanları (provider, providerName, source, id, url…) korunur.
 */
const DISPLAY_KEYS = new Set([
  "sourceName", "sourceLabel", "attribution", "credit", "label", "note", "notes",
  "name", "title", "text", "description", "summary", "message", "caption",
  "body", "html", "excerpt", "spot", "lead", "headline", "statsSourceLabel",
  "playersSource", "lineupNote", "disclaimer"
]);

/** Dili belirtilmemiş JSON metni için kaba tahmin: Türkçe harf yoksa ve İngilizce bağlaç varsa İngilizce. */
function guessLocale(value, fallback) {
  if (/[çğıöşüÇĞİÖŞÜ]/.test(value)) return "tr";
  if (/\b(?:the|and|from|with|for|of|is|are|was|kept|data|record|distinct)\b/i.test(value)) return "en";
  return fallback;
}

function scrubDisplayFields(value, locale = null, key = "") {
  if (typeof value === "string") {
    locale = locale || guessLocale(value, "tr");
    const baseKey = String(key).replace(/(?:_(?:en|tr)|En|Tr)$/, "");
    return DISPLAY_KEYS.has(key) || DISPLAY_KEYS.has(baseKey) ? scrubProviderName(value, locale) : value;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const out = scrubDisplayFields(item, locale, key);
      if (out !== item) changed = true;
      return out;
    });
    return changed ? next : value;
  }
  if (value && typeof value === "object") {
    let changed = false;
    const next = {};
    for (const [childKey, child] of Object.entries(value)) {
      const childLocale = /(?:^|_)en$|En$/.test(childKey) ? "en" : (/(?:^|_)tr$|Tr$/.test(childKey) ? "tr" : locale);
      const out = scrubDisplayFields(child, childLocale, childKey);
      if (out !== child) changed = true;
      next[childKey] = out;
    }
    return changed ? next : value;
  }
  return value;
}

module.exports = {
  hasProviderName,
  scrubProviderName,
  scrubHtmlDocument,
  scrubDisplayFields,
  htmlLocale,
  DISPLAY_KEYS
};
