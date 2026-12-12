/**
 * ABD VE İNGİLTERE YAYIN BİLGİSİ — İngilizce "Where to Watch" yüzeyleri için.
 *
 * Kural (Türkiye zinciriyle aynı ilke, services/broadcastSchedule.js):
 *
 *   1. Maç bazında doğrulanmış kayıt varsa (data/broadcast-match-intl.json —
 *      yayıncının o haftaki resmî programından) o maçın kanalı yazılır.
 *   2. Yoksa ligin o ülkedeki hak sahibi (data/broadcast-rights-intl.json)
 *      "Available on X (check local listings)" olarak yazılır.
 *   3. İkisi de yoksa ya da hak satırı doğrulanmamışsa/süresi geçmişse satır
 *      HİÇ çizilmez. Kanal tahmin edilmez, "henüz açıklanmadı" yazılmaz.
 *
 * Kaynak adresleri yalnızca yapılandırma dosyasında durur; sitede görünmez.
 */
const fs = require("node:fs");
const path = require("node:path");
const { resolveCompetitionId, findCompetition } = require("./competitionCatalog.js");
const { sameClub } = require("./superLigTeams.js");
const { istanbulDay } = require("./matchStatus.js");

const ROOT = path.join(__dirname, "..");
const RIGHTS_FILE = path.join(ROOT, "data", "broadcast-rights-intl.json");
const MATCH_FILE = path.join(ROOT, "data", "broadcast-match-intl.json");

const REGIONS = Object.freeze(["us", "uk"]);
const REGION_LABELS = Object.freeze({ us: "US", uk: "UK", tr: "Türkiye" });

/** "Where to Watch" kapsamı — data/competitions.json `id`; sıra sayfadaki sıradır. */
const WATCH_COMPETITION_IDS = Object.freeze([
  "super-lig",
  "premier-league",
  "la-liga",
  "serie-a",
  "bundesliga",
  "ligue-1",
  "sampiyonlar-ligi",
  "avrupa-ligi",
  "konferans-ligi",
  "turkiye-kupasi"
]);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

let cache = null;
function data() {
  if (!cache) {
    cache = {
      rights: readJson(RIGHTS_FILE, { competitions: {} }),
      matches: readJson(MATCH_FILE, { records: [] })
    };
  }
  return cache;
}

/** Testler sabit veriyle çalışabilsin. */
function setData(next) {
  cache = next ? { rights: next.rights || { competitions: {} }, matches: next.matches || { records: [] } } : null;
}

