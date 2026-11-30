/**
 * PUAN DURUMU TAZELİK KURALI — TEK YER.
 *
 * Sitedeki her puan tablosu (maç sayfası, ana sayfa, puan durumu sayfaları,
 * takım puan sayfaları, /api/standings) aynı iki şeyi yapar:
 *
 *   1. Tablonun altına "Son güncelleme: <tarih saat>" yazar.
 *   2. Tablo 48 saatten eskiyse satırları GÖSTERMEZ; yerine
 *      "Puan durumu güncelleniyor." yazar. Eski tablo, doğru tablo gibi
 *      okunur — 6 Kasım'da takılan tablonun 30 Kasım'daki derbi sayfasında
 *      "10 maç" göstermesi tam olarak buydu.
 *
 * "Son güncelleme" = tablonun resmî kaynaktan en son BAŞARIYLA okunduğu an
 * (league-standings.json içindeki `updatedAt`). Milli maç arası gibi
 * maç oynanmayan haftalarda tablo değişmez ama okuma sürdükçe taze sayılır.
 *
 * Tarayıcı tarafı aynı kuralı site.js ve data-refresh.js içinde uygular
 * (statik sayfa derlendikten sonra da yaşlanır); eşik orada da 48 saattir ve
 * scripts/test-official-standings.mjs iki değerin aynı kaldığını denetler.
 */

const MAX_AGE_HOURS = 48;
const MAX_AGE_MS = MAX_AGE_HOURS * 60 * 60 * 1000;
const TIME_ZONE = "Europe/Istanbul";

const COPY = {
  tr: { updated: "Son güncelleme", stale: "Puan durumu güncelleniyor.", suffix: "" },
  en: { updated: "Last updated", stale: "Standings are being updated.", suffix: " TRT" }
};

function copyFor(locale) {
  return locale === "en" ? COPY.en : COPY.tr;
}

function parseTime(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : null;
}

/** Tarih yoksa ya da 48 saatten eskiyse true. */
function isStandingsStale(updatedAt, now = Date.now()) {
  const time = parseTime(updatedAt);
  if (time === null) return true;
  return now - time > MAX_AGE_MS;
}

/** "30 Kasım 2026 22:05" (TR) / "30 November 2026 22:05 TRT" (EN), İstanbul saati. */
function formatStandingsUpdatedAt(updatedAt, locale = "tr") {
  const time = parseTime(updatedAt);
  if (time === null) return "";
  const parts = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "tr-TR", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(new Date(time));
  const get = (type) => (parts.find((part) => part.type === type) || {}).value || "";
  return `${get("day")} ${get("month")} ${get("year")} ${get("hour")}:${get("minute")}${copyFor(locale).suffix}`;
}

/** "Son güncelleme: 30 Kasım 2026 22:05" — tarih yoksa boş dizge. */
function standingsUpdatedLine(updatedAt, locale = "tr") {
  const formatted = formatStandingsUpdatedAt(updatedAt, locale);
  return formatted ? `${copyFor(locale).updated}: ${formatted}` : "";
}

function standingsStaleText(locale = "tr") {
  return copyFor(locale).stale;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/**
 * Tablonun altındaki damga. `data-standings-updated-at` niteliği tarayıcı
 * tarafındaki 48 saat korumasının okuduğu değerdir (site.js).
 */
function standingsStampHtml(updatedAt, locale = "tr", className = "muted-copy") {
  const line = standingsUpdatedLine(updatedAt, locale);
  if (!line) return "";
  const iso = new Date(parseTime(updatedAt)).toISOString();
  return `<p class="${escapeHtml(className)}" data-resource-updated data-standings-stamp><time datetime="${escapeHtml(iso)}">${escapeHtml(line)}</time></p>`;
}

/** Eski tablo yerine basılan not. */
function standingsStaleHtml(locale = "tr", className = "muted-copy") {
  return `<p class="${escapeHtml(className)}" data-standings-stale>${escapeHtml(standingsStaleText(locale))}</p>`;
}

module.exports = {
  MAX_AGE_HOURS,
  MAX_AGE_MS,
  TIME_ZONE,
  formatStandingsUpdatedAt,
  isStandingsStale,
  standingsStaleHtml,
  standingsStaleText,
  standingsStampHtml,
  standingsUpdatedLine
};
