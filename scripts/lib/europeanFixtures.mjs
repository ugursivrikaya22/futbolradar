/**
 * AVRUPA FİKSTÜRÜ — SAF KURALLAR (ağ yok, dosya yok).
 *
 * İki ücretsiz kaynak, tek takvim:
 *
 *   football-data.org (v4, ücretsiz plan)  BİRİNCİL. Premier Lig, La Liga,
 *       Bundesliga, Serie A, Ligue 1 ve Şampiyonlar Ligi; kesin UTC saat,
 *       durum, skor. "TIMED" = saat kesin, "SCHEDULED" = gün belli, saat
 *       kesinleşmedi.
 *   openfootball/football.json (CC0)       YEDEK. 5 büyük lig. Saatler
 *       yerel ve çoğu maçta yok ya da yer tutucu (Premier Lig "Cmt 15:00");
 *       bu yüzden yedekten gelen HER satır "saat kesinleşmedi" (TBD) girer:
 *       sayfada saat basılmaz, site haritasına alınmaz. Yalnızca birincil
 *       kaynağın vermediği maçlar için kullanılır.
 *
 * LİG EŞLEŞMESİ ANAHTARI. Bir lig sezonunda bir ev–deplasman eşleşmesi TEK
 * kez oynanır. `providerIds.leaguePair` = "premier-league:2026-27:arsenal|chelsea"
 * iki kaynakta da aynıdır; tarih sonradan değişse de (erteleme, TV seçimi)
 * sicildeki kayıt yeni adres açmadan aynı maça bağlanır.
 *
 * Veri kaynağının adı sayfalarda görünmez; buradaki `source` alanları
 * yalnızca iç kayıttır.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { normalizeKey } = require("../../services/competitionCatalog.js");
const { sameClub } = require("../../services/superLigTeams.js");
const MATCH_FACTS = require("./europeanMatchFacts.json");

/** competitionId → kaynak kodları. Kodlar data/competitions.json ile aynı. */
export const EUROPEAN_COMPETITIONS = Object.freeze({
  "premier-league": { footballData: "PL", openfootball: "en.1", openfootballTimeZone: "Europe/London", league: "Premier League", domestic: true },
  "la-liga": { footballData: "PD", openfootball: "es.1", league: "La Liga", domestic: true },
  bundesliga: { footballData: "BL1", openfootball: "de.1", league: "Bundesliga", domestic: true },
  "serie-a": { footballData: "SA", openfootball: "it.1", league: "Serie A", domestic: true },
  "ligue-1": { footballData: "FL1", openfootball: "fr.1", league: "Ligue 1", domestic: true },
  // Şampiyonlar Ligi ücretli sağlayıcıdan gelir (scripts/sync-uefa-cup-fixtures.mjs):
  // football-data'dan da çekilirse aynı maç takvime iki kez girerdi. Kod,
  // satır dönüştürücüsü ve eşleme testleri için kalır; eşitleme bu ligi atlar.
  "sampiyonlar-ligi": { footballData: "CL", openfootball: null, league: "UEFA Champions League", domestic: false, paidProvider: true }
});

export const SOURCE_FOOTBALL_DATA = "football-data";
export const SOURCE_OPENFOOTBALL = "openfootball";
const OWN_SOURCES = new Set([SOURCE_FOOTBALL_DATA, SOURCE_OPENFOOTBALL]);

export const PAST_WINDOW_DAYS = 3;
export const FUTURE_WINDOW_DAYS = 35;
const DAY_MS = 86400000;

/** Türkiye sabit UTC+3: ISO anını takvimin "+03:00" biçimine çevirir. */
export function toIstanbulIso(value) {
  const ms = Date.parse(String(value || ""));
  if (!Number.isFinite(ms)) return null;
  const local = new Date(ms + 3 * 3600000).toISOString().slice(0, 19);
  return `${local}+03:00`;
}

export function istanbulDayOf(value) {
  const iso = toIstanbulIso(value);
  return iso ? iso.slice(0, 10) : null;
}

