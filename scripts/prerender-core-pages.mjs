import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { liveTickerTrack } from "./lib/liveScoresTicker.mjs";
import { renderHomeTicker } from "./lib/homeTicker.mjs";
import { renderHomeMatchBanner, selectHomeMatchBannerSchedule } from "./lib/homeMatchBanner.mjs";
import { renderHomeRecentResults } from "./lib/homeRecentResults.mjs";
import { matchQuotesTickerBlock } from "./lib/matchQuotesTicker.mjs";
import {
  fixtureCard as sharedFixtureCard,
  fixtureRow as sharedFixtureRow,
  leagueMatchGroup as sharedLeagueMatchGroup,
  trendCard as sharedTrendCard,
  superLigTodayStripHtml,
  officialLineupAlertHtml,
  isLineupAlertStale
} from "./lib/matchCards.mjs";
import { renderStandingsTabsInner } from "./lib/standingsHomeWidget.mjs";
import { homeNewsCarousel, hubItems, hubMatches, newsHubHtml } from "./lib/newsHub.mjs";
import { homeBroadcastBoxHtml, dropFinishedMatches } from "./lib/broadcastBoxes.mjs";
import { renderTrendCategoryTabs } from "./lib/trendPlayerCategoriesHtml.mjs";
import { ROBOTS_INDEX, ROBOTS_META_RE, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";

const root = process.cwd();
const require = createRequire(import.meta.url);
const { internalHref } = require("../services/siteLinks.js");
const { installContentShareFromDocument } = require("../services/columnShare.js");
const { teamProfileHref } = require("../services/teamHubLinks.js");
const { teamPageSlug } = require("../services/superLigTeamPages.js");
const retryBuffer = new Int32Array(new SharedArrayBuffer(4));

function writeGeneratedFile(file, contents) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      fs.writeFileSync(file, contents, "utf8");
      return;
    } catch (error) {
      const retryable = ["UNKNOWN", "EBUSY", "EPERM"].includes(error && error.code);
      if (!retryable || attempt === 11) throw error;
      Atomics.wait(retryBuffer, 0, 0, 75 * (attempt + 1));
    }
  }
}
// Dış bağlantı politikası tek yerde: services/sourceLinks.js.
const { SOURCE_LINK_REL } = require("../services/sourceLinks.js");
const { leadersStampHtml, leadersState } = require("../services/leadersStamp.js");
/**
 * Oyuncu adresleri tek çözücüden okunur.
 *
 * Bu sayfalar (oyuncu radarı, lig liderleri, gol/asist krallığı) kimlikten
 * yol türetiyordu. Oyuncu tam isimli adrese taşındığında bu bağlantılar
 * ESKİ adrese gidiyor ve kullanıcıyı bir yönlendirmeden geçiriyordu —
 * tarayıcı denetimi bunu "yanlış hedef" olarak yakaladı. Bağlantı doğrudan
 * kanonik adrese gitmeli.
 */
const playerUrls = require("../services/playerUrl.js").createPlayerUrlResolver((() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "player-url-slugs.json"), "utf8"));
  } catch {
    return { entries: [], aliases: [] };
  }
})());

const { cardBroadcastLabel, istanbulDayOffset, selectBroadcastMatches } = require("../services/broadcastSchedule.js");
// Haber akışı kuralı da tek yerde: services/newsFeed.js. Veri okumadan önce
// alınıyor, çünkü `news` sabiti hemen aşağıda bu süzgeci kullanıyor.
const { publishableNews, newsHref, isExternalHref } = require("../services/newsFeed.js");
// Haber durumu (Resmî / Görüşme / İddia / Haber) tek yerden gelir; İngilizce
// taraf da aynı servisi kullanır, iki dil aynı ölçüyle etiketlenir.
const { editorialStatusOf } = require("../services/editorialStatus.js");
// Transfer bandının seçim/sıralama kuralı da tek yerde; İngilizce bant da
// aynı servisi kullanıyor.
const { selectLiveTickerRecords } = require("../services/liveScoresTicker.js");
const { latestQuotes, RECENT_QUOTE_WINDOW_HOURS } = require("../services/managerQuotes.js");
// Maç ilgi puanı: sıralama kuralı tek yerde (API de aynı servisi kullanır).
const { sortByRelevance, withRelevance } = require("../services/matchRelevance.js");
const { isTurkishMatch } = require("../services/turkishTeams.js");
const { filterScoredMatches } = require("../services/liveScoreFilter.js");
// "Bugünün Maçları" yüzeyinin kuralı — sıra, lig blokları, bağlantı, SSS.
const {
  groupMatchesByLeague,
  matchDetailPath,
  matchProgramFaq,
  orderMatchProgram
} = require("../services/matchProgram.js");
// Maçların makine okunur karşılığı (SportsEvent / FAQPage).
const { faqSchema, matchListSchema } = require("../services/matchSchema.js");
// Lig sayfalarına giden bağlantı listesi — tek gerçek kaynak competitions.json.
const { competitions } = require("../services/competitionCatalog.js");
const fixtures = JSON.parse(fs.readFileSync(path.join(root, "data", "super-lig-fixtures.json"), "utf8"));
const teams = JSON.parse(fs.readFileSync(path.join(root, "data", "teams.json"), "utf8"));
const momentum = JSON.parse(fs.readFileSync(path.join(root, "data", "momentum.json"), "utf8"));
// Ana sayfa momentum yüzeyleri /api/momentum ile aynı hesaptan beslenir.
const { liveTeamMomentum } = require("../services/trendTeams.js");
const liveMomentumRows = liveTeamMomentum(teams, JSON.parse(fs.readFileSync(path.join(root, "data", "matches.json"), "utf8")));
const signals = JSON.parse(fs.readFileSync(path.join(root, "data", "signals.json"), "utf8"));
const analyses = JSON.parse(fs.readFileSync(path.join(root, "data", "analyses.json"), "utf8"));
// Haber akışı kuralı servistedir (services/newsFeed.js); İngilizce üretici de
// aynı listeyi oradan alır. Süzgeç yalnızca `verified` demiyor: haberin
// GÖVDESİ de olmalı, çünkü sayfa üreticisi gövdesizler için sayfa yazmıyor ve
// o karta bağlanmak 404 demek.
const newsPayload = JSON.parse(fs.readFileSync(path.join(root, "data", "news.json"), "utf8"));
const news = publishableNews(newsPayload);
const freshnessData = JSON.parse(fs.readFileSync(path.join(root, "data", "freshness.json"), "utf8"));
const squadStatus = JSON.parse(fs.readFileSync(path.join(root, "data", "squad-statuses.json"), "utf8"));
const rawPlayers = JSON.parse(fs.readFileSync(path.join(root, "data", "players.json"), "utf8"));
// `scripts/sync-super-lig-leaders.mjs` yazar; `/players/topscorers` ve
// `/players/topassists` LİGİN KENDİSİYLE sorgulanır, yani players.json'un
// turnuva-toplamı goals/assists alanlarından bağımsız, yalnızca Süper
// Lig'e ait bir kaynaktır (bkz. o betikteki dosya başı notu). Dosya henüz
// hiç üretilmemişse (yerel geliştirme, ilk kurulum) boş liste ile devam
// edilir — uydurma satır basılmaz.
const leagueLeadersPath = path.join(root, "data", "league-leaders.json");
const leagueLeaders = fs.existsSync(leagueLeadersPath)
  ? JSON.parse(fs.readFileSync(leagueLeadersPath, "utf8"))
  : { topScorers: [], topAssists: [] };
const transfers = JSON.parse(fs.readFileSync(path.join(root, "data", "transfers.json"), "utf8"));
const fixtureCalendarPath = path.join(root, "data", "fixture-calendar.json");
const calendarMatches = fs.existsSync(fixtureCalendarPath)
  ? (JSON.parse(fs.readFileSync(fixtureCalendarPath, "utf8")).matches || [])
  : [];
const { getPlayers, formatMarketValueEur } = require("../services/playerService.js");
const { calculateMatchRadar, normalizeText } = require("../services/matchRadarService.js");
const { confidenceLabel, formatFreshnessDate, freshnessLabel, normalizeFreshness } = require("../services/freshnessService.js");
const { CONFIRMED_FIXTURE_STATUSES, getFixtureWeeks, normalizeMatchStatus } = require("../services/superLigFixtureService.js");
const { curatedMatches } = require("../services/providers/mockProvider.js");
const { filterSupportedCompetitions } = require("../services/providers/apiFootballProvider.js");
const currentMatches = () => curatedMatches().filter((match) =>
  // The curated pool has already checked the record's source. European
  // rows with a canonical competition do not need a paid provider league ID.
  (!match.providerLeagueId && match.competitionId === "sampiyonlar-ligi")
  || filterSupportedCompetitions([match]).length > 0
);
const {
  ROTATION_INTERVAL_MS,
  logFeaturedRotation,
  selectFeaturedMatches
} = require("../services/featuredMatchSelector.js");
const { orderForDisplay } = require("../services/postMatchReportStore.js");
const { renderQuickStats } = require("../services/homeQuickStats.js");
// Ana sayfa tazelik kuralları (son sonuç ≤ 24 saat, öne çıkan haber ≤ 48 saat).
const { isFreshFeatured } = require("../services/homeFreshness.js");
const { buildDailyHeadlines } = require("../services/dailyHeadlines.js");
const { isHomeFixture } = require("../services/homeFixtureVisibility.js");
const { buildMatchShareText, renderShareBlock } = require("../services/shareText.js");
const { filterPlayerCards, logRemovedCards, publicPlayerView } = require("../services/cardCredibility.js");
const { computeTrendCategories } = require("../services/trendPlayerCategories.js");
const { fixtureTeamNames, sameClub } = require("../services/superLigTeams.js");
const { MATCH_LIST_INITIAL } = require("../services/matchListWindow.js");
// Statik yedeğin takvim günü, istemcinin kullandığı kuralla AYNI olmalı
// (app.js: istanbulDayOf). Ayrışırsa JavaScript açılana kadar farklı bir
// gün listelenir ve sayfa gözün önünde değişir.
const { cardPhase, isDisplayableLive, istanbulDay } = require("../services/matchStatus.js");

/**
 * ANA SAYFADA HİÇ GÖSTERİLMEYECEK OYUNCULAR.
 *
 * `evaluateTrendPlayerCard` serbest oyuncuları ve mock sağlayıcı kimliklerini
 * zaten eliyor, ama bu kural DOLAYLI: veri değişirse (örn. oyuncu yeniden bir
 * kulüple ilişkilendirilirse) dolaylı filtre tek başına yetmeyebilir. Mauro
 * Icardi için ayrıca AÇIK bir kara liste tutuyoruz — ana sayfa "trend" ve
 * "son transfer" bölümlerinde bir daha hiç görünmemesi gerekiyor.
 */
const HOMEPAGE_EXCLUDED_PLAYER_IDS = new Set(["mauro-icardi"]);

function excludeHomepageBlockedPlayers(list) {
  return (Array.isArray(list) ? list : []).filter(
    (player) => !HOMEPAGE_EXCLUDED_PLAYER_IDS.has(String(player && player.id || ""))
  );
}

const FIXTURE_STATUS_TR = { SCHEDULED: "Planlandı", LIVE: "Canlı", FINISHED: "Bitti", POSTPONED: "Ertelendi", CANCELLED: "İptal" };
const FIXTURE_STATUS_SLUG = { SCHEDULED: "scheduled", LIVE: "live", FINISHED: "finished", POSTPONED: "postponed", CANCELLED: "cancelled" };

function fixtureTeamInitials(name) {
  const clean = String(name || "").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("") || clean.charAt(0).toUpperCase();
}

function fixtureTeamLogoHtml(name) {
  return `<span class="fixture-team-logo-fallback" aria-hidden="true">${escapeHtml(fixtureTeamInitials(name))}</span>`;
}

const { isActiveStatsPlayer, filterActiveLeaderRows } = require("../services/playerStatsEligibility.js");
const allPlayers = getPlayers(rawPlayers);
const players = allPlayers.filter(isActiveStatsPlayer);
for (const key of ["topScorers", "topAssists"]) {
  leagueLeaders[key] = filterActiveLeaderRows(leagueLeaders[key], allPlayers);
}
const fixtureFreshness = normalizeFreshness(fixtures.freshness || freshnessData.records.fixtures);
const matchSourceTime = currentMatches().filter(match => istanbulDay(match.kickoff || match.date) === istanbulDay(new Date().toISOString()))
  .map(match => match.fetchedAt || match.updatedAt || match.lastVerifiedAt).filter(value => Number.isFinite(Date.parse(value))).sort().at(-1) || null;
const matchesFreshness = normalizeFreshness({ ...freshnessData.records.matches, verifiedAt: matchSourceTime, fetchedAt: matchSourceTime });
const teamFreshness = normalizeFreshness(freshnessData.records.teamRadar);
const playerFreshness = normalizeFreshness(freshnessData.records.players);
const seasonUpdated = formatFreshnessDate(fixtureFreshness.verifiedAt || fixtureFreshness.fetchedAt);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function slug(value) {
  return normalizeText(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function matchSlug(match) {
  return `${slug(match.homeTeam)}-${slug(match.awayTeam)}-${fixtures.season}-r${String(match.round).padStart(2, "0")}`;
}

function hasCompleteScore(match) {
  const score = match && match.score;
  return Boolean(score) && Number.isFinite(Number(score.home)) && Number.isFinite(Number(score.away));
}

function isVerifiedFinalMatch(match) {
  const status = String(match && match.status || "").toUpperCase();
  return status === "FINISHED" &&
    hasCompleteScore(match) &&
    String(match.dataStatus || "").toLowerCase() === "verified" &&
    String(match.publishState || "").toLowerCase() === "complete";
}

function allFixtures() {
  return (fixtures.rounds || []).flatMap((round) => (round.matches || []).map((match) => ({
    ...match,
    round: round.round,
    roundLabel: round.label,
    dateRange: match.dateLabel || round.dateRange || "Tarih ve saat bekleniyor",
    league: fixtures.league,
    freshness: fixtures.freshness
  }))).filter((match) => CONFIRMED_FIXTURE_STATUSES.has(match.fixtureStatus));
}

// Aynı kulüp kaynaklara göre farklı yazılıyor: sağlayıcı "Rizespor" derken
// TFF fikstürü "Çaykur Rizespor" diyor. Tam eşitlik arandığı sürece bu üç
// kulüp (Rizespor, Gençlerbirliği, Amed) fikstür kartlarında takım kaydına
// hiç bağlanamıyordu: form, momentum ve rozet boş kalıyordu. Kural zaten
// services/superLigTeams.js#sameClub içinde tanımlı; burada da o kullanılır.
function teamByName(name) {
  return teams.find((team) => normalizeText(team.name) === normalizeText(name)) ||
    teams.find((team) => sameClub(team.name, name)) ||
    null;
}

function radarFor(match) {
  return calculateMatchRadar(match, { teams, players, squadStatus });
}

function formDots(form) {
  const rows = Array.isArray(form) ? form : [];
  if (!rows.length) {
    return '<span class="muted-copy">Son maç formu henüz teyit edilmedi.</span>';
  }

  return `<div class="form-dots">${rows.map((item) => {
    const label = item.label || item.result || "-";
    const value = normalizeText(item.result || label);
    const state = value === "win" || value === "g" ? "win" : value === "loss" || value === "m" ? "loss" : "draw";
    return `<span class="form-dot ${state}">${escapeHtml(label)}</span>`;
  }).join("")}</div>`;
}

function staticMatchCard(match, variant) {
  const radar = radarFor(match);
  const homeScore = radar.home.score === null ? "Bekleniyor" : `${radar.home.score}/100`;
  const awayScore = radar.away.score === null ? "Bekleniyor" : `${radar.away.score}/100`;
  const label = variant === "live" ? "Canlı maç yok" : match.roundLabel;
  const lead = variant === "live"
    ? "Şu an doğrulanmış canlı Süper Lig maçı bulunmuyor. Sezonun onaylı ilk eşleşmelerini aşağıdan inceleyebilirsin."
    : "Eşleşme fikstürde yer alıyor; tarih, saat ve kadro bilgileri açıklandıkça bu sayfa güncellenecek.";

  return `<article class="card match-card static-match-card" data-card="fixture-preview" data-match="${escapeHtml(match.id)}">
    <div class="card-head"><span class="card-kicker">${escapeHtml(label)} · ${escapeHtml(match.dateRange)}</span><strong class="big-value">${escapeHtml(match.roundLabel)}</strong></div>
    <h2>${escapeHtml(match.homeTeam)} - ${escapeHtml(match.awayTeam)}</h2>
    <p>${escapeHtml(lead)}</p>
    <div class="match-teams"><div class="team-line"><span>${escapeHtml(match.homeTeam)}</span><span>Radar ${escapeHtml(homeScore)}</span></div><div class="team-line"><span>${escapeHtml(match.awayTeam)}</span><span>Radar ${escapeHtml(awayScore)}</span></div></div>
    <div class="tag-row"><span class="tag green">${escapeHtml(confidenceLabel(fixtureFreshness.confidence))}</span><span class="tag soft">Fikstür eşleşmesi</span></div>
    <a class="detail-link" href="./mac/${escapeHtml(matchSlug(match))}.html">Maç öncesi analizi aç</a>
  </article>`;
}

const MATCH_STATUS_TR = { SCHEDULED: "Planlandı", LIVE: "Canlı", FINISHED: "Bitti", POSTPONED: "Ertelendi", CANCELLED: "İptal" };

function istanbulToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function longDateLabel(value) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    weekday: "long"
  }).format(parsed);
}

/**
 * Statik yedek içerik: JS çalışmadan önce (ve arama motoru taramasında)
 * görünen blok. Eskiden koşulsuz "Bugün doğrulanmış maç yok" yazıyordu;
 * derleme anı ile görüntüleme anı aynı olmadığı için bu, maç olan günlerde
 * bile boş sayfa demekti. Artık takvimden yaklaşan maçlar kendi tarih
 * etiketleriyle basılıyor - bir gün eskise bile yanıltmayan bir içerik.
 */
function programMatchPool() {
  const today = istanbulToday();
  // curatedMatches() merges data/matches.json with the provider calendar and
  // collapses the same fixture listed with the sides swapped. Reading the raw
  // calendar here rendered those duplicates into the static fallback, so the
  // homepage showed each neutral-venue friendly twice.
  return currentMatches()
    .filter((match) => istanbulDay(match.kickoff) === today);
}

