#!/usr/bin/env node
import { readMatchEditorial, matchEditorialHtml } from "./lib/matchEditorial.mjs";
/**
 * HER MAÇA ÖZEL SEO SAYFASI — /mac/<ev>-<dep>-<gün>-<ay>-<yıl> (TR)
 *                              /en/match/<home>-<away>-<month>-<day>-<year> (EN)
 *
 * Tek sayfa, üç hâl: maç öncesi ("ne zaman, saat kaçta, hangi kanalda"),
 * maç sırası (canlı skor merkezi) ve maç sonrası (kalıcı sonuç sayfası).
 * Adres üç hâlde de DEĞİŞMEZ; slug ilk üretimde `data/match-seo-pages.json`
 * siciline yazılır ve maç takvimden düşse bile silinmez.
 *
 * VERİ KAYNAKLARI (tümü derleme anında, sağlayıcıya ek istek yok):
 *   data/fixture-calendar.json        sağlayıcı takvimi: saat, stat, hakem,
 *                                     skor, olaylar, kadrolar, istatistik
 *   data/super-lig-fixtures.json      TFF sezon fikstürü (tarihi onaylı maçlar)
 *   data/matches.json                 elle doğrulanmış editoryal kayıtlar
 *   data/historical-match-archive.json bitmiş maçların kalıcı arşivi
 *   data/match-analyses.json          muhtemel 11, form, olasılık
 *   data/league-standings.json        puan durumu
 *   data/super-lig-squads.json        kadro listeleri
 *   data/squad-statuses.json          sakat / cezalı
 *   data/players.json                 golcüler, oyuncu bağlantıları
 *   data/post-match-reports.json      maç raporu bağlantısı ve özet
 *
 * Canlı hâl istemcide `match-center.js` ile /api/match-detail üzerinden
 * tazelenir; SSR HTML her zaman son doğrulanmış anlık görüntüyü taşır.
 *
 * VERİ GÜVENİLİRLİĞİ: saat, kanal, hakem, skor ve kadro TAHMİN EDİLMEZ.
 * Alan yoksa "Henüz açıklanmadı" yazılır; şemaya uydurma değer girmez.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { siteHeader, siteFooter } from "./lib/layout.mjs";
import { URL_ENTRY_RE, wrapUrlset } from "./lib/sitemap.mjs";
import { createFreshnessTracker } from "./lib/sitemapFreshness.mjs";
import { buildH2hEntries } from "./lib/matchAnalysisSections.mjs";
import { aiMatchCenterPanelHtml, tabsHtml, AI_STR } from "./lib/aiMatchCenter.mjs";
import { STANDINGS_LEAGUES } from "./lib/standingsCatalog.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";
import { loadProbabilityContext } from "./lib/fixtureProbabilityData.mjs";
import { matchDiscoveryHtml } from "./lib/matchDiscovery.mjs";
import { columnsForTeams, columnsForMatch } from "./lib/clusterLinks.mjs";
import { loadTeamSources } from "./lib/teamRichResults.mjs";
import { venueAddressFor } from "./lib/eventVenueAddress.mjs";
import { buildPostMatchSummary, postMatchSummarySectionHtml } from "./lib/postMatchSummary.mjs";
import {
  isPreviewEntry,
  matchPagePreviewLinkHtml,
  previewPageHtml,
  previewPathEn,
  previewPathTr,
  previewPhase,
  previewTitles,
  PREVIEW_DIR_EN,
  PREVIEW_DIR_TR,
  UEFA_LEAGUE_PHASE
} from "./lib/matchPreviewPage.mjs";
import {
  STR,
  absencesSectionHtml,
  absenceStatus,
  absenceDisplayStatus,
  normalizeProbabilityInput,
  teamLeaderRows,
  scopeAbsencesToCompetition,
  analysisSectionHtml,
  clock,
  commentsSectionHtml,
  countdownHtml,
  escapeHtml,
  eventsSectionHtml,
  formSectionHtml,
  h2hSectionHtml,
  comparisonSectionHtml,
  hasScore,
  heroHtml,
  istanbulIso,
  leadersSectionHtml,
  lineupsSectionHtml,
  predictedMatchNotesSectionHtml,
  broadcastSectionHtml,
  matchCenterPlusPayloadHtml,
  matchCenterPlusSectionsHtml,
  longDate,
  nextMatchesSectionHtml,
  matchFollowHtml,
  matchPollSectionHtml,
  normalizeEvents,
  radarPulseSectionHtml,
  ratingsSectionHtml,
  relatedLinksHtml,
  shareCardSectionHtml,
  scorersSectionHtml,
  shortDate,
  squadsSectionHtml,
  standingsSectionHtml,
  statsSectionHtml,
  summarySectionHtml,
  teamSlug,
  whenSectionHtml,
  faqEntries
} from "./lib/matchSeoPage.mjs";

const require = createRequire(import.meta.url);
const { pageShareHtml } = require("../services/columnShare.js");
const root = process.cwd();
const {
  DOMAIN,
  STATE_RANK,
  canonicalTeamName,
  competitionNameFor,
  enPagePath,
  enPageUrl,
  enSlugFor,
  evaluateEligibility,
  identityOf,
  isIndexableEntry,
  istanbulDateParts,
  loadRegistry,
  pageStateOf,
  saveIndex,
  saveRegistry,
  trPagePath,
  trPageUrl,
  trSlugFor
} = require("../services/matchSeoPages.js");
const { canonicalStatus, istanbulDay, kickoffMs } = require("../services/matchStatus.js");
const { nationLabel, venueLabel } = require("../services/displayLabels.js");
const { sameClub } = require("../services/superLigTeams.js");
const { regionBroadcast: intlRegionBroadcast, kickoffTimes: intlKickoffTimes } = require("../services/intlBroadcast.js");
const { teamHubHref, teamProfileHref } = require("../services/teamHubLinks.js");
const { teamPageSlug } = require("../services/superLigTeamPages.js");
const { isSameFixture } = require("../services/fixtureCalendar.js");
const { calculateMatchRadar } = require("../services/matchRadarService.js");
const { resolveMatchLeaders } = require("../services/competitionLeaders.js");
const { getPlayers } = require("../services/playerService.js");
const { normalizeText } = require("../api/_utils.js");
const { resolveStandingsForMatch } = require("../services/standingsResolver.js");
const { buildAiMatchCenter } = require("../services/aiMatchCenter.js");
const { writeDynamicRoutePairs, competitionLabel } = require("../services/i18n.js");
const { venueLabelFromTff } = require("../services/turkishCupTff.js");
const { cupDescriptionEn, cupMatchSectionsHtml, cupTitlesEn, roundNameEn, roundNameTr } = require("../services/turkishCupPage.js");
const { broadcastLabel: broadcastLabelFor } = require("../services/displayLabels.js");
const { CONFIRMED_FIXTURE_STATUSES } = require("../services/superLigFixtureService.js");
const freeResults = require("../services/freeMatchResults.js");
const { applyOfficialMatchFacts, loadFacts, findFactForMatch } = require("../services/officialMatchFacts.js");

const CHECK_ONLY = process.argv.includes("--check");
// Targeted regeneration never prunes pages or rewrites the global registry/sitemap.
const ONLY_SLUG = process.argv.find((arg) => arg.startsWith("--slug="))?.slice(7);
const NOW = Date.now();
const SEASON_START = "2026-07-01";
const HUB_TR = "mac-takvimi.html";
const HUB_EN = "en/matches.html";
const MONTH_DIR_TR = "mac-takvimi";
const MONTH_DIR_EN = "en/matches";
const BIG_FOUR = ["galatasaray", "fenerbahce", "besiktas", "trabzonspor"];
const OG_IMAGE = `${DOMAIN}/assets/og-image.png`;

/**
 * CANLI YOKLAMA ARALIKLARI (saniye) — sayfaya yazılır, koda gömülmez.
 *
 * Değer `match-center.js` içinde sabitti; sağlayıcı kotası daraldığında ya
 * da bir derbide akış sıklaştırılmak istendiğinde istemci dosyasını
 * değiştirip yeniden yayınlamak gerekiyordu. Artık her sayfa kendi
 * aralığını `data-msp-poll-*` ile taşıyor ve derleme ortam değişkeniyle
 * ayarlanabiliyor. İstemci gelen değeri ayrıca kendi güvenli aralığına
 * KISITLAR: sayfadan gelen bir sayı sağlayıcıyı saniyede bir yoklatamaz.
 */
const POLL_SECONDS = {
  live: envSeconds("MATCH_POLL_LIVE_SECONDS", 30),
  pre: envSeconds("MATCH_POLL_PRE_SECONDS", 120)
};

function envSeconds(name, fallback) {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : fallback;
}

function readJson(relative, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
  } catch {
    return fallback;
  }
}

const calendar = readJson("data/fixture-calendar.json", { matches: [] });
const calendarMatches = Array.isArray(calendar.matches) ? calendar.matches : [];
applyOfficialMatchFacts(calendarMatches);
const fixtures = readJson("data/super-lig-fixtures.json", { rounds: [] });
// Ev sahası kayıtları (stat + şehir) — SportsEvent konum adresi için.
const venueSources = loadTeamSources(root);
const editorial = readJson("data/matches.json", []);
const editorialMatches = Array.isArray(editorial) ? editorial : (editorial.matches || []);
const archive = readJson("data/historical-match-archive.json", { records: [] });
const archiveRecords = Array.isArray(archive.records) ? archive.records : [];
// TFF maç detayları (gol, kart, değişiklik, ilk 11, hakem) — ücretsiz resmî
// kaynak; scripts/sync-tff-match-details.mjs yazar.
const tffDetailStore = readJson("data/tff-match-details.json", { matches: {} });
const tffDetails = Object.values(tffDetailStore.matches || {});
// Maç sonu köşe yazılarından skor (services/editorialResults.js). Yalnızca
// sicilde ZATEN olan maçı günceller; yeni adres açmaz.
const columnStore = readJson("data/columns.json", { columns: [] });
const columnRecords = Array.isArray(columnStore) ? columnStore : (columnStore.columns || []);
// ZİRAAT TÜRKİYE KUPASI — TFF resmî fikstür + maç detayı (scripts/sync-turkish-cup-tff.mjs).
// Kupa maçında saat, stat, hakem, skor, gol ve kartın birincil kaynağı.
const cupTff = readJson("data/turkiye-kupasi-tff.json", null);
const cupTffContext = require("../services/turkishCupPage.js").createCupContext(cupTff);

/**
 * TAHMİN KAYNAĞI — depo önce, sonra takvimdeki ham sağlayıcı yükü, en son
 * FutbolRadar modeli.
 *
 * Derleme anında sağlayıcıya İSTEK ATILMAZ: `/predictions` ve `/odds`
 * çağrıları zamanlanmış `sync-fixture-predictions.mjs` koşusuna aittir ve
 * sonuçları `data/fixture-predictions.json` deposunda durur. Depoda kaydı
 * olmayan fikstür (yeni eklenmiş maç, kota bitmiş koşu) yine de boş
 * kalmaz: model burada, yerel doğrulanmış veriden hesaplanır.
 */
const probabilityStore = require("../services/fixturePredictionStore.js");
const probabilityService = require("../services/fixtureProbabilityService.js");
const probabilityContext = loadProbabilityContext(root);
const probabilityIndex = probabilityStore.indexStore(probabilityStore.readStore(path.join(root, "data", "fixture-predictions.json")));
const probabilitySourceCounts = { provider_prediction: 0, market_probability: 0, futbolradar_model: 0, none: 0 };
const probabilityGaps = [];

/** Tarafsız sahada oynanan yarışma: model ev sahibi avantajı ekler, bu yüzden yüzde basılmaz. */
const NEUTRAL_VENUE_COMPETITIONS = new Set(["turkcell-super-kupa"]);

function probabilityFor(entry, detail, state) {
  if (NEUTRAL_VENUE_COMPETITIONS.has(entry.competitionId)) return null;
  // Ertelenmiş maç da OYNANMAMIŞ maçtır: tahmin kartı kaldırılmaz.
  // İptal edilmiş maçta tahmin anlamsızdır ve gösterilmez.
  if (state !== "pre" && state !== "postponed" && state !== "tbd") return null;
  const providerFixtureId = entry.providerIds && entry.providerIds.apiFootball ? String(entry.providerIds.apiFootball) : null;
  const stored = probabilityIndex.find(detail.naturalId || entry.id || null, providerFixtureId);
  const fromStore = stored ? probabilityStore.toDisplayRecord(stored) : null;
  if (fromStore && probabilityService.isDisplayable(fromStore)) {
    probabilitySourceCounts[fromStore.source] = (probabilitySourceCounts[fromStore.source] || 0) + 1;
    return fromStore;
  }

  const fromProvider = detail.prediction ? probabilityService.normalizeProviderPrediction(detail.prediction) : null;
  if (fromProvider) {
    probabilitySourceCounts.provider_prediction += 1;
    return fromProvider;
  }

  const calendarRecord = detail.calendar || {};
  const model = probabilityContext.engine.modelFor({
    id: detail.naturalId || entry.id || null,
    competitionId: entry.competitionId || calendarRecord.competitionId || null,
    leagueId: calendarRecord.providerLeagueId || null,
    kickoff: entry.kickoff,
    homeTeam: entry.homeTeam,
    awayTeam: entry.awayTeam,
    homeTeamId: calendarRecord.homeTeamId || null,
    awayTeamId: calendarRecord.awayTeamId || null
  });
  if (model.prediction) {
    probabilitySourceCounts.futbolradar_model += 1;
    return model.prediction;
  }

  probabilitySourceCounts.none += 1;
  probabilityGaps.push({ id: detail.naturalId || entry.slug, reason: model.reason || "unknown" });
  return null;
}

/* ------------------------------------------------------------------ */
/* AI MAÇ MERKEZİ — GİRDİ TOPLAMA                                       */
/*                                                                      */
/* Buradaki hiçbir satır YENİ veri çekmez: hepsi sayfanın zaten okuduğu */
/* kayıtları AI okumasının beklediği biçime çevirir. Canlı skor yolu    */
/* (api/match-detail, match-center.js) bu koddan hiç haberdar değildir; */
/* derleme anında çalışır ve çalışma zamanına tek bir istek eklemez.    */
/* ------------------------------------------------------------------ */

/**
 * Modelin `inputs` bloğu — sürücülerin (hücum/savunma/form/sıra) tek
 * kaynağı. `probabilityFor` yalnızca maç öncesi çağrıldığı ve depodan
 * dönen kayıt `inputs` taşımadığı için model BURADA ayrıca hesaplanır.
 * Sonuç maç başına önbelleğe alınır: aynı maçın TR ve EN sayfası tek
 * hesaplamayı paylaşır.
 */
const aiModelCache = new Map();

function aiModelPredictionFor(entry, detail) {
  if (NEUTRAL_VENUE_COMPETITIONS.has(entry.competitionId)) return null;
  const key = entry.slug || detail.naturalId || entry.id || "";
  if (aiModelCache.has(key)) return aiModelCache.get(key);
  const calendarRecord = detail.calendar || {};
  let prediction = null;
  try {
    const model = probabilityContext.engine.modelFor({
      id: detail.naturalId || entry.id || null,
      competitionId: entry.competitionId || calendarRecord.competitionId || null,
      leagueId: calendarRecord.providerLeagueId || null,
      kickoff: entry.kickoff,
      homeTeam: entry.homeTeam,
      awayTeam: entry.awayTeam,
      homeTeamId: calendarRecord.homeTeamId || null,
      awayTeamId: calendarRecord.awayTeamId || null
    });
    prediction = model && model.prediction ? model.prediction : null;
  } catch {
    // Model kurulamıyorsa AI paneli sürücüsüz çizilir; sayfa düşmez.
    prediction = null;
  }
  aiModelCache.set(key, prediction);
  return prediction;
}