/** "2026-12-12" → "2026-27" (sezon temmuzda başlar). */
export function seasonOf(day) {
  const [year, month] = String(day || "").split("-").map(Number);
  if (!year || !month) return null;
  const start = month >= 7 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function leaguePairKey(competitionId, season, homeTeam, awayTeam) {
  if (!competitionId || !season || !homeTeam || !awayTeam) return null;
  return `${competitionId}:${season}:${normalizeKey(homeTeam)}|${normalizeKey(awayTeam)}`;
}

/* ------------------------------------------------------------------ */
/* TAKIM ADI                                                            */
/* ------------------------------------------------------------------ */

const AFFIXES = new Set(["fc", "afc", "cf", "sc", "ac", "as", "ss", "ssc", "us", "cfc", "bc", "calcio", "club", "de", "sv", "tsg", "fsv", "rc", "rcd", "ud", "sd", "ca", "osc", "ogc", "sco", "aj", "es", "sk", "fk", "1"]);
function stripped(name) {
  return normalizeKey(name).split("-").filter((token) => token && !AFFIXES.has(token) && !/^\d{2,4}$/.test(token)).join(" ");
}

/**
 * Kaynak adı → sitenin kanonik adı. Önce tablo (birebir), sonra ek temizliği
 * + `sameClub` ile ligin bilinen adları. Bulunamazsa null: ad UYDURULMAZ.
 */
export function createTeamResolver(table) {
  const leagues = (table && table.leagues) || {};
  const exact = new Map();
  const knownByLeague = new Map();
  for (const [competitionId, rows] of Object.entries(leagues)) {
    const known = new Set();
    for (const [source, canonical] of Object.entries(rows || {})) {
      exact.set(`${competitionId}|${normalizeKey(source)}`, canonical);
      exact.set(`*|${normalizeKey(source)}`, canonical);
      known.add(canonical);
    }
    knownByLeague.set(competitionId, [...known]);
  }
  const allKnown = [...new Set([...knownByLeague.values()].flat())];
  return function resolve(name, competitionId, extraKnown = []) {
    const value = String(name || "").trim();
    if (!value) return null;
    const hit = exact.get(`${competitionId}|${normalizeKey(value)}`) || exact.get(`*|${normalizeKey(value)}`);
    if (hit) return hit;
    const pool = [...(knownByLeague.get(competitionId) || allKnown), ...extraKnown];
    const bare = stripped(value);
    const byStripped = pool.filter((candidate) => stripped(candidate) === bare);
    if (byStripped.length === 1) return byStripped[0];
    const fuzzy = pool.filter((candidate) => sameClub(candidate, value) || (bare && sameClub(candidate, bare)));
    return fuzzy.length === 1 ? fuzzy[0] : null;
  };
}

/* ------------------------------------------------------------------ */
/* KAYNAK SATIRI → TAKVİM SATIRI                                        */
/* ------------------------------------------------------------------ */

const FD_STATUS = Object.freeze({
  SCHEDULED: "SCHEDULED", TIMED: "SCHEDULED", IN_PLAY: "LIVE", PAUSED: "HALFTIME", LIVE: "LIVE",
  FINISHED: "FINISHED", AWARDED: "AWARDED", POSTPONED: "POSTPONED", SUSPENDED: "INTERRUPTED", CANCELLED: "CANCELLED"
});

function baseRow({ competitionId, kickoff, homeTeam, awayTeam, fetchedAt }) {
  const meta = EUROPEAN_COMPETITIONS[competitionId];
  const day = istanbulDayOf(kickoff);
  return {
    id: `${normalizeKey(homeTeam)}-${normalizeKey(awayTeam)}-${day}`,
    league: meta.league,
    competitionId,
    kickoff,
    time: kickoff.slice(11, 16),
    homeTeam,
    awayTeam,
    venue: null,
    referee: null,
    live: false,
    fetchedAt,
    dataStatus: "provider",
    needsReview: false,
    resource: "matches"
  };
}

/**
 * football-data v4 maç nesnesi → takvim satırı. Takım adı çözülemezse
 * `{ skipped }` döner (satır yazılmaz).
 */
export function fromFootballData(match, competitionId, { resolveTeam, fetchedAt }) {
  const meta = EUROPEAN_COMPETITIONS[competitionId];
  if (!meta || !match || !match.utcDate) return { skipped: "invalid" };
  const domestic = meta.domestic;
  const pickName = (team) => {
    const resolved = resolveTeam(team && team.name, domestic ? competitionId : "*") || resolveTeam(team && team.shortName, domestic ? competitionId : "*");
    if (resolved) return resolved;
    // Avrupa kupasında 5 lig dışındaki kulüp: kısa ad (ör. "Bodø/Glimt").
    // Lig maçında bilinmeyen ad kabul edilmez.
    return domestic ? null : String((team && (team.shortName || team.name)) || "").trim() || null;
  };
  const homeTeam = pickName(match.homeTeam);
  const awayTeam = pickName(match.awayTeam);
  if (!homeTeam || !awayTeam) {
    return { skipped: "unknown-team", detail: `${match.homeTeam && match.homeTeam.name} - ${match.awayTeam && match.awayTeam.name}` };
  }
  const kickoff = toIstanbulIso(match.utcDate);
  if (!kickoff) return { skipped: "invalid-date" };
  const providerStatus = String(match.status || "").toUpperCase();
  const status = FD_STATUS[providerStatus] || "SCHEDULED";
  const full = (match.score && match.score.fullTime) || {};
  const half = (match.score && match.score.halfTime) || {};
  const num = (value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));
  const season = seasonOf(istanbulDayOf(kickoff));
  const row = {
    ...baseRow({ competitionId, kickoff, homeTeam, awayTeam, fetchedAt }),
    round: num(match.matchday),
    stage: match.stage || null,
    // "SCHEDULED" football-data'da gün belli, saat KESİN DEĞİL demektir.
    providerStatus: providerStatus === "SCHEDULED" ? "TBD" : providerStatus,
    kickoffConfirmed: providerStatus !== "SCHEDULED",
    status,
    score: {
      home: num(full.home), away: num(full.away),
      halftimeHome: num(half.home), halftimeAway: num(half.away)
    },
    venue: match.venue || MATCH_FACTS.venues[homeTeam] || null,
    referee: (domestic && MATCH_FACTS.referees[leaguePairKey(competitionId, season, homeTeam, awayTeam)]) || null,
    source: SOURCE_FOOTBALL_DATA,
    providerName: SOURCE_FOOTBALL_DATA,
    sourceCompetition: { provider: "footballData", code: meta.footballData },
    providerIds: {
      footballData: String(match.id),
      ...(domestic ? { leaguePair: leaguePairKey(competitionId, season, homeTeam, awayTeam) } : {})
    }
  };
  if (status === "SCHEDULED" && row.score.home === null) row.score = { home: null, away: null, halftimeHome: null, halftimeAway: null };
  return { row };
}