/**
 * MAÇ KARTI İÇ LİNK SİSTEMİ — yalnızca ana sayfanın "Bugünün Maçları"
 * önizlemesinde (bkz. calendarProgramCards). `programFixtureCard` gövdesi
 * "Bugünün Maçları" sayfasıyla (matchProgramPageCards) PAYLAŞILIR ama bu
 * satır yalnızca çağıran `quickLinks: true` verdiğinde basılır — o sayfanın
 * ve İngilizce sürümün mevcut tasarımı değişmez.
 *
 * Amaç: ana sayfaya gelen okuyucu yalnızca skora bakıp çıkmasın, analiz/
 * puan durumu/takım formuna tek dokunuşla geçebilsin.
 */
const HOME_QUICKLINK_TEAMS = [
  { name: "Galatasaray", slug: "galatasaray" },
  { name: "Fenerbahçe", slug: "fenerbahce" },
  { name: "Beşiktaş", slug: "besiktas" },
  { name: "Trabzonspor", slug: "trabzonspor" }
];

/** Kartın öncelikli takımı: önce ev sahibi, yoksa deplasman — dört büyükten biri. */
function quickLinkTeamFor(match) {
  return HOME_QUICKLINK_TEAMS.find((team) => sameClub(team.name, match.homeTeam)) ||
    HOME_QUICKLINK_TEAMS.find((team) => sameClub(team.name, match.awayTeam)) ||
    null;
}

/**
 * Organizasyonun puan durumu sayfası. Yalnızca yayında olan
 * `<lig>-puan-durumu` sayfaları listelenir; listede olmayan bir lig
 * (ör. Uluslar Ligi) genel puan durumu merkezine gider. Hazırlık maçının
 * puan tablosu olmadığı için bağlantı hiç basılmaz (null).
 */
const COMPETITION_STANDINGS = [
  [/^süper lig$/i, "super-lig-puan-durumu.html"],
  [/^(tff )?1\. lig$/i, "1-lig-puan-durumu.html"],
  [/şampiyonlar ligi/i, "sampiyonlar-ligi-puan-durumu.html"],
  [/avrupa ligi/i, "avrupa-ligi-puan-durumu.html"],
  [/konferans ligi/i, "konferans-ligi-puan-durumu.html"],
  [/^premier (lig|league)$/i, "premier-lig-puan-durumu.html"],
  [/^la ?liga$/i, "la-liga-puan-durumu.html"],
  [/^serie a$/i, "serie-a-puan-durumu.html"],
  [/^bundesliga$/i, "bundesliga-puan-durumu.html"],
  [/^ligue 1$/i, "ligue-1-puan-durumu.html"]
];

function quickLinkStandingsHref(match) {
  const league = String(match.league || "").trim();
  if (/hazırlık|friendly/i.test(league)) {
    const team = quickLinkTeamFor(match);
    return team ? `./${team.slug}-puan-durumu` : null;
  }
  const hit = COMPETITION_STANDINGS.find(([pattern]) => pattern.test(league));
  return internalHref(hit ? hit[1] : "puan-durumu.html");
}

/** Takım bağlantısı: yalnızca gerçek takım profili (`takimlar/<slug>`) olan takımlar. */
function quickLinkTeamLinks(match) {
  return [match.homeTeam, match.awayTeam]
    .filter((name) => name && teamPageSlug(name))
    .map((name) => `<a href="${escapeHtml(teamProfileHref(name))}" data-quicklink="team">${escapeHtml(name)}</a>`)
    .join("");
}

/**
 * Kart altı iç bağlantılar: maç sayfası, organizasyonun puan durumu, iki
 * takımın profili (varsa) ve Süper Lig maçlarında İstatistik Merkezi.
 * Maç bitince ilk düğme "Sonuç Analizi"ne döner, hedefi DEĞİŞMEZ. Kart bir
 * `<article>`; bağlantılar kardeş, iç içe `<a>` yoktur.
 */
function quickLinkButtonsHtml(match) {
  const isFinal = String(match.status || "SCHEDULED").toUpperCase() === "FINISHED";
  const analysisLabel = isFinal ? "Sonuç Analizi" : "Analiz";
  const standings = quickLinkStandingsHref(match);
  const stats = /^süper lig$/i.test(String(match.league || "").trim())
    ? `<a href="${escapeHtml(internalHref("istatistik-merkezi.html"))}" data-quicklink="stats">İstatistik</a>`
    : "";
  return `<a href="${escapeHtml(matchDetailPath(match))}">${escapeHtml(analysisLabel)}</a>` +
    (standings ? `<a href="${escapeHtml(standings)}">Puan Durumu</a>` : "") +
    quickLinkTeamLinks(match) +
    stats;
}

function programFixtureCard(match, today, options = {}) {
  const date = istanbulDay(match.kickoff);
  const isToday = date === today;
  const status = String(match.status || "SCHEDULED").toUpperCase();
  // Biten maçta başlık saati değil skoru göstermeli; statik yedek JS
  // çalışmadığında da günün sonucunu vermek zorunda.
  const finalScore = isVerifiedFinalMatch(match)
    ? `${match.score.home}-${match.score.away}`
    : null;
  const headlineValue = status === "FINISHED" && finalScore ? finalScore : (match.time || "");
  const quickLinksHtml = options.quickLinks ? quickLinkButtonsHtml(match) : "";

  // Kart boyu yalnızca ana sayfa önizlemesinde (quickLinks) uygulanır.
  const tier = options.quickLinks ? (match.homeTier || "") : "";
  return staticFixtureCard(match, { headlineValue, isToday, status, finalScore, quickLinksHtml, tier });
}

function isSuperLigProgramMatch(match) {
  return Boolean(match && teamByName(match.homeTeam) && teamByName(match.awayTeam));
}

function calendarProgramMatches(limit, options = {}) {
  return programMatchPool()
    .filter((match) => !options.homeOnly || isHomeFixture(match))
    .filter((match) => !options.excludeSuperLig || !isSuperLigProgramMatch(match))
    .sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)))
    .slice(0, limit || 6);
}

function homePriorityProgramMatches(limit) {
  const { withHomePriority, pinnedMatches, placePinned } = require("../services/homeMatchPriority.js");
  let standings = null;
  try {
    standings = JSON.parse(fs.readFileSync(path.join(root, "data", "league-standings.json"), "utf8"));
  } catch {
    standings = null;
  }
  const pool = withHomePriority(programMatchPool()
    .filter((match) => isHomeFixture(match))
    .filter((match) => !isSuperLigProgramMatch(match)), { standings });
  const compare = (left, right) =>
    (Number(isTurkishMatch(right)) - Number(isTurkishMatch(left))) ||
    (right.homePriority - left.homePriority) ||
    String(left.kickoff).localeCompare(String(right.kickoff));
  const ordered = pool.sort(compare);
  return placePinned(ordered, pinnedMatches(ordered), limit, compare, isTurkishMatch).slice(0, limit);
}

function calendarProgramCards(limit) {
  const today = istanbulToday();
  // Süper Lig maçları hemen üstte aynı boy kartlarla ayrı ve öncelikli
  // çizilir; genel listede ikinci kez gösterilmez.
  // Statik yedek de istemciyle aynı kuralı izler: Türk maçı önce, sonra
  // öncelik puanı (services/homeMatchPriority.js), sonra saat; puanı eşiği
  // geçen büyük maçlar pencereye sabitlenir.
  const upcoming = homePriorityProgramMatches(limit || 6);

  if (!upcoming.length) {
    return "";
  }

  // `quickLinks: true` yalnızca BURADA: ana sayfanın "Bugünün Maçları"
  // önizlemesi. matchProgramPageCards (bugunun-maclari.html) aynı
  // `programFixtureCard`ı seçeneksiz çağırır, o sayfa değişmez.
  return upcoming.map((match) => programFixtureCard(match, today, { quickLinks: true })).join("");
}

/**
 * "BUGÜNÜN MAÇLARI" SAYFASININ STATİK LİSTESİ.
 *
 * Ana sayfadaki önizlemeden İKİ noktada ayrılır ve ikisi de istemciyle
 * hizalanmak için:
 *
 *   1. SIRA — ilgi puanı (services/matchProgram.js). Ölçüldü: 12 Ağustos
 *      2026'da başlama saatine göre sıralanan liste, günün ilk on ikisini
 *      15:00–19:15 arası hazırlık maçlarından seçiyordu; Konferans Ligi eleme
 *      maçları, Leeds–Manchester United ve Deportivo–Real Madrid pencerenin
 *      dışında kalıyordu. Sayfanın hedef sorgusu "bugünkü maçlar" ve arama
 *      motorunun gördüğü liste günün en çok aranan maçlarını içermiyordu.
 *
 *   2. LİG BLOKLARI — istemci listeyi liglere ayırıyor, statik yedek tek
 *      düz liste basıyordu. JavaScript yüklendiğinde yerleşim değişiyordu ve
 *      HTML'de hangi maçın hangi turnuvaya ait olduğu hiç yazmıyordu.
 *
 * Pencere yine MATCH_LIST_INITIAL kart: sayı bloklara BÖLÜNMEDEN önce
 * uygulanır, yani toplam görünen kart sayısı istemcininkiyle aynı kalır.
 */
function matchProgramPageCards() {
  const today = istanbulToday();
  const pool = programMatchPool();

  // LİSTE TEK BİR GÜNE AİT.
  //
  // Havuz bugünden İTİBAREN bütün maçları taşıyor; ana sayfadaki önizleme
  // için doğru, bu sayfa için değil. Sıra saate göreyken sorun görünmüyordu
  // (bugünün maçları zaten önce geliyordu), ilgi puanına geçilince gelecek
  // haftanın Süper Lig maçları bugünün Konferans Ligi maçlarının üstüne
  // çıktı — "Bugünün Maçları" sayfasında bugün oynanmayan maçlar.
  //
  // An empty day remains empty; another day's fixtures are never today.
  const day = today;

  // Günün TAMAMI ile PENCERE ayrı iki liste. Kartlar pencereden basılır
  // (istemcinin ilk görünümüyle aynı sayı), ama günü ANLATAN metin — kaç maç
  // var, ilk ve son başlama saati — günün tamamından okunur. Pencereden
  // sayılsaydı sayfa "günün son maçı 19:15" derdi; o saat pencerenin sonu,
  // günün değil.
  const dayMatches = day
    ? orderMatchProgram(withRelevance(pool.filter((match) => istanbulDay(match.kickoff) === day)))
    : [];
  const ordered = dayMatches.slice(0, MATCH_LIST_INITIAL);

  if (!ordered.length) {
    return { html: "", matches: [], dayMatches: [], day: "" };
  }

  const html = groupMatchesByLeague(ordered)
    .map((group) => sharedLeagueMatchGroup({
      league: group.league || "Diğer karşılaşmalar",
      countLabel: `${group.matches.length} maç`,
      cardsHtml: group.matches.map((match) => programFixtureCard(match, today)).join("")
    }))
    .join("");

  return { html, matches: ordered, dayMatches, day };
}

/**
 * SSS bölümü. İşaretleme, sitede zaten yayında olan arama-talebi
 * sayfalarınınkiyle aynı (`.demand-faq` + `details.card`) — yeni bir görsel
 * dil ya da yeni CSS getirmiyor.
 *
 * Soru yoksa BÖLÜM DE YOK: başlığını yazıp altını boş bırakmak, bölümü hiç
 * göstermemekten kötü.
 */
function faqSectionHtml(entries, heading, day) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return "";

  const items = list
    .map((entry) => `<details class="card"><summary><b>${escapeHtml(entry.question)}</b></summary><p>${escapeHtml(entry.answer)}</p></details>`)
    .join("\n        ");

  // Gün koruyucu (site.js): SSS belirli bir günün maçlarını anlatır; sayfa
  // ertesi gün önbellekten gelirse dünün cümleleri gösterilmez.
  const dayAttrs = day ? ` data-day-guard="hide" data-matches-day="${escapeHtml(day)}"` : "";
  return `      <section class="demand-faq" aria-labelledby="today-faq-title"${dayAttrs}>
        <h2 id="today-faq-title">${escapeHtml(heading || "Sık sorulanlar")}</h2>
        ${items}
      </section>`;
}

/**
 * JSON-LD etiketi. `<` kaçırılır: aksi hâlde veri içindeki bir `</script>`
 * dizgesi etiketi erken kapatır ve sayfanın geri kalanını bozar.
 */
function jsonLdScript(schema) {
  const json = JSON.stringify(schema).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

/**
 * Statik maç kartı, istemcideki `renderFixtureCard` ile aynı işaretlemeyi
 * üretir. Aynı görünüm iki kez yazıldığı için değil; JavaScript çalışmadan
 * önce (ve tarayıcısız tarayıcılarda) sayfanın kartların son halini
 * göstermesi gerektiği için. İkisinin sınıf adları bilerek özdeştir.
 */
/**
 * Lig işareti: sağlayıcı lig logosu vermediği için turnuvanın baş
 * harflerinden tutarlı bir rozet üretilir. İstemcideki `leagueMarkHtml`
 * ile aynı kısaltma ve aynı renk tonunu verir.
 */
function leagueMarkHtml(league) {
  const name = String(league || "").trim();

  if (!name) {
    return "";
  }

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toLocaleUpperCase("tr"))
    .join("");

  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) % 997;
  }

  return `<i class="league-mark league-mark-${hash % 5}" aria-hidden="true">${escapeHtml(initials)}</i>`;
}

function staticFormPercent(name) {
  const team = teamByName(name);
  const form = team && Array.isArray(team.form) ? team.form : null;

  if (!form || !form.length) {
    return null;
  }

  const earned = form.reduce((total, entry) => {
    const result = String((entry && (entry.result || entry.label)) || "").toLowerCase();
    if (result === "win" || result === "g") return total + 3;
    if (result === "draw" || result === "b") return total + 1;
    return total;
  }, 0);

  return Math.round((earned / (form.length * 3)) * 100);
}

// İşaretleme artık ortak bileşende: scripts/lib/matchCards.mjs. Türkçe ve
// İngilizce üretici AYNI şablonu çağırır; iki dilin kartları ayrışamaz.
const staticFixtureRow = sharedFixtureRow;

function staticFixtureCard(match, meta) {
  const { headlineValue, status, finalScore, quickLinksHtml, tier } = meta;
  // Ham durum yerine ortak kapı: derlemede dondurulmuş "LIVE" kaydı
  // statik karta "Canlı" rozetiyle basılmaz.
  const isLive = status === "LIVE" && isDisplayableLive(match);
  const isFinal = status === "FINISHED";
  const stateClass = isLive ? "is-live" : isFinal ? "is-final" : "";
  // Saat yalnızca doğrulanmış "başlamadı" maçta yazılır; TBD / ertelenmiş /
  // yarıda kalmış / saati geçmiş maç durumunu söyler (services/matchStatus.js#cardPhase).
  const phase = cardPhase(match, { locale: "tr" });
  const stateLabel = isFinal ? "MS" : isLive ? "Canlı" : (phase.phase === "upcoming" || !phase.label ? (headlineValue || MATCH_STATUS_TR[status] || "Planlandı") : phase.label);
  const homeScore = finalScore ? Number(String(finalScore).split("-")[0]) : null;
  const awayScore = finalScore ? Number(String(finalScore).split("-")[1]) : null;

  const homeForm = staticFormPercent(match.homeTeam);
  const awayForm = staticFormPercent(match.awayTeam);
  const formHtml = homeForm === null && awayForm === null
    ? ""
    : `<div class="fixture-metric"><span>Form (son 5)</span><b>${homeForm === null ? "–" : `%${homeForm}`} · ${awayForm === null ? "–" : `%${awayForm}`}</b></div>`;

  return sharedFixtureCard({
    locale: "tr",
    id: match.id,
    league: match.league,
    live: isLive,
    stateClass,
    stateLabel,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    homeScore,
    awayScore,
    formHtml,
    // Bağlantı kuralı istemciyle AYNI (services/matchProgram.js). Eskiden her
    // kart `./canli-skor.html`e gidiyordu: on iki kart, tek hedef ve maç
    // başına hiçbir tarama yolu yok. JavaScript yüklendiğinde bağlantı zaten
    // maç ayrıntısına dönüyordu, yani statik hâl istemciyle çelişiyordu.
    actionHref: matchDetailPath(match),
    // Yayın satırı: kanal biliniyorsa (özel kayıt / lig tablosu) çizilir, yoksa hiç.
    // Oynanmış maçta hiç çizilmez (services/broadcastSchedule.js).
    broadcast: cardBroadcastLabel(match, "tr"),
    withMatchClick: true,
    quickLinksHtml: quickLinksHtml || "",
    tier: tier || ""
  });
}

/**
 * Hero karuselinin statik karşılığı.
 *
 * Sıra kuralı istemciyle (app.js: selectFeaturedMatchEntries) aynı serviste
 * tanımlıdır: canlı Türk takımı maçı ilk karta sabit, sonra bugünün diğer
 * Türk maçları, sonra büyük kulüplerin canlı maçları. Statik yedek bu
 * kuralı uygulamazsa, JS çalışana kadar ekranda Türk takımı maçı yerine
 * rastgele bir hazırlık maçı kalıyordu.
 *
 * İşaretleme istemcideki `renderFeaturedCarousel` ile bilerek özdeştir:
 * JS yüklendiğinde kart yerinden oynamasın, aynı slayt aynı yerde kalsın.
 * JS hiç çalışmazsa ilk slayt görünür kalır ve sayfa tek kart gösterir.
 */