/** Sakat/cezalı bildirimleri → { home, away }. Bildirim yoksa taraf null. */
function aiAbsencesFor(homeTeam, awayTeam, competitionLeagueId) {
  const rows = squadStatus && Array.isArray(squadStatus.teams) ? squadStatus.teams : [];
  const sideFor = (teamName) => {
    const row = rows.find((item) => item && sameClub(item.team || item.name, teamName));
    if (!row) return null;
    const seen = new Set();
    const players = scopeAbsencesToCompetition(row.absences, competitionLeagueId).filter((item) => {
      const key = normalizeText(item && item.playerName);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((item) => ({ name: item.playerName, status: absenceDisplayStatus(item) }));
    return { count: players.length, players };
  };
  return { home: sideFor(homeTeam), away: sideFor(awayTeam) };
}

/**
 * Kadro durumu → { home, away }. Öncelik sırası maç sayfasındakiyle
 * AYNI: resmî 11 → site modelinin muhtemel 11'i → basından derlenmiş
 * muhtemel 11. Hiçbiri yoksa taraf null döner ve bölüm çizilmez.
 */
function aiLineupsFor(detail, analysis, predicted, homeTeam, awayTeam) {
  const official = (Array.isArray(detail && detail.lineups) ? detail.lineups : [])
    .filter((row) => row && Array.isArray(row.players) && row.players.length >= 7);
  const officialFor = (teamName) => official.find((row) => sameClub(row.team, teamName)) || null;

  const sideFor = (side, teamName) => {
    const officialRow = officialFor(teamName);
    if (officialRow) {
      return { status: "official", formation: officialRow.formation || null, count: officialRow.players.length, missingKeyPlayers: [] };
    }
    const probable = analysis && analysis.probableLineups && analysis.probableLineups[side];
    if (probable && probable.predictionStatus === "available" && Array.isArray(probable.starters) && probable.starters.length) {
      return {
        status: "predicted",
        formation: probable.formation || null,
        count: probable.starters.length,
        missingKeyPlayers: Array.isArray(probable.missingKeyPlayers) ? probable.missingKeyPlayers : []
      };
    }
    const editorial = predicted && predicted[side];
    if (editorial && Array.isArray(editorial.rows) && editorial.rows.length) {
      const count = editorial.rows.reduce((total, row) => total + (Array.isArray(row) ? row.length : 0), 0);
      if (count) {
        return {
          status: "predicted",
          formation: editorial.formation || null,
          count,
          missingKeyPlayers: (Array.isArray(editorial.flags) ? editorial.flags : [])
            .map((flag) => (typeof flag === "string" ? flag : flag && flag.name))
            .filter(Boolean)
        };
      }
    }
    return null;
  };

  return { home: sideFor("home", homeTeam), away: sideFor("away", awayTeam) };
}

/** İkili rekabet sayıları, sayfanın ev sahibi perspektifinden. */
function aiH2hFor(entries, homeTeam) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return null;
  let homeWins = 0;
  let awayWins = 0;
  let draws = 0;
  for (const entry of list) {
    const pageHomeIsHome = sameClub(entry.homeTeam, homeTeam);
    const pageHomeGoals = pageHomeIsHome ? entry.homeGoals : entry.awayGoals;
    const pageAwayGoals = pageHomeIsHome ? entry.awayGoals : entry.homeGoals;
    if (pageHomeGoals > pageAwayGoals) homeWins += 1;
    else if (pageHomeGoals < pageAwayGoals) awayWins += 1;
    else draws += 1;
  }
  return { entries: list, homeWins, draws, awayWins };
}

/**
 * AI okumasında gösterilecek 1-X-2.
 *
 * Maç öncesi ve ertelenmiş maçta sayfanın zaten çözdüğü kayıt kullanılır
 * (tek kaynak — iki farklı yüzde olmaz). Maç SÜRERKEN o kayıt üretilmediği
 * için modelin kendi okuması gösterilir; model yalnızca başlama vuruşundan
 * ÖNCEKİ maçlardan beslendiği için canlıda da geçerli bir maç öncesi
 * okumadır. Maç bitince olasılık hiç gösterilmez: sonuç bellidir,
 * "kazanma ihtimali" basmak okuyucuyu yanıltır.
 */
function aiProbabilityFor(state, probability, modelPrediction) {
  if (state === "post" || state === "pending" || state === "interrupted" || state === "cancelled") return null;
  if (probability) return probability;
  return modelPrediction || null;
}

const analyses = readJson("data/match-analyses.json", []);
const standings = readJson("data/league-standings.json", {});
const squads = readJson("data/super-lig-squads.json", []);
const squadStatus = readJson("data/squad-statuses.json", { teams: [] });
const competitionsStore = readJson("data/competitions.json", { competitions: [] });
// Maçın turnuvası → API-Football lig kimliği (ceza satırlarını turnuvaya
// göre süzmek için). Bulunamazsa null; o durumda ligli ceza satırı basılmaz.
function scopedSquadStatusFor(entry) {
  const leagueId = competitionLeagueIdFor(entry);
  const rows = Array.isArray(squadStatus.teams) ? squadStatus.teams : [];
  return { ...squadStatus, teams: rows.map((row) => {
    const absences = scopeAbsencesToCompetition(row.absences, leagueId);
    return { ...row, absences, absenceCount: absences.length };
  }) };
}
function competitionLeagueIdFor(entry) {
  const list = Array.isArray(competitionsStore) ? competitionsStore : (competitionsStore.competitions || []);
  const id = entry && entry.competitionId;
  const comp = id ? list.find((item) => item && item.id === id) : null;
  const providerId = comp && comp.providers && comp.providers.apiFootball;
  return providerId ? String(providerId) : null;
}
const teams = readJson("data/teams.json", []);
const players = getPlayers(readJson("data/players.json", []));
const reportStore = readJson("data/post-match-reports.json", { records: [] });
const reports = Array.isArray(reportStore) ? reportStore : (reportStore.records || reportStore.reports || []);
const internationalTeams = readJson("data/international-teams.json", []);
const predictedLineupsStore = readJson("data/predicted-lineups.json", { matches: [], sources: {}, asOf: null });
/**
 * ÖNE ÇIKARILAN MAÇ BAĞLAMI (son 10 maç, ikili rekabet, hücum/savunma).
 * Zamanlanmış güncellemede sınırlı istekle çekilir
 * (`scripts/sync-featured-match-context.mjs`); burada yalnızca okunur.
 * Kayıt yoksa sayfa eski davranışla (yerel form + arşiv h2h) çizilir.
 */
const featuredContextStore = readJson("data/featured-match-context.json", { fixtures: {} });
const featuredContext = require("../services/featuredMatchContext.js");
const featuredSpotlight = require("../services/featuredMatchSpotlight.js");
const featuredSpotlightSettings = featuredSpotlight.withDefaults(readJson("data/featured-match-spotlight.json", {}) || {});

function providerFormRows(rows, teamId) {
  return (rows || []).map((row) => {
    const { result } = featuredContext.resultFor(row, teamId);
    const match = { homeTeam: row.homeTeam, awayTeam: row.awayTeam, kickoff: row.date, league: row.competition || "", score: { home: row.homeGoals, away: row.awayGoals } };
    return { result, match, label: `${row.homeTeam} ${row.homeGoals}-${row.awayGoals} ${row.awayTeam}` };
  });
}
const predictedLineupsById = new Map(
  (Array.isArray(predictedLineupsStore.matches) ? predictedLineupsStore.matches : [])
    .filter((row) => row && row.matchId)
    .map((row) => [row.matchId, row])
);

/**
 * Editoryal "Muhtemel 11" — matchId, data/fixture-calendar.json'daki GERÇEK
 * fikstür kimliğidir (kaynak dosyanın kendi editoryal id'si değil), bu
 * yüzden `detail.naturalId` (fromCalendar.id) ile doğrudan eşleşir; ayrı bir
 * bulanık takım-adı eşleştirmesi gerekmez.
 */
function predictedLineupFor(naturalId) {
  return (naturalId && predictedLineupsById.get(naturalId)) || null;
}

/* ------------------------------------------------------------------ */
/* 1. ADAY KAYITLAR                                                     */
/* ------------------------------------------------------------------ */

const VENUE_PLACEHOLDERS = new Set(["", "-", "–", "aciklanmadi", "belirlenmedi", "bilinmiyor", "tbd"]);
function realVenue(value) {
  const key = normalizeText(value).replace(/\s+/g, " ").trim();
  return VENUE_PLACEHOLDERS.has(key) ? null : String(value).trim();
}

function scoreOf(record) {
  const score = record && record.score;
  const pick = (value) => (value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null);
  return {
    home: pick(score && score.home),
    away: pick(score && score.away),
    halftimeHome: pick(score && score.halftimeHome),
    halftimeAway: pick(score && score.halftimeAway)
  };
}

function toCandidate(record, source) {
  record = require("../services/broadcastSchedule.js").applyVerifiedBroadcast(record);
  const eligibility = evaluateEligibility(record);
  if (!eligibility.eligible) return null;
  const homeTeam = canonicalTeamName(record.homeTeam);
  const awayTeam = canonicalTeamName(record.awayTeam);
  return {
    source,
    homeTeam,
    awayTeam,
    rawHomeTeam: record.homeTeam,
    rawAwayTeam: record.awayTeam,
    kickoff: record.kickoff,
    kickoffConfirmed: record.kickoffConfirmed,
    competitionId: eligibility.competitionId,
    league: record.league || record.competition || competitionNameFor(eligibility.competitionId, ""),
    round: record.round ?? null,
    venue: realVenue(record.venue),
    referee: record.referee || null,
    // VAR HAKEMİ AYRI BİR ALAN. Orta hakemle aynı satıra yazmak iki
    // farklı görevi tek olgu gibi göstermek olurdu; alan yoksa satır
    // sayfada HİÇ basılmaz (uydurma bir "açıklanmadı" iddiası da yok).
    varReferee: record.varReferee || record.var || null,
    broadcast: record.broadcast || null,
    status: canonicalStatus(record.status || record.providerStatus),
    providerStatus: record.providerStatus || null,
    minute: record.minute ?? record.elapsed ?? null,
    score: scoreOf(record),
    providerIds: { ...(record.providerIds || {}) },
    homeTeamLogo: record.homeTeamLogo || null,
    awayTeamLogo: record.awayTeamLogo || null,
    fetchedAt: record.fetchedAt || record.resultVerifiedAt || record.lastVerifiedAt || record.updatedAt || null
  };
}

function collectCandidates() {
  const list = [];
  for (const match of calendarMatches) {
    const candidate = toCandidate(match, "calendar");
    if (candidate) list.push(candidate);
  }
  for (const match of editorialMatches) {
    const candidate = toCandidate(match, "editorial");
    if (candidate) list.push(candidate);
  }
  for (const record of archiveRecords) {
    const match = record && record.match;
    if (!match || String(match.kickoff || "").slice(0, 10) < SEASON_START) continue;
    const candidate = toCandidate({ ...match, providerIds: match.providerIds || (record.providerIds || null) }, "archive");
    if (candidate) list.push(candidate);
  }
  for (const round of fixtures.rounds || []) {
    for (const match of round.matches || []) {
      if (!match || !match.kickoff || !CONFIRMED_FIXTURE_STATUSES.has(match.fixtureStatus)) continue;
      const tffDetail = tffDetails.find((record) => record.id === match.id);
      const candidate = toCandidate({ ...match, referee: match.referee || (tffDetail && tffDetail.referee) || null, varReferee: match.varReferee || (tffDetail && tffDetail.varReferee) || null, league: "Süper Lig", competitionId: "super-lig", round: round.round }, "fixture");
      if (candidate) list.push(candidate);
    }
  }
  // KÖŞE YAZISI SONUCU: sağlayıcı kapalıyken Avrupa kupası maçının skoru
  // yalnızca yayımlanmış maç sonu yazısında durur. Bilinen fikstürlere
  // (sicil + takvim) bağlanır; eşleşme belirsizse hiç kullanılmaz.
  const { columnResults } = require("../services/editorialResults.js");
  const known = [...loadRegistry().pages, ...calendarMatches];
  for (const record of columnResults(columnRecords, known)) {
    const candidate = toCandidate({ ...record, competitionId: record.competitionId || undefined }, "column");
    if (candidate) list.push(candidate);
  }
  // TFF kupa kayıtları EN YÜKSEK öncelikle girer: sağlayıcı takvimindeki
  // saat/rakip hataları (ör. Balıkesirspor - İstanbulspor 19:00 → TFF 15:00)
  // burada düzelir. Yeni sayfa yalnızca GÜNCEL tur için açılır; önceki
  // turların kaydı varsa düzeltilir, yoksa sayfa üretilmez.
  for (const record of cupTffContext.registryRecords()) {
    const candidate = toCandidate(record, "tff");
    if (!candidate) continue;
    candidate.cupRound = record.cupRound;
    candidate.createIfMissing = record.createIfMissing;
    candidate.curatedNames = record.curatedNames;
    list.push(candidate);
  }
  return list;
}

/* ------------------------------------------------------------------ */
/* 2. SİCİL BİRLEŞTİRME                                                 */
/* ------------------------------------------------------------------ */

const SOURCE_PRIORITY = { tff: 5, calendar: 4, editorial: 3, archive: 2, fixture: 1, column: 0 };

function findEntry(registry, candidate, lookup) {
  const ids = candidate.providerIds || {};
  if (candidate.source === "tff" || candidate.competitionId === "turkiye-kupasi") {
    if (ids.tff && lookup.byTff.has(String(ids.tff))) return lookup.byTff.get(String(ids.tff));
    // Aynı TSİ günü, aynı kupa, taraflardan biri aynı kulüp: kulüp günde tek
    // maç oynar. Sağlayıcı rakibi yanlış yazmışsa (Nilüfer Belediye ↔ TFF:
    // Gemlik Sümerbey) kayıt yine bulunur ve adresi korunarak düzeltilir.
    // Sağlayıcı/arşiv adayları da aynı yoldan eşleşir: TFF adıyla yeniden
    // adlandırılmış kayıt, eski adla gelen arşiv satırı için yinelenmez.
    const day = istanbulDay(candidate.kickoff);
    const hit = registry.pages.find((entry) => entry.competitionId === "turkiye-kupasi" && istanbulDay(entry.kickoff) === day &&
      (sameClub(entry.homeTeam, candidate.homeTeam) || sameClub(entry.awayTeam, candidate.awayTeam)));
    if (hit) return hit;
  }
  if (ids.apiFootball && lookup.byApiFootball.has(String(ids.apiFootball))) return lookup.byApiFootball.get(String(ids.apiFootball));
  if (ids.theSportsDb && lookup.byTheSportsDb.has(String(ids.theSportsDb))) return lookup.byTheSportsDb.get(String(ids.theSportsDb));
  if (ids.footballData && lookup.byFootballData && lookup.byFootballData.has(String(ids.footballData))) return lookup.byFootballData.get(String(ids.footballData));
  // LİG EŞLEŞMESİ (lig + sezon + ev|deplasman): sezonda tek maç. Tarih
  // sonradan değişse de (erteleme, TV seçimi) kayıt aynı adreste güncellenir.
  if (ids.leaguePair && lookup.byLeaguePair && lookup.byLeaguePair.has(String(ids.leaguePair))) return lookup.byLeaguePair.get(String(ids.leaguePair));
  const identity = identityOf(candidate);
  if (identity && lookup.byIdentity.has(identity)) return lookup.byIdentity.get(identity);
  // Yazım farkı (Rizespor / Çaykur Rizespor): kulüp çifti + gün eşleşmesi.
  return registry.pages.find((entry) => isSameFixture(entry, candidate) &&
    sameClub(entry.homeTeam, candidate.homeTeam) && sameClub(entry.awayTeam, candidate.awayTeam)) || null;
}

function indexEntry(entry, lookup) {
  const ids = entry.providerIds || {};
  if (ids.tff && lookup.byTff) lookup.byTff.set(String(ids.tff), entry);
  if (ids.apiFootball) lookup.byApiFootball.set(String(ids.apiFootball), entry);
  if (ids.theSportsDb) lookup.byTheSportsDb.set(String(ids.theSportsDb), entry);
  if (ids.footballData && lookup.byFootballData) lookup.byFootballData.set(String(ids.footballData), entry);
  if (ids.leaguePair && lookup.byLeaguePair) lookup.byLeaguePair.set(String(ids.leaguePair), entry);
  if (entry.identity) lookup.byIdentity.set(entry.identity, entry);
}

function mergeCandidate(entry, candidate) {
  const before = JSON.stringify(entry);
  const priority = SOURCE_PRIORITY[candidate.source] || 0;
  const entryPriority = SOURCE_PRIORITY[entry.primarySource] || 0;

  // TFF kupa kaydı: takım adları resmî eşleşmeden (adres/slug DEĞİŞMEZ),
  // tur numarası kupa bölümünden.
  if (candidate.source === "tff") {
    if (candidate.curatedNames && candidate.curatedNames.home) entry.homeTeam = candidate.homeTeam;
    if (candidate.curatedNames && candidate.curatedNames.away) entry.awayTeam = candidate.awayTeam;
    if (candidate.cupRound) entry.cupRound = candidate.cupRound;
  }
  // TFF'nin yazdığı durum ve skor, daha düşük öncelikli bir kaynakla ezilmez.
  const statusLocked = entry.primarySource === "tff" && candidate.source !== "tff";

  // Kimlik alanları: en güvenilir kaynak kazanır, diğerleri boşluğu doldurur.
  if (priority >= entryPriority) {
    entry.kickoff = candidate.kickoff || entry.kickoff;
    entry.primarySource = candidate.source;
  }
  // Resmî saat doğrulandıysa TBD yer tutucusu sayfada kalmaz.
  if (candidate.kickoffConfirmed === true && (priority >= entryPriority || entry.kickoffConfirmed !== true)) {
    entry.kickoff = candidate.kickoff || entry.kickoff;
    entry.kickoffConfirmed = true;
    if (candidate.providerStatus && candidate.providerStatus !== "TBD") entry.providerStatus = candidate.providerStatus;
  } else if (candidate.kickoffConfirmed === false && entry.kickoffConfirmed !== true) {
    entry.kickoffConfirmed = false;
  }
  if (!entry.venue && candidate.venue) entry.venue = candidate.venue;
  else if (candidate.venue && priority >= entryPriority && candidate.source !== "fixture") entry.venue = candidate.venue;
  if (candidate.referee && (priority >= entryPriority || !entry.referee)) entry.referee = candidate.referee;
  if (candidate.varReferee && (priority >= entryPriority || !entry.varReferee)) entry.varReferee = candidate.varReferee;
  if (candidate.broadcast && (priority >= entryPriority || !entry.broadcast)) entry.broadcast = candidate.broadcast;
  if (!entry.competitionId && candidate.competitionId) entry.competitionId = candidate.competitionId;
  if (!entry.league && candidate.league) entry.league = candidate.league;
  if ((entry.round === null || entry.round === undefined) && candidate.round !== null) entry.round = candidate.round;
  if (!entry.homeTeamLogo && candidate.homeTeamLogo) entry.homeTeamLogo = candidate.homeTeamLogo;
  if (!entry.awayTeamLogo && candidate.awayTeamLogo) entry.awayTeamLogo = candidate.awayTeamLogo;
  for (const [provider, id] of Object.entries(candidate.providerIds || {})) {
    if (id && !entry.providerIds[provider]) entry.providerIds[provider] = String(id);
  }

  // DURUM GERİ GİTMEZ: bitmiş bir maç, bayat bir "SCHEDULED" kayıtla
  // "başlamadı"ya dönmez. Aynı sıradaki (ör. iki canlı kayıt) durumda daha
  // taze olan kazanır.
  const candidateRank = STATE_RANK[candidate.status] ?? 0;
  const entryRank = STATE_RANK[entry.status] ?? 0;
  const fresher = String(candidate.fetchedAt || "") >= String(entry.statusFetchedAt || "");
  if (!statusLocked && (candidateRank > entryRank || (candidateRank === entryRank && fresher && candidateRank > 0))) {
    entry.status = candidate.status;
    entry.providerStatus = candidate.providerStatus;
    entry.minute = candidate.minute;
    entry.statusFetchedAt = candidate.fetchedAt || entry.statusFetchedAt || null;
    if (candidate.score.home !== null && candidate.score.away !== null) {
      entry.score.home = candidate.score.home;
      entry.score.away = candidate.score.away;
    }
  }
  if (!statusLocked && candidate.score.halftimeHome !== null && candidate.score.halftimeAway !== null && (entry.score.halftimeHome === null || candidateRank >= entryRank)) {
    entry.score.halftimeHome = candidate.score.halftimeHome;
    entry.score.halftimeAway = candidate.score.halftimeAway;
  }

  entry.identity = identityOf(entry) || entry.identity;
  return JSON.stringify(entry) !== before;
}

/**
 * EMEKLİ MAÇ ADRESLERİ — YENİDEN DOĞMAZ.
 *
 * Bir maç sayfası kaldırılıp vercel.json'da 301'lendiyse (ör. Fransa kulübü
 * olmayan "Ligue 1" maçları, bkz. data/league-identity-report.json) o adres bir
 * daha sicile girmemeli. Girerse sayfa dosyası yeniden üretilir, site haritasına
 * ve iç bağlantılara yazılır; oysa vercel.json yönlendirmesi dosyadan önce
 * çalıştığı için adres HİÇ açılmaz: haritada 301 veren URL ("Sitemap contains
 * redirect"), 301'e giden iç bağlantılar ve kanonikleri yönlendiren EN eşleri.
 *
 * Bu durum yalnızca TAM derlemede (`npm run build`, Vercel ve günlük tam koşu)
 * görülüyordu: arşiv geri yüklemesi (backfill-historical-match-archive) lig
 * kimliği olmayan eski "Ligue 1" satırlarını aday olarak yeniden getiriyor,
 * saatlik koşu ise sicili olduğu gibi koruduğu için saklıyordu.
 *
 * Kaynaklar: (1) vercel.json'da kaynağı `/mac/<slug>` olan her yönlendirme,
 * (2) kimlik onarım raporundaki kaldırılmış sayfalar.
 */
const RETIRED_MATCH_SLUGS = (() => {
  const retired = new Set();
  const redirects = (readJson("vercel.json", { redirects: [] }).redirects) || [];
  for (const rule of redirects) {
    const match = /^\/mac\/([a-z0-9-]+?)(?:\.html)?$/.exec(String(rule && rule.source || ""));
    if (match) retired.add(match[1]);
  }
  const report = readJson("data/league-identity-report.json", { removedMatchPages: [] });
  for (const page of report.removedMatchPages || []) {
    if (page && page.slug) retired.add(page.slug);
  }
  return retired;
})();

function newEntry(candidate) {
  const slug = trSlugFor(candidate.homeTeam, candidate.awayTeam, candidate.kickoff);
  const enSlug = enSlugFor(candidate.homeTeam, candidate.awayTeam, candidate.kickoff);
  if (!slug || !enSlug) return null;
  if (RETIRED_MATCH_SLUGS.has(slug)) return null;
  return {
    slug,
    enSlug,
    identity: identityOf(candidate),
    homeTeam: candidate.homeTeam,
    awayTeam: candidate.awayTeam,
    kickoff: candidate.kickoff,
    kickoffConfirmed: candidate.kickoffConfirmed,
    competitionId: candidate.competitionId,
    league: candidate.league,
    round: candidate.round,
    venue: candidate.venue,
    referee: candidate.referee,
    varReferee: candidate.varReferee,
    broadcast: candidate.broadcast,
    status: candidate.status,
    providerStatus: candidate.providerStatus,
    minute: candidate.minute,
    score: candidate.score,
    providerIds: Object.fromEntries(Object.entries(candidate.providerIds || {}).filter(([, id]) => id).map(([provider, id]) => [provider, String(id)])),
    homeTeamLogo: candidate.homeTeamLogo,
    awayTeamLogo: candidate.awayTeamLogo,
    primarySource: candidate.source,
    statusFetchedAt: candidate.fetchedAt || null,
    indexable: true,
    createdAt: new Date(NOW).toISOString(),
    updatedAt: new Date(NOW).toISOString()
  };
}

/**
 * AYNI MAÇIN İKİ SİCİL KAYDI TEKE İNER.
 *
 * Millî maçta bir kaynak "İtalya", diğeri "Italy" yazınca eski kimlik
 * hesabı iki kayıt (iki slug, iki indekslenebilir sayfa) üretmişti. Aynı
 * kimlik (+ aynı başlama saati) ya da aynı API-Football fikstür kimliği
 * taşıyan kayıtlardan İLK OLUŞTURULAN kalır (adresi en eski, bağlantısı en
 * çok olan); diğerinin sağlayıcı kimlikleri ona taşınır, sayfası
 * `pruneStalePages` ile silinir ve eski adres vercel.json'da 301'lenir.
 */
function collapseDuplicateEntries(registry) {
  const keep = new Map();
  const dropped = [];
  const ordered = registry.pages.slice().sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  for (const entry of ordered) {
    const keys = [];
    const identity = identityOf(entry);
    if (identity) keys.push(`id:${identity}|${entry.kickoff || ""}`);
    if (entry.providerIds && entry.providerIds.apiFootball) keys.push(`af:${entry.providerIds.apiFootball}`);
    const survivor = keys.map((key) => keep.get(key)).find(Boolean);
    if (survivor && survivor !== entry) {
      for (const [provider, id] of Object.entries(entry.providerIds || {})) {
        if (id && !survivor.providerIds[provider]) survivor.providerIds[provider] = String(id);
      }
      for (const field of ["venue", "referee", "varReferee", "broadcast", "round", "competitionId", "league", "homeTeamLogo", "awayTeamLogo"]) {
        if ((survivor[field] === null || survivor[field] === undefined || survivor[field] === "") && entry[field] !== null && entry[field] !== undefined) survivor[field] = entry[field];
      }
      dropped.push({ from: entry.slug, fromEn: entry.enSlug, to: survivor.slug, toEn: survivor.enSlug });
      for (const key of keys) if (!keep.has(key)) keep.set(key, survivor);
      continue;
    }
    for (const key of keys) if (!keep.has(key)) keep.set(key, entry);
  }
  if (dropped.length) {
    const gone = new Set(dropped.map((item) => item.from));
    registry.pages = registry.pages.filter((entry) => !gone.has(entry.slug));
    for (const item of dropped) console.log(`[match-seo] yinelenen kayıt birleştirildi: ${item.from} → ${item.to}`);
  }
  return dropped;
}

function mergeRegistry(registry, candidates) {
  collapseDuplicateEntries(registry);
  const lookup = { byApiFootball: new Map(), byTheSportsDb: new Map(), byFootballData: new Map(), byLeaguePair: new Map(), byIdentity: new Map(), byTff: new Map() };
  const slugs = new Set();
  for (const entry of registry.pages) {
    indexEntry(entry, lookup);
    slugs.add(entry.slug);
  }
  let added = 0;
  let updated = 0;
  // "Güncellendi" kararı KOŞU SONUNDA verilir: aynı maçın iki sağlayıcı
  // kaydı ara adımda bir alanı ileri-geri yazabilir; koşu sonunda kayıt
  // başlangıçtakiyle aynıysa `updatedAt` ilerlemez (sicil boşuna değişmez).
  const snapshot = new Map(registry.pages.map((entry) => [entry.slug, JSON.stringify(entry)]));
  const ordered = candidates.slice().sort((left, right) => (SOURCE_PRIORITY[right.source] || 0) - (SOURCE_PRIORITY[left.source] || 0));
  for (const candidate of ordered) {
    const existing = findEntry(registry, candidate, lookup);
    if (existing) {
      if (mergeCandidate(existing, candidate)) indexEntry(existing, lookup);
      continue;
    }
    // Köşe yazısı sonucu yeni sayfa AÇMAZ: yalnızca var olan maçı tamamlar.
    if (candidate.source === "column") continue;
    if (candidate.source === "tff" && !candidate.createIfMissing) continue;
    const entry = newEntry(candidate);
    if (!entry) continue;
    if (candidate.cupRound) entry.cupRound = candidate.cupRound;
    // Aynı slug'a ikinci bir maç düşerse (aynı gün, aynı çift, farklı
    // yarışma) kısa yarışma eki alır; ilk sayfa adresini korur.
    if (slugs.has(entry.slug)) {
      entry.slug = `${entry.slug}-${entry.competitionId}`;
      entry.enSlug = `${entry.enSlug}-${entry.competitionId}`;
    }
    slugs.add(entry.slug);
    registry.pages.push(entry);
    indexEntry(entry, lookup);
    added += 1;
  }
  for (const entry of registry.pages) {
    const before = snapshot.get(entry.slug);
    if (before !== undefined && before !== JSON.stringify(entry)) {
      entry.updatedAt = new Date(NOW).toISOString();
      updated += 1;
    }
  }
  return { added, updated };
}

/**
 * YER TUTUCU GÜNLE AÇILMIŞ ADRES, RESMÎ GÜNE TAŞINIR.
 *
 * Slug ilk üretimde kilitlenir; ertelemede adres değişmez. Ama TBD yer
 * tutucusu gerçek gün değildir. Resmî kaynak günü netleştirince kanonik
 * adres yeni güne alınır; eski adres vercel.json'da 301 kalır.
 */
function realignOfficialDateSlugs(registry) {
  const facts = loadFacts();
  let moved = 0;
  for (const entry of registry.pages) {
    const fact = findFactForMatch(entry, facts);
    if (!fact || !fact.realignSlug) continue;
    const nextSlug = trSlugFor(entry.homeTeam, entry.awayTeam, fact.kickoff);
    const nextEn = enSlugFor(entry.homeTeam, entry.awayTeam, fact.kickoff);
    if (!nextSlug || !nextEn) continue;
    entry.kickoff = fact.kickoff;
    entry.kickoffConfirmed = true;
    if (fact.providerStatus) entry.providerStatus = fact.providerStatus;
    if (fact.venue) entry.venue = fact.venue;
    entry.identity = identityOf(entry) || entry.identity;
    if (entry.slug !== nextSlug) {
      const previous = new Set([...(entry.previousSlugs || []), entry.slug, ...(fact.previousSlugs || [])].filter((slug) => slug && slug !== nextSlug));
      entry.previousSlugs = [...previous];
      entry.slug = nextSlug;
      moved += 1;
    }
    if (entry.enSlug !== nextEn) {
      const previousEn = new Set([...(entry.previousEnSlugs || []), entry.enSlug, ...(fact.previousEnSlugs || [])].filter((slug) => slug && slug !== nextEn));
      entry.previousEnSlugs = [...previousEn];
      entry.enSlug = nextEn;
    }
  }
  return moved;
}

/**
 * ÜCRETSİZ SONUÇLA KAPANIŞ — sağlayıcı takvimi sustuğunda maç "sonuç
 * bekleniyor" hâlinde takılı kalmasın.
 *
 * Başlama saatinden en az FREE_RESULT_AFTER_MS geçmiş, bitmiş/ertelenmiş/
 * iptal/yarıda kalmış OLMAYAN her kayıt için depodaki ücretsiz sonuç
 * kaynakları (services/freeMatchResults.js: takım sayfaları, maç dosyaları,
 * TFF kupa listesi ve zamanlanmış TFF taramasının defteri) aranır. İki takım
 * ve gün eşleşirse kayıt FINISHED olur. Sağlayıcıya istek atılmaz.
 */
const FREE_RESULT_AFTER_MS = 2 * 60 * 60 * 1000;
function applyFreeResults(registry) {
  const rows = freeResults.collectFreeResultRows(root);
  let applied = 0;
  for (const entry of registry.pages) {
    const status = canonicalStatus(entry.status || entry.providerStatus);
    if ((status === "FINISHED" || status === "AWARDED") && hasScore(entry.score)) continue;
    if (["POSTPONED", "CANCELLED", "ABANDONED", "INTERRUPTED"].includes(status)) continue;
    const kickoff = Date.parse(entry.kickoff || "");
    if (!Number.isFinite(kickoff) || NOW - kickoff < FREE_RESULT_AFTER_MS) continue;
    const hit = freeResults.findFreeResult(entry, rows);
    if (!hit) continue;
    entry.status = "FINISHED";
    entry.providerStatus = "FT";
    entry.minute = null;
    entry.score = { ...(entry.score || {}), home: hit.score.home, away: hit.score.away, halftimeHome: entry.score ? entry.score.halftimeHome ?? null : null, halftimeAway: entry.score ? entry.score.halftimeAway ?? null : null };
    entry.resultSource = hit.source === "local" ? "verified-local" : "tff";
    entry.statusFetchedAt = new Date(NOW).toISOString();
    entry.updatedAt = new Date(NOW).toISOString();
    applied += 1;
  }
  if (applied) console.log(`[match-seo-pages] ücretsiz kaynaktan sonuç işlendi: ${applied} maç`);
  return applied;
}

/* ------------------------------------------------------------------ */
/* 3. SAYFA BAĞLAMI                                                     */
/* ------------------------------------------------------------------ */

const playerIndex = (() => {
  const byName = new Map();
  const byProvider = new Map();
  for (const player of players) {
    if (!player || !player.id) continue;
    if (!publicPlayerVerified(player)) continue;
    if (player.providerId) byProvider.set(String(player.providerId), player);
    for (const alias of [player.name, player.fullName, ...(Array.isArray(player.aliases) ? player.aliases : [])]) {
      const key = normalizeText(alias).replace(/[^a-z0-9]+/g, " ").trim();
      if (key && !byName.has(key)) byName.set(key, player);
    }
  }
  return {
    find(name, providerId) {
      if (providerId && byProvider.has(String(providerId))) return byProvider.get(String(providerId));
      const key = normalizeText(name).replace(/[^a-z0-9]+/g, " ").trim();
      return key ? byName.get(key) || null : null;
    }
  };
})();

function publicPlayerVerified(player) {
  try {
    const { publicPlayerView } = require("../services/cardCredibility.js");
    return publicPlayerView(player).verified;
  } catch {
    return false;
  }
}

function sameMatch(entry, record) {
  return record && isSameFixture(entry, record) && sameClub(entry.homeTeam, record.homeTeam) && sameClub(entry.awayTeam, record.awayTeam);
}

/**
 * UNDERSTAT ŞUT DEPOSU — ŞUT HARİTASI VE xG EĞRİSİNİN KAYNAĞI.
 *
 * Ana sağlayıcı şut koordinatı vermiyor; beş büyük ligdeki maçlar için
 * koordinatlar `scripts/sync-understat-shots.mjs` ile önceden çekilip
 * depoya yazılıyor. Depo yoksa ya da maç kapsam dışıysa alan boş kalır
 * ve şut haritası bölümü GİZLİ doğar — uydurma koordinat üretilmez.
 */
const understatShots = (() => {
  try {
    const raw = fs.readFileSync(path.join(root, "data", "understat-shots.json"), "utf8");
    const parsed = JSON.parse(raw);
    return parsed && parsed.matches && typeof parsed.matches === "object" ? parsed.matches : {};
  } catch {
    return {};
  }
})();

function shotsFor(entry) {
  const record = entry && entry.slug ? understatShots[entry.slug] : null;
  return record && Array.isArray(record.shots) && record.shots.length ? record.shots : [];
}

function detailFor(entry) {
  const ids = entry.providerIds || {};
  const fromCalendar = calendarMatches.find((match) => (ids.apiFootball && match.providerIds && String(match.providerIds.apiFootball) === String(ids.apiFootball)) || sameMatch(entry, match)) || null;
  const fromArchive = archiveRecords.find((record) => sameMatch(entry, record.match)) || null;
  const fromEditorial = editorialMatches.find((match) => sameMatch(entry, match)) || null;
  // TFF resmî maç sayfası: gol/kart/değişiklik ve ilk 11 için birinci kaynak.
  // Skoru sicildeki nihai skorla aynı değilse kullanılmaz.
  const fromTff = tffDetails.find((record) => sameMatch(entry, record) &&
    (!hasScore(entry.score) || (record.score.home === entry.score.home && record.score.away === entry.score.away))) || null;
  const sources = [fromTff, fromCalendar, fromArchive && fromArchive.match, fromEditorial].filter(Boolean);
  const pickArray = (key, predicate) => {
    for (const source of sources) {
      const value = source[key];
      if (Array.isArray(value) && value.length && (!predicate || predicate(value))) return value;
    }
    return [];
  };
  const twoSided = (rows) => rows.some((row) => row && row.home !== undefined && row.away !== undefined);
  // Kupa maçında sağlayıcı olayı yoksa gol ve kartlar TFF maç kâğıdından.
  const providerEvents = pickArray("events");
  const events = providerEvents.length ? providerEvents : cupTffContext.eventsFor(entry, entry.homeTeam, entry.awayTeam);
  const substitutions = pickArray("substitutions");
  return {
    calendar: fromCalendar,
    tff: fromTff,
    archive: fromArchive,
    editorial: fromEditorial,
    events,
    substitutions,
    lineups: pickArray("lineups"),
    // Maç merkezi zenginleştirmesi (oyuncu puanları, ısı haritası, şut
    // haritası) bu iki alandan besleniyor. Depoda yoksa boş dizi kalır ve
    // ilgili bölümler hiç açılmaz — uydurma yok.
    players: pickArray("players"),
    // Şut koordinatı ana sağlayıcıda yok; varsa Understat deposundan gelir
    // (beş büyük lig). Kapsam dışı maçta boş kalır ve bölüm açılmaz.
    shots: pickArray("shots").length ? pickArray("shots") : shotsFor(entry),
    statistics: pickArray("statistics", twoSided),
    coaches: (fromEditorial && fromEditorial.coaches) || null,
    summary: (fromEditorial && fromEditorial.summary) || null,
    prediction: (fromCalendar && fromCalendar.prediction) || null,
    naturalId: (fromCalendar && fromCalendar.id) || (fromEditorial && fromEditorial.id) || null
  };
}

function analysisFor(entry) {
  return analyses.find((record) => record && record.homeContext && isSameFixture(
    entry,
    { homeTeam: record.homeContext.teamName, awayTeam: record.awayContext && record.awayContext.teamName, kickoff: record.kickoff }
  )) || null;
}

function reportFor(entry) {
  // Yalnızca gerçekten üretilmiş rapor sayfasına bağlanılır; depoda kayıt
  // olup sayfası olmayan (store-only / henüz yazılmamış) rapor bağlanmaz.
  return reports.find((report) => report && report.seo && report.seo.path && sameMatch(entry, report) &&
    report.publishState !== "store-only" && fs.existsSync(path.join(root, String(report.seo.path).replace(/^\//, "")))) || null;
}

/** Bitmiş maç havuzu (arşiv + takvim), form ve sonraki maç hesapları için. */
const finishedPool = (() => {
  const pool = [];
  const seen = new Set();
  const push = (match) => {
    if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff) return;
    if (canonicalStatus(match.status || match.providerStatus) !== "FINISHED") return;
    if (!hasScore(match.score)) return;
    const key = identityOf({ ...match, homeTeam: nationLabel(match.homeTeam, "en"), awayTeam: nationLabel(match.awayTeam, "en") });
    if (!key || seen.has(key)) return;
    seen.add(key);
    // `status` prematch-stats.build için ŞART: alan yoksa her satır elenip
    // "Maç öncesi veriler" kutusu "0 doğrulanmış sonuç" yazıyordu.
    pool.push({ homeTeam: match.homeTeam, awayTeam: match.awayTeam, kickoff: match.kickoff, league: match.league || match.competition || "", score: match.score, status: "FINISHED" });
  };
  // TFF resmî sonuçları önce: sağlayıcı takvimi donmuşken form bunlardan gelir.
  for (const round of fixtures.rounds || []) for (const match of round.matches || []) push({ ...match, league: "Süper Lig" });
  for (const match of editorialMatches) push(match);
  for (const record of archiveRecords) push(record.match);
  for (const match of calendarMatches) push(match);
  return pool.sort((left, right) => String(right.kickoff).localeCompare(String(left.kickoff)));
})();

const upcomingPool = (() => {
  const pool = [];
  const seen = new Set();
  const push = (match, league) => {
    if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff) return;
    if (canonicalStatus(match.status || match.providerStatus) !== "SCHEDULED") return;
    const key = identityOf(match);
    if (!key || seen.has(key)) return;
    seen.add(key);
    pool.push({ homeTeam: match.homeTeam, awayTeam: match.awayTeam, kickoff: match.kickoff, league: league || match.league || "" });
  };
  for (const match of calendarMatches) push(match);
  for (const round of fixtures.rounds || []) for (const match of round.matches || []) if (match && match.kickoff) push(match, "Süper Lig");
  return pool.sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)));
})();