function text(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function present(value) {
  return text(value) !== "";
}

/**
 * Maçın kapsam kimliği. Sağlayıcı lig numarası varsa katalogdaki beklenen
 * numarayla eşleşmek zorunda (Uganda "Premier League"i NBC'yi almaz).
 */
function watchCompetitionId(match) {
  if (!match || typeof match !== "object") return "";
  const id = resolveCompetitionId(match);
  if (!id || !WATCH_COMPETITION_IDS.includes(id)) return "";
  const providerLeagueId = present(match.providerLeagueId) ? text(match.providerLeagueId) : "";
  if (!providerLeagueId) return id;
  const competition = findCompetition(id);
  const expected = competition && competition.providers && competition.providers.apiFootball;
  if (!present(expected)) return id;
  return String(expected) === providerLeagueId ? id : "";
}

function daysBetween(fromIso, now) {
  const from = Date.parse(fromIso);
  if (!Number.isFinite(from)) return Infinity;
  return (now.getTime() - from) / 86400000;
}

/**
 * Lig düzeyi hak satırı — yalnızca doğrulanmış (kaynaklı, tarihli) ve
 * yeniden doğrulama süresi aşılmamış satır döner.
 */
function leagueRights(competitionId, region, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const rights = data().rights || {};
  const row = rights.competitions && rights.competitions[competitionId];
  const entry = row && row[region];
  if (!entry || entry.status !== "verified") return null;
  const channels = (Array.isArray(entry.channels) ? entry.channels : []).map(text).filter(Boolean);
  if (!channels.length) return null;
  const sources = Array.isArray(entry.sources) ? entry.sources.filter((s) => s && /^https:\/\//.test(text(s.url))) : [];
  if (!sources.length || !present(entry.verifiedAt)) return null;
  // Süre aşımı: ayda bir doğrulanmayan satır yayından düşer (bayat bilgi yayınlanmaz).
  const maxAge = Number(rights.maxAgeDays) || 45;
  if (daysBetween(entry.verifiedAt, now) > maxAge) return null;
  return { channels, entry };
}

/** Kulüp adı karşılaştırması: önce sitenin ortak kuralı, sonra sade biçim ("Manchester Utd" = "Manchester United"). */
function plainClub(value) {
  return text(value)
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/&/g, " and ")
    .replace(/\butd\b/g, "united")
    .replace(/\b(fc|afc|cf|sc|ac|ss|as|sk|fk|club|de|calcio)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sameTeam(left, right) {
  if (sameClub(left, right)) return true;
  const a = plainClub(left);
  const b = plainClub(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  return shorter.length >= 5 && ` ${longer} `.includes(` ${shorter} `);
}

/**
 * Kayıt tarihi yayıncının yerel takvimindedir (İngiltere ya da ABD); maçın
 * Türkiye günü, Londra günü ya da New York günüyle eşleşmesi yeterli —
 * 21:00 UK maçı Türkiye'de ertesi gündür.
 */
function matchesRecord(match, record) {
  if (!record || !match) return false;
  const date = text(record.date);
  const days = [istanbulDay(match.kickoff), dayIn(match.kickoff, "Europe/London"), dayIn(match.kickoff, "America/New_York")];
  if (!days.includes(date)) return false;
  return sameTeam(match.homeTeam, record.homeTeam) && sameTeam(match.awayTeam, record.awayTeam);
}

function matchRecord(match, region) {
  const rows = (data().matches && Array.isArray(data().matches.records)) ? data().matches.records : [];
  for (const record of rows) {
    if (!matchesRecord(match, record)) continue;
    const entry = record[region];
    if (!entry) continue;
    const channels = (Array.isArray(entry.channels) ? entry.channels : []).map(text).filter(Boolean);
    if (channels.length && /^https:\/\//.test(text(entry.sourceUrl))) return { channels, entry };
  }
  return null;
}

/**
 * Bir bölge için yayın satırı:
 *   { region, state: "match", channels, text }   — maç bazında doğrulanmış
 *   { region, state: "league", channels, text }  — lig düzeyi hak sahibi
 *   null                                          — satır çizilmez
 */
function regionBroadcast(match, region, options = {}) {
  if (!REGIONS.includes(region)) return null;
  const competitionId = watchCompetitionId(match);
  const specific = matchRecord(match, region);
  if (specific) {
    return { region, state: "match", channels: specific.channels, text: specific.channels.join(" / ") };
  }
  if (!competitionId) return null;
  const league = leagueRights(competitionId, region, options);
  if (!league) return null;
  const label = league.channels.join(" / ");
  return { region, state: "league", channels: league.channels, text: `Available on ${label} (check local listings)` };
}

/** ABD + İngiltere satırları (olmayan bölge dizide yer almaz). */
function intlBroadcasts(match, options = {}) {
  return REGIONS.map((region) => regionBroadcast(match, region, options)).filter(Boolean);
}

/* ---------------- saatler ---------------- */

function formatIn(kickoff, timeZone, hour12) {
  const date = new Date(kickoff);
  if (!present(kickoff) || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(hour12 ? "en-US" : "en-GB", {
    timeZone,
    hour: hour12 ? "numeric" : "2-digit",
    minute: "2-digit",
    hour12
  }).format(date).replace(/ /g, " ");
}

function dayIn(kickoff, timeZone) {
  const date = new Date(kickoff);
  if (!present(kickoff) || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/**
 * Başlama saati dört saat diliminde. Gün Türkiye gününden farklıysa saatin
 * yanına kısa gün adı eklenir ("Sat 11:30 PM PT") — yanlış güne bakılmasın.
 */
function kickoffTimes(kickoff) {
  if (!present(kickoff) || Number.isNaN(new Date(kickoff).getTime())) return null;
  const trDay = dayIn(kickoff, "Europe/Istanbul");
  const withDay = (zone, value) => {
    if (dayIn(kickoff, zone) === trDay) return value;
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }).format(new Date(kickoff));
    return `${weekday} ${value}`;
  };
  return {
    et: `${withDay("America/New_York", formatIn(kickoff, "America/New_York", true))} ET`,
    pt: `${withDay("America/Los_Angeles", formatIn(kickoff, "America/Los_Angeles", true))} PT`,
    uk: `${withDay("Europe/London", formatIn(kickoff, "Europe/London", false))} UK`,
    tr: `${formatIn(kickoff, "Europe/Istanbul", false)} TRT`
  };
}

module.exports = {
  REGIONS,
  REGION_LABELS,
  WATCH_COMPETITION_IDS,
  intlBroadcasts,
  kickoffTimes,
  leagueRights,
  regionBroadcast,
  regionBroadcastMatches: matchesRecord,
  setData,
  watchCompetitionId
};
