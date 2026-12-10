/**
 * RESMÎ YAYIN SEÇİMİ DUYURULARINDAN MAÇ BAZINDA KANAL OKUMA.
 *
 * Desteklenen biçim ("broadcast-selections"): Premier League'in resmî
 * "fixture amendments / broadcast selections" haberleri ve yayıncı basın
 * bültenleri aynı satır kalıbını kullanır:
 *
 *   Saturday 12 December
 *   12:30 Leeds v Spurs (TNT Sports)
 *   20:00 Everton v Coventry (Sky Sports)
 *
 * ABD bültenlerinde saat "12:30 p.m. ET" biçiminde ve kanal satır sonunda
 * olabilir: "Tottenham v. Arsenal, 11:30 a.m. ET, USA Network". İki kalıp da
 * okunur. Okunamayan satır ATLANIR — kanal tahmin edilmez.
 */
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Resmî metinlerdeki kısa adlar → sitenin kullandığı kulüp adı. */
export const SHORT_NAMES = Object.freeze({
  "spurs": "Tottenham Hotspur",
  "tottenham": "Tottenham Hotspur",
  "man utd": "Manchester United",
  "man united": "Manchester United",
  "man city": "Manchester City",
  "wolves": "Wolverhampton Wanderers",
  "forest": "Nottingham Forest",
  "nott'm forest": "Nottingham Forest",
  "newcastle": "Newcastle United",
  "west ham": "West Ham United",
  "brighton": "Brighton & Hove Albion",
  "leeds": "Leeds United",
  "villa": "Aston Villa",
  "palace": "Crystal Palace",
  "bournemouth": "AFC Bournemouth",
  "coventry": "Coventry City",
  "ipswich": "Ipswich Town",
  "leicester": "Leicester City",
  "sunderland": "Sunderland"
});

export function canonicalTeam(name) {
  const clean = String(name || "").replace(/\s+/g, " ").replace(/[.,;*†]+$/, "").trim();
  return SHORT_NAMES[clean.toLowerCase()] || clean;
}

function htmlToLines(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&rsquo;/g, "'")
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function parseDayHeading(line, year) {
  const match = line.match(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/i)
    || line.match(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+([a-z]+)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?$/i);
  if (!match) return null;
  let day;
  let monthName;
  let y = year;
  if (/^\d/.test(match[1])) {
    day = Number(match[1]); monthName = match[2]; if (match[3]) y = Number(match[3]);
  } else {
    monthName = match[1]; day = Number(match[2]); if (match[3]) y = Number(match[3]);
  }
  const month = MONTHS.findIndex((m) => m.startsWith(monthName.toLowerCase().slice(0, 3)));
  if (month < 0 || !day) return null;
  return `${y}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function splitChannels(raw) {
  return String(raw || "")
    .split(/\s*(?:,|\/|&| and )\s*/i)
    .map((part) => part.trim())
    .filter((part) => part && part.length <= 40 && !/^(?:live|tbc|tba)$/i.test(part));
}

/**
 * Metinden { day, homeTeam, awayTeam, channels } listesi. `day` başlıktaki
 * yerel tarih (İngiltere/ABD takvimi); `year` başlıkta yıl yoksa kullanılır.
 */
export function parseBroadcastSelections(html, { year } = {}) {
  const lines = htmlToLines(html);
  const out = [];
  let day = null;
  for (const line of lines) {
    const heading = parseDayHeading(line, year);
    if (heading) { day = heading; continue; }
    if (!day) continue;
    // UK: "12:30 Leeds v Spurs (TNT Sports)"
    let m = line.match(/^(\d{1,2}[:.]\d{2})\s+(.+?)\s+v\.?\s+(.+?)\s*\(([^)]+)\)\s*$/i);
    if (m) {
      const channels = splitChannels(m[4]);
      if (channels.length) out.push({ day, time: m[1].replace(".", ":"), homeTeam: canonicalTeam(m[2]), awayTeam: canonicalTeam(m[3]), channels });
      continue;
    }
    // US: "Tottenham v. Arsenal, 11:30 a.m. ET, USA Network"
    m = line.match(/^(.+?)\s+v\.?\s+(.+?),\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s*ET,\s*(.+)$/i);
    if (m) {
      const channels = splitChannels(m[4]);
      if (channels.length) out.push({ day, time: m[3], homeTeam: canonicalTeam(m[1]), awayTeam: canonicalTeam(m[2]), channels });
    }
  }
  return out;
}