/**
 * FARKLI TAKIM İŞARETİ. `sameClub` bulanık eşler; "Barcelona W" (kadın),
 * "Barcelona SC" (Ekvador), "Barcelona B" ya da "Galatasaray U19" aynı
 * kulübün A takımı sayılıp forma giriyordu (13 Ekim Galatasaray - Barcelona
 * sayfasında görüldü). Aday adda bu işaretlerden biri olup sayfadaki adda
 * yoksa eşleşme reddedilir.
 */
const OTHER_SIDE_MARKERS = new Set(["w", "women", "femenino", "feminino", "kadin", "b", "ii", "sc", "u17", "u18", "u19", "u20", "u21", "u23", "reserves", "youth"]);
function markerTokens(name) {
  return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").toLowerCase().split(/[^a-z0-9]+/).filter((token) => OTHER_SIDE_MARKERS.has(token));
}
function sameSide(candidate, team) {
  if (!sameClub(candidate, team)) return false;
  const own = new Set(markerTokens(team));
  return markerTokens(candidate).every((token) => own.has(token));
}

function isTeamMatch(match, teamName) {
  const team = nationLabel(teamName, "en");
  return sameSide(nationLabel(match.homeTeam, "en"), team) || sameSide(nationLabel(match.awayTeam, "en"), team);
}

/**
 * ADAŞ KULÜP SÜZGECİ.
 * sameClub kelime sınırıyla "içerme" eşleşmesi yapar: "Arsenal", "Arsenal
 * Sarandí" ve "Arsenal Tivat" ile de eşleşir. Havuzda takımın adı birebir
 * geçen maçlar varsa yalnızca onlar kalır; adaş kulüplerin maçları forma ve
 * sıradaki maçlara karışmaz. Birebir eşleşme yoksa eski davranış korunur.
 */
