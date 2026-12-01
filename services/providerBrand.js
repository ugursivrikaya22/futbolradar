/**
 * VERİ SAĞLAYICISININ TİCARİ ADI OKUYUCUYA GİTMEZ.
 *
 * Sitenin onlarca üreticisi ve veri dosyası künye satırlarına sağlayıcının
 * adını yazıyor ("Veri: …", "Source: …", "… kadro uç noktasından
 * senkronlandı"). Hepsini tek tek değiştirmek yerine TEK bir kural kümesi
 * var ve iki yerde uygulanıyor:
 *
 *   • oyuncu sayfası üreticileri (TR + EN) — sayfa yazılmadan önce,
 *   • scripts/scrub-provider-brand.mjs — derlemenin son adımı, bütün site.
 *
 * NE DEĞİŞİR: yalnızca OKUYUCUNUN GÖRDÜĞÜ metin — metin düğümleri ve
 * `title`/`alt`/`aria-label`/`placeholder` öznitelikleri; sağlayıcının
 * sitesine giden bağlantılar (metni ve önündeki etiketle birlikte) düşer. `head: true` verilirse meta
 * açıklamaları ve JSON-LD dizgeleri de temizlenir.
 *
 * NE DEĞİŞMEZ: betikler, satır içi veri, sınıf adları, `data-*` öznitelikleri,
 * adresler ve iç kimlikler ("api-football" sağlayıcı anahtarı kodda yaşamaya
 * devam eder). Bu modül veri KAYNAĞINI değiştirmez, yalnızca etiketini.
 *
 * TAKIM ARMALARI: sağlayıcının görsel sunucusundaki adres, kendi alan
 * adımızdaki yola çevrilir (TEAM_LOGO_PATH). O yol vercel.json'da aynı
 * görsele yönlendirilir ve kenar önbelleğinde tutulur.
 */

const BRAND = "api[-\\s]?(?:football|sports)(?:\\.(?:com|io))?";
const BRAND_RE = new RegExp(BRAND, "i");
const LETTER = "A-Za-zÇĞİÖŞÜçğıöşü";

const TEAM_LOGO_HOST_PREFIX = "https://media.api-sports.io/football/teams/";
// Yol "/teams/<id>." içerir: adresten takım kimliği okuyan mevcut
// ayrıştırıcılar (services/liveStandings.js → idFromLogo) aynen çalışır.
const TEAM_LOGO_PATH = "/logo/teams/";
const SITE_ORIGIN = "https://www.futbolradar.com";

const NOUN = {
  tr: { plain: "veri sağlayıcı", genitive: "veri sağlayıcının", ablative: "veri sağlayıcıdan", dative: "veri sağlayıcıya" },
  en: { plain: "data provider", possessive: "the data provider's" }
};

function capitalizeFirst(value, locale) {
  return value.replace(new RegExp(`^(\\s*)([${LETTER}])`), (match, space, letter) =>
    space + (locale === "en" ? letter.toUpperCase() : letter.toLocaleUpperCase("tr-TR")));
}

/**
 * Tek bir metin parçasını temizler. Marka geçmiyorsa parça AYNEN döner
 * (bayt bayt) — temiz sayfada hiçbir fark oluşmaz.
 */
