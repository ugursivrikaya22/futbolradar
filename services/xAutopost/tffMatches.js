/**
 * SÜPER LİG MAÇLARI — ÜCRETSİZ RESMÎ KAYNAK (TFF).
 *
 * NEDEN. `data/fixture-calendar.json` içindeki Süper Lig kayıtları 30 Kasım
 * 2026'dan beri yenilenmiyor (ücretli sağlayıcı istekleri durduruldu). Güncel
 * fikstür ve sonuç saatlik TFF eşitlemesinde: `data/super-lig-fixtures.json`
 * (+ goller için `data/tff-match-details.json`). Bu modül onları botun
 * okuduğu maç biçimine çevirir; veri uydurmaz, eksik alan boş kalır.
 */
const { normalizeName } = require("../teamIdentity");

const LEAGUE = "Süper Lig";

function istanbulDay(kickoff) {
  const d = new Date(kickoff);
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Dizindeki `id:ev|dep|gün` anahtarları → "ev-dep-gün". */
function identityIndex(seoIndex) {
  const out = new Map();
  for (const [key, slug] of Object.entries(seoIndex || {})) if (key.startsWith("id:")) out.set(key.slice(3).replace(/\|/g, "-"), slug);
  return out;
}

function toMatches(fixtures, details) {
  const rounds = fixtures && Array.isArray(fixtures.rounds) ? fixtures.rounds : [];
  const byId = (details && details.matches) || {};
  const out = [];
  for (const r of rounds) for (const m of Array.isArray(r.matches) ? r.matches : []) {
    // Saati kesinleşmemiş maç paylaşılmaz (yanlış saat yazılmasın).
    if (!m || !m.id || !m.kickoff || m.fixtureStatus !== "confirmed-date") continue;
    const d = byId[m.id];
    const sameScore = d && d.score && m.score && d.score.home === m.score.home && d.score.away === m.score.away;
    out.push({
      id: m.id, league: LEAGUE, homeTeam: m.homeTeam, awayTeam: m.awayTeam, kickoff: m.kickoff,
      status: m.status, score: m.score || null, venue: m.venue || null, source: "TFF",
      statistics: [], events: sameScore && Array.isArray(d.events) ? d.events : [],
      identity: `${String(m.id).replace(/^tff-tsl-\d+-r\d+-/, "")}-${istanbulDay(m.kickoff)}`
    });
  }
  return out;
}

/** TFF verisi varsa takvimin (bayat) Süper Lig kayıtlarının yerine geçer. */
function mergeSuperLig(calendarMatches, fixtures, details) {
  const tff = toMatches(fixtures, details);
  if (!tff.length) return calendarMatches;
  return [...calendarMatches.filter((m) => normalizeName(m && m.league) !== normalizeName(LEAGUE)), ...tff];
}

module.exports = { toMatches, mergeSuperLig, identityIndex, istanbulDay };
