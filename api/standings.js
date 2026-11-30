const { checkStandings } = require("../services/standingsIntegrity");
const { resolveCompetitionId } = require("../services/competitionCatalog");
const { isStandingsStale } = require("../services/standingsFreshness");
const { normalizeSeason } = require("../services/standingsResolver");
const {
  enforceRateLimit,
  getQuery,
  rejectUnsupportedMethod,
  sendError,
  sendSuccess,
  setCachePolicy,
  validateOrSend,
  validateStandings
} = require("./_utils");

/**
 * PUAN DURUMU UÇ NOKTASI — SİTENİN TEK TABLO KAYDINDAN.
 *
 * Maç sayfası, ana sayfa ve puan durumu sayfaları derlemede
 * data/league-standings.json'u okur (kaynağı: scripts/sync-official-standings.mjs,
 * TFF resmî puan cetveli). Tarayıcıdaki yenileme (data-refresh.js, app.js)
 * bu uç noktayı çağırır; burası eskiden canlı bir veri sağlayıcısına
 * gidiyordu ve sayfadaki tablodan FARKLI bir tablo döndürebiliyordu (iki
 * kopya). Artık aynı dosyayı servis eder ve hiçbir dış servise istek atmaz.
 *
 * `require` ile okunur: dosya işlev paketine derlemede girer, yani yanıt
 * aynı dağıtımın statik sayfalarıyla birebir aynı tablodur.
 */
const STORE = require("../data/league-standings.json");

module.exports = async function handler(req, res) {
  if (rejectUnsupportedMethod(req, res)) {
    return;
  }

  setCachePolicy(res, "standings");
  if (enforceRateLimit(req, res)) return;

  const query = getQuery(req);

  // LİG ZORUNLU — "SÜPER LİG VARSAYILANI" YOK. Ligini bildirmeyen çağırana
  // başka bir ligin tablosunu servis etmektense hiçbir şey servis edilmez.
  const league = String(query.league || "").trim();
  if (!league) {
    return sendError(
      res,
      200,
      "Puan durumu icin 'league' parametresi zorunlu; varsayilan lig yok.",
      "MISSING_LEAGUE"
    );
  }

  const competitionId = resolveCompetitionId({ competitionId: league, league }) || league;
  const entry = STORE[competitionId];
  const table = entry && Array.isArray(entry.table) ? entry.table : [];
  if (!table.length) {
    return sendError(res, 200, "Bu yarisma icin puan durumu kaydi yok.", "NO_STANDINGS");
  }

  // Sezon sorguda varsa kayıtla aynı olmak zorunda: bir sezonun tablosu
  // başka bir sezonun isteğine servis edilmez.
  const season = normalizeSeason(query.season);
  const tableSeason = normalizeSeason(entry.season);
  if (season && tableSeason && season !== tableSeason) {
    return sendError(res, 200, "Istenen sezonun puan durumu kaydi yok.", "SEASON_MISMATCH");
  }

  // 48 SAAT KURALI (services/standingsFreshness.js): eski tablo servis
  // edilmez; sayfadaki "Puan durumu güncelleniyor." notu yerinde kalır.
  if (isStandingsStale(entry.updatedAt)) {
    return sendError(res, 200, "Puan durumu guncelleniyor.", "STANDINGS_STALE");
  }

  const data = table.map((row) => ({
    ...row,
    team: row.team || row.name,
    fetchedAt: row.fetchedAt || entry.updatedAt,
    season: entry.season || null
  }));
  if (!validateOrSend(res, data, validateStandings)) {
    return;
  }

  const violations = checkStandings(data);
  if (violations.length) {
    console.warn(`[futbolradar:standings-integrity] league=${competitionId} violations=${JSON.stringify(violations)}`);
  }

  return sendSuccess(res, data, "FutbolRadar", entry.updatedAt, {
    competitionId,
    season: entry.season || null,
    integrity: { violations }
  });
};
