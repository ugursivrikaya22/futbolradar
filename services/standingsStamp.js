/**
 * Süper Lig tablosunun altındaki "Son güncelleme" satırı (TR/EN), statik
 * üretim için. Zaman, data/league-standings.json["super-lig"].updatedAt
 * (TFF senkronunun çalıştığı an) alanından gelir ve Türkiye saatiyle yazılır.
 * İstemci tarafı (data-refresh.js) aynı `data-resource-updated` öğesini
 * bulup yerinde günceller; yani iki yol çift satır üretmez.
 */
const COPY = {
  tr: { label: "Son güncelleme: ", suffix: " TSİ", locale: "tr-TR", source: "Kaynak: TFF" },
  en: { label: "Last updated: ", suffix: " TRT", locale: "en-GB", source: "Source: TFF" }
};

function formatStamp(iso, lang) {
  const date = new Date(iso || "");
  if (!Number.isFinite(date.getTime())) return null;
  const copy = COPY[lang] || COPY.tr;
  return {
    iso: date.toISOString(),
    text: date.toLocaleString(copy.locale, { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) + copy.suffix
  };
}

function standingsStampHtml(updatedAt, lang, source) {
  const copy = COPY[lang] || COPY.tr;
  const stamp = formatStamp(updatedAt, lang);
  if (!stamp) return "";
  return `<p class="data-stamp" data-resource-updated>${copy.label}<time datetime="${stamp.iso}">${stamp.text}</time> ${source === "tff" ? `· ${copy.source}` : ""}</p>`.replace(" </p>", "</p>");
}

module.exports = { formatStamp, standingsStampHtml };