function exactClubKey(name) {
  return String(nationLabel(name, "en") || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function preferExactClub(matches, teamName) {
  const key = exactClubKey(teamName);
  const exact = matches.filter((match) => exactClubKey(match.homeTeam) === key || exactClubKey(match.awayTeam) === key);
  return exact.length ? exact : matches;
}

function formFor(teamName, beforeKickoff) {
  const rows = preferExactClub(finishedPool
    .filter((match) => isTeamMatch(match, teamName) && String(match.kickoff) < String(beforeKickoff)), teamName)
    .slice(0, 5)
    .map((match) => {
      const home = sameSide(nationLabel(match.homeTeam, "en"), nationLabel(teamName, "en"));
      const goalsFor = home ? match.score.home : match.score.away;
      const goalsAgainst = home ? match.score.away : match.score.home;
      const result = goalsFor > goalsAgainst ? "W" : goalsFor < goalsAgainst ? "L" : "D";
      return { result, match, label: `${match.homeTeam} ${match.score.home}-${match.score.away} ${match.awayTeam}` };
    });
  return rows;
}

function nextFor(teamName, afterKickoff) {
  return preferExactClub(upcomingPool
    .filter((match) => isTeamMatch(match, teamName) && String(match.kickoff) > String(afterKickoff)), teamName)
    .slice(0, 3);
}

function logoFor(teamName, fallback) {
  if (fallback) return fallback;
  for (const table of Object.values(standings)) {
    const row = table && Array.isArray(table.table) ? table.table.find((item) => sameClub(item.team || item.name, teamName)) : null;
    if (row && row.logo) return row.logo;
  }
  const intl = internationalTeams.find((team) => team && sameClub(team.name, teamName));
  return (intl && intl.logo) || null;
}

/**
 * MAÇ → PUAN DURUMU EŞLEŞTİRMESİ.
 *
 * Tek yetkili kaynak services/standingsResolver.js: tablo maçın
 * `competitionId`'sinden seçilir ve sezonu maçın sezonuyla doğrulanır.
 * Burada lig tahmini yapılmaz, "bulunamazsa Süper Lig" gibi bir yedek
 * yoktur — çözümleyici `status: "unavailable"` döndüğünde bölüm dürüst
 * notu basar (bkz. standingsSectionHtml).
 */
function standingsFor(entry) {
  return resolveStandingsForMatch(
    { competitionId: entry.competitionId, league: entry.league, providerLeagueId: entry.providerLeagueId, kickoff: entry.kickoff },
    { store: standings }
  );
}

/* ------------------------------------------------------------------ */
/* 4. BAĞLANTI HARİTASI                                                 */
/* ------------------------------------------------------------------ */

const fileExists = (relative) => fs.existsSync(path.join(root, relative));

function teamLinks(teamName, locale, base) {
  const slug = teamSlug(canonicalTeamName(teamName));
  const isSuperLig = Boolean(teams.find((team) => sameClub(team.name, teamName)));
  if (locale === "en") {
    const page = `en/team/${slug}.html`;
    if (!fileExists(page)) return { page: null, fixtures: null, standings: null };
    // "Takım puan durumu" bağlantısı yalnızca takımın GERÇEKTEN oynadığı lige
    // gider. Burası eskiden hangi takım olursa olsun Süper Lig tablosuna
    // bağlıyordu: İngilizce tarafta bir La Liga kulübünün altında Süper Lig
    // tablosu bağlantısı duruyordu. Adres main'deki #266 ile temiz adrese
    // taşındı (uzantısız).
    return {
      page: `${base}${page}`,
      fixtures: `${base}${page}`,
      standings: isSuperLig ? `${base}en/super-lig-standings` : null
    };
  }
  if (BIG_FOUR.includes(slug)) {
    return {
      page: teamHubHref(teamName, base),
      fixtures: `${base}${slug}-maclari.html`,
      standings: `${base}${slug}-puan-durumu`
    };
  }
  if (isSuperLig) {
    // Görev 6: 18 takımın hepsinin profil/maçları/puan sayfası var.
    const pageSlug = teamPageSlug(teamName);
    if (pageSlug) {
      return { page: teamProfileHref(teamName, base), fixtures: `${base}${pageSlug}-maclari.html`, standings: `${base}${pageSlug}-puan-durumu` };
    }
    return { page: `${base}takim-detay.html?team=${encodeURIComponent(teamName)}`, fixtures: `${base}super-lig-fikstur.html`, standings: `${base}super-lig-puan-durumu` };
  }
  return { page: null, fixtures: null, standings: null };
}

/**
 * LİGE ÖZEL KRALLIK SAYFALARI. `gol-kralligi.html` / `asist-kralligi.html`
 * YALNIZCA Süper Lig tablosunu yayınlar; başka bir ligin maç sayfasından
 * oraya bağlantı vermek, kullanıcıyı yanlış ligin tablosuna götürür. Bu
 * yüzden bağlantı yarışma kimliğine bakarak verilir, hiçbir lige varsayılan
 * olarak düşülmez.
 */
const LEADER_PAGES = {
  "super-lig": { tr: { scorers: "gol-kralligi.html", assists: "asist-kralligi.html" } }
};

/** Süper Kupa'nın lig sayfası yok; program, statlar ve kanal bu rehberde. */
const SUPER_CUP_GUIDE = { tr: "super-kupa-2027-ne-zaman-hangi-kanalda.html", en: "en/guides/turkish-super-cup-2027-dates-tv.html" };

function leagueLinks(entry, locale, base) {
  const catalog = STANDINGS_LEAGUES[entry.competitionId];
  const leaguePage = `lig/${entry.competitionId}.html`;
  const leaderPages = (LEADER_PAGES[entry.competitionId] || {})[locale] || null;
  const leaderHref = (relative) => (relative && fileExists(relative) ? `${base}${relative}` : null);
  const leaders = {
    scorers: leaderPages ? leaderHref(leaderPages.scorers) : null,
    assists: leaderPages ? leaderHref(leaderPages.assists) : null
  };
  if (locale === "en") {
    // KATALOGDA OLMAK, SAYFANIN ÜRETİLDİĞİ ANLAMINA GELMEZ. TR sayfası olup
    // EN karşılığı olmayan yarışmalar var (1. Lig); katalog kaydına bakıp
    // bağlantı basmak, olmayan bir sayfaya götürüyordu.
    // Varlık denetimi diskteki dosyaya, bağlantı ise kanonik (uzantısız)
    // adrese bakar.
    const enPage = catalog ? `en/${catalog.slugEn}.html` : null;
    // Kupa maçının üst sayfası İngilizce kupa ana sayfası (fikstür, sonuç, kanal).
    const league = entry.competitionId === "turkiye-kupasi" ? `${base}en/turkish-cup.html`
      : entry.competitionId === "turkcell-super-kupa" ? `${base}${SUPER_CUP_GUIDE.en}` : null;
    return { standings: enPage && fileExists(enPage) ? `${base}en/${catalog.slugEn}` : null, league, leaders };
  }
  const trPage = catalog ? `${catalog.slugTr}.html` : null;
  return {
    standings: trPage && fileExists(trPage) ? `${base}${catalog.slugTr}` : null,
    league: entry.competitionId === "turkcell-super-kupa" ? `${base}${SUPER_CUP_GUIDE.tr}` : fileExists(leaguePage) ? `${base}${leaguePage}` : null,
    leaders
  };
}

/* ------------------------------------------------------------------ */
/* 5. SAYFA ÜRETİMİ                                                     */
/* ------------------------------------------------------------------ */

function pageTitles(entry, state, locale, disambiguate, options = {}) {
  // Gol/kart dökümü yoksa açıklama onları VAAT ETMEZ (yalnızca skoru bilinen maç).
  const thin = options.hasDetail === false;
  // BAŞLIKTAKİ AD SUNUMDUR. Millî maç kayıtları ülke adlarını Türkçe
  // saklıyor ("İtalya"); İngilizce başlıkta "Türkiye vs İtalya" yazmak, o
  // sayfanın kendi arama niyetiyle ("Turkey Italy live score") çelişirdi.
  // `nationLabel` yalnızca ülke adlarını çevirir, kulüp adına dokunmaz ve
  // tanımadığı adı olduğu gibi döndürür (services/displayLabels.js).
  const home = nationLabel(entry.homeTeam, locale);
  const away = nationLabel(entry.awayTeam, locale);
  const score = hasScore(entry.score) ? `${entry.score.home}-${entry.score.away}` : "";
  const day = shortDate(entry.kickoff, locale);
  const hour = clock(entry.kickoff);
  // Başlık "…Hangi Kanalda?" diye soruyor; SERP parçacığı da cevabı
  // taşımalı, yoksa okuyucu tıklamadan önce cevabı göremiyor. Kanal
  // açıklamanın BAŞINA yakın duruyor: `normalize-meta` 160 karakterden
  // sonrasını kesiyor, kuyruğa yazılan kanal parçacıkta görünmezdi.
  // `broadcastChannel()` yalnızca DOĞRULANMIŞ kanalı döndürüyor: elle
  // doğrulama → yayıncının resmî akışının taraması (beIN SPORTS 1 …) →
  // maç kaydı → Süper Lig yayın hakkı ("beIN SPORTS"). Bilinmiyorsa başlıkta
  // ve açıklamada kanal hiç geçmiyor — tahmin edilen bir kanal adı SERP'te
  // doğrulanmış gibi okunurdu.
  const { broadcastChannel } = require("../services/broadcastSchedule.js");
  const channel = state === "pre" ? broadcastChannel(entry) : "";
  // Öne çıkarılan maç (featuredFixtures): açıklama sayfadaki ek bölümleri
  // (son 10 maç, analiz, tahmin) da söyler. Başlık kuralı herkes için aynı.
  const featured = state === "pre" && Boolean(featuredSpotlight.featuredFixtureFor(entry, featuredSpotlightSettings.featuredFixtures));
  // "Son 10 maç" yalnızca sayfada gerçekten varsa söylenir.
  const focusForTitle = featured ? featuredContext.contextForEntry(featuredContextStore, entry) : null;
  const hasLast10 = Boolean(focusForTitle && focusForTitle.last10 && (focusForTitle.last10.home.length || focusForTitle.last10.away.length));
  let title;
  let description;
  let h1;
  if (locale === "tr") {
    if (state === "live") {
      title = `${home} ${entry.score.home} - ${entry.score.away} ${away} Canlı Skor ve Maç Anlatımı`;
      h1 = `${home} - ${away} Canlı Skor`;
      description = `${home} - ${away} maçı canlı skor, dakika dakika goller, kartlar ve maç istatistikleri. ${day} ${hour} TSİ. FutbolRadar canlı maç merkezi.`;
    } else if (state === "post") {
      title = `${home} ${score} ${away} Maç Sonucu, Goller ve İstatistikler`;
      h1 = `${home} ${score} ${away} Maç Sonucu`;
      description = thin
        ? `${home} ${score} ${away} maç sonucu (${day}). Maçın doğrulanmış skoru ve künyesi FutbolRadar'da.`
        : `${home} ${score} ${away} maç sonucu (${day}): goller, kartlar, oyuncu değişiklikleri, ilk 11'ler ve maç istatistikleri FutbolRadar'da.`;
    } else if (state === "pending") {
      title = `${home} - ${away} Maç Bilgileri`;
      h1 = `${home} - ${away} Maçı`;
      description = `${home} - ${away} maçı ${day} tarihinde oynandı. Maç bilgileri, iki takımın formu, puan durumu ve ikili rekabet FutbolRadar'da.`;
    } else if (state === "postponed") {
      title = `${home} - ${away} Maçı Ertelendi`;
      h1 = `${home} - ${away} Maçı`;
      description = `${home} - ${away} maçı (${day}) ertelendi. Yeni tarih, saat ve yayın kanalı açıklandığında bu sayfa güncellenir. FutbolRadar.`;
    } else if (state === "tbd") {
      title = `${home} - ${away} Maçı Saati Belirlenmedi`;
      h1 = `${home} - ${away} Maçı`;
      description = `${home} - ${away} maçının başlama saati henüz kesinleşmedi. Tarih, saat ve yayın kanalı açıklandığında bu sayfa güncellenir. FutbolRadar.`;
    } else if (state === "interrupted") {
      title = `${home} - ${away} Maçı Yarıda Kaldı`;
      h1 = `${home} - ${away} Maçı`;
      description = `${home} - ${away} maçı (${day} ${hour}) yarıda kaldı. Resmî karar ve nihai sonuç doğrulandığında bu sayfa güncellenir. FutbolRadar.`;
    } else if (state === "cancelled") {
      title = `${home} - ${away} Maçı İptal Edildi`;
      h1 = `${home} - ${away} Maçı`;
      description = `${home} - ${away} maçı (${day}) iptal edildi. FutbolRadar maç takvimi.`;
    } else {
      // TR nihai başlık aşağıda `| {tarih} {Lig} Saat Kaçta, Hangi Kanalda?` kalıbıyla kurulur.
      title = `${home} - ${away} Maçı Saat Kaçta, Hangi Kanalda?`;
      h1 = `${home} - ${away} Maçı`;
      description = featured
        ? `${home} - ${away} maçı ${day} ${hour} TSİ${channel ? `, ${channel}` : ""}. Muhtemel 11'ler, maç analizi, tahmin${hasLast10 ? ", son 10 maç" : ""} ve canlı skor FutbolRadar'da.`
        : channel
        ? `${home} - ${away} maçı ${day} ${hour} TSİ, ${channel}. Muhtemel 11'ler, canlı skor, maç sonucu ve istatistikler FutbolRadar'da.`
        : `${home} - ${away} maçı ne zaman, saat kaçta ve hangi kanalda? ${day} ${hour}. Muhtemel 11'ler, canlı skor, maç sonucu ve istatistikler FutbolRadar'da.`;
    }
  } else if (state === "live") {
    title = `${home} ${entry.score.home}-${entry.score.away} ${away} Live Score & Commentary`;
    h1 = `${home} vs ${away} Live Score`;
    description = `${home} vs ${away} live score, minute-by-minute goals, cards and match statistics. ${day}, ${hour} Türkiye time. FutbolRadar live match centre.`;
  } else if (state === "post") {
    title = `${home} ${score} ${away} Result, Goals & Stats`;
    h1 = `${home} ${score} ${away} Result`;
    description = thin
      ? `${home} ${score} ${away} result (${day}). The verified final score and match details on FutbolRadar.`
      : `${home} ${score} ${away} result (${day}): goalscorers, cards, substitutions, line-ups and match statistics on FutbolRadar.`;
  } else if (state === "pending") {
    title = `${home} vs ${away} Match Info`;
    h1 = `${home} vs ${away}`;
    description = `${home} vs ${away} was played on ${day}. Match details, both teams' form, standings and head-to-head on FutbolRadar.`;
  } else if (state === "postponed") {
    title = `${home} vs ${away} Postponed`;
    h1 = `${home} vs ${away}`;
    description = `${home} vs ${away} (${day}) has been postponed. This page updates when a new date, kick-off time and broadcaster are announced. FutbolRadar.`;
  } else if (state === "tbd") {
    title = `${home} vs ${away}: Kick-off Time To Be Confirmed`;
    h1 = `${home} vs ${away}`;
    description = `The kick-off time for ${home} vs ${away} has not been confirmed yet. This page updates when the date, time and broadcaster are announced. FutbolRadar.`;
  } else if (state === "interrupted") {
    title = `${home} vs ${away} Suspended`;
    h1 = `${home} vs ${away}`;
    description = `${home} vs ${away} (${day}, ${hour}) was suspended. This page updates when the official decision and final result are verified. FutbolRadar.`;
  } else if (state === "cancelled") {
    title = `${home} vs ${away} Cancelled`;
    h1 = `${home} vs ${away}`;
    description = `${home} vs ${away} (${day}) has been cancelled. FutbolRadar match calendar.`;
  } else {
    // Kanal doğrulanmışsa başlık cevabı taşır ("…TV Channel: beIN SPORTS 1").
    title = channel
      ? `${home} vs ${away}: Kick-off Time & TV Channel (${channel})`
      : `${home} vs ${away}: Kick-off Time, TV Channel & Line-ups`;
    h1 = `${home} vs ${away}`;
    // İNGİLİZCE OKUR ABD/İNGİLTERE'DEN ARIYOR ("where to watch X vs Y").
    // Ligin ABD hak sahibi doğrulanmışsa başlık ve açıklama o okura göre
    // yazılır: ABD yayıncısı + ET/PT saati; Türkiye kanalı açıklamanın
    // sonunda kalır. Doğrulanmış ABD satırı yoksa eski kalıp sürer
    // (services/intlBroadcast.js kanal tahmin etmez).
    const usRow = intlRegionBroadcast(entry, "us");
    const times = intlKickoffTimes(entry.kickoff);
    if (usRow && usRow.channels && usRow.channels.length && times) {
      const usAll = usRow.channels.join(" / ");
      const longTitle = `${home} vs ${away}: Where to Watch (${usAll}) & Kick-off Time`;
      title = longTitle.length <= 70 ? longTitle : `${home} vs ${away}: Where to Watch (${usRow.channels[0]}) & Kick-off Time`;
      const ukRow = intlRegionBroadcast(entry, "uk");
      const ukText = ukRow && ukRow.channels && ukRow.channels.length ? ` In the UK: ${ukRow.channels.join(" / ")}.` : "";
      description = `Where to watch ${home} vs ${away} (${day}): ${times.et} / ${times.pt} on ${usAll} in the US.${ukText} Kick-off ${times.uk}${channel ? `; ${channel} in Türkiye` : ""}. Live score, line-ups and stats.`;
    } else
    description = featured
      ? `${home} vs ${away}: ${day}, ${hour} Türkiye time${channel ? ` on ${channel}` : ""}. Probable line-ups, match analysis, prediction${hasLast10 ? ", last 10 matches" : ""} and live score.`
      : channel
      ? `${home} vs ${away}: ${day}, ${hour} Türkiye time on ${channel}. Probable line-ups, live score, result and stats on FutbolRadar.`
      : `When is ${home} vs ${away}, what time is kick-off and where to watch? ${day}, ${hour} Türkiye time. Probable line-ups, live score, result and stats on FutbolRadar.`;
  }
  if (locale === "tr") {
    // TR BAŞLIK KALIBI: "{Ev} - {Deplasman} | {tarih} {Lig}" + kısa niyet eki.
    // Tarih ve lig her başlıkta bulunduğu için aynı eşleşmenin farklı
    // tarihli sayfaları (lig + kupa, ilk yarı + ikinci yarı) kendiliğinden
    // ayrışır; ayrı bir "disambiguate" eki gerekmez. Lig adı kayıtta yoksa
    // yazılmaz (uydurulmaz).
    const leagueName = competitionNameFor(entry.competitionId, entry.league) || entry.league || "";
    const leagueText = leagueName ? competitionLabel(leagueName, "tr") : "";
    const suffix = {
      live: "Canlı Skor",
      post: "Maç Sonucu",
      pending: "Maç Bilgileri",
      postponed: "Ertelendi",
      tbd: "Saat Belirlenmedi",
      interrupted: "Yarıda Kaldı",
      cancelled: "İptal Edildi",
      // Kanal doğrulanmışsa sorunun cevabı başlıkta: "…Hangi Kanalda? beIN SPORTS 1".
      pre: channel ? `Ne Zaman, Saat Kaçta, Hangi Kanalda? ${channel}` : "Ne Zaman, Saat Kaçta, Hangi Kanalda?"
    }[state] || "";
    // Sonucu bilinen maç: "Ev 2-1 Deplasman | tarih lig Maç Sonucu".
    const pairing = state === "post" && score ? `${home} ${score} ${away}` : `${home} - ${away}`;
    const head = `${pairing} | ${[day, leagueText].filter(Boolean).join(" ")}`;
    const full = suffix ? `${head} ${suffix}` : head;
    return { title: full.length <= 62 ? `${full} | FutbolRadar` : full, description, h1 };
  }
  if (disambiguate) title = `${title} (${day})`;
  return { title: `${title} | FutbolRadar`, description, h1 };
}

function schemaFor(entry, state, locale, ctx, urls) {
  const text = STR[locale];
  const startDate = istanbulIso(entry.kickoff);
  // `EventStatusType` yalnızca ŞU değerleri tanır: EventScheduled,
  // EventCancelled, EventPostponed, EventRescheduled, EventMovedOnline.
  // "EventCompleted" diye bir değer YOK — yazılırsa Google alanı geçersiz
  // sayıp atar. Oynanmış maç "planlandığı gibi gerçekleşti" demektir;
  // doğru değer EventScheduled'dır. Bitmiş sayfalarda alan eskiden hiç
  // basılmıyordu; artık maçın gerçekleştiği de bildiriliyor.
  const eventStatus = state === "postponed"
    ? "https://schema.org/EventPostponed"
    : state === "cancelled"
      ? "https://schema.org/EventCancelled"
      : "https://schema.org/EventScheduled";
  // İŞARETLEME SAYFADA GÖRÜNENLE AYNI ADI TAŞIR. Görünen tabelada "Italy"
  // yazıp şemaya "İtalya" yazmak, Google'ın "yapılandırılmış veri sayfayla
  // eşleşmiyor" ihlali olurdu; iki taraf da `ctx` içindeki görünen adı okur.
  const homeName = ctx.homeTeam;
  const awayName = ctx.awayTeam;
  const name = state === "post" && hasScore(entry.score)
    ? `${homeName} ${entry.score.home}-${entry.score.away} ${awayName}`
    : `${homeName} ${locale === "en" ? "vs" : "-"} ${awayName}`;
  const team = (teamName, href) => ({ "@type": "SportsTeam", name: teamName, ...(href ? { url: href } : {}) });
  const competitionName = ctx.competitionName ? competitionLabel(ctx.competitionName, locale) : null;
  const graph = [];
  if (startDate) {
    graph.push({
      "@type": "SportsEvent",
      "@id": `${urls.canonical}#event`,
      name,
      url: urls.canonical,
      description: ctx.description,
      startDate,
      ...(eventStatus ? { eventStatus } : {}),
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      sport: "Football",
      // Adres yalnızca maçın statı ev sahibinin doğrulanmış iç saha kaydıyla
      // (data/super-lig-fixtures.json → teams) örtüştüğünde yazılır; tarafsız
      // sahada ya da eşleşme yoksa şehir uydurulmaz.
      ...(entry.venue ? { location: { "@type": "Place", name: venueLabel(entry.venue, locale), ...(ctx.venueAddress ? { address: ctx.venueAddress } : venueAddressFor(venueSources, entry.homeTeam, entry.venue)) } } : {}),
      homeTeam: team(homeName, ctx.homeAbsolute),
      awayTeam: team(awayName, ctx.awayAbsolute),
      competitor: [team(homeName, ctx.homeAbsolute), team(awayName, ctx.awayAbsolute)],
      ...(competitionName ? { superEvent: { "@type": "SportsOrganization", name: competitionName } } : {}),
      // Birden çok doğrulanmış besleme (ör. "beIN SPORTS 1" + "beIN SPORTS 1 4K")
      // varsa her biri ayrı bir BroadcastEvent; tek kanalda çıktı eskisiyle aynı.
      ...(ctx.channel ? { publication: (ctx.channels && ctx.channels.length > 1)
        ? ctx.channels.map((name) => ({ "@type": "BroadcastEvent", name, isLiveBroadcast: true }))
        : { "@type": "BroadcastEvent", name: ctx.channel, isLiveBroadcast: true } } : {}),
      inLanguage: locale === "en" ? "en" : "tr"
    });
  }
  // FAQPage — soru-cevaplar sayfadaki "sık sorulanlar" bölümüyle AYNI
  // kaynaktan (`faqEntries`) geliyor. Bölüm her durumda basıldığı için
  // şema da her sayfada geçerli; görünmeyen soru bildirilmiyor.
  const faq = faqEntries(entry, ctx);
  if (faq.length) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: faq.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.note ? `${item.answer} ${item.note}` : item.answer
        }
      }))
    });
  }

  const crumbs = [
    { "@type": "ListItem", position: 1, name: text.breadcrumbHome, item: locale === "en" ? `${DOMAIN}/en` : `${DOMAIN}/` },
    { "@type": "ListItem", position: 2, name: text.allMatches, item: `${DOMAIN}/${locale === "en" ? HUB_EN.replace(/\.html$/, "") : HUB_TR.replace(/\.html$/, "")}` }
  ];
  if (competitionName && ctx.leagueAbsolute) crumbs.push({ "@type": "ListItem", position: crumbs.length + 1, name: competitionName, item: ctx.leagueAbsolute });
  crumbs.push({ "@type": "ListItem", position: crumbs.length + 1, name, item: urls.canonical });
  graph.push({ "@type": "BreadcrumbList", itemListElement: crumbs });
  return { "@context": "https://schema.org", "@graph": graph };
}

