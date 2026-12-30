const { checkStandings } = require("../services/standingsIntegrity");
const { resolveCompetitionId } = require("../services/competitionCatalog");
const { normalizeSeason } = require("../services/standingsResolver");
const { isStaleStandings } = require("../services/standingsStamp");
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

module.exports = async function handler(req, res) {
  if (rejectUnsupportedMethod(req, res)) {
    return;
  }

  setCachePolicy(res, "standings");
  if (enforceRateLimit(req, res)) return;

  const query = getQuery(req);

  // LİG ZORUNLU — "SÜPER LİG VARSAYILANI" KALDIRILDI.
  //
  // Burası eskiden `league` gelmediğinde sessizce "super-lig" koyuyordu.
  // Sonuç: ligini bildirmeyi unutan HER çağıran (bir maç sayfası widget'ı
  // dahil) Türkiye Süper Lig tablosunu alıyor, La Liga maçının altında
  // Süper Lig puan durumu beliriyordu. Varsayılan yerine açık hata: yanlış
  // ligin tablosunu servis etmektense hiçbir şey servis etmemek doğrudur.
  // Süper Lig tablosu artık yalnızca `league=super-lig` denildiğinde döner.
  const league = String(query.league || "").trim();
  if (!league) {
    return sendError(
      res,
      200,
      "Puan durumu icin 'league' parametresi zorunlu; varsayilan lig yok.",
      "MISSING_LEAGUE"
    );
  }

  // TEK KAYIT, ÜCRETLİ İSTEK YOK. Maç sayfası, ana sayfa ve puan durumu
  // sayfaları derlemede data/league-standings.json'u okur; bu uç da AYNI
  // dosyayı servis eder. Hiçbir lig için veri sağlayıcısına (ücretli API)
  // istek atılmaz. Süper Lig, 1. Lig ve 2. Lig tablolarını TFF'nin herkese
  // açık puan cetvelinden zamanlanmış iş yazar (.github/workflows/official-data.yml).
  // Kayıt 48 saatten eskiyse veri yine döner, `meta.stale` true olur;
  // tarayıcı (data-refresh.js) eski satırları göstermez, "güncelleniyor" yazar.
  const competitionId = resolveCompetitionId({ competitionId: league, league }) || league;
  let store = {};
  try { store = require("../data/league-standings.json"); } catch { store = {}; }
  const entry = store[competitionId];
  const table = entry && Array.isArray(entry.table) ? entry.table : [];
  if (!table.length) {
    return sendError(res, 200, "Bu yarisma icin puan durumu kaydi yok.", "NO_STANDINGS");
  }

  // Sezon sorguda varsa kayıtla aynı olmak zorunda.
  const season = normalizeSeason(query.season);
  const tableSeason = normalizeSeason(entry.season);
  if (season && tableSeason && season !== tableSeason) {
    return sendError(res, 200, "Istenen sezonun puan durumu kaydi yok.", "SEASON_MISMATCH");
  }

  // fetchedAt = kaydın son doğrulama anı; tarayıcı 48 saat kuralını bundan uygular.
  const data = table.map((row) => ({ ...row, team: row.team || row.name, fetchedAt: entry.updatedAt || row.fetchedAt || null, season: entry.season || null }));
  if (!validateOrSend(res, data, validateStandings)) {
    return;
  }

  const violations = checkStandings(data);
  if (violations.length) {
    console.warn(`[futbolradar:standings-integrity] league=${competitionId} violations=${JSON.stringify(violations)}`);
  }

  const source = entry.source === "tff" ? "tff" : "futbolradar";
  return sendSuccess(res, data, source, entry.updatedAt || null, {
    provider: source,
    degraded: false,
    attempts: [],
    competitionId,
    sourceUrl: entry.sourceUrl || null,
    stale: isStaleStandings(entry.updatedAt),
    integrity: { violations }
  });
};

// Yayında veri kaynağının adı görünmesin (bkz. server/publicResponse.js).
module.exports = require("../server/publicResponse").withPublicResponse(module.exports);
