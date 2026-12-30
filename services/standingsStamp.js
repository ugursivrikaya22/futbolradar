/**
 * Süper Lig tablosunun altındaki "Son güncelleme" satırı (TR/EN), statik
 * üretim için. Zaman, data/league-standings.json["super-lig"].updatedAt
 * (TFF senkronunun çalıştığı an) alanından gelir ve Türkiye saatiyle yazılır.
 * İstemci tarafı (data-refresh.js) aynı `data-resource-updated` öğesini
 * bulup yerinde günceller; yani iki yol çift satır üretmez.
 */
const COPY = {
  tr: { label: "Son güncelleme: ", suffix: " TSİ", locale: "tr-TR", source: "Kaynak: TFF", updating: "Puan durumu güncelleniyor." },
  en: { label: "Last updated: ", suffix: " TRT", locale: "en-GB", source: "Source: TFF", updating: "Standings are being updated." }
};

/**
 * BAYAT TABLO TAZE GİBİ SUNULMAZ. Tablo bu süreden uzun zamandır
 * yenilenemediyse (kaynaktan veri gelmiyor) satır "Puan durumu
 * güncelleniyor." diye başlar; son güncelleme zamanı yine yazılır.
 * Eşik services/dataStaleness.js ile aynı (48 saat). İstemci
 * (data-refresh.js → stamp) aynı kuralı uygular.
 */
const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

function isStaleStandings(updatedAt, now = Date.now()) {
  const time = Date.parse(updatedAt || "");
  return Number.isFinite(time) && now - time > STALE_AFTER_MS;
}

function formatStamp(iso, lang) {
  const date = new Date(iso || "");
  if (!Number.isFinite(date.getTime())) return null;
  const copy = COPY[lang] || COPY.tr;
  return {
    iso: date.toISOString(),
    text: date.toLocaleString(copy.locale, { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) + copy.suffix
  };
}

function standingsStampHtml(updatedAt, lang, source, now = Date.now()) {
  const copy = COPY[lang] || COPY.tr;
  const stamp = formatStamp(updatedAt, lang);
  if (!stamp) return "";
  const stale = isStaleStandings(updatedAt, now);
  return `<p class="data-stamp" data-resource-updated${stale ? ' data-stale="true"' : ""}>${stale ? `${copy.updating} ` : ""}${copy.label}<time datetime="${stamp.iso}">${stamp.text}</time> ${source === "tff" ? `· ${copy.source}` : ""}</p>`.replace(" </p>", "</p>");
}

/**
 * TABLO + DAMGA, TEK KARAR. Tablo 48 saatten eskiyse eski satırlar HİÇ
 * basılmaz; yerine yalnızca "Puan durumu güncelleniyor. Son güncelleme: …"
 * satırı kalır. Taze ise tablo ve altında damga. Tarih bilinmiyorsa tablo
 * damgasız basılır (eski davranış). Tarayıcı tarafında data-refresh.js aynı
 * kuralı uygular (bayat damganın üstündeki tabloyu gizler).
 */
function standingsTableBlock(tableHtml, updatedAt, lang, source, now = Date.now()) {
  const stamp = standingsStampHtml(updatedAt, lang, source, now);
  if (stamp && isStaleStandings(updatedAt, now)) return stamp;
  return `${tableHtml || ""}${stamp}`;
}

module.exports = { STALE_AFTER_MS, formatStamp, isStaleStandings, standingsStampHtml, standingsTableBlock };
