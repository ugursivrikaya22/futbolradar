/**
 * SAĞLAYICI MARKASI KULLANICIYA GÖRÜNMEZ.
 *
 * Maç, puan tablosu ve oyuncu verisi ücretli bir sağlayıcıdan gelir; ancak
 * sitenin hiçbir görünür metninde, erişilebilirlik etiketinde, meta
 * açıklamasında veya görsel adresinde sağlayıcının adı / alan adı geçmez.
 * Bu modül tek yerden iki iş yapar:
 *
 *   1. `localizeProviderMediaUrl` / `localizeProviderMediaDeep`
 *      Kulüp ve lig logolarının sağlayıcı CDN adresini kendi
 *      `/assets/logos/...` yolumuza çevirir. Dosyalar depoda
 *      (assets/logos/teams/<id>.png); depoda olmayan bir kimlik için
 *      vercel.json'daki yeniden yazma kuralı aynı yolu sunar.
 *
 *   2. `neutralizeProviderHtml`
 *      Üretilmiş HTML'deki "Veri: API-Football", "Source: API-Football",
 *      "kaynak: api-football" gibi künyeleri kaldırır; cümle içindeki
 *      sağlayıcı adını nötr "sağlayıcı / provider" ifadesine çevirir ve
 *      sağlayıcının sitesine giden bağlantıları açar. <script> blokları
 *      (JSON-LD hariç) ve <style> blokları değiştirilmez.
 *
 * Kodun iç tanımlayıcıları (provider: "api-football", PROVIDER_NAME vb.)
 * değişmez; yalnızca kullanıcıya giden çıktı nötrleştirilir.
 * Bekçi testi: scripts/test-provider-branding.mjs.
 */

const MEDIA_HOST_PATTERN = /https?:\/\/media(?:-\d+)?\.api-sports\.io\/football\/(teams|leagues)\/(\d+)\.png/g;
const PRECONNECT_PATTERN = /<link\b[^>]*\bhref="https?:\/\/media(?:-\d+)?\.api-sports\.io\/?"[^>]*>\s*/gi;

/**
 * Kulüp ve lig logoları kendi alan adımızdaki /assets/logos/... yolundan
 * sunulur. Oyuncu fotoğrafları ve bayraklar bu kapsamda değildir (istemci
 * tarafındaki fotoğraf ana makine izin listesi onları doğrular).
 */
function localizeProviderMediaUrl(value) {
  if (typeof value !== "string" || value.indexOf("api-sports.io") === -1) return value;
  return value.replace(MEDIA_HOST_PATTERN, (_, kind, id) => `/assets/logos/${kind}/${id}.png`);
}

function localizeProviderMediaDeep(value, depth = 0) {
  if (depth > 40) return value;
  if (typeof value === "string") return localizeProviderMediaUrl(value);
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const out = localizeProviderMediaDeep(item, depth + 1);
      if (out !== item) changed = true;
      return out;
    });
    return changed ? next : value;
  }
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    let next = null;
    for (const [key, item] of Object.entries(value)) {
      const out = localizeProviderMediaDeep(item, depth + 1);
      if (out !== item) {
        if (!next) next = { ...value };
        next[key] = out;
      }
    }
    return next || value;
  }
  return value;
}

const NAME = "API[-\\u2011 ]?Football";
const APOS = "(?:['\\u2019]|&#0?39;|&#x27;|&apos;|&rsquo;)";
const SEP = "\\s*(?:·|&middot;|\\||—|–|-)\\s*";
const LABELS_TR = "Veri|Kaynak|Skor\\/olay kaynağı|Veri kaynağı";
const LABELS_EN = "Data|Source|Data source";
const LABELS = `${LABELS_TR}|${LABELS_EN}`;

function upperFirst(text, locale) {
  if (!text) return text;
  const first = text.charAt(0);
  return (locale === "en" ? first.toUpperCase() : first.toLocaleUpperCase("tr-TR")) + text.slice(1);
}