function scrubProviderBrandText(value, locale) {
  const input = String(value == null ? "" : value);
  if (!BRAND_RE.test(input)) return input;
  const lang = locale === "en" ? "en" : "tr";
  const noun = NOUN[lang];
  let text = input;

  // 1. Düz yazılmış sağlayıcı adresleri.
  text = text.replace(new RegExp(`https?://[^\\s<"']*${BRAND}[^\\s<"']*`, "gi"), "");

  // 2. Doğal cümle kuran sabit kalıplar (en sık geçenler).
  const phrases = [
    // Uç nokta adıyla birlikte yazılmış künye ("X /standings").
    [/API-Football\s+\/[a-z][a-z/-]*/gi, ""],
    [/API-Football kaynaklı sezon istatistikleri/gi, "Doğrulanmış sezon istatistikleri"],
    [/Season statistics sourced from API-Football/gi, "Season statistics from verified records"],
    [/kayıtlı API-Football maçı yok/gi, "kayıtlı maç yok"],
    [/kayıtlı API-Football fikstürü/gi, "kayıtlı fikstür"],
    [/\s*\(API-Football verisi\)/gi, ""],
    [/API-Football sağlayıcısından/gi, "veri sağlayıcısından"],
    [/API-Football kadro uç noktasından senkronlandı\.?/gi, "Kadro kaydından senkronlandı."],
    [/\s*\/\s*API-Football(?![\w-])/gi, ""],
    [/\s*\(API-Football[^)]*\)/gi, ""]
  ];
  for (const [pattern, replacement] of phrases) text = text.replace(pattern, replacement);

  // 3. Künye: "Kaynak: X" tek başınaysa etiketiyle birlikte düşer.
  const label = "(?:Veri kaynağı|Veri kapsamı kaynağı|Veri|Kaynak|Source|Data|Sağlayıcı|Provider)";
  const sep = "(?:·|—|–|\\||•)";
  const end = `(?=\\s*(?:${sep}|[.;,)]|$))`;
  text = text
    .replace(new RegExp(`\\s*${sep}\\s*${label}\\s*:\\s*${BRAND}${end}`, "gi"), "")
    .replace(new RegExp(`${label}\\s*:\\s*${BRAND}\\s*${sep}\\s*`, "gi"), "")
    .replace(new RegExp(`${label}\\s*:\\s*${BRAND}${end}`, "gi"), "");

  // 4. İyelik / hâl ekleri (kesme işareti HTML varlığı olarak da gelebilir).
  const apostrophe = "(?:['’]|&#0?39;|&#x27;|&apos;|&rsquo;)";
  if (lang === "tr") {
    text = text
      .replace(new RegExp(`${BRAND}${apostrophe}n?[ıiuü]n(?![${LETTER}])`, "gi"), noun.genitive)
      .replace(new RegExp(`${BRAND}${apostrophe}[dt][ae]n(?![${LETTER}])`, "gi"), noun.ablative)
      .replace(new RegExp(`${BRAND}${apostrophe}y?[ae](?![${LETTER}])`, "gi"), noun.dative);
  }
  text = text.replace(new RegExp(`${BRAND}${apostrophe}s(?![${LETTER}])`, "gi"), NOUN.en.possessive);

  // 5. Niteleyici kullanım ("X puan satırı", "X standings"): ad düşer.
  //    Cümle başındaysa sonraki kelime büyük harfle başlar.
  text = text.replace(new RegExp(`(^|[.!?:]\\s+|>\\s*)${BRAND}\\s+(?=[${LETTER}/])`, "gi"), (match, lead) => `${lead}\u0000`);
  text = text.replace(new RegExp(`\u0000([${LETTER}])`, "g"), (match, letter) =>
    (lang === "en" ? letter.toUpperCase() : letter.toLocaleUpperCase("tr-TR")));
  text = text.replace(/\u0000/g, "");
  text = text.replace(new RegExp(`${BRAND}\\s+(?=[${LETTER}/])`, "gi"), "");

  // 6. Kalan her geçiş: nötr ad.
  text = text.replace(new RegExp(`(^|[.!?]\\s+)${BRAND}`, "gi"), (match, lead) => lead + capitalizeFirst(noun.plain, lang));
  text = text.replace(new RegExp(BRAND, "gi"), noun.plain);

  // Cümle başına denk gelen nötr ad büyük harfle başlar.
  text = text.replace(/(^\s*|[.!?]\s+)(veri sağlayıcı|the data provider|data provider)/g,
    (match, lead, words) => lead + capitalizeFirst(words, lang));

  // 7. Temizlik: yetim ayraçlar, çift boşluk, boş parantez.
  text = text
    .replace(/\(\s*\)/g, "")
    .replace(new RegExp(`(${sep})\\s*(?:${sep}\\s*)+`, "g"), "$1 ")
    .replace(new RegExp(`^(\\s*)${sep}\\s*`), "$1")
    .replace(new RegExp(`\\s*${sep}(\\s*)$`), "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,;])/g, "$1");

  return text;
}