function staticFeaturedFixture() {
  const today = istanbulToday();
  const all = currentMatches();
  const list = all
    .filter((match) => istanbulDay(match.kickoff) >= today)
    .sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)));

  // "Canlı" SAYACI HAM DURUMDAN SAYILAMAZ. Sağlayıcı bir maçı hiç
  // "FINISHED"e çevirmezse ham sayım o maçı günlerce sayar; ana sayfa beş
  // gün önce oynanmış maçlarla "Canlı 130" yazıyordu. Sayaç da panonun
  // kullandığı kapıdan geçer.
  const liveCount = list.filter((match) => isDisplayableLive(match)).length;
  const todayList = list.filter((match) => istanbulDay(match.kickoff) === today);
  const finishedCount = todayList.filter((match) => String(match.status || "").toUpperCase() === "FINISHED").length;
  const upcomingCount = todayList.length - finishedCount - liveCount;
  const selections = selectFeaturedMatches(all, { today });
  logFeaturedRotation("prerender-index", selections);
  const selection = selections[0] || null;
  const featured = selection && selection.match;

  // "Analizi hazır" istemcide de AYNI kuralla sayılır (app.js:
  // matchHasReadyAnalysis). Kural gevşekti: olay akışı ya da istatistik
  // bulunması yeterli sayılıyordu ve ham olay listesi analiz değil. Sayaç
  // böylece raporu üretilmemiş maçları da sayıp tıklayan okuyucuya vaat
  // edilenden azını gösteriyordu.
  //
  // Artık yalnızca AÇILABİLİR bir okuma sayılıyor: yayımlanmış maç sonu
  // raporu ya da maçın kendi editoryal okuması.
  const publishedReportIds = new Set(
    postMatchStore()
      .filter((record) => record && record.analysisStatus !== "failed")
      .map((record) => String(record.matchId || ""))
  );

  const analysisReadyCount = todayList.filter((match) => Boolean(
    match.summary ||
    (match.analysis && (match.analysis.headline || match.analysis.lead)) ||
    publishedReportIds.has(String(match.id || ""))
  )).length;

  // Sıfır olan sayaç çizilmez (services/homeQuickStats.js). "Analizi hazır 0"
  // gibi bir satır, sayfanın vaadinin yokluğunu rakamla ilan ediyordu.
  const quickStats = renderQuickStats({
    live: liveCount,
    upcoming: Math.max(upcomingCount, 0),
    finished: finishedCount,
    analysisReady: analysisReadyCount,
    total: todayList.length
  }, escapeHtml);

  if (!featured) {
    return `<div class="featured-carousel is-compact-mode" data-featured-carousel data-featured-interval="${ROTATION_INTERVAL_MS}" data-featured-count="1" aria-roledescription="karusel" aria-label="Öne çıkan maçlar">
      <div class="featured-carousel-viewport"><div class="featured-carousel-slide is-active" data-featured-slide="0" role="group" aria-roledescription="slayt" aria-label="1 / 1">
      <div class="featured-fixture">
      <div class="featured-fixture-head"><span class="featured-fixture-league">Canlı skor panosu</span><span>Program kontrol ediliyor</span></div>
      <div class="home-match-command-empty"><strong>Maç programı yükleniyor.</strong><span>Bugünün doğrulanmış karşılaşmaları burada listelenecek.</span></div>
      <div class="home-match-command-actions featured-match-actions"><a class="button primary" href="./canli-skor.html">Canlı skor</a><a class="button secondary" href="./bugunun-maclari.html">Maç programı</a></div>
    </div></div></div>
    </div>${quickStats}`;
  }

  const side = (name) => `<div class="featured-fixture-team">
        <span class="fixture-row-fallback" aria-hidden="true">${escapeHtml(fixtureTeamInitials(name))}</span>
        <strong>${escapeHtml(name)}</strong>
      </div>`;

  const card = (entry) => {
    const match = entry.match;
    const status = String(match.status || "SCHEDULED").toUpperCase();
    // ROZET HAM DURUMDAN TÜRETİLEMEZ.
    //
    // Seçici (`selectFeaturedMatches`) tazelik kapısından geçiyordu ama bu
    // satır kararı yeniden ham `status` üzerinden veriyordu: kapıdan düşmüş
    // bir kayıt karta yine "Canlı 81'" diye basılıyordu. Derleme bir andır;
    // o dakika HTML'e dondurulduğunda bir dakika sonra yalan söyler.
    const live = isDisplayableLive(match);
    const hasScore = match.score && match.score.home !== null && match.score.home !== undefined
      && match.score.away !== null && match.score.away !== undefined;
    const headline = hasScore ? `${match.score.home} - ${match.score.away}` : (match.time || "—");
    // Skor/saat büyük alanda zaten yazıyor; rozet onu tekrar etmesin.
    const stateLabel = status === "FINISHED"
      ? "Maç sonucu"
      : live
        ? `Canlı${Number.isFinite(Number(match.minute)) ? ` ${match.minute}'` : ""}`
        : "Başlama saati";
    const dateLabel = istanbulDay(match.kickoff) === today ? "Bugün" : longDateLabel(match.kickoff);

    // Bağlantı kuralı istemci ve diğer statik kartlarla AYNI
    // (matchDetailPath, services/matchProgram.js): eskiden hero'daki HER
    // slayt `./canli-skor.html`e gidiyordu — altı kart, tek genel hedef,
    // maça özel tarama yolu yok. JS yüklenince buton zaten maç ayrıntısına
    // dönüyordu, yani statik hâl istemciyle çelişiyordu.
    //
    // `data-kickoff` scripts/test-hero-freshness.mjs tarafından denetlenir:
    // ana sayfada kalan bir kart, maçın gerçek başlama saatinden GRACE_HOURS
    // fazla eskiyse derleme kırılır.
    return `<div class="featured-fixture${live ? " is-live" : ""}" data-featured-reason="${escapeHtml(entry.reason)}" data-featured-turkish="${entry.turkish ? "true" : "false"}" data-featured-reason-label="${escapeHtml(entry.reasonLabel)}" data-kickoff="${escapeHtml(match.kickoff || "")}">
      <div class="featured-fixture-head"><span class="featured-fixture-league">${leagueMarkHtml(match.league)}${escapeHtml(match.league || "Maç programı")}</span><span>${escapeHtml(`${dateLabel} · ${match.venue || "Saha bilgisi bekleniyor"}`)}</span></div>
      <div class="featured-fixture-board">
        ${side(match.homeTeam)}
        <div class="featured-fixture-score"><b>${escapeHtml(headline)}</b><span>${escapeHtml(stateLabel)}</span></div>
        ${side(match.awayTeam)}
      </div>
      <div class="home-match-command-actions featured-match-actions"><a class="button primary" href="${escapeHtml(matchDetailPath(match))}">Analizi İncele</a><a class="button secondary" href="./bugunun-maclari.html">Maç programı</a></div>
    </div>`;
  };

  const slides = selections.map((entry, index) => `<div class="featured-carousel-slide${index === 0 ? " is-active" : ""}" data-featured-slide="${index}" data-featured-match="${escapeHtml(String(entry.match.id || ""))}" role="group" aria-roledescription="slayt" aria-label="${index + 1} / ${selections.length}"${index === 0 ? "" : " hidden"}>${card(entry)}</div>`).join("");

  // Tek maç varsa dönecek bir şey yok; gezinme çizilmez.
  const nav = selections.length < 2 ? "" : `<div class="featured-carousel-nav">
      <button type="button" class="featured-carousel-arrow" data-featured-prev aria-label="Önceki maç"><span aria-hidden="true">‹</span></button>
      <div class="featured-carousel-dots" role="tablist" aria-label="Öne çıkan maçlar">${selections.map((entry, index) => `<button type="button" class="featured-carousel-dot${index === 0 ? " is-active" : ""}" data-featured-go="${index}" role="tab" aria-selected="${index === 0 ? "true" : "false"}" aria-label="${escapeHtml(`${entry.match.homeTeam || "?"} - ${entry.match.awayTeam || "?"}`)}"><span aria-hidden="true"></span></button>`).join("")}</div>
      <button type="button" class="featured-carousel-arrow" data-featured-next aria-label="Sonraki maç"><span aria-hidden="true">›</span></button>
      <button type="button" class="featured-carousel-arrow featured-carousel-pause" data-featured-pause aria-pressed="false" aria-label="Otomatik geçişi durdur"><span class="featured-carousel-pause-icon" aria-hidden="true"></span></button>
    </div>`;

  // Canlı maç varsa büyük/vurgulu, yoksa küçük kart modu — bkz. page.css
  // `.featured-carousel.is-live-mode` / `.is-compact-mode` yorumu. Kural
  // istemcide de aynı: renderFeaturedMatch (app.js) yeniden çizerken kart
  // yerinden oynamasın diye aynı koşulu kullanır.
  const carouselMode = selections.some((entry) => String(entry.match.status || "").toUpperCase() === "LIVE")
    ? "is-live-mode"
    : "is-compact-mode";

  // Derleme anı karuselin üstüne yazılır — bkz. scripts/lib/liveScoresTicker.mjs
  // `renderedAt` notu. İstemci bu damgayı okuyup tazelik ömrünü aşmış statik
  // "Canlı" rozetlerini API'ye hiç bağlanmadan söker.
  return `<div class="featured-carousel ${carouselMode}" data-featured-carousel data-live-rendered-at="${escapeHtml(new Date().toISOString())}" data-featured-interval="${ROTATION_INTERVAL_MS}" data-featured-count="${selections.length}" aria-roledescription="karusel" aria-label="Öne çıkan maçlar">
      <div class="featured-carousel-viewport">${slides}</div>
      ${nav}
    </div>${quickStats}`;
}

/**
 * GÜNÜN ÜÇ BAŞLIĞI — statik karşılık.
 *
 * Kural servistedir (services/dailyHeadlines.js) ve istemci aynı servisin
 * kopyasını kullanır, yani JS yüklendiğinde başlıklar yerinden oynamaz.
 *
 * Aday yoksa BOŞ DİZE döner. Boş dize slot'a yazıldığında bölüm görünür
 * ama içi boş kalırdı; bunu önlemek için `index.html`deki bölüm
 * `data-empty-hide` taşıyor ve istemci boş bölümü gizliyor. Statik tarafta
 * ise bölümün kendisi `hidden` başlar ve yalnızca başlık varken açılır.
 */
function dailyHeadlineCards() {
  const today = istanbulToday();
  // İlgi puanı burada damgalanır; API de aynı servisi kullanıyor, böylece
  // ön derlenmiş sıra ile JavaScript yüklendikten sonraki sıra aynı olur.
  const headlines = buildDailyHeadlines(withRelevance(currentMatches().filter(match => isHomeFixture(match))), {
    today,
    reports: postMatchStore()
  });

  if (!headlines.length) return "";

  return headlines.map((headline, index) => `<a class="daily-headline${headline.state === "live" ? " is-live" : ""}" href="${escapeHtml(headline.href)}" data-headline-rank="${index + 1}" data-headline-match="${escapeHtml(headline.matchId)}" data-headline-state="${escapeHtml(headline.state)}">
      <span class="daily-headline-index" aria-hidden="true">${index + 1}</span>
      <span class="daily-headline-body">
        <span class="daily-headline-kicker">${escapeHtml(headline.kicker)}</span>
        <strong class="daily-headline-title">${escapeHtml(headline.title)}</strong>
        ${headline.subtitle ? `<span class="daily-headline-score">${escapeHtml(headline.subtitle)}</span>` : ""}
        <span class="daily-headline-hook">${escapeHtml(headline.hook)}</span>
      </span>
    </a>`).join("");
}

/**
 * MAÇ SONRASI ANALİZ KARTLARI — statik karşılık.
 *
 * İşaretleme istemcideki `renderPostMatchCard` ile bilerek özdeş: JS
 * yüklendiğinde kartlar yerinden oynamasın. Kaynak build sırasında bir kez
 * üretilen `data/post-match-reports.json`; burada hiçbir analiz yeniden
 * hesaplanmaz, yalnızca saklanmış kayıt basılır.
 */
function postMatchStore() {
  const storePath = path.join(root, "data", "post-match-reports.json");
  if (!fs.existsSync(storePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
    return Array.isArray(parsed.records) ? parsed.records : [];
  } catch (error) {
    console.warn(`[prerender] post-match-reports.json okunamadı: ${error.message}`);
    return [];
  }
}

function postMatchScoreLine(record) {
  if (!record.score || typeof record.score.home !== "number" || typeof record.score.away !== "number") {
    return "";
  }
  return `${record.homeTeam || "?"} ${record.score.home}-${record.score.away} ${record.awayTeam || "?"}`;
}

function postMatchDateLabel(value) {
  const parsed = new Date(`${String(value || "").slice(0, 10)}T00:00:00Z`);
  if (!value || Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }).format(parsed);
}

const COVERAGE_LABELS = {
  full: "Tam analiz",
  partial: "Kısmi analiz",
  "events-only": "Sadece olaylar",
  "awaiting-provider": "Sağlayıcı verisi bekleniyor",
  "api-key-missing": "API anahtarı eksik"
};

function postMatchCoverageLabel(record) {
  if (record && record.coverageLabel) return record.coverageLabel;
  return COVERAGE_LABELS[record && record.coverageGrade] || "Analiz durumu bilinmiyor";
}

function postMatchSourceLabel(record) {
  const sources = (record && record.dataSources) || {};
  const names = [...new Set(Object.values(sources)
    .filter((entry) => entry && entry.present && entry.source)
    .map((entry) => entry.source))];
  return names.length ? `Kaynak: ${names.join(", ")}` : "Kaynak doğrulanmadı";
}

const POST_MATCH_STATUS_LABELS = {
  waiting_for_final_data: "Analiz hazırlanıyor",
  ready_for_analysis: "Analiz sırada",
  generating: "Analiz üretiliyor",
  completed: "Analiz tamamlandı",
  partial_data: "Kısmi veri",
  failed: "Analiz üretilemedi",
  retry_scheduled: "Yeniden denenecek"
};

function postMatchStatusLabel(record) {
  return POST_MATCH_STATUS_LABELS[record && record.analysisStatus] || "Analiz durumu bilinmiyor";
}

function postMatchUpdatedLabel(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return `Güncelleme: ${new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
    timeZone: "Europe/Istanbul"
  }).format(parsed)} TSİ`;
}

function postMatchCard(record) {
  const digest = record.digest || {};
  const meta = [record.league, postMatchDateLabel(record.date)].filter(Boolean).join(" · ");
  const finish = digest.finish;
  const finishNote = finish && finish.type && finish.type !== "regular" ? finish.label : "";
  const turning = digest.turningPoints || {};
  const late = digest.lateGame;
  const players = (digest.keyPlayers || {}).players || [];
  const missing = Array.isArray(record.missingInputs) ? record.missingInputs : [];
  const scoreLine = postMatchScoreLine(record);

  const momentsHtml = turning.status === "ready" && (turning.moments || []).length
    ? `<div class="post-match-moments"><span class="post-match-label">Kırılma anları</span><ul>${turning.moments.map((moment) =>
      `<li${moment.pivotal ? ' class="is-pivotal"' : ""}><b>${escapeHtml(moment.minute)}</b> ${escapeHtml([moment.team, moment.type].filter(Boolean).join(" · "))}${moment.detail ? `<span>${escapeHtml(moment.detail)}</span>` : ""}</li>`).join("")}</ul></div>`
    : "";

  const lateHtml = late && late.status === "ready" && late.verdict
    ? `<div class="post-match-late"><span class="post-match-label">Maç sonu (${escapeHtml(String(late.from || 75))}'+)</span><p>${escapeHtml(late.verdict)}</p></div>`
    : "";

  const playersHtml = players.length
    ? `<div class="post-match-players"><span class="post-match-label">Öne çıkan oyuncular</span><ul>${players.map((player) =>
      `<li><b>${escapeHtml(player.name || "")}</b>${player.team ? `<span>${escapeHtml(player.team)}</span>` : ""}${player.contribution ? `<span>${escapeHtml(player.contribution)}</span>` : ""}</li>`).join("")}</ul></div>`
    : "";

  // Anahtar yoksa eksiklik sağlayıcının değil, kurulumun.
  const missingHtml = record.apiKeyPresent === false
    ? `<p class="post-match-missing is-key-missing"><strong>API anahtarı eksik</strong> ${escapeHtml("Sağlayıcıya istek gönderilemiyor; gösterilen veri depoda saklanan son kayıttır ve taze değildir.")}</p>`
    : (missing.length
      ? `<p class="post-match-missing"><strong>${escapeHtml(record.providerMissingLabel || "Veri sağlayıcı tarafından sunulmadı")}</strong> ${escapeHtml(missing.map((item) => item.label).join(", "))}</p>`
      : "");

  return `<article class="post-match-card${record.turkish ? " is-turkish" : ""}" data-card="post-match" data-match="${escapeHtml(record.matchId || "")}">` +
    `<div class="post-match-head"><span class="post-match-meta">${escapeHtml(meta)}</span>${finishNote ? `<span class="post-match-finish">${escapeHtml(finishNote)}</span>` : ""}<span class="post-match-status is-${escapeHtml(String(record.coverageGrade || "unknown"))}" title="${escapeHtml(String(record.coverageNote || ""))}">${escapeHtml(postMatchCoverageLabel(record))}</span></div>` +
    (scoreLine ? `<strong class="post-match-score">${escapeHtml(scoreLine)}</strong>` : "") +
    (digest.headline ? `<h3>${escapeHtml(digest.headline)}</h3>` : "") +
    (digest.paragraph ? `<p>${escapeHtml(digest.paragraph)}</p>` : "") +
    momentsHtml + lateHtml + playersHtml + missingHtml +
    `<div class="post-match-footer"><span class="post-match-coverage">Veri kapsamı %${escapeHtml(String(record.coveragePercent || 0))} · ${escapeHtml(postMatchSourceLabel(record))}${record.analysisUpdatedAt ? ` · ${escapeHtml(postMatchUpdatedLabel(record.analysisUpdatedAt))}` : ""}</span>` +
    (record.publishState === "page"
      ? `<a class="detail-link" href="${escapeHtml(record.reportUrl || "#")}">Tam raporu aç</a>`
      : `<span class="post-match-note">Analiz hazırlanıyor</span>`) +
    "</div></article>";
}

/** Sunum sırası: bitmiş Türk takımı maçları önce, sonra en yeni. */
function postMatchAnalysisCards(limit, options = {}) {
  let ordered = orderForDisplay(postMatchStore());
  if (options.verifiedScoresOnly) {
    const verifiedIds = new Set(curatedMatches().filter(isVerifiedFinalMatch).map((match) => String(match.id || "")));
    ordered = ordered.filter((record) => verifiedIds.has(String(record.matchId || "")));
  }
  const records = limit ? ordered.slice(0, limit) : ordered;

  if (!records.length) {
    return `<article class="card data-empty" data-card="empty-state"><strong>Tamamlanan maç analizi yok</strong><span>Bir maç bittiğinde ölçülmüş veriden üretilen analizi burada listelenecek.</span></article>`;
  }

  return records.map(postMatchCard).join("");
}

function verifiedResultHref(match, reportsByMatch) {
  if (match.matchPage) return `./${String(match.matchPage).replace(/^\.\//, "")}`;
  if (match.analysisPage) return `./${String(match.analysisPage).replace(/^\.\//, "")}`;
  const report = reportsByMatch.get(String(match.id || ""));
  if (report && report.publishState === "page" && report.reportUrl) return report.reportUrl;
  return `./canli-skor.html#${encodeURIComponent(match.id || "")}`;
}

/**
 * "MAÇ SONUÇLARI" AİLESİNİN ORTAK BOŞ-DURUM METNİ.
 *
 * mac-sonuclari.html, iddaa-sonuclari.html, bahis-sonuclari.html ve
 * canli-mac-sonuclari.html — dördü de aynı gerçek veri katmanından beslenir
 * ve hiçbiri ham "veri yok" yazmaz: liste boşsa okuyucuya ne olacağı
 * söylenir, sayfa donuk bir boşluk bırakmaz.
 */
const RESULTS_EMPTY_COPY = "Şu an listelenecek maç sonucu bulunmuyor, karşılaşmalar başladığında otomatik güncellenir.";