/** Yalnızca düz metin parçası (etiket dışı) veya öznitelik değeri üzerinde çalışır. */
function neutralizeProviderText(text, locale = "tr") {
  if (!text || !/api[-‑ ]?football|api-sports/i.test(text)) return text;
  const en = locale === "en";
  const brand = "FutbolRadar";
  let out = text;
  const re = (source, flags = "gi") => new RegExp(source, flags);

  // Metnin tamamı yalnızca sağlayıcı adıysa (şerit/rozet künyesi) → marka.
  if (re(`^\\s*${NAME}\\s*$`, "i").test(out)) return out.replace(re(NAME), brand);
  out = out.replace(re(`${NAME}\\s+(sağlayıcı)`), "veri $1");
  // Ortak kaynak/künye birleşimleri.
  out = out.replace(re(`${brand}\\s*\\/\\s*${NAME}`), brand);
  out = out.replace(re(`${NAME}${SEP}(${brand}[^<"]*)`), "$1");
  out = out.replace(re(`(${brand}[^<"·]*?)${SEP}${NAME}\\b`), "$1");
  out = out.replace(re(`\\s*(?:—|–|-)\\s*(?:source|kaynak)\\s*:\\s*${NAME}`), "");

  // "Veri: API-Football · …" → "…"  (künye bir sonraki ifadeye bağlanıyorsa tamamen düşer)
  out = out.replace(re(`(?:^|(?<=[>\\s(]))(?:${LABELS})\\s*:\\s*${NAME}(?:\\s*\\/[\\w/-]+)?(?:${SEP}\\/[\\w/?=&;.-]+(?:\\s*·\\s*\\/[\\w/?=&;.-]+)*)?${SEP}`), "");
  // "… · Veri: API-Football" (sondaki künye)
  out = out.replace(re(`${SEP}(?:${LABELS})\\s*:\\s*${NAME}(?:\\s*\\/[\\w/-]+)?(?=\\s*(?:[.)]?\\s*$|[.)]?\\s*<))`), "");
  // "Kaynak: API-Football puan tablosu" → "Kaynak: Puan tablosu"
  out = out.replace(re(`((?:${LABELS}|[\\p{L} ]{2,30}))\\s*:\\s*${NAME}(?:${APOS}\\p{L}+)?\\s+(\\p{Ll})`, "giu"),
    (_, label, next) => `${label}: ${upperFirst(next, locale)}`);
  // Tek başına künye: "Veri: API-Football", "Source: api-football" → marka
  out = out.replace(re(`((?:${LABELS}))\\s*:\\s*${NAME}(?:\\s*\\/[\\w/-]+)?`), `$1: ${brand}`);
  // "API-Football /standings" gibi uç nokta künyeleri
  out = out.replace(re(`${NAME}\\s*\\/[a-z][\\w/-]*`), brand);
  // Parantez içi açıklamalar
  out = out.replace(re(`\\(\\s*${NAME}\\s+(?:kaynaklı|verisi)\\s*,\\s*`), "(");
  out = out.replace(re(`\\s*\\(\\s*${NAME}(?:\\s+(?:kaynaklı|verisi|data))?\\s*\\)`), "");
  out = out.replace(re(`\\s*\\(\\s*([^()]*?)${SEP}?${NAME}\\s*\\)`), (_, inner) => (inner.trim() ? ` (${inner.trim()})` : ""));
  // Kalıp cümleler
  out = out.replace(re(`(?:Season statistics )?sourced from ${NAME}\\.?`), en ? "Verified season statistics." : "Doğrulanmış sezon istatistikleri.");
  out = out.replace(re(`${NAME} kaynaklı sezon istatistikleri\\.?`), "Doğrulanmış sezon istatistikleri.");
  out = out.replace(re(`${NAME}${APOS}(?:dan|den|tan|ten)\\s+alınır`), "sağlayıcı verisinden alınır");

  // Kalan her geçiş: nötr ifade (iyelik ekleriyle birlikte)
  out = out.replace(re(`(^|[>\\s"'(\\[]|[.!?:]\\s)?(${NAME})(${APOS}(?:s|ın|in|un|ün|nın|nin|nun|nün|dan|den|tan|ten|a|e|ya|ye|da|de|ta|te))?`),
    (all, before = "", _name, suffix = "", offset, whole) => {
      const start = before === "" || /^[>"'(\[]$/.test(before) || /[.!?:]\s$/.test(before)
        || (/^\s$/.test(before) && /^\s*$/.test(whole.slice(0, offset)));
      const s = suffix.replace(new RegExp(`^${APOS}`), "").toLowerCase();
      let word;
      if (en) {
        word = s === "s" ? "the data provider's" : "provider";
      } else {
        const map = { "ın": "sağlayıcının", in: "sağlayıcının", un: "sağlayıcının", "ün": "sağlayıcının", "nın": "sağlayıcının", nin: "sağlayıcının", nun: "sağlayıcının", "nün": "sağlayıcının",
          dan: "sağlayıcıdan", den: "sağlayıcıdan", tan: "sağlayıcıdan", ten: "sağlayıcıdan", a: "sağlayıcıya", e: "sağlayıcıya", ya: "sağlayıcıya", ye: "sağlayıcıya",
          da: "sağlayıcıda", de: "sağlayıcıda", ta: "sağlayıcıda", te: "sağlayıcıda" };
        word = map[s] || "sağlayıcı";
      }
      return before + (start ? upperFirst(word, locale) : word);
    });
  out = out.replace(/api-sports(?:\.io)?/gi, en ? "provider" : "sağlayıcı");
  out = out.replace(/\b(?:the )?provider provider\b/gi, "provider").replace(/sağlayıcı sağlayıcı/gi, "sağlayıcı");
  return out;
}

const VISIBLE_ATTRS = /(\s(?:title|aria-label|alt|placeholder|data-tooltip)=")([^"]*)(")/gi;
const META_CONTENT = /(<meta\s+(?:name|property)="(?:description|og:description|twitter:description|og:title|twitter:title|og:image:alt|twitter:image:alt)"\s+content=")([^"]*)(")/gi;
const PROVIDER_HOST = "https?:\\/\\/(?:[\\w-]+\\.)*api-(?:football\\.com|sports\\.io)";
const PROVIDER_LINK_ITEM = new RegExp(`<li\\b[^>]*>(?:(?!<\\/li>)[\\s\\S])*?href="${PROVIDER_HOST}[^"]*"(?:(?!<\\/li>)[\\s\\S])*?<\\/li>`, "gi");
const PROVIDER_LINK = new RegExp(`<a\\b[^>]*href="${PROVIDER_HOST}[^"]*"[^>]*>([\\s\\S]*?)<\\/a>`, "gi");

function neutralizeMarkup(fragment, locale) {
  let html = fragment.replace(PROVIDER_LINK_ITEM, "").replace(PROVIDER_LINK, "$1");
  html = html.replace(META_CONTENT, (_, a, value, b) => a + neutralizeProviderText(value, locale) + b);
  // Etiketlerin içindeki görünür öznitelikler; etiket dışındaki metin.
  return html.replace(/(<[^>]*>)|([^<]+)/g, (all, tag, text) => {
    if (tag) return /api[-‑ ]?football|api-sports/i.test(tag) ? tag.replace(VISIBLE_ATTRS, (_, a, v, b) => a + neutralizeProviderText(v, locale) + b) : tag;
    return neutralizeProviderText(text, locale);
  });
}

function detectLocale(html) {
  const m = /<html\b[^>]*\blang="([a-z]{2})/i.exec(html);
  return m && m[1].toLowerCase() === "en" ? "en" : "tr";
}

/** Tüm HTML belgesi: logolar yerelleşir, görünür sağlayıcı adı nötrleşir. */
function neutralizeProviderHtml(html, options = {}) {
  if (typeof html !== "string" || !/api[-‑ ]?football|api-sports/i.test(html)) return html;
  const locale = options.locale || detectLocale(html);
  let out = localizeProviderMediaUrl(html);
  if (!/media(?:-\d+)?\.api-sports\.io\/[a-z]/i.test(out)) out = out.replace(PRECONNECT_PATTERN, "");
  if (!/api[-‑ ]?football|api-sports/i.test(out)) return out;
  // <script>/<style> blokları korunur; JSON-LD yalnızca metin değerleri için işlenir.
  const parts = out.split(/(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->)/gi);
  return parts.map((part, index) => {
    if (index % 2 === 0) return neutralizeMarkup(part, locale);
    if (/^<script\b[^>]*type="application\/ld\+json"/i.test(part)) {
      return part.replace(/"((?:[^"\\]|\\.)*)"/g, (all, value) => {
        if (!/api[-‑ ]?football/i.test(value) || /^https?:/i.test(value)) return all;
        return `"${neutralizeProviderText(value, locale)}"`;
      });
    }
    return part;
  }).join("");
}