const TOKEN_RE = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<[^>]+>/gi;
const TEXT_ATTR_RE = /(\s(?:title|alt|aria-label|placeholder)\s*=\s*)(["'])([\s\S]*?)\2/gi;
const META_CONTENT_RE = /(\scontent\s*=\s*)(["'])([\s\S]*?)\2/i;
const PROVIDER_LINK_RE = new RegExp(`^<a\\b[^>]*\\shref\\s*=\\s*["'][^"']*${BRAND}[^"']*["']`, "i");

function documentLocale(html) {
  const match = /<html\b[^>]*\slang\s*=\s*["']?([a-zA-Z-]+)/i.exec(html);
  return match && /^en/i.test(match[1]) ? "en" : "tr";
}

/**
 * Bir HTML belgesini (ya da parçasını) temizler.
 *
 * @param {string} html
 * @param {object} [options]
 * @param {"tr"|"en"} [options.locale]  verilmezse <html lang> okunur
 * @param {boolean} [options.head]      meta açıklamaları + JSON-LD dizgeleri de
 * @param {boolean} [options.teamLogos] takım arması adreslerini kendi yolumuza çevir
 * @returns {string} değişiklik gerekmiyorsa GİRDİNİN KENDİSİ
 */
function scrubProviderBrandHtml(html, options) {
  const settings = options || {};
  let source = String(html == null ? "" : html);
  if (settings.teamLogos && source.includes(TEAM_LOGO_HOST_PREFIX)) {
    source = rewriteTeamLogoUrls(source);
  }
  if (!BRAND_RE.test(source)) return source;

  const locale = settings.locale || documentLocale(source);
  let output = "";
  let cursor = 0;
  let droppingLink = false;
  let stripLeadingSeparator = false;
  const TRAILING_LABEL_RE = /(?:Veri kaynağı|Veri|Kaynak|Source|Data|Sağlayıcı|Provider)\s*:\s*$/i;

  const pushText = (raw) => {
    if (droppingLink) return;
    let text = scrubProviderBrandText(raw, locale);
    if (stripLeadingSeparator && text.trim()) {
      text = text.replace(/^\s*(?:·|—|–|\||•)\s*/, "");
      stripLeadingSeparator = false;
    }
    output += text;
  };

  TOKEN_RE.lastIndex = 0;
  for (let match = TOKEN_RE.exec(source); match; match = TOKEN_RE.exec(source)) {
    pushText(source.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    let token = match[0];

    // Sağlayıcının sitesine giden bağlantı METNİYLE BİRLİKTE düşer; hemen
    // önündeki "Veri:" / "Source:" etiketi ve arkasındaki ayraç da gider.
    if (droppingLink) {
      if (/^<\/a\s*>/i.test(token)) {
        droppingLink = false;
        output = output.replace(TRAILING_LABEL_RE, "");
        stripLeadingSeparator = true;
      }
      continue;
    }
    if (PROVIDER_LINK_RE.test(token)) {
      droppingLink = true;
      continue;
    }

    if (token.startsWith("<!--") || /^<style\b/i.test(token)) {
      output += token;
      continue;
    }
    if (/^<script\b/i.test(token)) {
      // Yalnızca JSON-LD ve yalnızca istenirse: değiştirilen parça tırnak ya
      // da ters eğik çizgi içermediği için JSON geçerli kalır.
      if (settings.head && /^<script\b[^>]*application\/ld\+json/i.test(token) && BRAND_RE.test(token)) {
        const open = token.slice(0, token.indexOf(">") + 1);
        const close = token.slice(token.lastIndexOf("</"));
        token = open + scrubJsonLdStrings(token.slice(open.length, token.length - close.length), locale) + close;
      }
      output += token;
      continue;
    }
    if (BRAND_RE.test(token)) {
      token = token.replace(TEXT_ATTR_RE, (attr, head, quote, value) => head + quote + scrubProviderBrandText(value, locale) + quote);
      if (settings.head && /^<meta\b/i.test(token) && /(?:name|property)\s*=\s*["'](?:description|og:description|twitter:description|og:title|twitter:title)["']/i.test(token)) {
        token = token.replace(META_CONTENT_RE, (attr, head, quote, value) => head + quote + scrubProviderBrandText(value, locale) + quote);
      }
    }
    output += token;
  }
  pushText(source.slice(cursor));
  return output;
}

/** JSON-LD gövdesinde yalnızca DİZGE DEĞERLERİ temizlenir; anahtarlar ve yapı aynen kalır. */
function scrubJsonLdStrings(body, locale) {
  return body.replace(/"((?:[^"\\]|\\.)*)"(\s*:)?/g, (match, value, isKey) => {
    if (isKey || !BRAND_RE.test(value) || /^https?:/i.test(value)) return match;
    return `"${scrubProviderBrandText(value, locale).replace(/["\\]/g, "")}"`;
  });
}

/**
 * Takım arması adresleri: sağlayıcı sunucusu → kendi alan adımız.
 * JSON-LD içinde mutlak (şema mutlak adres ister), diğer her yerde köke göre.
 */
function rewriteTeamLogoUrls(html) {
  const escaped = TEAM_LOGO_HOST_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const prefix = new RegExp(`${escaped}(?=\\d+\\.png)`, "g");
  // JSON kaçışlı yazım (satır içi veri): https:\/\/media…
  const escapedJson = TEAM_LOGO_HOST_PREFIX.replace(/\//g, "\\/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const jsonPrefix = new RegExp(`${escapedJson}(?=\\d+\\.png)`, "g");
  return String(html)
    .replace(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script\s*>/gi, (block) =>
      block.replace(prefix, SITE_ORIGIN + TEAM_LOGO_PATH))
    .replace(prefix, TEAM_LOGO_PATH)
    .replace(jsonPrefix, TEAM_LOGO_PATH.replace(/\//g, "\\/"));
}

/** Tek bir arma adresi (ya da adres olmayan değer) için aynı çeviri. */
function teamLogoUrl(value) {
  const url = String(value == null ? "" : value);
  return url.startsWith(TEAM_LOGO_HOST_PREFIX) && /^\d+\.png$/.test(url.slice(TEAM_LOGO_HOST_PREFIX.length))
    ? TEAM_LOGO_PATH + url.slice(TEAM_LOGO_HOST_PREFIX.length)
    : url;
}

module.exports = {
  SITE_ORIGIN,
  TEAM_LOGO_HOST_PREFIX,
  TEAM_LOGO_PATH,
  containsProviderBrand: (value) => BRAND_RE.test(String(value == null ? "" : value)),
  rewriteTeamLogoUrls,
  scrubProviderBrandHtml,
  scrubProviderBrandText,
  teamLogoUrl
};
