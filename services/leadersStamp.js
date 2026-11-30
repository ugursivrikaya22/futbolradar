/**
 * GOL / ASİST KRALLIĞI — tablonun altındaki kaynak ve "Son güncelleme" satırı.
 *
 * services/standingsStamp.js ile aynı öğe (`<p class="data-stamp"
 * data-resource-updated>`); istemci (data-refresh.js) aynı öğeyi bulup
 * yerinde günceller, çift satır üretmez.
 *
 *   • Gol krallığı TFF'den gelir: "Son güncelleme: … · Kaynak: TFF". Kayıt
 *     `freshness.validUntil` süresini aştıysa (kaynaktan yeni veri alınamadı)
 *     eski liste taze gibi sunulmaz: "Gol krallığı güncelleniyor." yazılır.
 *   • Asist krallığı için ücretsiz ve kullanım koşulu uygun kaynak yok
 *     (`assistsStatus.state === "no-source"`): "Asist krallığı güncelleniyor."
 *     ve listenin en son güncellendiği zaman yazılır.
 */
const { formatStamp } = require("./standingsStamp.js");

const COPY = {
  tr: {
    label: "Son güncelleme: ", source: "Kaynak: TFF", unknown: "bilinmiyor",
    updating: { goals: "Gol krallığı güncelleniyor.", assists: "Asist krallığı güncelleniyor." }
  },
  en: {
    label: "Last updated: ", source: "Source: TFF", unknown: "unknown",
    updating: { goals: "The top scorers list is being updated.", assists: "The assist chart is being updated." }
  }
};

/** @returns {{stale:boolean, updatedAt:string|null, official:boolean}} */
function leadersState(doc, metric, now = Date.now()) {
  const data = doc || {};
  if (metric === "assists") {
    const status = data.assistsStatus || null;
    if (status && status.state === "no-source") return { stale: true, updatedAt: status.updatedAt || null, official: false };
    return { stale: false, updatedAt: data.updatedAt || data.generatedAt || null, official: false };
  }
  const official = data.source === "tff";
  const validUntil = Date.parse((data.freshness && data.freshness.validUntil) || "");
  return {
    stale: official && Number.isFinite(validUntil) && validUntil < now,
    updatedAt: data.updatedAt || data.generatedAt || null,
    official
  };
}

function leadersStampHtml(doc, metric, lang = "tr", now = Date.now()) {
  const copy = COPY[lang] || COPY.tr;
  const state = leadersState(doc, metric, now);
  const stamp = formatStamp(state.updatedAt, lang);
  const time = stamp ? `<time datetime="${stamp.iso}">${stamp.text}</time>` : copy.unknown;
  const parts = [`${state.stale ? `${copy.updating[metric] || copy.updating.goals} ` : ""}${copy.label}${time}`];
  if (state.official) parts.push(copy.source);
  return `<p class="data-stamp" data-resource-updated data-leaders-stamp="${metric}" data-stale="${state.stale ? "true" : "false"}">${parts.join(" · ")}</p>`;
}

module.exports = { leadersStampHtml, leadersState };