/**
 * YAYIN SAATLERİ AÇIKLANMIŞ HAFTALAR. Kaynak, programı açıklanmamış haftada
 * bütün maçlara aynı saati yazar (ör. on maçın onu 15:00); açıklanınca saatler
 * ayrışır. Haftanın her maçında saat varsa ve en az iki farklı saat görülüyorsa
 * o hafta kesin sayılır. 26-30 Aralık 2026'daki 20 Premier Lig maçının 20'si
 * lisanslı veriyle birebir tuttu. Yalnızca saat dilimi tanımlı ligde uygulanır.
 */
export function openfootballTimedRounds(matches, competitionId) {
  const meta = EUROPEAN_COMPETITIONS[competitionId];
  const rounds = new Map();
  if (!meta || !meta.openfootballTimeZone) return new Set();
  for (const match of matches || []) {
    if (!match || !match.round) continue;
    if (!rounds.has(match.round)) rounds.set(match.round, []);
    rounds.get(match.round).push(/^\d{2}:\d{2}$/.test(String(match.time || "")) ? match.time : null);
  }
  return new Set([...rounds].filter(([, times]) => times.every(Boolean) && new Set(times).size >= 2).map(([round]) => round));
}

/** Yerel duvar saati → TSİ ISO (yaz saati geçişi dahil). */
export function localTimeToIstanbulIso(date, time, timeZone) {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(asUtc)) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date(asUtc)).map((part) => [part.type, part.value]));
  const shown = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return toIstanbulIso(new Date(asUtc - (shown - asUtc)).toISOString());
}

/**
 * openfootball satırı → takvim satırı. Haftanın programı açıklanmadıysa
 * (`timed` false) saat TBD'dir: yer tutucu 12:00 TSİ (gün doğru kalsın diye);
 * sayfa bunu basmaz.
 */
