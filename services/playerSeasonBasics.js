/**
 * SEZON TEMEL İSTATİSTİKLERİ — YALNIZCA ÖNBELLEKTEN.
 *
 * Oyuncu sayfasında "Performans verisi bekleniyor" kutusunun yerine geçen
 * iki durumun TEK kaynağı:
 *
 *   • "played"      — bu sezon resmî maçta süre aldı: maç, dakika, gol, asist
 *                     (kalecide gol yemediği maç).
 *   • "no-minutes"  — bu sezon resmî maçta hiç süre almadı.
 *
 * İkisi de bilinmiyorsa kayıt ÜRETİLMEZ; sayfa o bölümü hiç çizmez.
 *
 * KAYNAK, DEPODAKİ ÖNBELLEKTİR: data/player-match-history.json (oyuncu–maç
 * satırları) ile maç kayıtları (data/matches.json, arşiv). Bu modül ağa
 * ÇIKMAZ, sağlayıcı kodunu çağırmaz, hiçbir ücretli isteği tetiklemez.
 *
 * "SÜRE ALMADI" BİR İDDİADIR VE KANIT İSTER. Önbellekte satırı olmamak tek
 * başına yetmez — önbellek o takımın maçlarını kapsamıyor olabilir. Bu
 * yüzden dört koşul birlikte aranır:
 *
 *   1. Kayıt gerçek bir sağlayıcı kimliği taşıyor ve güncel kulübü var.
 *   2. Oyuncunun bu sezon HİÇBİR takımda resmî maç satırı yok.
 *   3. Kulübünün bitmiş resmî maçlarının en az %75'i (ve en az 5 maç)
 *      önbellekte ya da kadro kaydında KAPSANIYOR.
 *   4. Maç günlüğü (kadro + olay kayıtları) oyuncuyu hiçbir maçta görmüyor;
 *      kulübün önbellek satırlarında ve maç olaylarında da ADI geçmiyor
 *      (aynı oyuncu başka bir sağlayıcı kimliğiyle kayıtlı olabilir).
 *
 * Koşullardan biri tutmazsa durum "bilinmiyor"dur ve hiçbir şey yazılmaz.
 * Her kayıt `asOf` taşır: iddia, kulübün önbellekteki son maç tarihine
 * kadardır ve sayfada o tarihle birlikte basılır.
 *
 * KART SAYISI YOK: önbellekteki oyuncu–maç satırları sarı/kırmızı kart
 * taşımıyor. Kısmi olay kaydından "0 kart" üretmek ölçülmemiş bir sıfır
 * olurdu; alan bu yüzden yalnızca kaynağı olduğunda doldurulur.
 */

const SEASON_LABEL = "2026/27";
const SEASON_START = "2026-07-01";
const MIN_COVERED_MATCHES = 5;
const MIN_COVERAGE_RATIO = 0.75;
/** Kalecinin "gol yemediği maç"ı sayılması için sahada kalması gereken süre. */
const FULL_MATCH_MINUTES = 90;

const FRIENDLY_RE = /friendl|hazırlık|hazirlik|kirin cup|club friend/i;
const FINISHED_RE = /FINISHED|^FT$|^AET$|^PEN$/;

function isOfficialCompetition(name) {
  return !FRIENDLY_RE.test(String(name || ""));
}

function matchDate(match) {
  return String((match && (match.kickoff || match.date)) || "").slice(0, 10);
}

function teamNameOf(value) {
  if (typeof value === "string") return value;
  return (value && (value.name || value.team)) || "";
}

function hasLineupFor(match, side) {
  const lineups = match && match.lineups;
  if (!lineups) return false;
  const entry = Array.isArray(lineups)
    ? lineups[side === "home" ? 0 : 1]
    : lineups[side];
  if (!entry) return false;
  const starters = entry.startXI || entry.starters || entry.players || entry;
  return Array.isArray(starters) ? starters.length > 0 : JSON.stringify(entry).length > 20;
}

function isGoalkeeper(player) {
  return /kaleci|goalkeep|\bgk\b/i.test(`${(player && player.positionGroup) || ""} ${(player && player.position) || ""}`);
}

function hasNumericProviderId(player) {
  return /^\d+$/.test(String((player && player.providerId) || ""));
}