/**
 * Doğrulanmış sonuçlar İLGİ PUANINA göre sıralanır (Türk takımları ve Süper
 * Lig önce), eşit puanda en yeni maç önce gelir. Eskiden yalnızca başlama
 * saatine göre sıralanıyordu; bu, aynı gün oynanan bir hazırlık maçının
 * Süper Lig sonucunun önüne geçmesine yol açıyordu.
 */
function verifiedResultMatches(limit = 18) {
  const finished = curatedMatches().filter(isVerifiedFinalMatch);
  return sortByRelevance(finished).slice(0, limit);
}

function verifiedResultCards(limit = 18) {
  const reportsByMatch = new Map(postMatchStore().map((record) => [String(record.matchId || ""), record]));
  const matches = verifiedResultMatches(limit);

  if (!matches.length) {
    return `<article class="data-empty" data-card="empty-state"><strong>Doğrulanmış maç sonucu bulunmuyor</strong><span>${escapeHtml(RESULTS_EMPTY_COPY)}</span></article>`;
  }

  return matches.map((match) => {
    const href = verifiedResultHref(match, reportsByMatch);
    const date = postMatchDateLabel(match.kickoff || match.date);
    return `<article class="result-card" data-card="verified-result" data-match="${escapeHtml(match.id)}">
      <div class="result-card-head"><span>${escapeHtml(match.league || "Futbol")}${date ? ` · ${escapeHtml(date)}` : ""}</span><strong>MS</strong></div>
      <div class="result-card-score" aria-label="${escapeHtml(`${match.homeTeam} ${match.score.home}, ${match.awayTeam} ${match.score.away}`)}">
        <div><span>${escapeHtml(match.homeTeam)}</span><b>${escapeHtml(match.score.home)}</b></div>
        <div><span>${escapeHtml(match.awayTeam)}</span><b>${escapeHtml(match.score.away)}</b></div>
      </div>
      <div class="result-card-footer"><span class="result-verified">Doğrulanmış sonuç</span><a href="${escapeHtml(href)}" data-match-click data-match="${escapeHtml(match.id)}">Maç ayrıntısı</a></div>
    </article>`;
  }).join("");
}

/**
 * "MAÇ SONUÇLARI" AİLESİNİN YAKLAŞAN MAÇLAR BLOĞU.
 *
 * `matches-page` hedefi zaten istemcide bugunun-maclari.html için canlı
 * olarak yeniden çiziliyor (initMatchCenterIntelligence); aynı hedef adı
 * burada da kullanılır ki istemci tarafında yeni bir bağlama noktası
 * yazmaya gerek kalmasın — kart üretimi ve sıralama TEK yerde
 * (matchProgramPageCards) kalır.
 */
function resultsUpcomingSection() {
  const program = matchProgramPageCards();
  if (program.html) return program.html;
  return `<article class="data-empty" data-card="empty-state"><strong>Yaklaşan maç bulunmuyor</strong><span>${escapeHtml(RESULTS_EMPTY_COPY)}</span></article>`;
}

/**
 * "MAÇ SONUÇLARI" AİLESİNİN CANLI BLOĞU. `live-score` hedefi canli-skor.html
 * ile birebir aynı istemci kancasını kullanır (renderLiveScoreSection);
 * gerçek canlı skor yalnızca istemcide, sayfa yüklendikten sonra basılır.
 */
function resultsLiveSection() {
  return liveScoreProgramState();
}

/**
 * Statik yedek, JavaScript çalışmadan ÖNCE görünen listedir. Kart sayısı
 * istemcinin başlangıç penceresiyle aynı olmak zorunda: altı kart basılıp
 * hemen ardından on ikiye çıkılsaydı sayfa yüklenirken gözle görülür biçimde
 * zıplardı. Sayı tek bir yerde (services/matchListWindow.js) duruyor.
 *
 * "Daha Fazla Göster" butonu burada BASILMAZ: butonu çalıştıracak JavaScript
 * yokken basılan buton ölü bir düğmedir. Yedek, penceresi kadarını gösterir
 * ve okuyucuyu tam listeye bağlantılarla yönlendirir.
 */
/**
 * Süper Lig bugün şeridinin ön-render girdisi: BUGÜNÜN (yalnızca bugünün,
 * `programMatchPool`'un aksine yaklaşan günleri de kapsayan geniş havuzun
 * DEĞİL) maçları. Filtre ve öncelik sırası scripts/lib/matchCards.mjs'te;
 * burada yalnızca "hangi gün" sorusu yanıtlanır.
 */
/**
 * RESMÎ İLK 11 UYARISI — `data/official-lineup-alerts.json`den, kaynaklı
 * ve elle girilmiş. `services/matchSpecial.js`'nin "muhtemel 11" katmanına
 * KARIŞMAZ (o katman resmî statü kazanamayacağını açıkça yazıyor); bu
 * ayrı, tek amaçlı bir bileşen.
 */
/**
 * SÜRESİ GEÇEN "RESMÎ İLK 11" UYARISI GÖSTERİLMEZ.
 *
 * `data/official-lineup-alerts.json` kaydı SİLİNMEZ (geçmiş maç verisi
 * korunur) — yalnızca ekrana BASILMASI durdurulur. Kayıt hiçbir süre
 * damgası taşımadan sonsuza kadar basılıyordu: 15 Ağustos'ta oynanan
 * Gençlerbirliği-Fenerbahçe maçının ilk 11'i, maç bittikten günler sonra
 * hâlâ "SON DAKİKA" rozetiyle ana sayfada duruyordu.
 *
 * İki bağımsız sinyal kontrol edilir; ikisinden biri "bitti" derse kart
 * basılmaz:
 *   1. Maç gerçek veri katmanında DOĞRULANMIŞ olarak bitmiş mi
 *      (isVerifiedFinalMatch) — en güvenilir sinyal.
 *   2. Başlama saatinin üzerinden makul bir maç süresinden (uzatmalar dahil
 *      2 saat 15 dakika) fazla geçmiş mi — maç kaydı takvimde yoksa ya da
 *      sonuç henüz doğrulanmamışsa yedek sinyal. Eşiğin kendisi ve gerekçesi
 *      scripts/lib/matchCards.mjs'de, İngilizce üreticiyle ORTAK.
 */
function officialLineupAlerts() {
  const alerts = require("../data/official-lineup-alerts.json").records || [];
  const finishedIds = new Set(
    curatedMatches().filter(isVerifiedFinalMatch).map((match) => String(match.id || ""))
  );
  const now = Date.now();

  return alerts
    .filter((alert) => {
      if (finishedIds.has(String(alert.matchId || ""))) return false;
      if (isLineupAlertStale(alert, now)) return false;
      return true;
    })
    .map((alert) => officialLineupAlertHtml(alert, "tr"))
    .join("");
}

/**
 * LİG SAYFALARI DİZİNİ (ana sayfadaki "Ligler" bandı).
 *
 * `scripts/generate-league-pages.mjs`in ürettiği /lig/<slug>.html sayfaları,
 * ana sayfadan buraya bağlanmadan sitemap'te "yetim sayfa" sayılırdı —
 * arama motoruna "indeksle" derken siteye "önemsiz" demek çelişirdi
 * (bkz. test-seo-integrity.mjs). Sıra competitions.json'daki priority alanı;
 * bucket'ı olmayan kayıtlar (hazırlık maçı) hiç listelenmez.
 */
// Lig dizini önem sırası: önce Avrupa kupaları ve büyük 5 lig (sabit), kalanı
// Türkçe alfabetik. Sıra yalnızca dizin linklerini etkiler; lig verisine dokunmaz.
const LEAGUE_DIRECTORY_ORDER = Object.freeze([
  "sampiyonlar-ligi", "avrupa-ligi", "la-liga", "premier-league", "bundesliga", "serie-a", "ligue-1"
]);
function compareLeagueDirectory(left, right) {
  const rank = (competition) => {
    const index = LEAGUE_DIRECTORY_ORDER.indexOf(competition.id);
    return index === -1 ? LEAGUE_DIRECTORY_ORDER.length : index;
  };
  const diff = rank(left) - rank(right);
  if (diff) return diff;
  return String(left.name).localeCompare(String(right.name), "tr");
}

function leagueDirectoryHtml() {
  const targets = competitions
    .filter((competition) => competition.bucket)
    .slice()
    .sort(compareLeagueDirectory);
  return targets
    .map((competition) => `<a href="./lig/${escapeHtml(competition.id)}.html">${escapeHtml(competition.name)}</a>`)
    .join("");
}

function todaySuperLigStrip() {
  const today = istanbulToday();
  const { withHomePriority } = require("../services/homeMatchPriority.js");
  const todays = withHomePriority(currentMatches().filter((match) => istanbulDay(match.kickoff) === today && isHomeFixture(match)));
  return superLigTodayStripHtml(todays, teams, "tr", {
    hrefFor: matchDetailPath,
    cardFor: (match) => programFixtureCard(match, today, { quickLinks: true })
  });
}

/**
 * MAÇ GÜNÜ OTOMATİK ÖZET KUTUSU — statik yedek.
 *
 * Bugünün canlı veya bitmiş, skoru olan API-Football maçlarından skor,
 * golcü ve önemli an kutusu. Olay yoksa ilgili satır "Güncelleniyor"
 * kalır; başlamamış maçlar ve skorsuz kayıtlar basılmaz. Boşsa boş dize
 * döner, bölüm `data-empty-hide` ile gizlenir.
 *
 * İstemci aynı üreticiyi (`services/matchdaySummary.js`) /api/matches ve
 * canlı skor akışıyla tazeler; yeni cron veya ücretli uç nokta yok.
 */
function matchdaySummaryState() {
  const { renderSection } = require("../services/matchdaySummary.js");
  return renderSection(programMatchPool(), { today: istanbulToday(), base: "./", limit: 12 });
}

function matchProgramState(variant) {
  const cards = calendarProgramCards(MATCH_LIST_INITIAL);
  return cards || emptyMatchState(variant);
}

/**
 * CANLI SKOR ALANININ STATİK YEDEĞİ.
 *
 * Kural veri katmanında: SKORU OLMAYAN MAÇ BU ALANA HİÇ GİRMEZ — statik
 * yedek de dahil. Eskiden buraya `calendarProgramCards` basılıyordu, yani
 * skorsuz program kartları "canlı skor" başlığının altında duruyordu;
 * istemci veriyi çizemediğinde ziyaretçi skorsuz kartları skor alanında
 * görüyordu. Artık statik içerik yalnızca günün SKORLU ve doğrulanmış
 * sonuçları; yoksa dürüst boş durum.
 *
 * Derleme anında hiçbir maç "canlı" basılmaz: derleme bir andır, "45'"
 * yazan statik kart bir dakika sonra yalan söyler. Canlıyı yalnızca
 * istemci çizer.
 *
 * Kart, istemcinin kompakt satırıyla AYNI sınıf iskeletini kullanır
 * (app.js renderLiveCompactCard); scripts/test-live-score-filter.mjs iki
 * tarafın kancalarını karşılaştırır.
 */
function liveScoreProgramState() {
  const today = istanbulToday();
  const scored = filterScoredMatches(currentMatches())
    .filter((match) => istanbulDay(match.kickoff) === today)
    .filter((match) => String(match.status || "").toUpperCase() !== "FINISHED" || isVerifiedFinalMatch(match))
    .filter((match) => !["LIVE", "IN_PLAY", "PAUSED", "HALFTIME", "1H", "HT", "2H", "ET", "BT", "P"]
      .includes(String(match.status || "").toUpperCase()));

  if (!scored.length) {
    return emptyMatchState("live");
  }

  const cards = scored
    .sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)))
    .map((match) =>
      `<a class="live-compact-card is-final" data-card="live-match" data-match="${escapeHtml(match.id)}" href="${escapeHtml(matchDetailPath(match))}">` +
      '<span class="live-compact-status is-final">MS</span>' +
      `<span class="live-compact-team is-home">${escapeHtml(match.homeTeam)}</span>` +
      `<b class="live-compact-score">${escapeHtml(String(match.score.home))} - ${escapeHtml(String(match.score.away))}</b>` +
      `<span class="live-compact-team is-away">${escapeHtml(match.awayTeam)}</span>` +
      "</a>"
    )
    .join("");

  return `<section class="live-score-daily" aria-label="Bugünün maç sonuçları">
      <div class="live-score-daily-head"><strong>Şu anda oynanan maç yok. Bugünün sonuçları:</strong></div>
      <div class="live-compact-board"><div class="league-match-grid">${cards}</div></div>
    </section>`;
}

function emptyMatchState(variant) {
  const isFeatured = variant === "featured";
  const isLive = variant === "live";
  if (isFeatured) {
    return `<div class="home-match-command">
      <div class="home-match-command-head"><div><span>Canlı skor panosu</span><strong>Program kontrol ediliyor</strong></div><a href="./canli-skor.html">Tam ekran</a></div>
      <div class="home-match-command-metrics" aria-label="Bugünün maç özeti"><a href="./canli-skor.html"><span>Canlı</span><b class="live-number">0</b></a><a href="./bugunun-maclari.html?status=upcoming"><span>Başlayacak</span><b>0</b></a><a href="./bugunun-maclari.html?status=finished"><span>Biten</span><b>0</b></a></div>
      <div class="home-match-command-empty"><strong>Maç programı yükleniyor.</strong><span>Bugünün doğrulanmış karşılaşmaları burada listelenecek.</span></div>
      <div class="home-match-command-actions featured-match-actions"><a class="button primary" href="./canli-skor.html">Canlı skor</a><a class="button secondary" href="./bugunun-maclari.html">Maç programı</a></div>
    </div>`;
  }
  const title = isFeatured
    ? "Bugünün maç merkezi"
    : isLive
      ? "Şu anda canlı maç yok"
      : "Bugün doğrulanmış maç yok";
  const text = isFeatured
    ? "Bugünün doğrulanmış karşılaşmaları burada listelenecek."
    : isLive
      ? "Canlı maç başladığında skor, tempo ve maç içi sinyaller bu alanda görünecek."
      : "Bugünün maç listesi doğrulandığında burada gösterilecek. Sezon eşleşmelerini fikstür sayfasından inceleyebilirsin.";
  const tag = isLive ? "Canlı akış bekleniyor" : "Günlük maç akışı bekleniyor";
  const element = isFeatured ? "div" : "article";

  return `<${element} class="data-empty${isFeatured ? " compact" : ""}" data-card="empty-state">
    <strong>${escapeHtml(title)}</strong>
    <span>${escapeHtml(text)}</span>
    <div class="match-empty-actions">
      <a class="detail-link" href="./bugunun-maclari.html">Günün tüm maçlarını aç</a>
      <a class="detail-link ghost" href="./super-lig-fikstur.html">Sezon fikstürüne git</a>
      <span class="tag soft">${escapeHtml(tag)}</span>
    </div>
  </${element}>`;
}

function homeFeature(match) {
  const radar = radarFor(match);
  const homeScore = radar.home.score === null ? "Bekleniyor" : `${radar.home.score}/100`;
  const awayScore = radar.away.score === null ? "Bekleniyor" : `${radar.away.score}/100`;
  return `<div class="match-top"><span class="status-dot">Fikstürden öne çıkan</span><span class="match-date">${escapeHtml(match.roundLabel)} · ${escapeHtml(match.dateRange)}</span></div>
    <div class="versus"><div class="club"><b>${escapeHtml(match.homeTeam)}</b><span>Radar: ${escapeHtml(homeScore)}</span></div><span class="vs-pill">VS</span><div class="club"><b>${escapeHtml(match.awayTeam)}</b><span>Radar: ${escapeHtml(awayScore)}</span></div></div>
    <div class="prediction-grid"><div class="prediction"><span>Fikstür durumu</span><b>${escapeHtml(freshnessLabel(fixtureFreshness))}</b></div><div class="prediction"><span>Son kontrol</span><b>${escapeHtml(seasonUpdated)}</b></div><div class="prediction"><span>Radar güveni</span><b>${escapeHtml(confidenceLabel(fixtureFreshness.confidence))}</b></div></div>
    <div class="player-actions match-actions featured-match-actions"><a class="detail-link" href="./mac/${escapeHtml(matchSlug(match))}.html">Maç öncesi analizi aç</a><a class="detail-link ghost" href="./super-lig-fikstur.html">Tüm fikstüre git</a></div>`;
}

function signalCards() {
  return (signals.radarSignals || []).slice(0, 3).map((signal) => `<article class="signal-card" data-card="radar-signal" data-signal="${escapeHtml(signal.id)}"><span class="signal-label">${escapeHtml(signal.label)}</span><h3>${escapeHtml(signal.title)}</h3><strong class="signal-value">${escapeHtml(signal.value || "Takipte")}</strong><p>${escapeHtml(signal.description)}</p></article>`).join("");
}

function staticTeamCard(team) {
  return `<article class="team-card" data-card="team-radar" data-team="${escapeHtml(team.id)}"><header><div><h3>${escapeHtml(team.name)}</h3><span>Son 5 maç formu</span></div><strong class="momentum-number">${escapeHtml(team.momentum ?? "Veri bekleniyor")}</strong></header>${formDots(team.form)}<div class="metric-grid compact"><span>Hücum <b>${escapeHtml(team.attack)}</b></span><span>Savunma <b>${escapeHtml(team.defense)}</b></span></div><a class="detail-link" href="./takim-detay.html?team=${encodeURIComponent(team.id)}">Takım radarını aç</a></article>`;
}

/**
 * Ana sayfadaki "trend takımlar" şeridi. Değerler doğrudan takım verisinden
 * gelir (momentum, form, hücum/savunma); hiçbir sayı burada üretilmez.
 */
function trendTeamCards() {
  const byName = new Map(teams.map((team) => [team.name, team]));
  return liveMomentumRows
    .slice(0, 8)
    .map((row) => {
      const team = byName.get(row.team) || {};
      return sharedTrendCard({
        locale: "tr",
        id: team.id || row.id,
        name: row.team,
        leagueLabel: team.league,
        momentum: row.momentum,
        formDotsHtml: formDots(team.form),
        formScore: row.formScore,
        liveStatsOnly: true,
        actionHref: teamProfileHref(row.team)
      });
    })
    .join("");
}