function pageHtml(entry, locale, options) {
  const { state, detail, analysis, report, disambiguate, hrefForMatch, probability } = options;
  // Availability/form safety must be identical in both language variants.
  const editorial = readMatchEditorial(root, entry);
  if (editorial) entry = { ...entry, referee: editorial.referee };
  const base = locale === "en" ? "../../" : "../";
  const text = STR[locale];
  let titles = pageTitles(entry, state, locale, disambiguate, { hasDetail: Boolean(detail && ((detail.events && detail.events.length) || (detail.lineups && detail.lineups.length) || (detail.statistics && detail.statistics.length))) });
  // Maç dosyası (kind=dossier) maç ÖNCESİNDE kendi başlığını taşıyabilir:
  // genel şablon "Muhtemel 11'ler" diyor, dosyada ise muhtemel 11 yok.
  // Maç başlayınca genel (canlı/sonuç) başlığa dönülür.
  if (editorial && editorial.kind === "dossier" && editorial.seo && locale === "tr" && state === "pre") {
    titles = { ...titles, ...Object.fromEntries(["title", "description", "h1"].filter((k) => editorial.seo[k]).map((k) => [k, editorial.seo[k]])) };
  }
  // KUPA MAÇI (TFF kaydı). İngilizce sayfa kendi başlık kalıbını, kupa
  // bölümlerini ve İngilizce stat adını alır; Türkçe sayfa yalnızca düzeltilmiş
  // veriyi (saat, stat, hakem, skor, olaylar) sicilden okur.
  const cupInfo = entry.competitionId === "turkiye-kupasi" ? cupTffContext.forEntry(entry) : null;
  const cupVenue = cupInfo && cupInfo.detail && cupInfo.detail.venueRaw ? venueLabelFromTff(cupInfo.detail.venueRaw) : null;
  if (cupInfo && locale === "en") {
    if (cupVenue) entry = { ...entry, venue: cupVenue.name };
    const { broadcastChannel: cupChannelOf } = require("../services/broadcastSchedule.js");
    const cupNames = { home: nationLabel(entry.homeTeam, locale), away: nationLabel(entry.awayTeam, locale) };
    const cupTitles = cupTitlesEn(entry, state, cupNames, cupInfo);
    titles = { ...titles, ...cupTitles, description: cupDescriptionEn(entry, state, cupNames, cupInfo, state === "post" ? "" : cupChannelOf(entry)) };
  }
  const slugValue = locale === "en" ? entry.enSlug : entry.slug;
  const canonical = locale === "en" ? enPageUrl(slugValue) : trPageUrl(slugValue);
  const relative = locale === "en" ? enPagePath(slugValue) : trPagePath(slugValue);
  const home = teamLinks(entry.homeTeam, locale, base);
  const away = teamLinks(entry.awayTeam, locale, base);
  const league = leagueLinks(entry, locale, base);
  const competitionName = competitionNameFor(entry.competitionId, entry.league) || entry.league || "";
  const { broadcastChannel, broadcastChannels } = require("../services/broadcastSchedule.js");
  const channel = editorial?.broadcast || broadcastChannel(entry) || "";
  const channels = editorial?.broadcast ? [editorial.broadcast] : channel ? broadcastChannels(entry) : [];
  // Mutlak adres: takım profilleri ve lig puan durumu sayfaları uzantısız
  // kanonik taşır; lig sayfaları (`lig/<id>.html`) ve takım fikstürleri
  // uzantılı kalır. Şemadaki `url` sayfanın kendi canonical'ıyla eşleşmeli.
  const toAbsolute = (href) => {
    if (!href) return null;
    const relativeHref = href.replace(/^(\.\.\/)+/, "").split("?")[0];
    const extensionless = /^takimlar\//.test(relativeHref) || /-puan-durumu(\.html)?$/.test(relativeHref) || /^en\/[a-z0-9-]+-standings(\.html)?$/.test(relativeHref);
    return `${DOMAIN}/${extensionless ? relativeHref.replace(/\.html$/, "") : relativeHref}`;
  };

  const ctx = {
    locale,
    base,
    competitionLeagueId: competitionLeagueIdFor(entry),
    state,
    // Anket uç noktası hem Türkçe hem İngilizce slug'ı AYNI maça çözüyor,
    // böylece iki dildeki okuyucu tek bir sayımı paylaşıyor.
    pollSlug: slugValue,
    // Maç takibi aboneliği sağlayıcı kimliğine yazılıyor; kimliği olmayan
    // maçta takip düğmesi hiç basılmaz.
    followFixtureId: (entry.providerIds && entry.providerIds.apiFootball) ? String(entry.providerIds.apiFootball) : "",
    playerIndex,
    // GÖRÜNEN AD (tabela, bölüm başlıkları). ARAMA ANAHTARI DEĞİL: form,
    // ikili rekabet, kadro ve canlı yoklama eşleşmeleri `entry.homeTeam`
    // ham adını kullanmayı sürdürüyor — `data-msp-home` da öyle, yoksa
    // istemci sağlayıcı kaydını bu maça bağlayamazdı.
    homeTeam: nationLabel(entry.homeTeam, locale),
    awayTeam: nationLabel(entry.awayTeam, locale),
    predictedLineup: editorial ? null : predictedLineupFor(detail.naturalId),
    predictedLineupSources: predictedLineupsStore.sources || {},
    predictedLineupAsOf: predictedLineupsStore.asOf || null,
    homeHref: home.page,
    awayHref: away.page,
    homeAbsolute: toAbsolute(home.page),
    awayAbsolute: toAbsolute(away.page),
    leagueAbsolute: toAbsolute(league.league || league.standings),
    leagueHref: league.league || league.standings || null,
    leadersScorersHref: league.leaders.scorers,
    leadersAssistsHref: league.leaders.assists,
    homeLogo: logoFor(entry.homeTeam, entry.homeTeamLogo),
    awayLogo: logoFor(entry.awayTeam, entry.awayTeamLogo),
    competitionName,
    withoutTables: entry.competitionId === "turkcell-super-kupa",
    // Kupada "hafta" yok; tur adı TFF kaydından. Turu bilinmeyen kupa maçında etiket basılmaz.
    roundLabel: entry.competitionId === "turkiye-kupasi"
      ? (entry.cupRound ? (locale === "en" ? roundNameEn(entry.cupRound).replace(/^./, (c) => c.toUpperCase()) : roundNameTr(entry.cupRound)) : "")
      : entry.round ? (locale === "en" ? `Matchweek ${entry.round}` : `${entry.round}. Hafta`) : "",
    venueAddress: cupVenue && cupVenue.city ? { "@type": "PostalAddress", addressLocality: cupVenue.city, addressCountry: "TR" } : null,
    channel,
    channels,
    description: titles.description,
    // Paylaşım bağlantıları SUNUCUDA kuruluyor; JS kapalıyken de çalışsın
    // diye adres istemciden değil kanonikten geliyor.
    canonical,
    pageHrefFor: hrefForMatch
  };

  // TAM kayıt geçiliyor (yalnızca olay listesi değil): koşan skor, akıştan
  // toplanan golü TABELADAKİ skorla karşılaştırıp öyle yazılıyor, ayrıca
  // devre arası satırı ilk yarı skorundan türetiliyor. İkisi de `score`
  // alanı olmadan hesaplanamaz.
  const events = normalizeEvents(
    { events: detail.events, substitutions: detail.substitutions, score: entry.score || detail.score },
    entry.homeTeam,
    entry.awayTeam,
    { locale, finished: state === "post" }
  );
  const radar = state === "pre" ? calculateMatchRadar({ homeTeam: entry.homeTeam, awayTeam: entry.awayTeam }, { teams, players, squadStatus: scopedSquadStatusFor(entry) }) : null;
  const focus = featuredContext.contextForEntry(featuredContextStore, entry);
  const focusH2h = focus && Array.isArray(focus.h2h) && focus.h2h.length
    ? focus.h2h.map((row) => ({ date: row.date, homeTeam: row.homeTeam, awayTeam: row.awayTeam, homeGoals: row.homeGoals, awayGoals: row.awayGoals, competition: row.competition }))
    : null;
  const h2h = focusH2h || buildH2hEntries({ archiveRecords, calendarRec: detail.calendar, homeName: entry.homeTeam, awayName: entry.awayTeam, sameClub, limit: 5 });
  const focusForms = focus && focus.last10 && (focus.last10.home.length || focus.last10.away.length)
    ? { home: providerFormRows(focus.last10.home, focus.homeTeamId), away: providerFormRows(focus.last10.away, focus.awayTeamId), source: "provider-last10" }
    : null;
  const forms = editorial ? { home: [], away: [] } : focusForms || { home: formFor(entry.homeTeam, entry.kickoff), away: formFor(entry.awayTeam, entry.kickoff) };
  const next = {
    home: nextFor(entry.homeTeam, entry.kickoff).map((match) => ({ match, href: hrefForMatch(match) })),
    away: nextFor(entry.awayTeam, entry.kickoff).map((match) => ({ match, href: hrefForMatch(match) }))
  };
  const table = standingsFor(entry);
  // AI MAÇ MERKEZİ. Girdiler yukarıda zaten hesaplanmış bloklardan gelir;
  // okuma dilden bağımsız kurulur ve panel iki dilde aynı bileşenleri
  // aynı sırayla çizer (bkz. services/aiMatchCenter.js başlığı).
  const aiModelPrediction = aiModelPredictionFor(entry, detail);
  const aiProbability = aiProbabilityFor(state, probability, aiModelPrediction);
  const aiModel = buildAiMatchCenter({
    probability: aiProbability,
    modelPrediction: aiModelPrediction,
    forms,
    absences: editorial ? { home: null, away: null } : aiAbsencesFor(entry.homeTeam, entry.awayTeam, competitionLeagueIdFor(entry)),
    lineups: aiLineupsFor(detail, editorial ? null : analysis, editorial ? null : predictedLineupFor(detail.naturalId), entry.homeTeam, entry.awayTeam),
    h2h: aiH2hFor(h2h, entry.homeTeam),
    state,
    // Skor, SKOR TABLOSUYLA AYNI kaynaktan okunur (heroHtml → entry.score).
    // İki yerin iki farklı alana bakması, tabelada 3-2 yazarken özetin
    // maçı hiç oynanmamış saymasına yol açıyordu.
    result: hasScore(entry.score) ? { home: entry.score.home, away: entry.score.away } : null
  });
  const aiSourceDisplay = aiProbability && aiProbability.source
    ? probabilityService.displayFor(aiProbability.source, locale)
    : null;
  // Liderlik tablosu maçın KENDİ lig kimliği + sezonuyla çözülür; kayıtta
  // kimlik yoksa bölüm "veri yok" der, başka bir ligin tablosunu basmaz.
  const leaders = resolveMatchLeaders(entry);
  const reportHref = locale === "tr" && report ? `${base}${String(report.seo.path).replace(/^\//, "")}` : null;

  // MAÇ SONU OTOMATİK ÖZETİ (scripts/lib/postMatchSummary.mjs). Koşulları:
  // TR sayfa, maç bitmiş (state "post"), editoryal özet yok, skor tabelada
  // ve kayıt API-Football'dan (künye "Veri: API-Football" doğru olsun diye).
  const fromApiFootball = Boolean(
    (entry.providerIds && entry.providerIds.apiFootball) ||
    (detail.calendar && (/api-?football/i.test(String(detail.calendar.source || "")) || (detail.calendar.providerIds && detail.calendar.providerIds.apiFootball))) ||
    (detail.archive && detail.archive.match && detail.archive.match.providerIds && detail.archive.match.providerIds.apiFootball)
  );
  const autoSummary = locale === "tr" && state === "post" && !detail.summary && fromApiFootball && hasScore(entry.score)
    ? buildPostMatchSummary({
      homeTeam: ctx.homeTeam,
      awayTeam: ctx.awayTeam,
      score: { ...(detail.calendar && detail.calendar.score), ...(detail.archive && detail.archive.match && detail.archive.match.score), ...entry.score },
      timeline: events,
      statistics: detail.statistics
    })
    : null;
  // Maç dosyası tam ikili rekabeti (federasyon kaydı) taşıyorsa, arşivden
  // derlenen kısa liste ikinci ve çelişen bir özet basmasın.
  const dossierH2h = Boolean(editorial && editorial.kind === "dossier" && editorial.h2h && editorial.h2h.rows && editorial.h2h.rows.length && locale === "tr");
  let sections = [];
  if (state === "post" || state === "pending" || state === "interrupted") {
    sections = [
      state === "pending" ? `<section class="msp-section" id="sonuc-bilgisi"><article class="card data-empty msp-no-result"><strong>${escapeHtml(text.pendingResult)}</strong><span>${escapeHtml(text.pendingResultBody(ctx.homeTeam, ctx.awayTeam, shortDate(entry.kickoff, locale)))}</span></article></section>` : "",
      // Yarıda kalan maç: sonuç İLAN EDİLMEZ. Son doğrulanmış skor yalnızca
      // bu notta, "son doğrulanmış" etiketiyle yazılır; skor tablosuna basılmaz.
      state === "interrupted" ? `<section class="msp-section"><article class="card data-empty"><strong>${escapeHtml(text.interruptedNote)}</strong>${hasScore(entry.score) ? `<span>${escapeHtml(text.lastKnownScore)}: ${escapeHtml(entry.score.home)}-${escapeHtml(entry.score.away)}</span>` : ""}</article></section>` : "",
      eventsSectionHtml(events, ctx),
      // Özet, olay akışının HEMEN ardından: bitmiş maçta okuyucunun ilk
      // sorusu "ne oldu", cevap ilk ekranlarda durmalı.
      // MAÇ ÖZETİ EDİTORYAL TÜRKÇE METİNDİR.
      //
      // Kusursuz İngilizce bir maç sayfasının ortasında tek Türkçe paragraf
      // olarak duruyordu. `reportHref` zaten `locale === "tr"` ile korunuyor;
      // özet de aynı korumayı alıyor: İngilizce karşılığı varsa basılır,
      // yoksa bölüm hiç çizilmez (olay akışı ve istatistik zaten İngilizce).
      // Editoryal özet yoksa TR sayfada veriden otomatik özet (skor, golcüler,
      // kartlar, istatistik cümlesi). Yalnızca API-Football kaydı olan maçta.
      autoSummary
        ? postMatchSummarySectionHtml(autoSummary, {
          title: text.summary, reportHref, reportLabel: text.report,
          ...(entry.slug === "besiktas-galatasaray-30-kasim-2026" ? { credit: null } : {}),
        })
        : summarySectionHtml(locale === "en" ? (detail.summaryEn || "") : detail.summary, reportHref, ctx),
      statsSectionHtml(detail.statistics, ctx),
      // Paylaşım bölümü istatistiklerin ARDINDAN: kartın taşıdığı sayılar
      // hemen yukarıda duruyor, okuyucu neyi paylaştığını görmüş oluyor.
      shareCardSectionHtml(detail, entry, ctx),
      matchPollSectionHtml(ctx),
      matchCenterPlusSectionsHtml(ctx),
      lineupsSectionHtml(detail, editorial ? null : analysis, ctx),
      // Puanlama YALNIZCA bitmiş maçta açılır ve kadro kaydı yoksa hiç
      // basılmaz; kararı bölümün kendisi veriyor (matchSeoPage.mjs).
      ratingsSectionHtml(detail, ctx),
      standingsSectionHtml(table, ctx, { post: true, fullHref: league.standings }),
      leadersSectionHtml(leaders, ctx),
      nextMatchesSectionHtml(next, ctx),
      dossierH2h ? "" : h2hSectionHtml(h2h, ctx),
      whenSectionHtml(entry, ctx),
      commentsSectionHtml(ctx)
    ];
  } else if (state === "live") {
    sections = [
      `<section class="msp-section msp-live-note"><p class="muted-copy">${escapeHtml(text.liveNote)}</p></section>`,
      broadcastSectionHtml(entry, ctx),
      radarPulseSectionHtml(ctx),
      matchPollSectionHtml(ctx),
      eventsSectionHtml(events, ctx),
      statsSectionHtml(detail.statistics, ctx),
      matchCenterPlusSectionsHtml(ctx),
      lineupsSectionHtml(detail, editorial ? null : analysis, ctx),
      predictedMatchNotesSectionHtml(ctx),
      // Maça sonradan katılan okuyucu "kim yok" diye de soruyor; blok
      // kendi verisi yoksa zaten hiç basılmıyor.
      editorial ? "" : absencesSectionHtml(scopedSquadStatusFor(entry), ctx),
      standingsSectionHtml(table, ctx, { fullHref: league.standings }),
      leadersSectionHtml(leaders, ctx),
      dossierH2h ? "" : h2hSectionHtml(h2h, ctx),
      whenSectionHtml(entry, ctx),
      commentsSectionHtml(ctx)
    ];
  } else {
    sections = [
      state === "postponed" ? `<section class="msp-section"><article class="card data-empty"><strong>${escapeHtml(text.postponedNote)}</strong></article></section>` : "",
      state === "cancelled" ? `<section class="msp-section"><article class="card data-empty"><strong>${escapeHtml(text.cancelledNote)}</strong></article></section>` : "",
      state === "tbd" ? `<section class="msp-section"><article class="card data-empty"><strong>${escapeHtml(text.tbdNote)}</strong></article></section>` : "",
      broadcastSectionHtml(entry, ctx),
      whenSectionHtml(entry, ctx),
      lineupsSectionHtml(detail, editorial ? null : analysis, ctx),
      predictedMatchNotesSectionHtml(ctx),
      squadsSectionHtml(squads, ctx),
      editorial ? "" : absencesSectionHtml(scopedSquadStatusFor(entry), ctx),
      editorial ? "" : formSectionHtml(forms, ctx),
      comparisonSectionHtml(focus && focus.summary, ctx),
      dossierH2h ? "" : h2hSectionHtml(h2h, ctx),
      standingsSectionHtml(table, ctx, { fullHref: league.standings }),
      scorersSectionHtml(players, ctx, { leaders: resolveMatchLeaders(entry, { limit: 20 }) }),
      leadersSectionHtml(leaders, ctx),
      analysisSectionHtml(radar, probability, ctx),
      matchPollSectionHtml(ctx),
      // Canlı bölümlerin kabuğu: istemci başlama vuruşundan sonra doldurur.
      radarPulseSectionHtml(ctx),
      eventsSectionHtml([], ctx),
      statsSectionHtml([], ctx),
      matchCenterPlusSectionsHtml(ctx),
      commentsSectionHtml(ctx)
    ];
  }

  /**
   * SEKMELER — "Maç" ve "AI Analiz".
   *
   * Skor tablosu (heroHtml) sekmelerin DIŞINDA, üstte kalır: okuyucu AI
   * sekmesine geçtiğinde skoru kaybetmez ve canlı güncelleme hedefleri
   * (`data-msp-score`, `data-msp-minute`) her sekmede aynı yerdedir.
   *
   * "Maç" sekmesinin içeriği bu sürümde DEĞİŞMEDİ: mevcut bölümler aynı
   * sırayla, aynı kimliklerle (#form, #son-maclar, #muhtemel-11) duruyor.
   * Sekme kabuğu yalnızca onları sarar; hiçbir bölüm taşınmaz ya da
   * silinmez, böylece eski derin bağlantılar çalışmaya devam eder.
   */
  if (cupInfo && locale === "en") {
    const cupSections = cupMatchSectionsHtml(cupTffContext, {
      entry,
      info: cupInfo,
      names: { home: ctx.homeTeam, away: ctx.awayTeam },
      channel: channel ? broadcastLabelFor(channel, "en") : "",
      base,
      homeHref: home.page,
      awayHref: away.page,
      state,
      hrefForTffMatch: (tffId) => {
        const target = registryPagesByTff.get(String(tffId));
        return target ? `${base}${enPagePath(target.enSlug).replace(/\.html$/, "")}` : null;
      }
    });
    sections.unshift(...cupSections);
  }
  const preMatchData = require('../prematch-stats.js').build(entry, finishedPool);
  sections.push(require('../prematch-stats.js').html(preMatchData, locale));
  const aiCtx = { ...ctx, shortDate, sourceLabel: aiSourceDisplay ? `${aiSourceDisplay.icon} ${aiSourceDisplay.title}` : null };
  if (editorial && locale === "tr") {
    // Dosya türü kayıtta köşe bloğu yalnızca BU MAÇA bağlı yayımlanmış yazıları listeler.
    const columns = editorial.kind === "dossier"
      ? columnsForMatch({ slugs: editorial.relatedColumnSlugs || [], matchId: detail.naturalId, homeTeam: entry.homeTeam, awayTeam: entry.awayTeam, date: String(entry.kickoff || "").slice(0, 10) })
        .map((column) => ({ title: column.title, href: `${base}${column.path}` }))
      : [];
    sections.unshift(matchEditorialHtml(editorial, { columns }));
  }
  const matchTabs = tabsHtml([
    { id: "mac", label: AI_STR[locale].tabMatch, panel: sections.filter(Boolean).join("\n        "), checked: true },
    { id: "ai", label: AI_STR[locale].tabAi, badge: AI_STR[locale].proBadge, panel: `<section class="msp-section ai-match-center" data-ai-match-center data-ai-locale="${locale}" data-ai-state="${escapeHtml(state)}" data-ai-home="${escapeHtml(entry.homeTeam)}" data-ai-away="${escapeHtml(entry.awayTeam)}">${aiMatchCenterPanelHtml(aiModel, aiCtx)}</section>` }
  ], ctx);

  const related = [
    ...(entry.slug === "galatasaray-caykur-rizespor-4-aralik-2026" ? [{ kicker: locale === "en" ? "Column" : "Köşe yazısı", title: locale === "en" ? "Galatasaray Took the Three Points but Left the Door Open" : "Galatasaray 3 Puanı Aldı, Kapıyı Açık Bıraktı", href: `${base}${locale === "en" ? "en/columns/galatasaray-rizespor-3-2-column.html" : "kose-yazilari/galatasaray-rizespor-3-2-kose-yazisi.html"}` }] : []),
    home.page ? { kicker: text.teamPage, title: entry.homeTeam, href: home.page } : null,
    away.page ? { kicker: text.teamPage, title: entry.awayTeam, href: away.page } : null,
    home.fixtures && home.fixtures !== home.page ? { kicker: text.teamFixtures, title: entry.homeTeam, href: home.fixtures } : null,
    away.fixtures && away.fixtures !== away.page ? { kicker: text.teamFixtures, title: entry.awayTeam, href: away.fixtures } : null,
    home.standings && home.standings !== league.standings ? { kicker: text.teamStandings, title: entry.homeTeam, href: home.standings } : null,
    away.standings && away.standings !== league.standings && away.standings !== home.standings ? { kicker: text.teamStandings, title: entry.awayTeam, href: away.standings } : null,
    league.standings ? { kicker: text.leagueStandings, title: competitionLabel(competitionName, locale), href: league.standings } : null,
    // KÜME BAĞLANTISI: iki takımdan birini etiketleyen köşe yazıları (en
    // fazla 2; bu maça yazılmış olan önce). Bağlantı metni yazının başlığı.
    ...columnsForMatch({ matchId: detail.naturalId, homeTeam: entry.homeTeam, awayTeam: entry.awayTeam, date: String(entry.kickoff || "").slice(0, 10), locale })
      .map((column) => ({ kicker: locale === "en" ? "Column" : "Köşe yazısı", title: column.title, href: `${base}${String(column.path).replace(/\.html$/, "")}` })),
    ...columnsForTeams([entry.homeTeam, entry.awayTeam], { limit: 6, locale })
      .sort((a, b) => Number(Boolean(b.matchId && b.matchId === detail.naturalId)) - Number(Boolean(a.matchId && a.matchId === detail.naturalId)))
      .slice(0, 2)
      .map((column) => ({ kicker: locale === "en" ? "Column" : "Köşe yazısı", title: column.title, href: `${base}${String(column.path).replace(/\.html$/, "")}` })),
    league.league ? { kicker: locale === "en" ? (["turkiye-kupasi", "turkcell-super-kupa"].includes(entry.competitionId) ? "Cup" : "League") : entry.competitionId === "turkcell-super-kupa" ? "Kupa" : "Lig", title: entry.competitionId === "turkiye-kupasi" && locale === "en" ? "Turkish Cup 2026-27: fixtures, results & TV" : competitionLabel(competitionName, locale), href: league.league } : null,
    // Süper Lig maçından Tahmin Ligi'ne iç bağlantı (yalnızca Türkçe sayfa var).
    locale === "tr" && entry.competitionId === "super-lig"
      ? { kicker: "Tahmin Ligi", title: state === "pre" ? "Bu maçın skorunu tahmin et" : "Tahmin Ligi sıralaması", href: `${base}tahmin-ligi` }
      : null,
    { kicker: text.todayMatches, title: locale === "en" ? "Today's matches" : "Bugünün maçları", href: locale === "en" ? `${base}en/todays-matches.html` : `${base}bugunun-maclari.html` },
    { kicker: text.allMatches, title: locale === "en" ? "All matches" : "Tüm maçlar", href: `${base}${locale === "en" ? HUB_EN : HUB_TR}` }
  ];

  const urls = { canonical };
  const schema = schemaFor(entry, state, locale, ctx, urls);
  const indexable = isIndexableEntry(entry, NOW);
  const detailQuery = entry.providerIds && entry.providerIds.apiFootball
    ? `fixtureId=${encodeURIComponent(entry.providerIds.apiFootball)}&date=${encodeURIComponent(istanbulDay(entry.kickoff))}`
    : detail.naturalId ? `id=${encodeURIComponent(detail.naturalId)}&date=${encodeURIComponent(istanbulDay(entry.kickoff))}` : "";
  const liveTitles = cupInfo && locale === "en" ? {
    live: "{home} {hs}-{as} {away}: Live Score | Turkish Cup",
    post: "{home} {hs}-{as} {away} Result | Turkish Cup"
  } : {
    live: locale === "en" ? "{home} {hs}-{as} {away} Live Score & Commentary | FutbolRadar" : "{home} {hs} - {as} {away} Canlı Skor ve Maç Anlatımı | FutbolRadar",
    post: locale === "en" ? "{home} {hs}-{as} {away} Result, Goals & Stats | FutbolRadar" : "{home} {hs}-{as} {away} Maç Sonucu, Goller ve İstatistikler | FutbolRadar"
  };
  const breadcrumbCompetition = competitionName && (league.league || league.standings)
    ? `<a href="${escapeHtml(league.league || league.standings)}">${escapeHtml(competitionLabel(competitionName, locale))}</a><span>/</span>`
    : "";
  // siteHeader `base` önekini kendisi ekler; karşı dil yolu KÖK-GÖRELİ verilir.
  const altHref = locale === "en" ? trPagePath(entry.slug) : enPagePath(entry.enSlug);

  const html = `<!doctype html>
<html lang="${locale === "en" ? "en" : "tr"}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(titles.title)}</title>
    <meta name="description" content="${escapeHtml(titles.description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta name="robots" content="${indexable ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW}" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="${locale === "en" ? "en_US" : "tr_TR"}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${escapeHtml(titles.title)}" />
    <meta property="og:description" content="${escapeHtml(titles.description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${OG_IMAGE}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(titles.title)}" />
    <meta name="twitter:description" content="${escapeHtml(titles.description)}" />
    <meta name="twitter:image" content="${OG_IMAGE}" />
    <script type="application/ld+json">${JSON.stringify(schema)}</script>
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="${base}site.webmanifest" />
    <link rel="stylesheet" href="${base}page.css" />
  </head>
  <body class="subpage match-seo-page">
    ${siteHeader({ base, locale, altHref })}
    <main class="container msp" data-match-center data-match="${escapeHtml(detail.naturalId || (entry.providerIds && entry.providerIds.apiFootball) || entry.id || slugValue)}" data-msp-slug="${escapeHtml(slugValue)}" data-msp-locale="${locale}" data-msp-state="${escapeHtml(state)}" data-msp-kickoff="${escapeHtml(istanbulIso(entry.kickoff) || "")}" data-msp-query="${escapeHtml(detailQuery)}" data-msp-home="${escapeHtml(entry.homeTeam)}" data-msp-away="${escapeHtml(entry.awayTeam)}" data-msp-title-live="${escapeHtml(liveTitles.live)}" data-msp-title-post="${escapeHtml(liveTitles.post)}" data-msp-poll-live="${POLL_SECONDS.live}" data-msp-poll-pre="${POLL_SECONDS.pre}">
      <nav class="breadcrumb" aria-label="${locale === "en" ? "Breadcrumb" : "Sayfa yolu"}"><a href="${base}${locale === "en" ? "en/index.html" : "index.html"}">${escapeHtml(text.breadcrumbHome)}</a><span>/</span><a href="${base}${locale === "en" ? HUB_EN : HUB_TR}">${escapeHtml(text.allMatches)}</a><span>/</span>${breadcrumbCompetition}<span>${escapeHtml(ctx.homeTeam)} ${locale === "en" ? "vs" : "-"} ${escapeHtml(ctx.awayTeam)}</span></nav>
      <h1 class="msp-h1" data-msp-h1>${escapeHtml(titles.h1)}</h1>
      ${matchFollowHtml(ctx)}
      ${countdownHtml(entry, ctx)}
      ${heroHtml(entry, ctx)}
      ${matchPagePreviewLinkHtml(entry, locale)}
        ${matchDiscoveryHtml(entry, ctx, { players, next, now: NOW, related: [...forms.home, ...forms.away].map((row) => ({ match: row.match, href: hrefForMatch(row.match) })) })}
      ${matchTabs}
      ${relatedLinksHtml(related, locale)}
      <p class="msp-source muted-copy"><b>${escapeHtml(text.dataSource)}:</b> ${escapeHtml(text.dataSourceNote)}</p>
      ${pageShareHtml({ url: canonical, title: titles.h1, locale })}
    </main>
    ${siteFooter({ base, locale })}
    <script src="${base}site.js" defer></script>
    <script src="${base}radar-pulse.js" defer></script>
    <script src="${base}radar-fan.js" defer></script>
    <script src="${base}match-timeline.js" defer></script>
    <script src="${base}match-center.js" defer></script>
    <script src="${base}match-center-plus.js" defer></script>
    <script src="${base}ai-match-center.js" defer></script>
    ${matchCenterPlusPayloadHtml(detail, entry, state)}
  </body>
</html>
`;
  return { html, relative, canonical, indexable, title: titles.title };
}