/**
 * @param {object} input
 * @param {object[]} input.players       sayfa üreten oyuncu kayıtları
 * @param {object[]} input.historyRows   data/player-match-history.json → rows
 * @param {object[]} input.fixtures      maç kayıtları (matches + arşiv)
 * @param {(a: string, b: string) => boolean} input.sameClub
 * @param {(player: object) => boolean} [input.isActivePlayer]
 * @param {(player: object) => boolean} [input.appearsInMatchLog]
 * @param {(player: object, name: string) => boolean} [input.nameMatches]
 *   verilirse: kulübün önbellek satırlarında ya da maç olaylarında bu adla
 *   eşleşen biri varsa "süre almadı" denmez
 * @param {string} [input.seasonStart]
 * @returns {Record<string, object>} oyuncu kimliği → temel istatistik kaydı
 */
function computeSeasonBasics(input) {
  const settings = input || {};
  const sameClub = settings.sameClub;
  const seasonStart = settings.seasonStart || SEASON_START;
  const isActivePlayer = settings.isActivePlayer || (() => true);
  const appearsInMatchLog = settings.appearsInMatchLog || (() => false);
  const nameMatches = settings.nameMatches || null;

  const rows = (Array.isArray(settings.historyRows) ? settings.historyRows : [])
    .filter((row) => row && row.matchId && String(row.date || "") >= seasonStart && isOfficialCompetition(row.competition));

  const rowsByProvider = new Map();
  for (const row of rows) {
    if (!(Number(row.minutes) > 0)) continue;
    const key = String(row.providerPlayerId || "");
    if (!key) continue;
    if (!rowsByProvider.has(key)) rowsByProvider.set(key, []);
    rowsByProvider.get(key).push(row);
  }

  const fixtures = (Array.isArray(settings.fixtures) ? settings.fixtures : [])
    .filter((match) => match && FINISHED_RE.test(String(match.status || match.providerStatus || ""))
      && matchDate(match) >= seasonStart
      && isOfficialCompetition(match.league || match.competition));
  const fixtureById = new Map(fixtures.filter((match) => match.id).map((match) => [match.id, match]));

  /** Kulübün kapsama özeti — kulüp adı başına bir kez hesaplanır. */
  const coverageMemo = new Map();
  function coverageFor(club) {
    if (coverageMemo.has(club)) return coverageMemo.get(club);
    const historyDates = new Set();
    for (const row of rows) {
      if (sameClub(row.team, club)) historyDates.add(String(row.date));
    }
    const fixtureDates = new Map();
    for (const match of fixtures) {
      const home = teamNameOf(match.homeTeam || match.home);
      const away = teamNameOf(match.awayTeam || match.away);
      const side = sameClub(home, club) ? "home" : sameClub(away, club) ? "away" : null;
      if (!side) continue;
      const date = matchDate(match);
      fixtureDates.set(date, Boolean(fixtureDates.get(date)) || hasLineupFor(match, side));
    }
    let covered = 0;
    for (const [date, hasLineup] of fixtureDates) {
      if (historyDates.has(date) || hasLineup) covered += 1;
    }
    // Önbellekte olup maç listesinde tarihi tutmayan satırlar da kapsanmış maçtır.
    for (const date of historyDates) {
      if (!fixtureDates.has(date)) { fixtureDates.set(date, false); covered += 1; }
    }
    const lastCovered = [...historyDates].sort().at(-1) || null;
    const result = { covered, total: fixtureDates.size, asOf: lastCovered };
    coverageMemo.set(club, result);
    return result;
  }

  /** Kulübün bu sezonki önbellek satırlarında ve maç olaylarında geçen adlar. */
  const clubNamesMemo = new Map();
  function clubNames(club) {
    if (clubNamesMemo.has(club)) return clubNamesMemo.get(club);
    const names = new Set();
    for (const row of rows) {
      // Yalnızca sahaya çıkanlar: yedek kulübesi satırı oynadığını göstermez.
      if (row.name && Number(row.minutes) > 0 && sameClub(row.team, club)) names.add(String(row.name));
    }
    for (const match of fixtures) {
      if (!Array.isArray(match.events) || !match.events.length) continue;
      if (!sameClub(teamNameOf(match.homeTeam || match.home), club) && !sameClub(teamNameOf(match.awayTeam || match.away), club)) continue;
      for (const event of match.events) {
        if (!sameClub(teamNameOf(event && event.team), club)) continue;
        for (const part of String((event && event.value) || "").split("·")) {
          const name = part.replace(/^\s*(asist|assist)\s*:\s*/i, "").trim();
          if (name) names.add(name);
        }
      }
    }
    clubNamesMemo.set(club, names);
    return names;
  }

  const result = {};
  for (const player of Array.isArray(settings.players) ? settings.players : []) {
    if (!player || !player.id || !hasNumericProviderId(player) || !isActivePlayer(player)) continue;
    const club = String(player.currentTeam || player.team || "").trim();
    if (!club) continue;

    const all = rowsByProvider.get(String(player.providerId)) || [];
    const seen = new Set();
    const clubRows = all.filter((row) => {
      if (!sameClub(row.team, club) || seen.has(row.matchId)) return false;
      seen.add(row.matchId);
      return true;
    });
    const coverage = coverageFor(club);

    if (clubRows.length) {
      const sum = (field) => clubRows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
      const record = {
        status: "played",
        club,
        matches: clubRows.length,
        minutes: sum("minutes"),
        goals: sum("goals"),
        assists: sum("assists"),
        asOf: coverage.asOf,
        coveredMatches: coverage.covered,
        teamMatches: coverage.total
      };
      if (isGoalkeeper(player)) {
        let cleanSheets = 0;
        let judged = 0;
        for (const row of clubRows) {
          const match = fixtureById.get(row.matchId)
            || fixtures.find((item) => matchDate(item) === String(row.date)
              && (sameClub(teamNameOf(item.homeTeam || item.home), club) || sameClub(teamNameOf(item.awayTeam || item.away), club)));
          const score = match && match.score;
          if (!score || score.home === null || score.home === undefined || score.away === null || score.away === undefined) continue;
          const isHome = sameClub(teamNameOf(match.homeTeam || match.home), club);
          const conceded = Number(isHome ? score.away : score.home);
          if (!Number.isFinite(conceded)) continue;
          judged += 1;
          if (conceded === 0 && Number(row.minutes) >= FULL_MATCH_MINUTES) cleanSheets += 1;
        }
        // Skoru bilinmeyen maç varsa sayı eksik kalır; eksik sayı basılmaz.
        if (judged === clubRows.length) record.cleanSheets = cleanSheets;
      }
      result[player.id] = record;
      continue;
    }

    // Başka bir takımda (eski kulüp, millî takım) resmî dakikası var:
    // "süre almadı" denemez, güncel kulüp toplamı da yok → bilinmiyor.
    if (all.length) continue;
    if (coverage.covered < MIN_COVERED_MATCHES) continue;
    if (!coverage.total || coverage.covered / coverage.total < MIN_COVERAGE_RATIO) continue;
    if (appearsInMatchLog(player)) continue;
    if (nameMatches && [...clubNames(club)].some((name) => nameMatches(player, name))) continue;

    result[player.id] = {
      status: "no-minutes",
      club,
      asOf: coverage.asOf,
      coveredMatches: coverage.covered,
      teamMatches: coverage.total
    };
  }

  return result;
}