/**
 * TAM PUAN DURUMU TABLOSU (puan-durumu.html) — İSTEMCİYLE BİREBİR AYNI
 * İŞARETLEME (`app.js#renderHomeStandingRow`). Ana sayfadaki kompakt
 * widget'la AYNI satır bileşenini (aynı sütunlar: O, G, B, M, averaj, puan)
 * ve AYNI veri kaynağını (`data/teams.json`) kullanır — sadece ilk altı
 * takımla sınırlı kalmaz, ligin tamamını basar. İki sayfa arasında farklı
 * sütun kümesi ya da farklı sayı göstermenin okuyucuya çelişkili puan
 * durumu sunma riski böylece ortadan kalkar.
 *
 * Önceden bu fonksiyon veriye bakmadan HER ZAMAN "sezon başlamadı" boş
 * durumunu basıyordu — sezon başladıktan sonra bile statik HTML (JS'siz
 * ilk boyama, arama motoru önizlemesi) yanlış bilgi gösteriyordu, istemci
 * tarafı yalnızca `hydrate` sonrası düzeltiyordu. Ana sayfa sekmeli
 * widget'ı (`staticStandingsTabsSection()`) ile aynı kural: gerçek veri
 * varsa gerçek satırlar, yoksa boş durum.
 */
/**
 * Sezon gerçekten başladı mı — LİG SEVİYESİNDE karar verilir, takım
 * seviyesinde değil. Önceden her takım tek başına `played > 0` şartına
 * tabiydi: bir maçı ertelenen (played=0 kalan ama sırası/puanı senkronize)
 * takım tam tablodan tamamen düşüyordu — "ligin tamamını basar" vaadiyle
 * çelişen, sessiz eksik satır. Sezon en az bir maçla başladıysa artık rankı/
 * puanı senkronize OLAN her takım (kendi maçı ertelense bile 0 oynanmış
 * satırla) tabloya girer; hiç maç oynanmamışken (gerçek preseason) liste
 * yine boş kalır.
 */
function standingsSeasonRows() {
  const started = teams.some((team) => Number(team.played) > 0);
  if (!started) return [];
  return teams.filter((team) =>
    team.points !== null && team.points !== undefined &&
    team.rank !== null && team.rank !== undefined);
}

function standingsDocumentMeta() {
  const rows = standingsSeasonRows()
    .slice()
    .sort((left, right) => Number(left.rank || 0) - Number(right.rank || 0));
  const leader = rows[0];
  const second = rows[1];
  if (!leader || !(Number(leader.played) > 0)) return null;
  // BU SAYFA TÜM LİGLERİN MERKEZİ; "süper lig puan durumu" sorgusunu yalnızca
  // Süper Lig'in kendi sayfası (/super-lig-puan-durumu) hedefler. İki sayfa aynı
  // başlığı taşırsa birbirinin sıralamasını yer (kanibalizasyon): burada başlık
  // merkez rolünü, açıklama güncel lideri söyler.
  const title = "Puan Durumu: Süper Lig ve Avrupa Ligleri Tabloları | FutbolRadar";
  const chase = second ? `, ${second.name} ${second.points} puanla takipte` : "";
  const description = `Süper Lig ve Avrupa liglerinin güncel puan durumu tabloları. Süper Lig 2026/27: ${leader.name} ${leader.played} maç sonunda ${leader.points} puanla ${leader.rank}. sırada${chase}.`;
  return { title, description };
}

function applyStandingsDocumentMeta(html) {
  const meta = standingsDocumentMeta();
  if (!meta) return html;
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  return html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${description}$2`);
}

function superLigStandingsStamp(lang) {
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(root, "data", "league-standings.json"), "utf8"));
    return require("../services/standingsStamp.js").standingsStampHtml(doc["super-lig"] && doc["super-lig"].updatedAt, lang, doc["super-lig"] && doc["super-lig"].source);
  } catch {
    return "";
  }
}

function staticStandingRows() {
  // 48 SAAT KURALI: Süper Lig tablosu bu süreden uzun zamandır
  // doğrulanmadıysa eski satırlar basılmaz; altındaki damga "Puan durumu
  // güncelleniyor. Son güncelleme: …" der (services/standingsStamp.js).
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(root, "data", "league-standings.json"), "utf8"));
    const updatedAt = doc["super-lig"] && doc["super-lig"].updatedAt;
    if (updatedAt && require("../services/standingsStamp.js").isStaleStandings(updatedAt)) return "";
  } catch { /* kayıt okunamazsa eski davranış */ }
  const rows = standingsSeasonRows();
  if (!rows.length) {
    return standingsPreseason(false);
  }
  const sorted = rows.slice().sort((left, right) => Number(left.rank || 0) - Number(right.rank || 0));
  const total = sorted.length;
  return sorted.map((team) => homeStandingRowHtml(team, total)).join("");
}

function standingsPreseason(compact) {
  return `<div class="standings-empty${compact ? " compact" : ""}" data-card="standings-preseason"><span class="card-kicker">Süper Lig · 2026/27</span><strong>2026/27 sezonu henüz başlamadı</strong><p>Süper Lig 14 Ağustos'ta başlayacak. İlk maçlar tamamlandığında puan tablosu otomatik güncellenecek.</p><a class="detail-link" href="./super-lig-fikstur.html">Sezon fikstürünü aç</a></div>`;
}

/** `fullStandingRowHtml` (tam puan durumu tablosu) için ortak "değer yoksa çizgi" kuralı. */
function homeStandingDisplay(value) {
  return value === undefined || value === null || value === "" ? "-" : value;
}

/**
 * TAM PUAN DURUMU TABLOSU — İSTEMCİYLE BİREBİR AYNI İŞARETLEME.
 *
 * `app.js#renderHomeStandingRow` ile bilerek özdeş: JavaScript yüklenip
 * `/api/standings`den taze veri gelince satırlar yerinden oynamasın, yalnızca
 * içerik güncellensin. Bölge sınıfı (şampiyonluk/Avrupa/küme düşme) takım
 * SAYISINA göre hesaplanır — "18 takım" sabit varsayılmaz, kadro sezon
 * içinde değişirse (küme düşme/çıkma) doğru satırlara düşmeye devam eder.
 */
function homeStandingZoneClass(rank, total) {
  const r = Number(rank);
  const t = Number(total);
  if (!Number.isFinite(r) || !Number.isFinite(t) || t <= 0) return "";
  if (r === 1) return " is-leader";
  if (r <= 4) return " is-europe";
  if (r > t - 3) return " is-relegation";
  return "";
}

function formatGoalDifference(value) {
  if (value === null || value === undefined || value === "") return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  return `${n > 0 ? "+" : ""}${n}`;
}

function homeStandingLogoHtml(team) {
  const initials = escapeHtml(fixtureTeamInitials(team.name));
  if (!team.logo) {
    return `<span class="home-standing-logo home-standing-logo-fallback" aria-hidden="true">${initials}</span>`;
  }
  return `<span class="home-standing-logo-wrap"><img class="home-standing-logo" src="${escapeHtml(team.logo)}" alt="" width="22" height="22" loading="lazy" decoding="async" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span class="home-standing-logo-fallback" aria-hidden="true" style="display:none">${initials}</span></span>`;
}

function homeStandingRowHtml(team, total) {
  const zoneClass = homeStandingZoneClass(team.rank, total);
  const gd = formatGoalDifference(team.goalDifference);
  const gdClass = gd.charAt(0) === "+" ? " is-positive" : (gd.charAt(0) === "-" ? " is-negative" : "");
  const href = teamProfileHref(team.name || "");

  return `<div class="home-standing-row${zoneClass}" data-card="standing-row" data-team="${escapeHtml(team.id || "")}">` +
    `<span class="home-standing-rank">${escapeHtml(homeStandingDisplay(team.rank))}</span>` +
    `<a class="home-standing-team" href="${escapeHtml(href)}">${homeStandingLogoHtml(team)}<b>${escapeHtml(team.name || "")}</b></a>` +
    `<span>${escapeHtml(homeStandingDisplay(team.played))}</span>` +
    `<span>${escapeHtml(homeStandingDisplay(team.won))}</span>` +
    `<span>${escapeHtml(homeStandingDisplay(team.drawn))}</span>` +
    `<span>${escapeHtml(homeStandingDisplay(team.lost))}</span>` +
    `<span class="home-standing-gd${gdClass}">${escapeHtml(gd)}</span>` +
    `<span class="home-standing-points">${escapeHtml(homeStandingDisplay(team.points))}</span>` +
    "</div>";
}

/**
 * ANA SAYFA "PUAN DURUMLARI" SEKMELİ WIDGET'I — 9 yarışma, her biri ilk 5
 * takım. İşaretleme ve veri okuma `scripts/lib/standingsHomeWidget.mjs` /
 * `scripts/lib/standingsData.mjs`de: TR ana sayfası (burada) ve EN ana
 * sayfası (`generate-en-pages.mjs`) aynı fonksiyonu çağırır, yalnızca
 * `locale` değişir — iki dilde sekme mekaniği ve satır işaretlemesi asla
 * ayrışmaz.
 */
function staticStandingsTabsSection() {
  return renderStandingsTabsInner("tr", "./");
}

// Momentum tablosu sütunları: Mom | Form | Averaj | Son 5. Değerler yalnızca
// oynanmış maç sonuçlarından (sync-momentum-data.mjs); yoksa sayı uydurulmaz.
const WAITING = "Veri bekleniyor";
function signedOrWaiting(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return WAITING;
  return Number(value) > 0 ? `+${value}` : String(value);
}
function formPointsOrWaiting(row) {
  const form = Array.isArray(row.form) ? row.form : [];
  if (!form.length || row.formPoints === null || row.formPoints === undefined) return WAITING;
  return `${row.formPoints}/${form.length * 3}`;
}
function staticMomentumRows() {
  return momentum.slice().sort((left, right) => Number(left.rank) - Number(right.rank)).map((row) => `<div class="table-row" data-card="momentum" data-team="${escapeHtml(row.team)}"><span>${escapeHtml(row.rank)}</span><b>${escapeHtml(row.team)}</b><span>${escapeHtml(row.momentum ?? WAITING)}</span><span>${escapeHtml(row.formScore ?? WAITING)}</span><span>${escapeHtml(signedOrWaiting(row.goalDifference))}</span><span>${escapeHtml(formPointsOrWaiting(row))}</span></div>`).join("");
}

/**
 * GÖRÜNÜR KART GÜVENİLİRLİĞİ (bkz. services/cardCredibility.js)
 *
 * Denetim sonucu: 110 oyuncu kaydının HİÇBİRİ yayın barını geçmiyor —
 * 102'sinde sağlayıcı kimliği hiç yok, 8'inde "mock-..." yer tutucu var.
 * Ana sayfada görünen üç kart (Icardi, Aktürkoğlu, Dzeko) bu sekizden
 * geliyordu; ikisi ayrıca ligde bile oynamıyordu (serbest oyuncu ve
 * Schalke 04).
 *
 * Bu yüzden bölüm doldurulmuyor: doğrulanmış kayıt yoksa temiz bir boş
 * durum basılıyor. Sayfayı doldurmak, okuyucuya doğrulanmamış bir puan
 * göstermenin gerekçesi değil.
 */
function verifiedTrendPlayers(limit) {
  const { kept, removed } = filterPlayerCards(excludeHomepageBlockedPlayers(topPlayers), {
    trend: true,
    leagueTeams: fixtureTeamNames()
  });
  logRemovedCards("homepage-trend-players", removed.slice(0, 5));
  if (removed.length > 5) {
    console.warn(`[futbolradar:card-hidden] scope=homepage-trend-players ...ve ${removed.length - 5} kayıt daha`);
  }
  return kept.slice(0, limit);
}

function emptyStateCard(title, note) {
  return `<article class="card data-empty" data-card="empty-state"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(note)}</span></article>`;
}

function trendPlayerSlot(limit) {
  const verified = verifiedTrendPlayers(limit);
  if (!verified.length) {
    return emptyStateCard(
      "Veri bekleniyor",
      "Trend oyuncu kartları yalnızca doğrulanmış, sağlayıcı kimliği olan güncel sezon verisinden üretilir. " +
      "Kadro senkronu bu veriyi getirdiğinde bu alan otomatik dolar."
    );
  }
  return verified.map(simplePlayerCard).join("");
}

/**
 * ANA SAYFA "SÜPER LİG LİDERLERİ" RAFI — dört sekme, sekme başına en çok 5
 * satır.
 *
 * Gol/asist sekmeleri `data/league-leaders.json`den beslenir — bu dosya
 * `/players/topscorers` ve `/players/topassists`ten (ligin kendisiyle
 * sorgulanır) üretilir, players.json'un turnuva-toplamı goals/assists
 * alanlarından bağımsızdır. gol-kralligi.html/asist-kralligi.html AYNI
 * kaynağı okur, böylece ana sayfa rafıyla o sayfalar arasında sayı farkı
 * olmaz. Kaynak dosya henüz üretilmemişse boş liste döner ve
 * `homeLeadersSlot` bunu dürüst bir "veri bekleniyor" durumuna çevirir —
 * sayfayı doldurmak için sahte bir satır uydurulmaz.
 */
const POSITION_TR = {
  Goalkeeper: "Kaleci",
  Defender: "Defans",
  Midfielder: "Orta saha",
  Attacker: "Forvet"
};

function turkishPosition(position) {
  return POSITION_TR[position] || position || "";
}

function homeLeaderLeagueRow(rank, row, metric, unit) {
  const team = escapeHtml(row.team || "");
  const value = escapeHtml(String(row[metric] ?? 0));
  const nameHtml = row.slug
    ? `<a class="leaders-name" href="${escapeHtml(playerUrls.playerCanonicalHref(row.slug, "./"))}"><strong>${escapeHtml(row.name)}</strong><span>${team}</span></a>`
    : `<span class="leaders-name"><strong>${escapeHtml(row.name)}</strong><span>${team}</span></span>`;
  return `<li class="leaders-row" data-card="leader-player"><span class="leaders-rank">${rank}</span>${nameHtml}<span class="leaders-value">${value}<small>${escapeHtml(unit)}</small></span></li>`;
}

function homeLeaderFormRow(rank, player) {
  const kicker = [player.currentTeam || player.team, turkishPosition(player.position)].filter(Boolean).map((value) => escapeHtml(value)).join(" · ");
  return `<li class="leaders-row" data-card="leader-player"><span class="leaders-rank">${rank}</span><a class="leaders-name" href="${escapeHtml(playerUrls.playerCanonicalHref(player.id, "./"))}"><strong>${escapeHtml(player.name)}</strong><span>${kicker}</span></a></li>`;
}

function homeLeaderTeamRow(rank, row) {
  return `<li class="leaders-row" data-card="leader-team"><span class="leaders-rank">${rank}</span><a class="leaders-name" href="${escapeHtml(teamProfileHref(row.team))}"><strong>${escapeHtml(row.team)}</strong><span>Form</span></a><span class="leaders-value">${escapeHtml(row.momentum)}</span></li>`;
}

function homeLeadersSlot(rows, rowHtmlFor, emptyNote) {
  if (!rows.length) {
    return emptyStateCard("Veri bekleniyor", emptyNote);
  }
  return `<ol class="leaders-list">${rows.map((item, index) => rowHtmlFor(index + 1, item)).join("")}</ol>`;
}

function homeLeadersScorersSlot(limit) {
  const rows = (leagueLeaders.topScorers || []).slice(0, limit);
  return homeLeadersSlot(
    rows,
    (rank, row) => homeLeaderLeagueRow(rank, row, "goals", "gol"),
    "Gol krallığı sıralaması, oyuncular resmî maçlarda gol attıkça güncellenir."
  ) + (rows.length ? leadersStampHtml(leagueLeaders, "goals", "tr") : "");
}

function homeLeadersAssistsSlot(limit) {
  const rows = (leagueLeaders.topAssists || []).slice(0, limit);
  return homeLeadersSlot(
    rows,
    (rank, row) => homeLeaderLeagueRow(rank, row, "assists", "asist"),
    "Asist krallığı sıralaması, oyuncular resmî maçlarda asist yaptıkça güncellenir."
  ) + (rows.length ? leadersStampHtml(leagueLeaders, "assists", "tr") : "");
}

/**
 * GOL/ASİST KRALLIĞI TABLOSU — gol-kralligi.html / asist-kralligi.html.
 *
 * Aynı `data/league-leaders.json`den, ana sayfa rafıyla aynı satırları
 * kullanır. Mobilde taşmaması için `evergreen-table-wrap` (puan durumu
 * sayfalarındaki yatay kaydırma sarmalayıcısı), takım logosu için de
 * `home-standing-logo*`/`home-standing-team` (ana sayfa puan tablosu
 * widget'ı) YENİDEN kullanılır — yeni bir CSS sınıfı eklemek page.css'in
 * tek sürüm damgasını (ve dolayısıyla binlerce sayfanın `?v=` referansını)
 * gereksiz yere değiştirirdi.
 */
function leagueLeaderLogoHtml(row) {
  const initials = escapeHtml(fixtureTeamInitials(row.team));
  if (!row.teamLogo) {
    return `<span class="home-standing-logo home-standing-logo-fallback" aria-hidden="true">${initials}</span>`;
  }
  return `<span class="home-standing-logo-wrap"><img class="home-standing-logo" src="${escapeHtml(row.teamLogo)}" alt="" width="20" height="20" loading="lazy" decoding="async" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span class="home-standing-logo-fallback" aria-hidden="true" style="display:none">${initials}</span></span>`;
}

function leagueLeaderNameHtml(row) {
  const name = escapeHtml(row.name || "");
  return row.slug ? `<a href="${escapeHtml(playerUrls.playerCanonicalHref(row.slug, "./"))}">${name}</a>` : `<span>${name}</span>`;
}

function leagueLeaderTableHtml(rows, metric, metricLabel) {
  if (!rows || !rows.length) {
    return emptyStateCard("Veri bekleniyor", `Süper Lig ${metricLabel.toLocaleLowerCase("tr-TR")} sıralaması, resmî lig maçları oynandıkça güncellenir.`);
  }
  const body = rows.map((row) => `<tr>
              <td>${escapeHtml(String(row.rank))}</td>
              <th scope="row">${leagueLeaderNameHtml(row)}</th>
              <td><span class="home-standing-team">${leagueLeaderLogoHtml(row)}<span>${escapeHtml(row.team || "")}</span></span></td>
              <td><strong>${escapeHtml(String(row[metric] ?? 0))}</strong></td>
              <td>${row.appearances ? escapeHtml(String(row.appearances)) : "-"}</td>
            </tr>`).join("");

  return `<div class="evergreen-table-wrap"><table class="evergreen-table">
          <thead><tr><th scope="col">Sıra</th><th scope="col">Oyuncu</th><th scope="col">Takım</th><th scope="col">${escapeHtml(metricLabel)}</th><th scope="col">Maç</th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>`;
}

function homeLeadersFormSlot(limit) {
  const rows = verifiedTrendPlayers(limit);
  return homeLeadersSlot(
    rows,
    homeLeaderFormRow,
    "Formdaki oyuncular yalnızca doğrulanmış, sağlayıcı kimliği olan güncel sezon verisinden üretilir."
  );
}