/** Görünür bir sağlayıcı izi kaldıysa örnekleri döndürür (test ve doğrulama için). */
function findVisibleProviderMentions(html) {
  if (typeof html !== "string" || !/api[-‑ ]?football|api-sports/i.test(html)) return [];
  const body = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, "");
  const found = [];
  const textRe = />([^<]*(?:api[-‑ ]?football|api-sports)[^<]*)</gi;
  const attrRe = /\s(?:title|aria-label|alt|content|placeholder|src|srcset|href)="([^"]*(?:api[-‑ ]?football|api-sports)[^"]*)"/gi;
  let m;
  while ((m = textRe.exec(body))) found.push(m[1].trim().slice(0, 160));
  while ((m = attrRe.exec(body))) {
    // Oyuncu fotoğrafları/bayraklar ve bunlar için ön bağlantı görünür metin değildir.
    if (/^https?:\/\/media(?:-\d+)?\.api-sports\.io(?:\/?$|\/football\/players\/|\/flags\/)/i.test(m[1].trim())) continue;
    found.push(m[1].trim().slice(0, 160));
  }
  return found;
}

module.exports = {
  localizeProviderMediaUrl,
  localizeProviderMediaDeep,
  neutralizeProviderText,
  neutralizeProviderHtml,
  findVisibleProviderMentions
};