/* ------------------------------------------------------------------ */
/* 6. HUB VE AY SAYFALARI                                               */
/* ------------------------------------------------------------------ */

function monthKey(kickoff) {
  const parts = istanbulDateParts(kickoff);
  return parts ? `${parts.year}-${String(parts.month).padStart(2, "0")}` : null;
}

function monthLabel(key, locale) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" }).format(new Date(Date.UTC(year, month - 1, 15)));
}

function matchRowHtml(entry, state, locale, href) {
  const scored = hasScore(entry.score) && (state === "post" || state === "live");
  const middle = scored ? `${entry.score.home} - ${entry.score.away}` : clock(entry.kickoff);
  const competition = competitionLabel(competitionNameFor(entry.competitionId, entry.league) || entry.league || "", locale);
  return `<li class="msp-list-row is-${escapeHtml(state)}"><a href="${escapeHtml(href)}"><span class="msp-list-team">${escapeHtml(entry.homeTeam)}</span><b class="msp-list-score">${escapeHtml(middle)}</b><span class="msp-list-team is-away">${escapeHtml(entry.awayTeam)}</span><small>${escapeHtml(competition)}${state === "live" ? ` · ${escapeHtml(STR[locale].state.live)}` : ""}</small></a></li>`;
}

function groupedListHtml(entries, locale, hrefFor) {
  const byDay = new Map();
  for (const entry of entries) {
    const day = istanbulDay(entry.kickoff);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(entry);
  }
  return [...byDay.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([day, rows]) => `<section class="msp-day"><h3>${escapeHtml(longDate(`${day}T12:00:00+03:00`, locale))}</h3><ul class="msp-list">${rows
    .sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)))
    .map((entry) => matchRowHtml(entry, pageStateOf(entry, NOW), locale, hrefFor(entry))).join("")}</ul></section>`).join("");
}

function shellHtml({ locale, title, description, canonical, base, h1, lead, body, altHref, breadcrumb, schema, indexable = true }) {
  return `<!doctype html>
<html lang="${locale === "en" ? "en" : "tr"}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta name="robots" content="${indexable ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="${locale === "en" ? "en_US" : "tr_TR"}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${OG_IMAGE}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${OG_IMAGE}" />
    <script type="application/ld+json">${JSON.stringify(schema)}</script>
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="${base}site.webmanifest" />
    <link rel="stylesheet" href="${base}page.css" />
  </head>
  <body class="subpage match-seo-hub">
    ${siteHeader({ base, locale, altHref })}
    <main class="container msp">
      ${breadcrumb}
      <section class="hero"><div class="hero-row"><div><h1>${escapeHtml(h1)}</h1><p class="lead">${escapeHtml(lead)}</p></div></div></section>
      ${body}
    </main>
    ${siteFooter({ base, locale })}
    <script src="${base}site.js" defer></script>
  </body>
</html>
`;
}