export function fromOpenfootball(match, competitionId, { resolveTeam, fetchedAt, timed = false }) {
  const meta = EUROPEAN_COMPETITIONS[competitionId];
  if (!meta || !meta.openfootball || !match || !/^\d{4}-\d{2}-\d{2}$/.test(String(match.date || ""))) return { skipped: "invalid" };
  const homeTeam = resolveTeam(match.team1, competitionId);
  const awayTeam = resolveTeam(match.team2, competitionId);
  if (!homeTeam || !awayTeam) return { skipped: "unknown-team", detail: `${match.team1} - ${match.team2}` };
  const confirmed = timed && meta.openfootballTimeZone ? localTimeToIstanbulIso(match.date, match.time, meta.openfootballTimeZone) : null;
  const kickoff = confirmed || `${match.date}T12:00:00+03:00`;
  const leaguePair = leaguePairKey(competitionId, seasonOf(match.date), homeTeam, awayTeam);
  const ft = match.score && Array.isArray(match.score.ft) ? match.score.ft : null;
  const finished = Boolean(ft && ft.length === 2 && ft.every((value) => Number.isFinite(Number(value))));
  const round = Number(String(match.round || "").replace(/\D+/g, "")) || null;
  return {
    row: {
      ...baseRow({ competitionId, kickoff, homeTeam, awayTeam, fetchedAt }),
      round,
      venue: MATCH_FACTS.venues[homeTeam] || null,
      referee: MATCH_FACTS.referees[leaguePair] || null,
      providerStatus: finished ? "FT" : confirmed ? "TIMED" : "TBD",
      kickoffConfirmed: Boolean(confirmed),
      status: finished ? "FINISHED" : "SCHEDULED",
      score: finished
        ? { home: Number(ft[0]), away: Number(ft[1]), halftimeHome: null, halftimeAway: null }
        : { home: null, away: null, halftimeHome: null, halftimeAway: null },
      source: SOURCE_OPENFOOTBALL,
      providerName: SOURCE_OPENFOOTBALL,
      sourceCompetition: { provider: "openfootball", code: meta.openfootball },
      providerIds: { leaguePair }
    }
  };
}

/* ------------------------------------------------------------------ */
/* BİRLEŞTİRME                                                          */
/* ------------------------------------------------------------------ */

export function windowBounds(today) {
  const start = Date.parse(`${today}T00:00:00+03:00`) - PAST_WINDOW_DAYS * DAY_MS;
  const end = Date.parse(`${today}T00:00:00+03:00`) + (FUTURE_WINDOW_DAYS + 1) * DAY_MS;
  return { start, end };
}

function pairOf(row) {
  if (row && row.providerIds && row.providerIds.leaguePair) return row.providerIds.leaguePair;
  if (!row || !EUROPEAN_COMPETITIONS[row.competitionId] || !EUROPEAN_COMPETITIONS[row.competitionId].domestic) return null;
  return leaguePairKey(row.competitionId, seasonOf(istanbulDayOf(row.kickoff)), row.homeTeam, row.awayTeam);
}

/**
 * Takvimi yeniden kurar:
 *  • Bu iki kaynağın ESKİ satırları atılır, yenileri yazılır (kaynak tek
 *    doğru; düşen maç takvimden de düşer). Başka kaynakların satırlarına
 *    dokunulmaz.
 *  • football-data satırı her zaman kazanır.
 *  • openfootball yalnızca BUGÜN ve sonrası için, aynı lig eşleşmesi başka
 *    hiçbir satırda (birincil kaynak ya da eski sağlayıcı satırı, ±7 gün)
 *    yokken girer — geçmiş maçta yedeğin bayat tarihi yinelenen adres açar.
 *  • SAYFASI YAYIMLANMIŞ MAÇ SİLİNMEZ: saati kesinleşmiş (kickoffConfirmed)
 *    yedek satır, günü geçince de takvimde kalır. Satır düşerse /mac/… ve
 *    /en/match/… sayfası gece yarısından sonra 404 verir; X paylaşımları ve
 *    köşe yazıları kırık adrese bağlanır (26 Aralık 2026). Kaynak sonradan
 *    skoru yazarsa skor işlenir, saat ve adres değişmez.
 *  • Kaynak bu koşuda cevap vermediyse (`fdOk`/`ofOk` false) o kaynağın
 *    önceki satırları KORUNUR.
 */