/* ------------------------------------------------------------------ */
/* Üretilmiş dizinin okunması                                          */
/* ------------------------------------------------------------------ */

let cachedIndex;

/** Dizin yoksa (ilk derleme, eksik dosya) hiçbir oyuncu için kayıt dönmez. */
function loadIndex() {
  if (cachedIndex !== undefined) return cachedIndex;
  try {
    cachedIndex = require("../data/player-season-basics.json");
  } catch (error) {
    cachedIndex = null;
  }
  return cachedIndex;
}

/**
 * Oyuncunun görünüme hazır kaydı ya da null.
 *
 * `season` her kayda burada eklenir; dizinde 500 kez tekrar edilmez.
 */
function seasonBasicsFor(playerId) {
  const index = loadIndex();
  const record = index && index.players && index.players[playerId];
  if (!record) return null;
  return { season: index.season || SEASON_LABEL, ...record };
}

/** Yalnızca testler için: belleğe alınmış dizini değiştirir. */
function __setIndexForTests(index) {
  cachedIndex = index;
}

module.exports = {
  FULL_MATCH_MINUTES,
  MIN_COVERAGE_RATIO,
  MIN_COVERED_MATCHES,
  SEASON_LABEL,
  SEASON_START,
  computeSeasonBasics,
  isOfficialCompetition,
  seasonBasicsFor,
  __setIndexForTests
};
