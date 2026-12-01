/**
 * VERİ SAĞLAYICININ ADI OKURA GÖSTERİLMEZ.
 *
 * Sayfalarda "API-Football" adı kaynak etiketi, künye, açıklama ve meta
 * açıklaması olarak görünüyordu (manşet şeridi, oyuncu radarı, kulüp ve
 * oyuncu sayfaları, istatistik sayfaları ...). Okura gösterilen kaynak
 * "FutbolRadar"dır. Bu modül YALNIZCA görünen metni değiştirir:
 *
 *   - etiketler arasındaki metin düğümleri,
 *   - görünen öznitelikler: title, aria-label, alt, placeholder ve
 *     <meta name|property="…description…" content="…">,
 *   - sağlayıcının sitesine giden bağlantılar düz metne çevrilir.
 *
 * <script>, <style>, yorumlar, href/src/data-* öznitelikleri ve JSON-LD
 * DOKUNULMAZ — davranış ve veri kimlikleri aynı kalır.
 */

const PROVIDER = /api[- ]football/i;

/** Önce anlamı bozulmasın diye tam ifadeler, sonra genel değişim. */
const PHRASES = [
  [/API-Football\s*·\s*FutbolRadar Player Data Layer/g, "FutbolRadar Player Data Layer"],
  [/FutbolRadar Player Data Layer\s*·\s*API-Football/g, "FutbolRadar Player Data Layer"],
  [/FutbolRadar\s*\/\s*API-Football/g, "FutbolRadar"],
  [/FutbolRadar maç verisi \(API-Football kaynaklı, /g, "FutbolRadar maç verisi ("],
  [/API-Football \(sitenin maç verisi sağlayıcısı\)/g, "FutbolRadar maç verisi"],
  [/API-Football \(sitenin puan tablosu verisi\)/g, "FutbolRadar puan tablosu verisi"],
  [/API-Football — takım kadroları \(sitenin \/api\/squad ve \/api\/teams verisi\)/g, "FutbolRadar takım kadroları"],
  [/\(API-Football verisi\)/g, "(FutbolRadar verisi)"],
  [/API-Football kadro uç noktasından senkronlandı\./g, "FutbolRadar kadro verisinden senkronlandı."],
  [/API-Football sağlayıcısından/g, "FutbolRadar veri akışından"],
  [/API-Football \/standings/g, "FutbolRadar puan tablosu"],
  [/API-Football \/players\/squads/g, "FutbolRadar kadro verisi"],
  [/Ratings are the provider's own measurement \(API-Football\)/g, "Ratings are the data provider's own measurement"],
  [/Dereceler sağlayıcı ölçümüdür \(API-Football\)/g, "Dereceler veri sağlayıcının kendi ölçümüdür"],
  [/api[- ]football/gi, "FutbolRadar"],
  // Değişimden doğan tekrar: "FutbolRadar · FutbolRadar", "FutbolRadar / FutbolRadar".
  [/FutbolRadar(?:\s*[·\/—-]\s*FutbolRadar)+/g, "FutbolRadar"]
];

export function scrubProviderText(text) {
  const value = String(text);
  if (!PROVIDER.test(value)) return value;
  return PHRASES.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), value);
}

const VISIBLE_ATTRS = /(\s(?:title|aria-label|alt|placeholder)=")([^"]*)(")/gi;
const META_DESCRIPTION = /^<meta\b[^>]*\b(?:name|property)="(?:description|og:description|twitter:description|og:title|twitter:title)"/i;
const PROVIDER_LINK = /<a\b[^>]*\bhref="https?:\/\/(?:www\.)?api-football\.com[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

function scrubTag(tag) {
  if (!PROVIDER.test(tag)) return tag;
  let out = tag.replace(VISIBLE_ATTRS, (all, start, value, end) => `${start}${scrubProviderText(value)}${end}`);
  if (META_DESCRIPTION.test(out)) {
    out = out.replace(/(\scontent=")([^"]*)(")/i, (all, start, value, end) => `${start}${scrubProviderText(value)}${end}`);
  }
  return out;
}

/**
 * HTML belgesinde görünen sağlayıcı adını değiştirir. Değişiklik yoksa
 * girdiyi aynen döndürür.
 */
export function scrubProviderHtml(html) {
  const source = String(html);
  if (!PROVIDER.test(source)) return source;
  const unlinked = source.replace(PROVIDER_LINK, (all, inner) => inner);
  // script/style/yorum blokları olduğu gibi kalır; geri kalan etiket ve metin parçalarına bölünür.
  const parts = unlinked.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>)/i);
  return parts.map((part, index) => {
    if (!part) return part;
    if (index % 2 === 0) return scrubProviderText(part); // metin düğümü
    if (/^<(script|style)\b/i.test(part) || part.startsWith("<!--")) return part;
    return scrubTag(part);
  }).join("");
}