function hubPages(entries, hrefForEntry) {
  const pages = [];
  const indexable = entries.filter((entry) => isIndexableEntry(entry, NOW));
  const today = istanbulDay(new Date(NOW).toISOString());
  const window = (from, to) => indexable.filter((entry) => { const day = istanbulDay(entry.kickoff); return day >= from && day <= to; });
  const dayShift = (days) => istanbulDay(new Date(NOW + days * 86400000).toISOString());
  const months = [...new Set(indexable.map((entry) => monthKey(entry.kickoff)).filter(Boolean))].sort();

  for (const locale of ["tr", "en"]) {
    const base = locale === "en" ? "../" : "./";
    const monthBase = locale === "en" ? "../../" : "../";
    const hrefFromHub = (entry) => `${base}${hrefForEntry(entry, locale)}`;
    const hrefFromMonth = (entry) => `${monthBase}${hrefForEntry(entry, locale)}`;
    const text = STR[locale];
    const hubPath = locale === "en" ? HUB_EN : HUB_TR;
    const hubUrl = `${DOMAIN}/${hubPath.replace(/\.html$/, "")}`;
    // Bugün oynanan bir maç saat ilerledikçe "post"/"pending" durumuna
    // geçebilir; gün aralığına göre filtrelemek tek başına yeterli değil —
    // aksi hâlde tamamlanmış bir maç, final skoruyla birlikte "Yaklaşan
    // maçlar" başlığı altında görünür. Durum burada da süzülür: Yaklaşan
    // listesi yalnızca henüz oynanmamış/oynanan (pre/live) maçları, Son
    // sonuçlar listesi yalnızca sonuçlanmış/sonuç bekleyen (post/pending)
    // maçları alır — ikisi ayrık kalır.
    const upcoming = window(today, dayShift(10)).filter((entry) => !["post", "pending", "interrupted"].includes(pageStateOf(entry, NOW)));
    const recent = window(dayShift(-7), today).filter((entry) => ["post", "pending", "interrupted"].includes(pageStateOf(entry, NOW)));
    const monthLinks = `<nav class="msp-months" aria-label="${escapeHtml(locale === "en" ? "Months" : "Aylar")}">${months.map((key) => `<a href="${escapeHtml(`${base}${locale === "en" ? MONTH_DIR_EN : MONTH_DIR_TR}/${key}`)}">${escapeHtml(monthLabel(key, locale))}</a>`).join("")}</nav>`;
    const body = `
      ${locale === "en" ? '<section class="msp-section"><h2>Today’s matches</h2><div data-daily-fixtures-en></div><script src="/daily-fixtures-en.js" defer></script></section>' : ""}
      <section class="msp-section"><h2 class="msp-section-title">${escapeHtml(locale === "en" ? "Upcoming matches" : "Yaklaşan maçlar")}</h2>${upcoming.length ? groupedListHtml(upcoming, locale, hrefFromHub) : `<article class="card data-empty"><strong>${escapeHtml(locale === "en" ? "No verified fixture in the next ten days yet." : "Önümüzdeki on gün için doğrulanmış maç henüz yok.")}</strong></article>`}</section>
      <section class="msp-section"><h2 class="msp-section-title">${escapeHtml(locale === "en" ? "Recent results" : "Son sonuçlar")}</h2>${recent.length ? groupedListHtml(recent, locale, hrefFromHub) : `<article class="card data-empty"><strong>${escapeHtml(locale === "en" ? "No verified result in the last week." : "Son bir haftada doğrulanmış sonuç yok.")}</strong></article>`}</section>
      <section class="msp-section"><h2 class="msp-section-title">${escapeHtml(locale === "en" ? "Match archive by month" : "Aylara göre maç arşivi")}</h2>${monthLinks}</section>
      <section class="msp-section msp-related"><div class="msp-related-grid"><a class="match-related-card" href="${base}${locale === "en" ? "en/todays-matches.html" : "bugunun-maclari.html"}"><span>${escapeHtml(text.todayMatches)}</span><strong>${escapeHtml(locale === "en" ? "Today's programme" : "Günün programı")}</strong></a><a class="match-related-card" href="${base}${locale === "en" ? "en/live-football-scores.html" : "canli-skor.html"}"><span>${escapeHtml(text.liveScore)}</span><strong>${escapeHtml(locale === "en" ? "Live scores" : "Canlı skor")}</strong></a><a class="match-related-card" href="${base}${locale === "en" ? "en/standings.html" : "puan-durumu.html"}"><span>${escapeHtml(text.leagueStandings)}</span><strong>${escapeHtml(locale === "en" ? "Standings" : "Puan durumu")}</strong></a></div></section>`;
    const title = locale === "en" ? "Match Calendar: Fixtures, Kick-off Times & Results | FutbolRadar" : "Maç Takvimi: Fikstür, Maç Saatleri ve Sonuçlar | FutbolRadar";
    const description = locale === "en"
      ? "Every Süper Lig, European and top-five league match with its own page: kick-off time, TV channel, line-ups, live score and result. FutbolRadar match calendar."
      : "Süper Lig, Avrupa kupaları ve büyük Avrupa liglerindeki her maçın kendi sayfası: ne zaman, saat kaçta, hangi kanalda, muhtemel 11, canlı skor ve maç sonucu.";
    const breadcrumb = `<nav class="breadcrumb" aria-label="${locale === "en" ? "Breadcrumb" : "Sayfa yolu"}"><a href="${base}${locale === "en" ? "en/index.html" : "index.html"}">${escapeHtml(text.breadcrumbHome)}</a><span>/</span><span>${escapeHtml(text.allMatches)}</span></nav>`;
    const schema = { "@context": "https://schema.org", "@graph": [
      { "@type": "CollectionPage", name: title.replace(" | FutbolRadar", ""), url: hubUrl, description, inLanguage: locale === "en" ? "en" : "tr" },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: text.breadcrumbHome, item: locale === "en" ? `${DOMAIN}/en` : `${DOMAIN}/` }, { "@type": "ListItem", position: 2, name: text.allMatches, item: hubUrl }] }
    ] };
    pages.push({
      relative: hubPath,
      canonical: hubUrl,
      pair: { tr: HUB_TR, en: HUB_EN, trUrl: `${DOMAIN}/${HUB_TR.replace(/\.html$/, "")}`, enUrl: `${DOMAIN}/${HUB_EN.replace(/\.html$/, "")}` },
      html: shellHtml({ locale, title, description, canonical: hubUrl, base, h1: title.replace(" | FutbolRadar", "").split(":")[0], lead: description, body, altHref: locale === "en" ? HUB_TR : HUB_EN, breadcrumb, schema })
    });

    for (const key of months) {
      const rows = indexable.filter((entry) => monthKey(entry.kickoff) === key);
      const monthPath = `${locale === "en" ? MONTH_DIR_EN : MONTH_DIR_TR}/${key}.html`;
      const monthUrl = `${DOMAIN}/${monthPath.replace(/\.html$/, "")}`;
      const label = monthLabel(key, locale);
      const mTitle = locale === "en" ? `${label} Football Matches: Fixtures & Results | FutbolRadar` : `${label} Maçları: Fikstür ve Sonuçlar | FutbolRadar`;
      const mDescription = locale === "en"
        ? `All ${label} matches on FutbolRadar: Süper Lig, European cups and top leagues with kick-off times, channels, line-ups and results.`
        : `${label} ayındaki tüm maçlar: Süper Lig, Avrupa kupaları ve büyük ligler; maç saatleri, yayın kanalları, kadrolar ve sonuçlar FutbolRadar'da.`;
      const mBreadcrumb = `<nav class="breadcrumb" aria-label="${locale === "en" ? "Breadcrumb" : "Sayfa yolu"}"><a href="${monthBase}${locale === "en" ? "en/index.html" : "index.html"}">${escapeHtml(text.breadcrumbHome)}</a><span>/</span><a href="${monthBase}${hubPath}">${escapeHtml(text.allMatches)}</a><span>/</span><span>${escapeHtml(label)}</span></nav>`;
      const mSchema = { "@context": "https://schema.org", "@graph": [
        { "@type": "CollectionPage", name: mTitle.replace(" | FutbolRadar", ""), url: monthUrl, description: mDescription, inLanguage: locale === "en" ? "en" : "tr" },
        { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: text.breadcrumbHome, item: locale === "en" ? `${DOMAIN}/en` : `${DOMAIN}/` }, { "@type": "ListItem", position: 2, name: text.allMatches, item: hubUrl }, { "@type": "ListItem", position: 3, name: label, item: monthUrl }] }
      ] };
      pages.push({
        relative: monthPath,
        canonical: monthUrl,
        pair: { tr: `${MONTH_DIR_TR}/${key}.html`, en: `${MONTH_DIR_EN}/${key}.html`, trUrl: `${DOMAIN}/${MONTH_DIR_TR}/${key}`, enUrl: `${DOMAIN}/${MONTH_DIR_EN}/${key}` },
        html: shellHtml({ locale, title: mTitle, description: mDescription, canonical: monthUrl, base: monthBase, h1: mTitle.replace(" | FutbolRadar", ""), lead: mDescription, body: `<section class="msp-section">${groupedListHtml(rows, locale, hrefFromMonth)}</section><p class="msp-more"><a href="${monthBase}${hubPath}">${escapeHtml(text.allMatches)}</a></p>`, altHref: locale === "en" ? `${MONTH_DIR_TR}/${key}.html` : `${MONTH_DIR_EN}/${key}.html`, breadcrumb: mBreadcrumb, schema: mSchema })
      });
    }
  }
  return pages;
}

/* ------------------------------------------------------------------ */
/* 7. SİTE HARİTASI                                                     */
/* ------------------------------------------------------------------ */