export function mergeEuropeanCalendar(previousMatches, { fdRows = [], ofRows = [], fdOk = false, ofOk = false, fdCompetitions = [], today }) {
  const { start, end } = windowBounds(today);
  const inWindow = (row) => {
    const ms = Date.parse(row && row.kickoff);
    return Number.isFinite(ms) && ms >= start && ms < end;
  };
  const fdCovered = new Set(fdCompetitions);
  const todayStart = Date.parse(`${today}T00:00:00+03:00`);
  const publishedPast = (row) => row.source === SOURCE_OPENFOOTBALL && row.kickoffConfirmed === true && Date.parse(row.kickoff) < todayStart;
  const finishedOf = new Map(ofRows.filter((row) => row.status === "FINISHED").map((row) => [pairOf(row), row]));
  const keepPrevious = (row) => {
    if (!OWN_SOURCES.has(row && row.source)) return true;
    if (publishedPast(row)) return true;
    if (row.source === SOURCE_FOOTBALL_DATA) return !(fdOk && fdCovered.has(row.competitionId)) && inWindow(row);
    return !ofOk && inWindow(row);
  };
  const freshFd = fdRows.filter(inWindow);
  const fdPairs = new Set(freshFd.map(pairOf).filter(Boolean));
  const others = (previousMatches || []).filter(keepPrevious)
    .filter((row) => !(publishedPast(row) && fdPairs.has(pairOf(row))))
    .map((row) => {
      const result = publishedPast(row) && row.status !== "FINISHED" ? finishedOf.get(pairOf(row)) : null;
      return result ? { ...row, status: "FINISHED", providerStatus: "FT", score: result.score } : row;
    });
  const fdIds = new Set(freshFd.map((row) => row.providerIds.footballData));
  // Birincil kaynak yanıt verdiyse, aynı maçın eski birincil satırı yerine yenisi.
  const base = others.filter((row) => !(row.source === SOURCE_FOOTBALL_DATA && row.providerIds && fdIds.has(row.providerIds.footballData)));
  const nearPair = new Map();
  for (const row of [...base, ...freshFd]) {
    const pair = pairOf(row);
    if (!pair || row.source === SOURCE_OPENFOOTBALL) continue;
    const list = nearPair.get(pair) || [];
    list.push(Date.parse(row.kickoff));
    nearPair.set(pair, list);
  }
  const fallback = [];
  const skipped = { past: 0, covered: 0 };
  for (const row of ofRows) {
    if (!inWindow(row)) continue;
    const ms = Date.parse(row.kickoff);
    if (ms < todayStart) { skipped.past += 1; continue; }
    const pair = pairOf(row);
    if (fdPairs.has(pair) || (nearPair.get(pair) || []).some((other) => Math.abs(other - ms) <= 7 * DAY_MS)) { skipped.covered += 1; continue; }
    if (base.some((other) => other.source === SOURCE_OPENFOOTBALL && pairOf(other) === pair)) continue;
    fallback.push(row);
  }
  // Kimlik çakışması: aynı gövdeli id'ler eşsizleştirilir.
  const used = new Set(base.map((row) => row.id));
  const added = [];
  for (const row of [...freshFd, ...fallback]) {
    let id = row.id;
    let suffix = 2;
    while (used.has(id)) { id = `${row.id}-${suffix}`; suffix += 1; }
    used.add(id);
    added.push(id === row.id ? row : { ...row, id });
  }
  // Diğer kaynakların satırları yerinde kalır (dosya farkı yalnızca bu
  // kaynakların satırları kadar olur); yeni satırlar sona, saate göre.
  added.sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)));
  const matches = [...base, ...added];
  return { matches, primary: freshFd.length, fallback: fallback.length, skipped };
}

/** Kapsam özeti: yarışma başına pencere içi satır ve saati kesin olanlar. */
export function coverageSummary(matches, today) {
  const { start, end } = windowBounds(today);
  const summary = {};
  for (const [competitionId, meta] of Object.entries(EUROPEAN_COMPETITIONS)) {
    if (!meta.paidProvider) summary[competitionId] = { rows: 0, timed: 0, fallback: 0 };
  }
  for (const row of matches || []) {
    const bucket = summary[row && row.competitionId];
    if (!bucket || !OWN_SOURCES.has(row.source)) continue;
    const ms = Date.parse(row.kickoff);
    if (!(ms >= start && ms < end)) continue;
    bucket.rows += 1;
    if (row.kickoffConfirmed !== false) bucket.timed += 1;
    if (row.source === SOURCE_OPENFOOTBALL) bucket.fallback += 1;
  }
  return summary;
}