function homeLeadersTeamFormSlot(limit) {
  const rows = liveMomentumRows.slice(0, limit);
  return homeLeadersSlot(rows, homeLeaderTeamRow, "Takım formu tablosu resmî maç sonuçlarıyla güncellenir.");
}

/**
 * Kartın alanları KAPIDAN GEÇENLERDEN okunur, ham kayıttan değil.
 *
 * Kaydın kaynağının doğrulanmış olması üstündeki her sayıyı doğrulamıyor:
 * kadro uç noktası derecelendirme, dakika ve piyasa değeri göndermiyor.
 * Ham kayıt okunduğunda normalizePlayer'ın varsayılanları (rating 32,
 * dakika 0, piyasa "Yakında") doğrulanmış kart görünümüyle basılıyordu.
 */
function simplePlayerCard(player) {
  const view = publicPlayerView(player);
  const age = player.computedAge || player.age || "Bilinmiyor";
  const ratingValue = view.fields.overallRating || view.fields.aiRating || view.fields.rating;
  const minutesValue = view.fields.minutesPlayed ?? view.fields.minutes;
  const marketValue = view.fields.marketValueEur !== undefined
    ? formatMarketValueEur(view.fields.marketValueEur)
    : (view.fields.marketValue || null);
  const clubValue = view.fields.currentTeam || view.fields.team;

  const kicker = [clubValue, turkishPosition(player.position)].filter(Boolean).join(" · ");
  const badge = ratingValue
    ? `<strong class="big-value player-rating-badge">${escapeHtml(ratingValue)}</strong>`
    : "";
  const metrics = [`<span>Yaş <b>${escapeHtml(age)}</b></span>`];
  if (minutesValue !== undefined && minutesValue !== null) {
    metrics.push(`<span>Dakika <b>${escapeHtml(minutesValue)}</b></span>`);
  }
  if (marketValue) metrics.push(`<span>Piyasa <b>${escapeHtml(marketValue)}</b></span>`);

  return `<article class="card player-detail-card" data-card="player" data-player="${escapeHtml(player.id)}"><div class="card-head"><div><span class="card-kicker">${escapeHtml(kicker)}</span><h2>${escapeHtml(player.name)}</h2></div>${badge}</div><div class="metric-grid compact">${metrics.join("")}</div><p>${escapeHtml(player.summary || "Profil metrikleri ve transfer geçmişi oyuncu sayfasında yer alır.")}</p><a class="detail-link" href="${escapeHtml(playerUrls.playerCanonicalHref(player.id, "./"))}">Oyuncu profilini aç</a></article>`;
}

/**
 * Oyuncu sinyalleri de aynı bara tabi. Sinyal kartı bir oyuncuyu "en iyi"
 * ilan ediyor; dayandığı kayıt doğrulanamıyorsa bu iddia yayımlanmamalı.
 */
function playerSignalsSlot() {
  const { kept } = filterPlayerCards(excludeHomepageBlockedPlayers(players), { trend: true, leagueTeams: fixtureTeamNames() });
  if (!kept.length) {
    return emptyStateCard(
      "Veri bekleniyor",
      "Oyuncu sinyalleri doğrulanmış sezon istatistiğine dayanır; sağlayıcıdan bu veri geldiğinde alan dolar."
    );
  }
  return playerSignals(kept);
}

function playerSignals(pool) {
  const source = Array.isArray(pool) ? pool : players;
  const by = (field) => source.slice().sort((left, right) => Number(right[field] || 0) - Number(left[field] || 0))[0];
  const cards = [
    ["Derece", by("overallRating"), "overallRating"],
    ["Gol tehdidi", by("threatScore"), "threatScore"],
    ["Yaratıcılık", by("creativityScore"), "creativityScore"]
  ];
  return cards.map(([label, player, field]) => `<article class="card player-signal-card"><span class="card-kicker">${escapeHtml(label)}</span><h3>${escapeHtml(player.name)}</h3><strong>${escapeHtml(player[field] || "-" )}</strong><p>${escapeHtml(player.currentTeam || player.team)} · ${escapeHtml(turkishPosition(player.position))}</p><a href="${escapeHtml(playerUrls.playerCanonicalHref(player.id, "./"))}">Profili aç</a></article>`).join("");
}

function analysisCards() {
  return analyses.map((analysis) => `<article class="article-card" data-card="analysis" id="${escapeHtml(analysis.id)}-preview"><div><h3>${escapeHtml(analysis.title)}</h3><p>${escapeHtml(analysis.summary)}</p></div><a href="${escapeHtml(analysis.url)}">Analizi aç</a></article>`).join("");
}

function newsCardActionLabel(item) {
  const href = newsHref(item, "./");
  if (!href) return { href: "", label: "" };
  const external = isExternalHref(href);
  const label = external ? "Resmî açıklamayı aç" : "Haberi oku";
  return { href, external, label };
}

/**
 * KARTTAKİ ROZET, HABERİN NE KADAR KESİN OLDUĞUNU SÖYLER.
 *
 * Eskiden rozet kategoriyi yazıyordu ("Galatasaray", "Transfer"). Kategori
 * kartın kickerında zaten vardı; rozet ikinci kez aynı şeyi söyleyip
 * okurun asıl sorusunu ("bu kesin mi?") yanıtsız bırakıyordu. Kulübün
 * duyurduğu transfer ile kulis iddiası kartta aynı görünüyordu.
 *
 * Durum her koşuda kaynaktan TÜRETİLİR, veriye yazılmaz: kayda bir kaynak
 * eklendiğinde rozet kendiliğinden düzelir, veri göçü gerekmez.
 * "Son Dakika" durumun yerine geçmez, yanına eklenir.
 */
function newsStatusBadges(item) {
  const verdict = editorialStatusOf(item);
  const badges = [
    `<span class="mega-badge mega-badge--status" data-status="${escapeHtml(verdict.status)}">${escapeHtml(verdict.label.tr)}</span>`
  ];
  if (verdict.isBreaking) {
    badges.push(`<span class="mega-badge mega-badge--breaking">${escapeHtml(verdict.breakingLabel.tr)}</span>`);
  }
  return badges.join("");
}

function newsCardList(limit, { freshOnly = false } = {}) {
  // Ana sayfa vitrini yalnızca 48 saatten taze haberi gösterir; "Haberler"
  // sayfasının tam listesi bu süzgeçten geçmez.
  const nowMs = Date.now();
  const pool = freshOnly ? news.filter((item) => isFreshFeatured(item.publishedAt, nowMs)) : news;
  return pool.slice(0, limit || pool.length).map((item) => {
    const action = newsCardActionLabel(item);
    // Kart tamamen tıklanabilir: <a> gövdesi, iç içe link yok. Kaynağa çıkan
    // linkler `nofollow` taşır (services/sourceLinks.js ile aynı kural).
    const attrs = action.href
      ? ` href="${escapeHtml(action.href)}"${action.external ? ` target="_blank" rel="${SOURCE_LINK_REL}"` : ""}`
      : "";
    const tag = action.href ? "a" : "article";
    return `<${tag} class="news-card" data-card="news" data-news="${escapeHtml(item.id)}"${attrs}><div class="news-card-meta">${newsStatusBadges(item)}<time datetime="${escapeHtml(item.publishedAt || "")}">${escapeHtml(formatFreshnessDate(item.publishedAt) || "Tarih açıklanmadı")}</time></div><div><span class="card-kicker">${escapeHtml(item.team || item.sourceName || "FutbolRadar")}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary)}</p></div><div class="news-card-footer"><span>${escapeHtml(item.sourceName || "Resmî kaynak")}</span>${action.href ? `<span class="detail-link">${action.label}</span>` : ""}</div></${tag}>`;
  });
}

function newsCards(limit) {
  return newsCardList(limit, { freshOnly: true }).join("");
}

function fixtureMatchRowHtml(match, round) {
  const status = normalizeMatchStatus(match.status);
  const statusSlug = FIXTURE_STATUS_SLUG[status] || "scheduled";
  const timeLabel = match.dateLabel || round.dateRange || "Tarih ve saat bekleniyor";
  const scoreOrVs = status === "FINISHED" && match.score
    ? `<strong>${escapeHtml(displayScore(match.score))}</strong>`
    : `<span class="vs-pill">VS</span>`;

  return `<a class="fixture-match-row" data-card="fixture-match" data-match="${escapeHtml(match.id)}" data-status="${statusSlug}" href="./mac/${escapeHtml(matchSlug({ ...match, round: round.round }))}.html">` +
    `<div class="fixture-match-time"><span class="fixture-time">${escapeHtml(timeLabel)}</span><span class="fixture-status-badge" data-status="${statusSlug}">${escapeHtml(FIXTURE_STATUS_TR[status] || "Planlandı")}</span></div>` +
    `<div class="fixture-match-team fixture-match-team-home">${fixtureTeamLogoHtml(match.homeTeam)}<span>${escapeHtml(match.homeTeam)}</span></div>` +
    `<div class="fixture-match-score">${scoreOrVs}</div>` +
    `<div class="fixture-match-team fixture-match-team-away">${fixtureTeamLogoHtml(match.awayTeam)}<span>${escapeHtml(match.awayTeam)}</span></div>` +
    `<div class="fixture-venue">${escapeHtml(match.venue || "")}</div>` +
    `</a>`;
}

function displayScore(score) {
  if (!score || score.home === null || score.home === undefined || score.away === null || score.away === undefined) {
    return "- : -";
  }
  return `${score.home} - ${score.away}`;
}

/**
 * FİKSTÜR KAYNAK NOTU — kaynak, son güncelleme ve "güncelleniyor" durumu.
 *
 * Eşleşmeler, tarih/saatler ve sonuçlar TFF'nin resmî listesinden gelir
 * (scripts/sync-super-lig-fixtures-tff.mjs). TFF'nin kullanım şartı bilgiyi
 * "kaynak gösterilmek suretiyle" yayımlamaya izin veriyor; kaynak bu notta
 * adıyla ve bağlantısıyla gösterilir. Kayıt `validUntil` süresini aşmışsa
 * (kaynaktan yeni veri alınamadı) eski veri taze gibi sunulmaz: başlık
 * "güncelleniyor" olur ve son doğrulanmış zaman yazılır. Aynı metni istemci
 * de üretir (app.js → fixtureSourceNoteHtml); ikisi birlikte değişmeli.
 */
function fixtureSourceNoteHtml() {
  const stale = Boolean(fixtureFreshness.isExpired || fixtureFreshness.status === "stale");
  const raw = fixtureFreshness.verifiedAt || fixtureFreshness.fetchedAt;
  const parsed = raw ? new Date(raw) : null;
  const stamp = parsed && !Number.isNaN(parsed.getTime())
    ? `<time datetime="${escapeHtml(parsed.toISOString())}">${escapeHtml(formatFreshnessDate(raw))}</time>`
    : "bilinmiyor";
  const official = fixtureFreshness.provider === "TFF";
  const sourceUrl = fixtures.freshness && fixtures.freshness.sourceUrl;
  const source = official
    ? ` Kaynak: ${sourceUrl ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="${SOURCE_LINK_REL}">Türkiye Futbol Federasyonu (TFF)</a>` : "Türkiye Futbol Federasyonu (TFF)"}.`
    : "";
  const heading = stale ? "Fikstür ve sonuçlar güncelleniyor" : "Fikstür ve maç sonuçları";
  const body = stale
    ? `Kaynaktan yeni veri alınamadı; aşağıdaki kayıt son doğrulanmış hâlidir ve güncel olmayabilir. Son güncelleme: ${stamp}.`
    : `Maç sonuçları ile tarih ve saat atamaları resmî kayıttan alınır. Son güncelleme: ${stamp}.`;
  return `<section class="fixture-note card" data-fixture-source-note data-stale="${stale ? "true" : "false"}"><span class="card-kicker">${escapeHtml(fixtures.league)} · ${escapeHtml(fixtures.season)}</span><h2>${heading}</h2><p>${body}${source}</p></section>`;
}

function fixtureRounds() {
  const weeks = getFixtureWeeks(fixtures);
  return weeks.map((round) => `<section class="fixture-round-card" data-card="fixture-round"><div class="fixture-round-head"><div><span>${escapeHtml(round.dateRange || "Tarih ve saat bekleniyor")}</span><h2>${escapeHtml(round.label)}</h2></div><b>Onaylı eşleşmeler</b></div><div class="fixture-match-list">${(round.matches || []).map((match) => fixtureMatchRowHtml(match, round)).join("")}</div></section>`).join("");
}

/**
 * TRANSFER RADARI BANDI — ARTIK DERLEME SIRASINDA YAZILIYOR.
 *
 * Bant eskiden yalnızca istemcide doluyordu; `index.html` banda "Transfer
 * güncellemeleri hazırlanıyor." yer tutucusuyla çıkıyordu. Bunun görünür bir
 * sonucu vardı: aynı sayfanın alt tarafındaki Transfer Takibi bölümü dolu
 * transfer satırları gösterirken bant "veri hazırlanıyor" diyordu. Sayfa
 * aynı anda hem "veri yok" hem "veri var" diyordu — JavaScript yüklenene
 * kadar okuyucunun ve Googlebot'un gördüğü hâl buydu.
 *
 * Seçim ve sıralama servistedir (services/liveScoresTicker.js); İngilizce
 * bant da aynı listeyi oradan alır. İstemci canlı veriyle üstüne yazar ama
 * aynı kuralı kullandığı için bant yerinden oynamaz.
 *
 * Kayan animasyon saf CSS; bant JavaScript olmadan da çalışır.
 *
 * İşaretleme scripts/lib/liveScoresTicker.mjs'te — Türkçe ön derleme,
 * İngilizce üretici ve ana sayfa dışındaki sayfalara basılan bant aynı
 * fonksiyondan çizilir. Burada kalan tek şey veriyi seçip şeridi istemek.
 */
function liveScoresTrack() {
  return liveTickerTrack(selectLiveTickerRecords(currentMatches()), { locale: "tr" });
}

/**
 * Alıntı deposu — SALT OKUNUR. Dosya yoksa ya da bozuksa şerit "bekleniyor"
 * gösterir; ön derleme çökmez ve uydurma üretmez.
 */
const managerQuoteStore = (() => {
  const file = path.join(root, "data", "manager-quotes.json");
  if (!fs.existsSync(file)) return { quotes: [] };
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    console.warn(`[prerender] manager-quotes.json okunamadı: ${error.message}`);
    return { quotes: [] };
  }
})();

/** Maç raporu deposu — SALT OKUNUR; hangi maçın bittiğinin yetkili listesi. */
function postMatchReportRecords() {
  const file = path.join(root, "data", "post-match-reports.json");
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(parsed)) return parsed;
    return Array.isArray(parsed && parsed.records) ? parsed.records : [];
  } catch (error) {
    console.warn(`[prerender] post-match-reports.json okunamadı: ${error.message}`);
    return [];
  }
}


/**
 * MAÇ SONU AÇIKLAMALARI ŞERİDİ (ana sayfa, canlı maç alanının altında).
 *
 * Kural services/managerQuotes.js'te: kaynak bağlantısı ve zaman damgası
 * zorunlu, tanınmayan rol reddedilir, uydurma alıntı asla üretilmez. Burada
 * yalnızca son biten maçların doğrulanmış alıntıları toplanıp çiziliyor.
 *
 * Süzgeç BİTEN maçlarla sınırlı: "maç sonu açıklaması" başlığı bir iddia ve
 * henüz oynanmamış bir maçın demeci onu yalanlar. Hangi maçın bittiğini bu
 * modül biliyor, alıntı servisi bilmiyor — bu yüzden kimlik listesi buradan
 * geçiriliyor.
 *
 * Doğrulanmış alıntı yoksa şerit KALDIRILMAZ, "Kaynaklardan bekleniyor"
 * yazar: sessiz boşluk "kimse konuşmadı" diye okunurdu.
 */
function matchQuotesTicker() {
  // Kaynak maç RAPORU deposu, sezon fikstürü değil: şerit maç raporuna
  // bağlanıyor, dolayısıyla bir alıntının görünmesi için o maçın raporunun
  // gerçekten var olması gerekiyor. Fikstür listesi bunu garanti etmez ve
  // ilk denemede kırık bağlantı üretirdi.
  const finishedReports = postMatchReportRecords()
    .filter((record) => ["FINISHED", "FT", "AET", "PEN"].includes(String(record && record.status || "").toUpperCase()));
  const finishedIds = finishedReports.map((record) => String(record.matchId || "")).filter(Boolean);
  // Rapor dosyasının GERÇEK adı matchId'den tahmin edilemez: takım adı rapor
  // slug'ında kısa isimden farklı yazıldığında (örn. "Roma" vs "AS Roma")
  // `mac-raporu/${matchId}.html` kırık bağlantı üretir. Kaydın kendi
  // reportUrl/seo.path alanı doğru dosya adını taşıyor, ona bakılır.
  const reportUrlByMatchId = new Map(
    finishedReports
      .map((record) => [String(record.matchId || ""), String(record.reportUrl || (record.seo && record.seo.path) || "")])
      .filter(([matchId, url]) => matchId && url)
  );

  // PENCERE: şerit "son tamamlanan maçlar" diyor, dolayısıyla yaş iddianın
  // parçası. Penceresizken bant, dün oynanan maçın açıklamasının yanında on
  // bir gün önceki maçlardan alıntılar taşıyordu; ikisi yan yana durunca
  // hangisinin dünkü maçtan olduğu okunamıyordu. Alıntının KENDİSİ
  // bayatlamaz (maç sayfasında kalıcı olarak durur) — bayatlayan, bu
  // şeridin güncellik iddiası.
  const verdict = latestQuotes(managerQuoteStore, {
    limit: 6,
    matchIds: finishedIds,
    maxAgeHours: RECENT_QUOTE_WINDOW_HOURS
  });

  return matchQuotesTickerBlock(verdict, {
    awaitingNote: "Son tamamlanan maçlar için doğrulanmış bir teknik direktör ya da futbolcu açıklaması henüz yayımlanmadı.",
    href: (quote) => reportUrlByMatchId.get(quote.matchId) || null
  });
}


function replaceSlot(html, target, content) {
  if (!html.includes(`data-api-target="${target}"`)) {
    return html;
  }

  const markerStart = `<!-- prerender:${target}:start -->`;
  const markerEnd = `<!-- prerender:${target}:end -->`;
  const wrapped = `${markerStart}\n${content}\n${markerEnd}`;
  const targetExpression = new RegExp(`(data-api-target="${target}")(?![^>]*data-static-fallback)`);
  html = html.replace(targetExpression, "$1 data-static-fallback=\"true\"");

  if (html.includes(markerStart)) {
    const expression = new RegExp(`${markerStart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${markerEnd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
    return html.replace(expression, wrapped);
  }

  const targetIndex = html.indexOf(`data-api-target="${target}"`);
  const cardIndex = html.indexOf('data-card="empty-state"', targetIndex);
  if (cardIndex === -1) {
    return html;
  }

  const elementStart = html.lastIndexOf("<", cardIndex);
  const tagMatch = html.slice(elementStart, cardIndex).match(/^<([a-z0-9-]+)/i);
  if (!tagMatch) {
    return html;
  }

  const closing = `</${tagMatch[1]}>`;
  const elementEnd = html.indexOf(closing, cardIndex);
  if (elementEnd === -1) {
    return html;
  }

  return `${html.slice(0, elementStart)}${wrapped}${html.slice(elementEnd + closing.length)}`;
}