function sitemapEntry(url, alt, lastmod, changefreq, priority) {
  return `  <url>\n    <loc>${url}</loc>\n    <xhtml:link rel="alternate" hreflang="tr-TR" href="${alt.tr}"/>\n    <xhtml:link rel="alternate" hreflang="en" href="${alt.en}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${alt.tr}"/>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
}

function isOwnSitemapEntry(entry) {
  const loc = (entry.match(/<loc>([^<]+)<\/loc>/) || [])[1] || "";
  if (!loc.startsWith(DOMAIN)) return false;
  const relative = loc.slice(DOMAIN.length);
  if (/^\/mac\/[^/]+$/.test(relative) && !relative.endsWith(".html")) return true;
  if (/^\/en\/match\/[^/]+$/.test(relative) && !relative.endsWith(".html")) return true;
  if (relative === `/${HUB_TR.replace(/\.html$/, "")}` || relative === `/${HUB_EN.replace(/\.html$/, "")}`) return true;
  if (relative.startsWith(`/${MONTH_DIR_TR}/`) || relative.startsWith(`/${MONTH_DIR_EN}/`)) return true;
  if (/^\/mac-onu-analiz\/[^/]+$/.test(relative) && !relative.endsWith(".html")) return true;
  if (/^\/en\/match-preview\/[^/]+$/.test(relative) && !relative.endsWith(".html")) return true;
  return false;
}

function updateSitemap(entries) {
  const sitemapPath = path.join(root, "sitemap.xml");
  if (!fs.existsSync(sitemapPath)) return 0;
  const current = fs.readFileSync(sitemapPath, "utf8");
  const retained = (current.match(URL_ENTRY_RE) || []).filter((entry) => !isOwnSitemapEntry(entry));
  const content = wrapUrlset(retained.concat(entries));
  if (content !== current) {
    fs.writeFileSync(sitemapPath, content, "utf8");
    const mirror = path.join(root, "public", "sitemap.xml");
    if (fs.existsSync(mirror)) fs.writeFileSync(mirror, content, "utf8");
  }
  return entries.length;
}

/* ------------------------------------------------------------------ */
/* 8. ÇALIŞTIR                                                          */
/* ------------------------------------------------------------------ */

function writeIfChanged(relative, html) {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const previous = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
  if (previous === html) return false;
  if (!CHECK_ONLY) fs.writeFileSync(target, html, "utf8");
  return true;
}

const registry = loadRegistry();
// The retirement gate must cover persisted entries too, not only newEntry().
// Otherwise an hourly/full build republishes URLs that Vercel still redirects.
registry.pages = registry.pages.filter(entry => !RETIRED_MATCH_SLUGS.has(entry.slug));
const candidates = collectCandidates();
const { added, updated } = mergeRegistry(registry, candidates);
const realigned = realignOfficialDateSlugs(registry);
if (realigned) console.log(`[match-seo] resmî tarih nedeniyle ${realigned} adres güncellendi`);
const freeResultsApplied = applyFreeResults(registry);

const bySlug = new Map(registry.pages.map((entry) => [entry.slug, entry]));
// Kupa maç sayfaları arası iç bağlantı (aynı turun diğer maçları) TFF kimliğiyle.
const registryPagesByTff = new Map(registry.pages.filter((entry) => entry.providerIds && entry.providerIds.tff).map((entry) => [String(entry.providerIds.tff), entry]));
if (ONLY_SLUG && !bySlug.has(ONLY_SLUG)) throw new Error(`Unknown match slug: ${ONLY_SLUG}`);
const lookupIndex = (() => {
  const table = { byApiFootball: new Map(), byIdentity: new Map() };
  for (const entry of registry.pages) {
    if (entry.providerIds && entry.providerIds.apiFootball) table.byApiFootball.set(String(entry.providerIds.apiFootball), entry);
    if (entry.identity) table.byIdentity.set(entry.identity, entry);
  }
  return table;
})();

function entryForMatch(match) {
  if (!match) return null;
  const ids = match.providerIds || {};
  if (ids.apiFootball && lookupIndex.byApiFootball.has(String(ids.apiFootball))) return lookupIndex.byApiFootball.get(String(ids.apiFootball));
  const identity = identityOf(match);
  if (identity && lookupIndex.byIdentity.has(identity)) return lookupIndex.byIdentity.get(identity);
  return registry.pages.find((entry) => sameMatch(entry, match)) || null;
}

const hrefForEntry = (entry, locale) => (locale === "en" ? enPagePath(entry.enSlug) : trPagePath(entry.slug)).replace(/\.html$/, "");
const hrefForMatchFactory = (locale, base) => (match) => {
  const entry = entryForMatch(match);
  return entry ? `${base}${hrefForEntry(entry, locale)}` : null;
};

// Başlık çakışması: aynı çift + aynı hâl (ör. lig ve kupa maçı) → tarih eki.
const titleCounts = new Map();
const plans = registry.pages.map((entry) => {
  const state = pageStateOf(entry, NOW);
  const tr = pageTitles(entry, state, "tr", false).title;
  const en = pageTitles(entry, state, "en", false).title;
  titleCounts.set(tr, (titleCounts.get(tr) || 0) + 1);
  titleCounts.set(en, (titleCounts.get(en) || 0) + 1);
  return { entry, state, tr, en };
});

const freshness = createFreshnessTracker(root);
const naturalIdBySlug = new Map();
// Analiz üretimi maç detayını ana döngüden yeniden kullanır (ikinci tarama yok).
const detailBySlug = new Map();
const probabilityBySlug = new Map();
const sitemapEntries = [];
const pairs = [];
let written = 0;
let unchanged = 0;
const stateCounts = { pre: 0, live: 0, post: 0, pending: 0, tbd: 0, interrupted: 0, postponed: 0, cancelled: 0 };

for (const plan of plans) {
  const { entry, state } = plan;
  if (ONLY_SLUG && entry.slug !== ONLY_SLUG) continue;
  stateCounts[state] = (stateCounts[state] || 0) + 1;
  const detail = detailFor(entry);
  if (detail.naturalId) naturalIdBySlug.set(entry.slug, String(detail.naturalId));
  if (isPreviewEntry(entry)) detailBySlug.set(entry.slug, detail);
  // Bu maç için basından derlenmiş editoryal Muhtemel 11 varsa, site içi
  // modelin muhtemel 11 tahmini sayfada (Maç ve AI sekmeleri) KULLANILMAZ:
  // aynı sayfada iki farklı muhtemel 11 çelişirdi. Resmî 11 her zaman önde.
  const rawAnalysis = analysisFor(entry);
  const analysis = rawAnalysis && predictedLineupFor(detail.naturalId)
    ? { ...rawAnalysis, probableLineups: null }
    : rawAnalysis;
  const report = reportFor(entry);
  const disambiguate = titleCounts.get(plan.tr) > 1 || titleCounts.get(plan.en) > 1;
  // Tahmin fikstür başına BİR KEZ çözülür; iki dil aynı kaydı paylaşır.
  // Ayrı ayrı çözülseydi TR ve EN sayfada farklı kaynak görünebilirdi.
  const probability = probabilityFor(entry, detail, state);
  // Maç önü analizi aynı tahmin kaydını kullanır (iki sayfada iki farklı yüzde olmasın).
  probabilityBySlug.set(entry.slug, probability);
  const trPage = pageHtml(entry, "tr", { state, detail, analysis, report, disambiguate, probability, hrefForMatch: hrefForMatchFactory("tr", "../") });
  const enPage = pageHtml(entry, "en", { state, detail, analysis, report, disambiguate, probability, hrefForMatch: hrefForMatchFactory("en", "../../") });
  for (const page of [trPage, enPage]) {
    if (writeIfChanged(page.relative, page.html)) written += 1; else unchanged += 1;
  }
  pairs.push({ tr: trPage.relative, en: enPage.relative, trUrl: trPage.canonical, enUrl: enPage.canonical });
  if (trPage.indexable) {
    const trLastmod = freshness.lastmodFor(trPage.relative, trPage.html);
    const enLastmod = freshness.lastmodFor(enPage.relative, enPage.html);
    const daysToKickoff = (kickoffMs(entry) - NOW) / 86400000;
    const changefreq = state === "live" ? "hourly" : state === "pre" && daysToKickoff <= 7 ? "daily" : state === "post" ? "monthly" : "weekly";
    const priority = state === "live" ? "0.9" : state === "pre" && daysToKickoff <= 7 ? "0.8" : state === "post" && daysToKickoff > -14 ? "0.7" : "0.6";
    const alt = { tr: trPage.canonical, en: enPage.canonical };
    sitemapEntries.push(sitemapEntry(trPage.canonical, alt, trLastmod, changefreq, priority));
    sitemapEntries.push(sitemapEntry(enPage.canonical, alt, enLastmod, changefreq, state === "live" ? "0.7" : "0.6"));
  }
}

/* ------------------------------------------------------------------ */
/* 7b. MAÇ ÖNÜ ANALİZİ — kapsamdaki HER maç (scripts/lib/matchPreviewPage.mjs) */
/* ------------------------------------------------------------------ */
//
// Analiz, maç sayfasıyla AYNI veri yardımcılarından beslenir (form, ikili
// rekabet, puan durumu, sakat-cezalı, muhtemel 11, kanal); veri yoksa bölüm
// gizlenir. Maç başladıktan sonra sayfa DONAR: diskte varsa yeniden
// yazılmaz (son maç öncesi hâli kalır). Hiç üretilmemiş geçmiş bir maç için
// ise yalnızca maç öncesine ait güvenli veri (saat, stat, kanal, maç öncesi
// form ve ikili rekabet) basılır; bugünkü puan durumu / sakatlık listesi
// geçmiş maça uydurulmaz.
function previewLineupSide(detail, analysis, predicted, side, teamName) {
  const official = (Array.isArray(detail && detail.lineups) ? detail.lineups : [])
    .find((row) => row && Array.isArray(row.players) && row.players.length >= 7 && sameClub(row.team, teamName));
  const nameOf = (player) => (typeof player === "string" ? player : player && (player.name || player.playerName)) || "";
  if (official) return { status: "official", formation: official.formation || "", players: official.players.map(nameOf).filter(Boolean).slice(0, 11) };
  const probable = analysis && analysis.probableLineups && analysis.probableLineups[side];
  if (probable && probable.predictionStatus === "available" && Array.isArray(probable.starters) && probable.starters.length >= 7) {
    return { status: "predicted", formation: probable.formation || "", players: probable.starters.map(nameOf).filter(Boolean) };
  }
  const editorialSide = predicted && predicted[side];
  if (editorialSide && Array.isArray(editorialSide.rows)) {
    const names = editorialSide.rows.flat().map(nameOf).filter(Boolean);
    if (names.length >= 7) return { status: "predicted", formation: editorialSide.formation || "", players: names };
  }
  return null;
}

// Sicildeki bitmiş maçlar, en yeniden eskiye (form için; yarışması doğrulanmış).
const registryFinished = registry.pages
  .filter((row) => row && row.identity && ["FINISHED", "AWARDED"].includes(canonicalStatus(row.status || row.providerStatus)) && hasScore(row.score))
  .sort((left, right) => String(right.kickoff).localeCompare(String(left.kickoff)));

function registryFormFor(teamKey, beforeKickoff) {
  if (!teamKey) return [];
  const rows = [];
  for (const row of registryFinished) {
    if (String(row.kickoff) >= String(beforeKickoff)) continue;
    const [home, away] = row.identity.split("|");
    if (home !== teamKey && away !== teamKey) continue;
    const isHome = home === teamKey;
    const goalsFor = Number(isHome ? row.score.home : row.score.away);
    const goalsAgainst = Number(isHome ? row.score.away : row.score.home);
    rows.push({
      result: goalsFor > goalsAgainst ? "W" : goalsFor < goalsAgainst ? "L" : "D",
      label: `${row.homeTeam} ${row.score.home}-${row.score.away} ${row.awayTeam}`,
      date: row.kickoff,
      goalsFor,
      goalsAgainst
    });
    if (rows.length === 5) break;
  }
  return rows;
}

/** İç saha (venue "home") ya da deplasman ("away") son 5 maç — sicilden, başlama öncesi. */
function registryVenueFormFor(teamKey, beforeKickoff, venue) {
  if (!teamKey) return [];
  const rows = [];
  for (const row of registryFinished) {
    if (String(row.kickoff) >= String(beforeKickoff)) continue;
    const [home, away] = row.identity.split("|");
    if ((venue === "home" ? home : away) !== teamKey) continue;
    const isHome = venue === "home";
    const goalsFor = Number(isHome ? row.score.home : row.score.away);
    const goalsAgainst = Number(isHome ? row.score.away : row.score.home);
    rows.push({
      result: goalsFor > goalsAgainst ? "W" : goalsFor < goalsAgainst ? "L" : "D",
      label: `${row.homeTeam} ${row.score.home}-${row.score.away} ${row.awayTeam}`,
      date: row.kickoff,
      goalsFor,
      goalsAgainst
    });
    if (rows.length === 5) break;
  }
  return rows;
}

function previewModelFor(entry, state) {
  const phase = previewPhase(entry, state, NOW);
  const frozen = phase === "frozen";
  const detail = detailBySlug.get(entry.slug) || detailFor(entry);
  const editorialRecord = readMatchEditorial(root, entry);
  const { broadcastChannel } = require("../services/broadcastSchedule.js");
  const channel = String((editorialRecord && editorialRecord.broadcast) || broadcastChannel(entry) || "").trim();
  const names = {
    tr: { home: nationLabel(entry.homeTeam, "tr"), away: nationLabel(entry.awayTeam, "tr") },
    en: { home: nationLabel(entry.homeTeam, "en"), away: nationLabel(entry.awayTeam, "en") }
  };
  const competitionName = competitionNameFor(entry.competitionId, entry.league) || entry.league || "";
  const venueRaw = realVenue(entry.venue || "");

  // FORM — yalnızca başlama vuruşundan ÖNCEKİ maçlar (geçmiş maçta da güvenli).
  //
  // Kaynak: sağlayıcının takım kimlikli son-10 kaydı (öne çıkan maç) ya da
  // KALICI SİCİLDEKİ bitmiş maçlar. Sicil yarışması doğrulanmış kayıtlardan
  // oluşur ve takım, kimlik anahtarıyla (slug parçası) BİREBİR eşleşir. Ham
  // arşiv bilerek kullanılmaz: orada aynı adlı başka bir kulübün maçı
  // ("Arsenal" — Belarus Premier Ligi) aynı lig adıyla durabiliyor.
  const focus = featuredContext.contextForEntry(featuredContextStore, entry);
  const focusForms = focus && focus.last10 && (focus.last10.home.length || focus.last10.away.length)
    ? { home: providerFormRows(focus.last10.home, focus.homeTeamId), away: providerFormRows(focus.last10.away, focus.awayTeamId) }
    : null;
  const focusRows = (rows, teamName) => (rows || [])
    .filter((row) => row && row.match && row.match.score && String(row.match.kickoff || "") < String(entry.kickoff))
    .map((row) => {
      const isHome = sameClub(row.match.homeTeam, teamName);
      return { result: row.result, label: row.label, date: row.match.kickoff, goalsFor: isHome ? row.match.score.home : row.match.score.away, goalsAgainst: isHome ? row.match.score.away : row.match.score.home };
    })
    .filter((row) => ["W", "D", "L"].includes(row.result))
    .slice(0, 5);
  const [homeKey, awayKey] = String(entry.identity || identityOf(entry) || "").split("|");
  const forms = focusForms
    ? { home: focusRows(focusForms.home, entry.homeTeam), away: focusRows(focusForms.away, entry.awayTeam) }
    : { home: registryFormFor(homeKey, entry.kickoff), away: registryFormFor(awayKey, entry.kickoff) };

  // ARALARINDAKİ SON MAÇLAR — maçın kendisi ve sonrası hariç.
  const kickoffDay = istanbulDay(entry.kickoff);
  const focusH2h = focus && Array.isArray(focus.h2h) && focus.h2h.length
    ? focus.h2h.map((row) => ({ date: row.date, homeTeam: row.homeTeam, awayTeam: row.awayTeam, homeGoals: row.homeGoals, awayGoals: row.awayGoals, competition: row.competition }))
    : null;
  const sameFixtureSide = (row) => row && (
    (sameSide(row.homeTeam, entry.homeTeam) && sameSide(row.awayTeam, entry.awayTeam)) ||
    (sameSide(row.homeTeam, entry.awayTeam) && sameSide(row.awayTeam, entry.homeTeam))
  );
  const h2h = (focusH2h || buildH2hEntries({ archiveRecords, calendarRec: detail.calendar, homeName: entry.homeTeam, awayName: entry.awayTeam, sameClub, limit: 8 }))
    .filter((row) => sameFixtureSide(row) && row.date && istanbulDay(row.date) && istanbulDay(row.date) < kickoffDay && Number.isFinite(Number(row.homeGoals)) && Number.isFinite(Number(row.awayGoals)))
    .slice(0, 5)
    .map((row) => ({ ...row, homeGoals: Number(row.homeGoals), awayGoals: Number(row.awayGoals), homeSide: sameClub(row.homeTeam, entry.homeTeam) ? "home" : "away" }));

  // PUAN DURUMU — yalnızca maç öncesi (bugünkü tablo geçmiş maça uydurulmaz).
  let standingsModel = null;
  if (!frozen) {
    const table = standingsFor(entry);
    if (table && table.status === "ok" && Array.isArray(table.table) && table.table.length) {
      const rowFor = (teamName) => {
        const raw = table.table.find((row) => sameClub(row.team || row.name, teamName));
        if (!raw || !Number.isFinite(Number(raw.rank)) || !Number.isFinite(Number(raw.points))) return null;
        return { raw, rank: Number(raw.rank), points: Number(raw.points), played: Number(raw.played) || 0, goalDifference: Number(raw.goalDifference) || 0 };
      };
      const home = rowFor(entry.homeTeam);
      const away = rowFor(entry.awayTeam);
      if (home || away) standingsModel = { home, away, table: table.table, uefaLeaguePhase: UEFA_LEAGUE_PHASE.has(entry.competitionId) };
    }
  }

  // SAKAT-CEZALI ve MUHTEMEL 11 — yalnızca maç öncesi.
  let absences = null;
  let lineups = null;
  if (!frozen && !editorialRecord) {
    const raw = aiAbsencesFor(entry.homeTeam, entry.awayTeam, competitionLeagueIdFor(entry));
    const list = (side) => (side ? side.players.map((player) => ({ name: player.name, status: player.status })) : null);
    if (raw.home || raw.away) absences = { home: list(raw.home), away: list(raw.away) };
    const rawAnalysis = analysisFor(entry);
    const predicted = predictedLineupFor(detail.naturalId);
    const home = previewLineupSide(detail, predicted ? null : rawAnalysis, predicted, "home", entry.homeTeam);
    const away = previewLineupSide(detail, predicted ? null : rawAnalysis, predicted, "away", entry.awayTeam);
    if (home || away) lineups = { home, away };
  }

  // İÇ SAHA / DEPLASMAN FORMU — ev sahibinin evindeki, konuğun deplasmandaki son maçları.
  const venueForms = { home: registryVenueFormFor(homeKey, entry.kickoff, "home"), away: registryVenueFormFor(awayKey, entry.kickoff, "away") };

  // GOLCÜLER ve TAHMİN — yalnızca maç öncesi (bugünün verisi geçmiş maça uydurulmaz).
  let scorers = null;
  let prediction = null;
  if (!frozen) {
    const leaders = resolveMatchLeaders(entry, { limit: 20 });
    if (leaders && leaders.status === "ok") {
      const side = (teamName) => teamLeaderRows(leaders, teamName, 3).map((row) => ({ name: row.name, goals: row.goals, assists: row.assists, rank: row.rank || null }));
      const home = side(entry.homeTeam);
      const away = side(entry.awayTeam);
      if (home.length || away.length) scorers = { home, away, leagueName: { tr: competitionLabel(leaders.leagueName, "tr"), en: competitionLabel(leaders.leagueName, "en") } };
    }
    const record = normalizeProbabilityInput(probabilityBySlug.has(entry.slug) ? probabilityBySlug.get(entry.slug) : probabilityFor(entry, detail, state));
    if (record && probabilityService.displayFor(record.source, "tr")) {
      const p = record.probabilities;
      const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);
      prediction = {
        home: num(p.home), draw: num(p.draw), away: num(p.away),
        expectedGoals: record.expectedGoals && num(record.expectedGoals.home) !== null && num(record.expectedGoals.away) !== null ? { home: num(record.expectedGoals.home), away: num(record.expectedGoals.away) } : null,
        over25: record.modelUnderOver ? num(record.modelUnderOver.over) : null,
        btts: num(record.bothTeamsScore)
      };
      if (prediction.home === null || prediction.draw === null || prediction.away === null) prediction = null;
    }
  }

  const roundTr = entry.competitionId === "turkiye-kupasi" ? "" : entry.round ? `${entry.round}. Hafta` : "";
  const roundEn = entry.competitionId === "turkiye-kupasi" ? "" : entry.round ? `Matchweek ${entry.round}` : "";
  return {
    slug: entry.slug,
    enSlug: entry.enSlug,
    competitionId: entry.competitionId,
    kickoff: entry.kickoff,
    // Saat kesinleşmediyse (TBD) kayıttaki saat yer tutucudur: sayfada basılmaz.
    timeConfirmed: state !== "tbd",
    kickoffIso: state === "tbd" ? istanbulDay(entry.kickoff) : istanbulIso(entry.kickoff),
    phase,
    names,
    competitionName: { tr: competitionLabel(competitionName, "tr"), en: competitionLabel(competitionName, "en") },
    roundLabel: { tr: roundTr, en: roundEn },
    venue: { tr: venueRaw ? venueLabel(venueRaw, "tr") : "", en: venueRaw ? venueLabel(venueRaw, "en") : "" },
    referee: entry.referee || null,
    channel,
    standings: standingsModel,
    forms,
    venueForms,
    h2h,
    absences,
    lineups,
    scorers,
    prediction,
    links: null
  };
}

function previewLinksFor(entry, locale) {
  const base = locale === "en" ? "../../" : "../";
  const league = leagueLinks(entry, locale, base);
  return {
    matchTr: `../${trPagePath(entry.slug).replace(/\.html$/, "")}`,
    matchEn: `../../${enPagePath(entry.enSlug).replace(/\.html$/, "")}`,
    matchCanonical: locale === "en" ? enPageUrl(entry.enSlug) : trPageUrl(entry.slug),
    home: teamLinks(entry.homeTeam, locale, base).page,
    away: teamLinks(entry.awayTeam, locale, base).page,
    standings: league.standings,
    columns: columnsForMatch({
      homeTeam: entry.homeTeam,
      awayTeam: entry.awayTeam,
      date: String(entry.kickoff || "").slice(0, 10),
      locale
    }).map((column) => ({
      path: String(column.path).replace(/\.html$/, ""),
      title: column.title
    }))
  };
}

const previewStartedAt = Date.now();
const previewEntries = ONLY_SLUG ? registry.pages.filter((entry) => entry.slug === ONLY_SLUG && isPreviewEntry(entry)) : registry.pages.filter(isPreviewEntry);
const previewTitleCounts = new Map();
for (const entry of previewEntries) {
  for (const locale of ["tr", "en"]) {
    const key = `${locale}|${previewTitles({ names: { [locale]: { home: nationLabel(entry.homeTeam, locale), away: nationLabel(entry.awayTeam, locale) } }, kickoff: entry.kickoff, competitionName: { tr: "", en: "" } }, locale).title}`;
    previewTitleCounts.set(key, (previewTitleCounts.get(key) || 0) + 1);
  }
}
const previewPairs = [];
const previewStats = { written: 0, unchanged: 0, frozenKept: 0, failed: [] };
const previewLayout = (indexable) => ({ siteHeader, siteFooter, robots: indexable ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW });
for (const entry of previewEntries) {
  const state = pageStateOf(entry, NOW);
  const trRelative = previewPathTr(entry.slug);
  const enRelative = previewPathEn(entry.enSlug);
  const indexable = isIndexableEntry(entry, NOW);
  const pagesOut = [];
  try {
    let baseModel = null;
    for (const locale of ["tr", "en"]) {
      const relative = locale === "en" ? enRelative : trRelative;
      const phase = previewPhase(entry, state, NOW);
      // DONMA: maç başladıysa ve sayfa zaten varsa dokunulmaz.
      if (phase === "frozen" && fs.existsSync(path.join(root, relative))) {
        previewStats.frozenKept += 1;
        pagesOut.push({ relative, html: fs.readFileSync(path.join(root, relative), "utf8"), canonical: null });
        continue;
      }
      if (!baseModel) baseModel = previewModelFor(entry, state);
      const model = { ...baseModel, links: previewLinksFor(entry, locale) };
      const names = model.names[locale];
      const titleKey = `${locale}|${previewTitles({ names: { [locale]: names }, kickoff: entry.kickoff, competitionName: { tr: "", en: "" } }, locale).title}`;
      const page = previewPageHtml(model, locale, { layout: previewLayout(indexable), disambiguate: previewTitleCounts.get(titleKey) > 1 });
      if (writeIfChanged(relative, page.html)) previewStats.written += 1; else previewStats.unchanged += 1;
      pagesOut.push({ relative, html: page.html, canonical: page.canonical });
    }
  } catch (error) {
    // Tek maçın hatası diğer analizleri durdurmaz; denetim bunu raporlar.
    previewStats.failed.push({ slug: entry.slug, error: String(error && error.message || error) });
    continue;
  }
  const trUrl = `${DOMAIN}/${PREVIEW_DIR_TR}/${entry.slug}`;
  const enUrl = `${DOMAIN}/${PREVIEW_DIR_EN}/${entry.enSlug}`;
  previewPairs.push({ tr: trRelative, en: enRelative, trUrl, enUrl });
  if (indexable) {
    const daysToKickoff = (kickoffMs(entry) - NOW) / 86400000;
    const changefreq = state === "pre" && daysToKickoff <= 3 ? "hourly" : state === "pre" ? "daily" : "monthly";
    const priority = state === "pre" && daysToKickoff <= 3 ? "0.8" : state === "pre" ? "0.7" : "0.5";
    const alt = { tr: trUrl, en: enUrl };
    sitemapEntries.push(sitemapEntry(trUrl, alt, freshness.lastmodFor(pagesOut[0].relative, pagesOut[0].html), changefreq, priority));
    sitemapEntries.push(sitemapEntry(enUrl, alt, freshness.lastmodFor(pagesOut[1].relative, pagesOut[1].html), changefreq, priority === "0.8" ? "0.7" : "0.5"));
  }
}

function pruneStalePreviews() {
  const expectedTr = new Set(registry.pages.filter(isPreviewEntry).map((entry) => `${entry.slug}.html`));
  const expectedEn = new Set(registry.pages.filter(isPreviewEntry).map((entry) => `${entry.enSlug}.html`));
  let removed = 0;
  for (const [dir, expected] of [[PREVIEW_DIR_TR, expectedTr], [PREVIEW_DIR_EN, expectedEn], [path.join("public", PREVIEW_DIR_TR), expectedTr], [path.join("public", PREVIEW_DIR_EN), expectedEn]]) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const file of fs.readdirSync(full)) {
      if (!file.endsWith(".html") || expected.has(file)) continue;
      if (!CHECK_ONLY) fs.unlinkSync(path.join(full, file));
      removed += 1;
    }
  }
  return removed;
}
const previewsPruned = ONLY_SLUG ? 0 : pruneStalePreviews();

/**
 * İSTEMCİ DİZİNİ — data/match-preview-index.json.
 *
 * `mac-detay.html?id=<kimlik>` gibi dinamik bağlantılar analiz kaydı
 * bulamadığında "bulunamadı" demek yerine bu dizinden maçın kalıcı analiz
 * (p:<slug>) ya da maç sayfasını (m:<slug>) bulur (app.js#initMatchAnalysis).
 */
function writePreviewIndex() {
  const index = {};
  const failedSlugs = new Set(previewStats.failed.map((row) => row.slug));
  for (const entry of registry.pages) {
    if (!entry || !entry.slug) continue;
    const value = isPreviewEntry(entry) && !failedSlugs.has(entry.slug) ? `p:${entry.slug}` : `m:${entry.slug}`;
    const ids = entry.providerIds || {};
    if (ids.apiFootball) index[`af:${ids.apiFootball}`] = value;
    if (ids.theSportsDb) index[`tsdb:${ids.theSportsDb}`] = value;
    if (entry.identity) index[`id:${entry.identity}`] = value;
    const natural = naturalIdBySlug.get(entry.slug);
    if (natural) index[`nat:${natural}`] = value;
  }
  const target = path.join(root, "data", "match-preview-index.json");
  const payload = `${JSON.stringify(index)}\n`;
  const previous = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
  if (previous !== payload) fs.writeFileSync(target, payload, "utf8");
}
if (!CHECK_ONLY && !ONLY_SLUG) writePreviewIndex();

// SİCİL DIŞI DOSYA KALMAZ: kural değişip bir kayıt sicilden düştüğünde
// (ör. çok anlamlı lig adı düzeltmesi) eski tarih slug'lı sayfa silinir.
// Hafta numaralı eski sayfalara (-rNN.html) dokunulmaz.
function pruneStalePages() {
  const expectedTr = new Set(registry.pages.map((entry) => `${entry.slug}.html`));
  const expectedEn = new Set(registry.pages.map((entry) => `${entry.enSlug}.html`));
  let removed = 0;
  // `public/` aynası da taranır: eski bir adım oraya kopya bıraktıysa aynı
  // kural uygulanır (ayna yayında kökten yönlendiriliyor, çöp kalmasın).
  for (const [dir, expected] of [["mac", expectedTr], [path.join("en", "match"), expectedEn], [path.join("public", "mac"), expectedTr], [path.join("public", "en", "match"), expectedEn]]) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const file of fs.readdirSync(full)) {
      if (!file.endsWith(".html") || /-\d{4}-\d{4}-r\d{2}\.html$/.test(file) || expected.has(file)) continue;
      if (!CHECK_ONLY) fs.unlinkSync(path.join(full, file));
      removed += 1;
    }
  }
  return removed;
}
const pruned = ONLY_SLUG ? 0 : pruneStalePages();

const hubs = ONLY_SLUG ? [] : hubPages(registry.pages, hrefForEntry);
const hubPairs = new Map();
for (const page of hubs) {
  if (writeIfChanged(page.relative, page.html)) written += 1; else unchanged += 1;
  hubPairs.set(page.pair.tr, page.pair);
  const lastmod = freshness.lastmodFor(page.relative, page.html);
  sitemapEntries.push(sitemapEntry(page.canonical, { tr: page.pair.trUrl, en: page.pair.enUrl }, lastmod, "daily", page.relative === HUB_TR || page.relative === HUB_EN ? "0.8" : "0.5"));
}

if (!CHECK_ONLY && !ONLY_SLUG) {
  freshness.save();
  writeDynamicRoutePairs("match-seo", pairs);
  writeDynamicRoutePairs("match-seo-hub", [...hubPairs.values()]);
  writeDynamicRoutePairs("match-preview", previewPairs);
  updateSitemap(sitemapEntries);
  saveRegistry(registry);
  saveIndex(registry);
}

console.log(`[match-seo-pages] sicil: ${registry.pages.length} maç (${added} yeni, ${updated} güncellendi); aday kayıt ${candidates.length}.`);
console.log(`[match-seo-pages] durumlar: ${Object.entries(stateCounts).map(([key, value]) => `${key}=${value}`).join(" ")}`);
console.log(`[match-seo-pages] sicil dışı ${pruned} eski sayfa silindi.`);
console.log(`[match-seo-pages] tahmin kaynakları (maç öncesi): sağlayıcı=${probabilitySourceCounts.provider_prediction} piyasa=${probabilitySourceCounts.market_probability} model=${probabilitySourceCounts.futbolradar_model} üretilemedi=${probabilitySourceCounts.none}`);
if (probabilityGaps.length) {
  const reasons = probabilityGaps.reduce((acc, row) => { acc[row.reason] = (acc[row.reason] || 0) + 1; return acc; }, {});
  console.log(`[match-seo-pages] tahmin üretilemeyen maçlar: ${Object.entries(reasons).map(([key, value]) => `${key}=${value}`).join(" ")}`);
}
console.log(`[match-seo-pages] sayfalar: ${written} yazıldı, ${unchanged} değişmedi (TR+EN maç sayfaları + ${hubs.length} hub/ay sayfası); site haritası ${sitemapEntries.length} girdi.`);
console.log(`[match-previews] maç önü analizi: ${previewEntries.length} maç; ${previewStats.written} sayfa yazıldı, ${previewStats.unchanged} değişmedi, ${previewStats.frozenKept} donmuş sayfa korundu, ${previewsPruned} eski sayfa silindi (${Math.round((Date.now() - previewStartedAt) / 1000)} sn).`);
if (previewStats.failed.length) {
  console.error(`[match-previews] ÜRETİLEMEYEN ANALİZ: ${previewStats.failed.map((row) => `${row.slug} (${row.error})`).join("; ")}`);
}