/**
 * TAZELİK DAMGASI MAKİNE OKUNUR OLMALI.
 *
 * Damga bugüne kadar yalnızca "Son kontrol: 24 Temmuz 2026 15:27 TSİ"
 * biçiminde basılıyordu. İnsan için doğru, tarayıcı için okunamaz: Türkçe
 * ay adı ve "TSİ" eki hiçbir standart tarih biçimine uymuyor. Canlı skor
 * gibi tazeliğin sıralamayı doğrudan belirlediği bir sayfada, tarihin
 * ayrıştırılamaması sinyali tamamen kaybettiriyor.
 *
 * Görünen metin aynı kalıyor; yanına `<time datetime>` ekleniyor. Değer
 * UYDURULMUYOR — kaynağı sağlayıcı doğrulama damgasının kendisi; yoksa
 * `<time>` hiç basılmıyor.
 */
function freshnessStamp(freshness) {
  const raw = (freshness && (freshness.verifiedAt || freshness.fetchedAt)) || null;
  const label = `Son kontrol: ${formatFreshnessDate(raw)}`;
  const parsed = raw ? new Date(raw) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return escapeHtml(label);
  return `Son kontrol: <time datetime="${escapeHtml(parsed.toISOString())}">${escapeHtml(formatFreshnessDate(raw))}</time>`;
}

/**
 * OYUNCU RADARI DAMGASI — KONTROL ZAMANI VE VERİ SENKRONU AYRI YAZILIR.
 *
 * "Son kontrol" daha önce oyuncu verisinin son senkron damgasıydı ve
 * senkron durunca ("17 Ağustos 2026") kimse fark etmeden donup kalıyordu.
 * Artık günlük kontrol (scripts/refresh-player-radar-status.mjs) çalıştığı
 * anı yazar; verinin gerçekte ne zaman senkronlandığı ise YANINDA ayrıca
 * görünür. Kontrol bugün yapılıp veri eskiyse okuyucu ikisini birlikte
 * görür — taze görünüm uydurulmaz. Durum dosyası yoksa ya da bozuksa eski
 * davranış (ledger damgası) korunur.
 */
function playerRadarStamp(status, fallbackFreshness) {
  const checked = status && Date.parse(status.checkedAt);
  if (!Number.isFinite(checked)) return freshnessStamp(fallbackFreshness);
  const time = (iso) => `<time datetime="${escapeHtml(new Date(iso).toISOString())}">${escapeHtml(formatFreshnessDate(iso))}</time>`;
  const synced = status.newestSyncAt && Number.isFinite(Date.parse(status.newestSyncAt))
    ? ` · Oyuncu verisi senkronu: ${time(status.newestSyncAt)}`
    : "";
  return `Son kontrol: ${time(status.checkedAt)}${synced}`;
}

function readPlayerRadarStatus() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "data", "player-radar-status.json"), "utf8"));
  } catch {
    return null;
  }
}

function updateMetaLabels(html, freshness, stampOverride) {
  const stamp = stampOverride || freshnessStamp(freshness);
  // `[\s\S]*?` — damga artık iç içe `<time>` taşıyabildiği için eski
  // `[^<]*` deseni ikinci koşuda eşleşmiyordu ve damga donup kalırdı.
  return html
    .replace(/<span class="hero-meta"[^>]*>(?:Son güncelleme|Son kontrol):[\s\S]*?<\/span>/g, `<span class="hero-meta" data-matches-day="${istanbulDay(new Date().toISOString())}">${stamp}</span>`)
    .replace(/<span class="data-stamp">(?:Son güncelleme|Son kontrol):[\s\S]*?<\/span>/g, `<span class="data-stamp">${stamp}</span>`);
}

const noindexShellPages = new Set([
  "takim-detay.html",
  "oyuncu-detay.html",
  "mac-detay.html",
  "oyuncu-karsilastir.html"
]);

function updateRobotsDirective(html, file) {
  const directive = noindexShellPages.has(file) ? ROBOTS_NOINDEX_FOLLOW : ROBOTS_INDEX;
  // Desen yönergenin İÇERİĞİNİ eşlemez. Eskiden iki sabit dizeyi sayıyordu;
  // yönergeye Discover belirteçleri eklenince eşleşme düştü ve bu adım
  // sessizce hiçbir şey yapmaz oldu — kabuk sayfaları `noindex` damgasını
  // kaybederdi. Artık etiketin kendisi eşleniyor, içeriği ne olursa olsun.
  return html.replace(ROBOTS_META_RE, `<meta name="robots" content="${directive}" />`);
}

/**
 * BOŞ BÖLÜM GİZLENİR.
 *
 * `data-empty-hide` taşıyan bir bölüm, içindeki slot boşsa `hidden` kalır;
 * doluysa açılır. "Bugün öne çıkan üç başlık" başlığını yazıp altını boş
 * bırakmak, bölümü hiç göstermemekten kötü: okuyucu sitenin bir şeyi
 * beceremediğini görür.
 *
 * İstemci aynı kuralı `applyEmptyHide` ile uygular, yani JS yüklendiğinde
 * bölüm yerinden oynamaz.
 */
function applyEmptyHide(html, target, content) {
  const hasContent = String(content || "").trim() !== "";
  // Bölüm etiketi: `data-api-target="<target>"` içeren en yakın
  // `data-empty-hide` bölümü. İşaretleme sabit olduğu için doğrudan
  // bölümün açılış etiketi aranıyor.
  const expression = new RegExp(`(<section\\b[^>]*\\bdata-api-section="${target}"[^>]*>)`);
  const match = html.match(expression);
  if (!match) return html;

  const openTag = match[1];
  if (!openTag.includes("data-empty-hide")) return html;

  const next = hasContent
    ? openTag.replace(/\s+hidden(?=[\s>])/, "")
    : (/\s+hidden(?=[\s>])/.test(openTag) ? openTag : openTag.replace(/>$/, " hidden>"));

  return html.replace(openTag, next);
}

/**
 * YALNIZCA İŞARETÇİYLE ÇALIŞAN SLOT.
 *
 * `replaceSlot` bir `data-api-target` bekler; çünkü doldurduğu her alanı
 * istemci sonradan yeniden çizer. Bazı bloklar ise SADECE derlemede üretilir
 * ve istemci onlara hiç dokunmaz — sayfanın SSS'i ve yapılandırılmış verisi
 * gibi. Onlara sahte bir API hedefi vermek, "burayı API dolduruyor" diye
 * yanlış bir şey söylemek olurdu.
 *
 * İşaretçiler sayfaya ELLE yazılır; yoksa blok sessizce atlanır (dosyaya
 * kendiliğinden bölüm eklenmez).
 */
function replaceStaticSlot(html, target, content) {
  const markerStart = `<!-- prerender:${target}:start -->`;
  const markerEnd = `<!-- prerender:${target}:end -->`;
  if (!html.includes(markerStart) || !html.includes(markerEnd)) return html;

  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const expression = new RegExp(`${escape(markerStart)}[\\s\\S]*?${escape(markerEnd)}`);
  return html.replace(expression, `${markerStart}\n${content}\n${markerEnd}`);
}

/**
 * ANA SAYFA "SON GÜNCELLEME" ŞERİDİ GERÇEK VERİ ZAMANINI TAŞIR.
 *
 * Önceden sabit bir yer tutucu basılıyordu ("İçerikler periyodik olarak
 * yenilenir") — hiçbir zaman gerçek bir saat taşımadı. Bu, DERLEME anını
 * (sayfa ne zaman üretildi) veri güncelleme anıyla (skor ne zaman
 * doğrulandı) karıştırma riski taşır; ikisi FARKLI şeylerdir. Artık
 * data/freshness.json'daki gerçek maç verisi doğrulama damgası basılıyor.
 * İstemci (app.js#updateUpdatedAtLabel) JS yüklenince AYNI alanı AYNI
 * kuralla tazeler — ilk boya ile hidratasyon arasında anlam farkı olmaz.
 *
 * Veri kesintisinde (kayıt `validUntil`i geçmiş) saat SİLİNMEZ — son
 * doğrulanmış zaman görünmeye devam eder, yanına "geçici olarak
 * güncellenemiyor" notu eklenir. Fonksiyon regex'i mevcut durumdan
 * (temiz/bayat) BAĞIMSIZ eşler, yani derleme kaç kez tekrarlanırsa
 * tekrarlansın aynı sonucu üretir.
 */
function sourceStripFreshnessDiv(freshness) {
  const stale = Boolean(freshness && (freshness.status === "stale" || freshness.isExpired));
  const stamp = formatFreshnessDate(freshness && (freshness.verifiedAt || freshness.fetchedAt));
  const notice = stale
    ? '<small data-stale-notice class="source-strip-stale">Canlı veri geçici olarak güncellenemiyor.</small>'
    : "";
  return `<div data-stale="${stale ? "true" : "false"}"><span>Son güncelleme</span><b>${escapeHtml(stamp)}</b>${notice}</div>`;
}

function updateSourceStripFreshness(html, freshness) {
  const expression = /<div(?:\s+data-stale="(?:true|false)")?><span>Son güncelleme<\/span><b>[\s\S]*?<\/b>(?:\s*<small[^>]*data-stale-notice[^>]*>[\s\S]*?<\/small>)?<\/div>/;
  if (!expression.test(html)) return html;
  return html.replace(expression, sourceStripFreshnessDiv(freshness));
}

function writePage(file, slots, freshness, staticSlots = {}) {
  const pagesArg = process.argv.find(arg => arg.startsWith("--pages="));
  if (pagesArg && !pagesArg.slice(8).split(",").includes(file)) return;
  if (["index.html", "bugunun-maclari.html", "canli-skor.html"].includes(file)) freshness = matchesFreshness;
  if (file === "gol-kralligi.html") freshness = { fetchedAt: leagueLeaders.updatedAt || leagueLeaders.generatedAt, validUntil: leagueLeaders.freshness && leagueLeaders.freshness.validUntil, status: "verified" };
  if (file === "asist-kralligi.html") {
    const assists = leadersState(leagueLeaders, "assists");
    freshness = { fetchedAt: assists.updatedAt, status: assists.stale ? "stale" : "verified" };
  }
  const sourcePath = path.join(root, file);
  if (!fs.existsSync(sourcePath)) {
    return;
  }

  let html = fs.readFileSync(sourcePath, "utf8");
  Object.entries(slots).forEach(([target, content]) => {
    html = replaceSlot(html, target, content);
    html = applyEmptyHide(html, target, content);
  });
  Object.entries(staticSlots).forEach(([target, content]) => {
    html = replaceStaticSlot(html, target, content);
  });
  html = updateMetaLabels(html, freshness, file === "oyuncu-radari.html" ? playerRadarStamp(readPlayerRadarStatus(), freshness) : null);
  // Yalnızca `.source-strip` "Son güncelleme" satırı taşıyan sayfalarda
  // etkili olur (bkz. yukarıdaki docblock) — MAÇ verisi tazeliği, `freshness`
  // parametresinden bağımsız olarak her zaman matchesFreshness'tan gelir.
  html = updateSourceStripFreshness(html, freshness);
  html = html.replace(/(<[^>]+data-api-target="(?:featured-match|today-matches|today-superlig-matches|matches-page|live-score|daily-headlines|matchday-summary)"[^>]*?)(?: data-matches-day="[^"]*")?>/g,
    (tag) => tag.replace(/ data-matches-day="[^"]*"/g, "").replace(/>$/, ` data-matches-day="${istanbulDay(new Date().toISOString())}">`));
  // Gün koruyucu kaplar (site.js `data-day-guard`): API hedefi olmayan statik
  // kutular da (ör. ana sayfa "Bugünün Maç Yayınları") hangi güne ait
  // olduklarını taşır; tarayıcı TSİ gününe göre eskiyi gizler.
  html = html.replace(/<(?:div|section)\b[^>]*\sdata-day-guard="[^"]*"[^>]*>/g,
    (tag) => /data-api-target=/.test(tag)
      ? tag
      : tag.replace(/ data-matches-day="[^"]*"/g, "").replace(/>$/, ` data-matches-day="${istanbulDay(new Date().toISOString())}">`));
  html = updateRobotsDirective(html, file);
  if (file === "puan-durumu.html") html = applyStandingsDocumentMeta(html);
  if (["gol-kralligi.html", "asist-kralligi.html", "istatistik-merkezi.html"].includes(file)) html = installContentShareFromDocument(html);
  writeGeneratedFile(sourcePath, html);
  writeGeneratedFile(path.join(root, "public", file), html);
}

const confirmed = allFixtures();
const topFixtures = confirmed.slice(0, 3);
const topTeams = teams.slice().sort((left, right) => Number(right.momentum) - Number(left.momentum));
/**
 * TREND OYUNCU KATEGORİLERİ (Genç yetenekler / Sürpriz / Formdakiler).
 *
 * Derleme anında, mevcut veriden: doğrulanmış trend havuzu (aynı
 * filterPlayerCards kapısı) + data/player-match-history.json maç başı
 * reytingleri. Sağlayıcıya istek atmaz. Tanımlar:
 * services/trendPlayerCategories.js.
 */
function trendPlayerCategoriesSlot() {
  const { kept } = filterPlayerCards(excludeHomepageBlockedPlayers(players), {
    trend: true,
    leagueTeams: fixtureTeamNames()
  });
  let history = { rows: [] };
  try {
    history = JSON.parse(fs.readFileSync(path.join(root, "data", "player-match-history.json"), "utf8"));
  } catch (error) {
    console.warn(`[trend-categories] maç geçmişi okunamadı: ${error.message}`);
  }
  const hasProfile = (player) => {
    const pagePath = playerUrls.playerPagePath(player.id);
    return pagePath.startsWith("futbolcu/") && fs.existsSync(path.join(root, pagePath));
  };
  const result = computeTrendCategories({
    players: kept,
    history: history.rows || [],
    now: new Date(),
    hasProfile,
    viewOptions: { leagueTeams: fixtureTeamNames() }
  });
  console.log(`[trend-categories] havuz=${result.coverage.pool} sezon-reytingli=${result.coverage.withSeasonRating} son5=${result.coverage.withLastN} · genç=${result.categories.young.length} sürpriz=${result.categories.surprise.length} form=${result.categories.form.length}`);
  return renderTrendCategoryTabs(result, "tr", (card) => `./${playerUrls.playerPagePath(card.id).replace(/\.html$/, "")}`);
}

/**
 * ANA SAYFA KAYAN YAZISI (data/ticker.json → services/homeTicker.js).
 * Elle girilen, kaynaklı transfer/gündem notları; süresi geçen öğe düşer,
 * öğe yoksa yuva boş kalır ve bant hiç basılmaz. Belge: docs/ticker.md.
 */
/** ANA SAYFA "BU AKŞAM" MAÇ BANDI (data/home-match-banner.json). */
function homeMatchBannerSlot() {
  const file = path.join(root, "data", "home-match-banner.json");
  if (!fs.existsSync(file)) return "";
  return renderHomeMatchBanner(selectHomeMatchBannerSchedule(JSON.parse(fs.readFileSync(file, "utf8"))), { base: "./" });
}

/** ANA SAYFA "SON SONUÇLAR" (services/homeFreshness.js, scripts/lib/homeRecentResults.mjs). */
function homeRecentResultsSlot(nowMs = Date.now()) {
  return renderHomeRecentResults(currentMatches(), {
    nowMs,
    href: matchDetailPath,
    dateLabel: (match) => longDateLabel(match.kickoff)
  });
}

function homeTickerSlot() {
  const { homeTickerCandidates, selectHomeTickerItems } = require("../services/homeTicker.js");
  const { readFixtures } = require("../services/tickerFreshness.js");
  // Son 48 saat + oynanmış maçın ön izlemesi düşer (docs/ticker-freshness.md).
  const { items, rejected } = selectHomeTickerItems(homeTickerCandidates({ root }), { matches: readFixtures(root) });
  for (const entry of rejected) console.warn(`[home-ticker] öğe atlandı (${entry.id || "?"}): ${entry.errors.join(", ")}`);
  return renderHomeTicker(items, { base: "./" });
}

const topPlayers = players.slice().sort((left, right) => Number(right.overallRating || 0) - Number(left.overallRating || 0));

/** Haberler sayfasının ve ana sayfadaki kayan haberlerin ortak akışı. */
function newsHubItems() {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  return hubItems({
    root,
    now: Date.now(),
    columns: require("../services/columnService.js").publishedColumns(read("columns.json")).columns,
    radar: read("transfer-radar.json"),
    articles: require("../services/newsFeed.js").publishableNews(read("news.json"))
  });
}

/** Haber vitrinine giren yaklaşan büyük maçlar; sayfası üretilmemiş maç kart almaz. */
function newsHubMatches() {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  const { applyVerifiedBroadcast, broadcastChannel } = require("../services/broadcastSchedule.js");
  return hubMatches({
    matches: [...read("matches.json"), ...read("fixture-calendar.json").matches],
    now: Date.now(),
    score: require("../services/matchRelevance.js").relevanceScore,
    slugFor: require("../services/matchSeoPages.js").trSlugFor,
    channelOf: (match) => broadcastChannel(applyVerifiedBroadcast(match)),
    exists: (slug) => fs.existsSync(path.join(root, "mac", `${slug}.html`))
  });
}

writePage("index.html", {
  "featured-match": staticFeaturedFixture(),
  "daily-headlines": dailyHeadlineCards(),
  "home-trend-teams": trendTeamCards(),
  "today-superlig-matches": todaySuperLigStrip(),
  "today-matches": matchProgramState("today"),
  "matchday-summary": matchdaySummaryState(),
  "league-directory": leagueDirectoryHtml(),
  "radar-signals": signalCards(),
  "team-radar": topTeams.slice(0, 4).map(staticTeamCard).join(""),
  "standings-tabs": staticStandingsTabsSection(),
  "player-radar": trendPlayerSlot(3),
  "player-signals": playerSignalsSlot(),
  "leaders-scorers": homeLeadersScorersSlot(5),
  "leaders-assists": homeLeadersAssistsSlot(5),
  "leaders-form": homeLeadersFormSlot(5),
  "leaders-team-form": homeLeadersTeamFormSlot(5),
  "news-preview": newsCards(3),
  "analysis-preview": analysisCards(),
  "live-scores-ticker": liveScoresTrack()
}, fixtureFreshness, {
  "official-lineup-alerts": officialLineupAlerts(),
  "trend-player-categories": trendPlayerCategoriesSlot(),
  "match-quotes": matchQuotesTicker(),
  "home-ticker": homeTickerSlot(),
  "home-match-banner": homeMatchBannerSlot(),
  "home-recent-results": homeRecentResultsSlot(),
  // "Bugünün Maçları" bölümünden yayın programı sayfasına iç bağlantı.
  // Önceden index.html'e elle yazılmıştı; kartın içeriğini istemci
  // yeniden çizdiğinde dokunmuyordu ama bir önceki elle-taşıma turunda bu
  // satır unutulup kaybolmuştu (bkz. test-seo-integrity.mjs: sitemap'te
  // olup hiçbir yerden bağlanmayan sayfa uyarısı). Artık her derlemede
  // BURADAN yazılıyor, bir daha elle taşınmaya bağlı kalmıyor.
  // İki bağlantı birden: okuyucu bugünü de yarını da buradan açar. Yarın
  // sayfası yalnızca sitemap'te dursaydı hiçbir yerden bağlanmayan bir
  // sayfa olurdu (test-seo-integrity bunu "orphan" diye kırmızı yakar).
  "home-news-carousel": homeNewsCarousel({ items: newsHubItems(), matches: newsHubMatches(), root }),
  "today-quicklink": '<a class="section-link" href="./bugun-hangi-mac-hangi-kanalda.html">Bugün hangi maç hangi kanalda?</a><a class="section-link" href="./yarinki-maclar-hangi-kanalda.html">Yarın hangi maçlar hangi kanalda?</a>',
  // "Bugünün Maç Yayınları" kutusu: yayın sayfasıyla AYNI maç listesi ve AYNI
  // kanal kuralı (scripts/lib/broadcastBoxes.mjs). Yalnızca kanal adı basılır;
  // yayın bağlantısı/oynatıcı yoktur. Gün her derlemede yeniden hesaplanır.
  // Biten maç (durum "bitti" ya da kickoff + 150 dk geçti) kutuda kalmaz.
  "home-broadcast-box": (() => {
    const todays = selectBroadcastMatches(curatedMatches(), { day: istanbulDayOffset(0) });
    const upcoming = dropFinishedMatches(todays);
    return homeBroadcastBoxHtml(upcoming, { playedCount: todays.length - upcoming.length });
  })()
});

writePage("analizler.html", {
  "post-match-analyses": postMatchAnalysisCards(undefined, { verifiedScoresOnly: true })
}, fixtureFreshness);

writePage("gol-kralligi.html", {}, fixtureFreshness, {
  "league-leaders-table": leagueLeaderTableHtml(leagueLeaders.topScorers, "goals", "Gol") + leadersStampHtml(leagueLeaders, "goals", "tr")
});

writePage("asist-kralligi.html", {}, fixtureFreshness, {
  "league-leaders-table": leagueLeaderTableHtml(leagueLeaders.topAssists, "assists", "Asist") + leadersStampHtml(leagueLeaders, "assists", "tr")
});

/**
 * MAÇ LİSTESİ BASAN SAYFALARIN ORTAK ŞEMASI.
 *
 * "Bugünün Maçları"nda kurulan kural (services/matchSchema.js) aynı kusuru
 * taşıyan diğer sayfalara da uygulanıyor: `canli-skor.html` ve
 * `mac-sonuclari.html` on ikişer maç kartı basıyor ama arama motoruna
 * bunların MAÇ olduğunu söyleyen tek bir işaret yoktu.
 *
 * Düğümler sayfada BASILAN listeden üretilir; işaretleme ekranda olmayan
 * bir maçı iddia edemez. Skor YAZILMAZ — schema.org SportsEvent'in skor için
 * standart bir alanı yok ve olmayan bir alanı uydurmak zengin sonuç
 * kazandırmaz, yalnızca doğrulanamaz veri üretir.
 */
function matchListSchemaBlock(matches, name) {
  const schema = matchListSchema(matches, {
    name,
    urlFor: (match) => (match && (match.matchPage || match.analysisPage) ? matchDetailPath(match) : "")
  });
  return schema ? jsonLdScript(schema) : "";
}

function faqSchemaBlock(entries) {
  const schema = faqSchema(entries);
  return schema ? jsonLdScript(schema) : "";
}

/**
 * "MAÇ SONUÇLARI" AİLESİNİN SSS METİNLERİ.
 *
 * mac-sonuclari.html, iddaa-sonuclari.html, bahis-sonuclari.html ve
 * canli-mac-sonuclari.html "iddaa sonuçları", "bahis sonuçları", "maç
 * sonuçları" aramalarını karşılar ama HİÇBİRİ bahis oynatmaz: cevaplar
 * yalnızca sonucun nasıl doğrulandığını ve ne zaman yayımlandığını anlatır.
 * Metin sayfada GÖRÜNENLE birebir aynı olmak zorunda (services/matchSchema.js
 * → faqSchema yorumu); ayrışırsa Google için "sayfa ile eşleşmiyor" demektir.
 */
const RESULTS_FAQ = {
  macSonuclari: [
    { question: "Maç sonuçları ne zaman güncellenir?", answer: "Bir karşılaşma bittiği ve iki takımın skoru doğrulandığı anda sonuç listeye eklenir; doğrulama bekleyen maçlar bu sayfada gösterilmez." },
    { question: "Süper Lig ve Türk takımlarının sonuçları öncelikli mi?", answer: "Evet, Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor ve diğer Süper Lig takımlarının sonuçları listede öne çıkarılır." },
    { question: "Canlı oynanan bir maç bu sayfada görünür mü?", answer: "Evet, oynanmakta olan maçların anlık skoru sayfanın üst kısmında canlı olarak güncellenir; maç bittiğinde doğrulanmış sonuç bölümüne taşınır." }
  ],
  iddaaSonuclari: [
    { question: "Bu sayfada iddaa kuponu veya oran var mı?", answer: "Hayır; bu sayfa bahis oynatmaz, oran veya tahmin önerisi sunmaz. İddaa sonucu aramalarında ihtiyaç duyulan gerçek maç skorlarını resmî kaynaklardan doğrulanmış hâliyle listeler." },
    { question: "Sonuçlar hangi kaynaktan doğrulanıyor?", answer: "Skorlar sağlayıcı verisi ve editoryal kontrolden geçtikten sonra yayımlanır; doğrulanmamış skor hiçbir zaman gösterilmez." },
    { question: "Süper Lig maçları önce mi listelenir?", answer: "Evet, Türk takımlarının ve Süper Lig karşılaşmalarının sonuçları listede öncelikli olarak gösterilir." },
    { question: "Canlı maç sonucu bu sayfada anlık güncellenir mi?", answer: "Evet, oynanmakta olan maçların skoru üst bölümde canlı olarak güncellenir; maç bitince doğrulanmış sonuç listesine geçer." }
  ],
  bahisSonuclari: [
    { question: "Bu sayfada bahis oranı veya kuponu var mı?", answer: "Hayır; bu sayfa bahis oynatmaz, oran veya tahmin önerisi sunmaz. Yalnızca resmî kaynaklardan doğrulanmış futbol maç sonuçlarını listeler." },
    { question: "Sonuçlar ne zaman yayımlanır?", answer: "Maç bittiği ve skor doğrulandığı anda listeye eklenir; doğrulama süreci tamamlanmadan hiçbir sonuç yayımlanmaz." },
    { question: "Hangi ligler kapsanıyor?", answer: "Süper Lig ve Türk takımlarının Avrupa kupaları önceliklidir; Avrupa'nın büyük liglerindeki sonuçlar da aynı sayfada listelenir." },
    { question: "Canlı maçlar da bu sayfada mı?", answer: "Evet, oynanmakta olan maçların anlık skoru sayfanın üst kısmında canlı olarak güncellenir." }
  ],
  canliMacSonuclari: [
    { question: "Canlı maç sonuçları ne sıklıkla güncelleniyor?", answer: "Oynanmakta olan maçların skoru sayfa açıkken otomatik olarak güncellenir; maç bittiğinde doğrulanmış sonuç bölümüne taşınır." },
    { question: "Şu anda canlı maç yoksa sayfa boş mu kalır?", answer: "Hayır; canlı maç yokken bugünün tamamlanmış sonuçları ve yaklaşan karşılaşmalar aynı sayfada gösterilmeye devam eder." },
    { question: "Süper Lig maçları öncelikli mi gösteriliyor?", answer: "Evet, Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor ve diğer Süper Lig takımlarının maçları listede öne çıkar." }
  ],
  canliMaclar: [
    { question: "Bu sayfada biten maçların sonuçları var mı?", answer: "Hayır; bu sayfa yalnızca şu anda oynanan canlı maçları ve bugün oynanacak maçları listeler. Biten maçların doğrulanmış sonuçları için maç sonuçları sayfasına bakın." },
    { question: "Şu anda canlı maç yoksa sayfa boş mu kalır?", answer: "Hayır; canlı maç yokken bugünün henüz oynanacak maçları aynı sayfada gösterilmeye devam eder." },
    { question: "Süper Lig maçları öncelikli mi gösteriliyor?", answer: "Evet, Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor ve diğer Süper Lig takımlarının maçları listede öne çıkar." }
  ]
};

writePage("mac-sonuclari.html", {
  "verified-results": verifiedResultCards(),
  "live-score": resultsLiveSection(),
  "matches-page": resultsUpcomingSection()
}, fixtureFreshness, {
  "results-schema": matchListSchemaBlock(verifiedResultMatches(), "Doğrulanmış maç sonuçları"),
  "results-faq": faqSectionHtml(RESULTS_FAQ.macSonuclari, "Maç sonuçları hakkında sık sorulanlar"),
  "results-faq-schema": faqSchemaBlock(RESULTS_FAQ.macSonuclari)
});

writePage("iddaa-sonuclari.html", {
  "verified-results": verifiedResultCards(),
  "live-score": resultsLiveSection(),
  "matches-page": resultsUpcomingSection()
}, fixtureFreshness, {
  "results-schema": matchListSchemaBlock(verifiedResultMatches(), "İddaa sonucu aranan doğrulanmış maç sonuçları"),
  "results-faq": faqSectionHtml(RESULTS_FAQ.iddaaSonuclari, "İddaa sonuçları hakkında sık sorulanlar"),
  "results-faq-schema": faqSchemaBlock(RESULTS_FAQ.iddaaSonuclari)
});

writePage("bahis-sonuclari.html", {
  "verified-results": verifiedResultCards(),
  "live-score": resultsLiveSection(),
  "matches-page": resultsUpcomingSection()
}, fixtureFreshness, {
  "results-schema": matchListSchemaBlock(verifiedResultMatches(), "Bahis sonucu aranan doğrulanmış maç sonuçları"),
  "results-faq": faqSectionHtml(RESULTS_FAQ.bahisSonuclari, "Bahis sonuçları hakkında sık sorulanlar"),
  "results-faq-schema": faqSchemaBlock(RESULTS_FAQ.bahisSonuclari)
});

writePage("canli-mac-sonuclari.html", {
  "verified-results": verifiedResultCards(),
  "live-score": resultsLiveSection(),
  "matches-page": resultsUpcomingSection()
}, fixtureFreshness, {
  "results-schema": matchListSchemaBlock(verifiedResultMatches(), "Canlı ve doğrulanmış maç sonuçları"),
  "results-faq": faqSectionHtml(RESULTS_FAQ.canliMacSonuclari, "Canlı maç sonuçları hakkında sık sorulanlar"),
  "results-faq-schema": faqSchemaBlock(RESULTS_FAQ.canliMacSonuclari)
});

/**
 * "/canli-maclar" — YALNIZCA canlı ve bugünün maçları, BİTMİŞ maç YOK.
 * Bilerek `verified-results` hedefi hiç yazılmıyor: sayfa "canlı maç sonuçları"
 * (canli-mac-sonuclari.html) ile aynı içeriği tekrarlamasın diye kapsamı dar
 * tutuluyor — kapsam ayrımı "şu an oynanan + bugün oynanacak", bitmiş
 * karşılaşmalar değil.
 */
writePage("canli-maclar.html", {
  "live-score": resultsLiveSection(),
  "matches-page": resultsUpcomingSection()
}, fixtureFreshness, {
  "results-schema": matchListSchemaBlock(calendarProgramMatches(MATCH_LIST_INITIAL), "Canlı maçlar ve bugünün maçları"),
  "results-faq": faqSectionHtml(RESULTS_FAQ.canliMaclar, "Canlı maçlar hakkında sık sorulanlar"),
  "results-faq-schema": faqSchemaBlock(RESULTS_FAQ.canliMaclar)
});

// Haberler sayfası: kayan manşet + akış + arşiv (scripts/lib/newsHub.mjs).
writePage("haberler.html", {}, fixtureFreshness, { "news-hub": newsHubHtml({ items: newsHubItems(), matches: newsHubMatches(), root }) });

/**
 * "Bugünün Maçları" sayfasının statik hâli: liste + SSS + yapılandırılmış
 * veri. Üçü de AYNI maç listesinden üretilir; SSS'in cevabı ile ekrandaki
 * liste ayrışamaz, `SportsEvent` düğümleri de basılan sırayı izler.
 */
const matchProgramPage = matchProgramPageCards();
// Gün adı LİSTENİN gününden gelir, "bugün"den değil: derleme bir gün eski
// kaldığında "bugün 25 maç var" bir yalana dönüşür, tarihli cümle ise
// yalnızca geçmişe düşer.
const matchProgramDateLabel = matchProgramPage.day
  ? longDateLabel(`${matchProgramPage.day}T12:00:00+03:00`)
  : "";
const matchProgramFaqEntries = matchProgramFaq(matchProgramPage.dayMatches, {
  dateLabel: matchProgramDateLabel
});

writePage("bugunun-maclari.html", {
  "matches-page": matchProgramPage.html || emptyMatchState("today"),
  "matchday-summary": matchdaySummaryState()
}, fixtureFreshness, {
  "today-faq": faqSectionHtml(
    matchProgramFaqEntries,
    matchProgramDateLabel ? `${matchProgramDateLabel} maçları hakkında sık sorulanlar` : "Sık sorulanlar",
    matchProgramPage.day
  ),
  "today-schema": [
    matchListSchema(matchProgramPage.matches, {
      name: "Bugünün futbol maçları",
      // `url` YALNIZCA maçın kalıcı, dizine açık bir sayfası varsa yazılır.
      // `mac-detay.html` `noindex,follow`; onu etkinliğin adresi diye vermek
      // makineye var olmayan bir hedef göstermek olurdu.
      urlFor: (match) => (match && (match.matchPage || match.analysisPage) ? matchDetailPath(match) : "")
    }),
    faqSchema(matchProgramFaqEntries)
  ].filter(Boolean).map(jsonLdScript).join("\n")
});

const championsLeagueToday = programMatchPool().filter((match) => match.competitionId === "sampiyonlar-ligi");
writePage("mac-merkezi.html", {}, fixtureFreshness, {
  "match-center-ucl": championsLeagueToday.length
    ? `<section class="section" aria-labelledby="match-center-ucl-title"><div class="section-head"><div class="section-title"><h2 id="match-center-ucl-title">Bugünün Şampiyonlar Ligi maçları</h2></div></div>${sharedLeagueMatchGroup({
      league: "UEFA Şampiyonlar Ligi",
      countLabel: `${championsLeagueToday.length} maç`,
      cardsHtml: orderMatchProgram(withRelevance(championsLeagueToday))
        .map((match) => programFixtureCard(match, istanbulToday())).join("")
    })}</section>`
    : ""
});

writePage("canli-skor.html", {
  // Canlı maç yokken de günün sonuçları görünsün: sayfa eskiden yalnızca
  // "canlı maç yok" diyordu ve o günün oynanmış maçları hiç listelenmiyordu.
  "live-score": liveScoreProgramState()
}, fixtureFreshness, {
  "live-schema": matchListSchemaBlock(calendarProgramMatches(MATCH_LIST_INITIAL), "Canlı ve günün maçları")
});

writePage("puan-durumu.html", {
  standings: staticStandingRows()
}, teamFreshness, {
  "standings-stamp": superLigStandingsStamp("tr")
});

writePage("momentum.html", {
  momentum: staticMomentumRows(),
  "momentum-signals": (signals.momentumSignals || []).map((signal) => `<article class="card" data-card="momentum-signal"><span class="card-kicker">${escapeHtml(signal.label)}</span><h2>${escapeHtml(signal.title)}</h2><p>${escapeHtml(signal.description)}</p></article>`).join("")
}, teamFreshness);

writePage("takimlar.html", {
  "teams-page": topTeams.map(staticTeamCard).join("")
}, teamFreshness);

writePage("oyuncu-radari.html", {
  "players-page": trendPlayerSlot(6)
}, playerFreshness);

writePage("mac-detay.html", {
  "match-detail": `<article class="card match-detail-card"><span class="card-kicker">Süper Lig fikstürü</span><h2>Maç öncesi analiz sayfasını seç</h2><p>Onaylı eşleşmelerin form, kadro durumu ve radar puanı aynı kalıcı sayfada yer alır.</p><div class="match-empty-actions">${topFixtures.map((match) => `<a class="detail-link" href="./mac/${escapeHtml(matchSlug(match))}.html">${escapeHtml(match.homeTeam)} - ${escapeHtml(match.awayTeam)}</a>`).join("")}</div></article>`
}, fixtureFreshness);

writePage("super-lig-fikstur.html", {
  "super-lig-fixtures": `<section class="fixture-overview">${(fixtures.watchList || []).map((item) => `<article class="metric-tile"><strong>${escapeHtml(item.value)}</strong><span>${escapeHtml(item.label)}</span></article>`).join("")}</section>${fixtureSourceNoteHtml()}<section class="fixture-rounds">${fixtureRounds()}</section>`
}, fixtureFreshness);

for (const file of noindexShellPages) {
  const pagesArg = process.argv.find(arg => arg.startsWith("--pages="));
  if (pagesArg && !pagesArg.slice(8).split(",").includes(file)) continue;
  const sourcePath = path.join(root, file);
  if (!fs.existsSync(sourcePath)) continue;
  const html = updateRobotsDirective(fs.readFileSync(sourcePath, "utf8"), file);
  writeGeneratedFile(sourcePath, html);
  writeGeneratedFile(path.join(root, "public", file), html);
}

console.log("Prerendered critical page fallbacks");
