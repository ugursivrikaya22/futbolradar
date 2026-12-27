// Kapalı duran dış kaynak kodunu sahte ağ ile sınar (bkz. scripts/lib/dormantProvidersForTest.mjs).
import "./lib/dormantProvidersForTest.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const utils = require("../api/_utils");
const footballData = require("../services/providers/footballProvider");
const apiFootball = require("../services/providers/apiFootballProvider");
const { clearProviderCache, DEFAULT_TTLS } = require("../services/providerCache");
const providers = require("../services/providers");
const competitionCatalog = require("../services/competitionCatalog");
const playersHandler = require("../api/players");
const matchesHandler = require("../api/matches");
const standingsHandler = require("../api/standings");
const mockProvider = require("../services/providers/mockProvider");
const { resetProviderHealth } = require("../services/liveDataService");

function fakeResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return payload;
    },
    end(payload) {
      this.payload = JSON.parse(payload);
      return this.payload;
    }
  };
}

function testQuerySanitizing() {
  const tooMany = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`param-${index}`, "x".repeat(300)]));
  const sanitized = utils.sanitizeQuery(tooMany);
  assert.equal(Object.keys(sanitized).length, 24);
  assert.equal(sanitized["param-0"].length, 160);
  assert.equal(utils.sanitizeQuery({ team: ["Galatasaray", "Fenerbahce"] }).team, "Galatasaray");
}

async function testHeadRequestSupport() {
  // HEAD, izleme araçlarının ve CDN ön kontrollerinin varsayılan yöntemi.
  const head = fakeResponse();
  await matchesHandler({
    method: "HEAD",
    url: "/api/matches?date=2026-07-23",
    headers: { "x-forwarded-for": "203.0.113.61" }
  }, head);
  assert.equal(head.statusCode, 200);
  assert.equal(head.headers["cdn-cache-control"], "no-store");

  const post = fakeResponse();
  await matchesHandler({
    method: "POST",
    url: "/api/matches",
    headers: { "x-forwarded-for": "203.0.113.62" }
  }, post);
  assert.equal(post.statusCode, 405);
  assert.equal(post.payload.error.code, "METHOD_NOT_ALLOWED");
}

function testCachePolicies() {
  assert.equal(utils.cacheControlFor("matches").cdn, "public, s-maxage=60, stale-while-revalidate=180");
  assert.equal(utils.cacheControlFor("players").cdn, "public, s-maxage=3600, stale-while-revalidate=21600");
  assert.equal(utils.cacheControlFor("health").cdn, "no-store");
}

function testRateLimit() {
  const request = { url: "/api/test-rate-limit", headers: { "x-forwarded-for": "203.0.113.8" } };
  assert.equal(utils.enforceRateLimit(request, fakeResponse(), { limit: 2, windowMs: 60000 }), false);
  assert.equal(utils.enforceRateLimit(request, fakeResponse(), { limit: 2, windowMs: 60000 }), false);
  const blocked = fakeResponse();
  assert.equal(utils.enforceRateLimit(request, blocked, { limit: 2, windowMs: 60000 }), true);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.payload.error.code, "RATE_LIMITED");
  assert.equal(blocked.headers["retry-after"], "60");
}

function testResponseFreshness() {
  const unknown = utils.successResponse([], "test");
  assert.equal(unknown.updatedAt, null);
  assert.ok(!Number.isNaN(Date.parse(unknown.responseAt)));

  const known = utils.successResponse([{ fetchedAt: "2026-07-12T09:00:00Z" }], "test");
  assert.equal(known.updatedAt, "2026-07-12T09:00:00.000Z");

  const failed = utils.errorResponse("Provider failed", "PROVIDER_ERROR");
  assert.equal(failed.updatedAt, null);
  assert.equal(failed.error.code, "PROVIDER_ERROR");
}

function testUnknownProviderValues() {
  const footballDataStanding = footballData.normalizeLiveStanding({ team: { id: 1, name: "Test SK" } });
  assert.equal(footballDataStanding.points, null);
  assert.equal(footballDataStanding.played, null);
  assert.equal(footballDataStanding.goalDifference, null);

  const zeroStanding = footballData.normalizeLiveStanding({
    team: { id: 2, name: "Yeni SK" },
    position: 1,
    playedGames: 0,
    won: 0,
    draw: 0,
    lost: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    points: 0
  });
  assert.equal(zeroStanding.points, 0);
  assert.equal(zeroStanding.goalDifference, 0);

  const apiFootballStanding = apiFootball.normalizeStandingRow({ team: { id: 3, name: "Eksik SK" } }, "Super Lig");
  assert.equal(apiFootballStanding.points, null);
  assert.equal(apiFootballStanding.goalsFor, null);

  const apiFootballPlayer = apiFootball.normalizePlayer({ player: { id: 4, name: "Eksik Oyuncu" } });
  assert.equal(apiFootballPlayer.minutesPlayed, null);
  assert.equal(apiFootballPlayer.goals, null);
  assert.equal(apiFootballPlayer.lastSyncedAt, null);
}

function testCompetitionCatalog() {
  // Sürüklenme kapısı; 24. kayıt UEFA Uluslar Ligi (docs/milli-takim.md), 25. Turkcell Süper Kupa.
  assert.equal(competitionCatalog.competitions.length, 25);
  assert.equal(competitionCatalog.providerLeagueValue("premier-league", "api-football"), 39);
  assert.equal(competitionCatalog.providerLeagueValue("sampiyonlar-ligi", "football-data"), "CL");
  assert.equal(competitionCatalog.providerLeagueValue("avrupa-ligi", "api-football"), 3);
  assert.equal(competitionCatalog.providerLeagueValue("avrupa-ligi", "football-data"), null);
  assert.equal(competitionCatalog.providerLeagueValue("all", "api-football"), "");
  assert.equal(competitionCatalog.matchesCompetition("UEFA Champions League", "sampiyonlar-ligi"), true);
  assert.equal(competitionCatalog.matchesCompetition("English Premier League", "premier-league"), true);
  assert.equal(competitionCatalog.matchesCompetition("Campeonato Brasileiro Série A", "serie-a"), false);

  const liveFixture = apiFootball.normalizeFixture({
    fixture: { id: 10, date: "2026-07-16T20:00:00+03:00", status: { short: "2H" } },
    league: { name: "UEFA Champions League" },
    teams: { home: { name: "Ev" }, away: { name: "Deplasman" } },
    goals: { home: 1, away: 0 }
  });
  assert.equal(liveFixture.status, "LIVE");
  assert.equal(liveFixture.live, true);
  assert.equal(liveFixture.providerStatus, "2H");
}

function testMissingKeyFallback() {
  const envNames = [
    ...utils.API_KEY_ENV_NAMES,
    "APIFOOTBALL_API_KEY",
    "FOOTBALL_PRIMARY_PROVIDER",
    "FOOTBALL_MATCH_PROVIDER"
  ];
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));

  try {
    envNames.forEach((name) => delete process.env[name]);
    assert.equal(providers.getProvider("matches").name, "thesportsdb-daily");
    assert.equal(providers.getProvider("players").name, "mock");
  } finally {
    envNames.forEach((name) => {
      if (previous[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = previous[name];
      }
    });
  }
}

function testConfiguredProviderPreference() {
  const envNames = [
    ...utils.API_KEY_ENV_NAMES,
    "APIFOOTBALL_API_KEY",
    "FOOTBALL_PRIMARY_PROVIDER",
    "FOOTBALL_MATCH_PROVIDER"
  ];
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));

  try {
    envNames.forEach((name) => delete process.env[name]);
    process.env.APIFOOTBALL_API_KEY = "test-api-football-key";
    process.env.FOOTBALL_API_KEY = "test-football-data-key";

    assert.equal(providers.getProvider("matches").name, "api-football");
    assert.equal(providers.getProvider("standings").name, "api-football");
    assert.equal(providers.getProvider("match-detail").name, "api-football");

    process.env.FOOTBALL_MATCH_PROVIDER = "football-data";
    assert.equal(providers.getProvider("matches").name, "football-data");
  } finally {
    envNames.forEach((name) => {
      if (previous[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = previous[name];
      }
    });
  }
}

/**
 * Production teşhisinin bire bir kopyası: API-Football ücretsiz paketi
 * içinde bulunulan sezona erişim vermiyor. Eskiden bu tek hata
 * /api/matches yanıtını `ok:false` + boş listeye çeviriyor, "Bugünkü
 * Maçlar" sayfası da boş kalıyordu. Artık zincir bir sonraki sağlayıcıya
 * geçmeli ve kürasyonlu maçlarla 200/ok:true dönmeli.
 */
async function testPlanErrorFailsOverToCuratedData() {
  const envNames = [...utils.API_KEY_ENV_NAMES, "APIFOOTBALL_API_KEY", "FOOTBALL_PRIMARY_PROVIDER", "FOOTBALL_MATCH_PROVIDER"];
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const previousFetch = global.fetch;

  try {
    envNames.forEach((name) => delete process.env[name]);
    process.env.APIFOOTBALL_API_KEY = "test-free-plan-key";
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        get: "fixtures",
        errors: { plan: "Free plans do not have access to this season, try from 2022 to 2024." },
        results: 0,
        response: []
      })
    });

    const response = fakeResponse();
    await matchesHandler({
      method: "GET",
      url: "/api/matches?date=2026-07-23",
      headers: { "x-forwarded-for": "203.0.113.44" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.ok, true, "plan hatasi tum yaniti bosaltmamali");
    assert.ok(response.payload.data.length > 0, "kurasyonlu mac listesi devreye girmeli");
    assert.equal(response.payload.meta.degraded, true);
    assert.equal(response.payload.meta.provider, "mock");

    const apiFootballAttempt = response.payload.meta.attempts.find((attempt) => attempt.provider === "api-football");
    assert.equal(apiFootballAttempt.status, "error");
    assert.equal(apiFootballAttempt.code, "PROVIDER_PLAN_ERROR");
    assert.equal(apiFootballAttempt.permanent, true);

    assert.equal(apiFootballAttempt.detail, undefined, "saglayici hata govdesi varsayilan olarak kapali olmali");

    const serialized = JSON.stringify(response.payload);
    assert.ok(!serialized.includes("test-free-plan-key"), "teshis alani kimlik bilgisi sizdirmamali");

    // Kalıcı hatadan sonra aynı sağlayıcı kısa süre atlanmalı: her istekte
    // ölü sağlayıcıya gidip gecikme eklemenin ve kota harcamanın anlamı yok.
    const repeatResponse = fakeResponse();
    await matchesHandler({
      method: "GET",
      url: "/api/matches?date=2026-07-23",
      headers: { "x-forwarded-for": "203.0.113.46" }
    }, repeatResponse);
    const repeatAttempt = repeatResponse.payload.meta.attempts.find((attempt) => attempt.provider === "api-football");
    assert.equal(repeatAttempt.status, "skipped");
    assert.equal(repeatAttempt.code, "PROVIDER_TEMPORARILY_DISABLED");
    assert.ok(repeatResponse.payload.data.length > 0, "devre kesici acikken de mac listesi dolu kalmali");

    resetProviderHealth();

    // ?debug=1 ile sağlayıcının kendi hata metni görünür olmalı; operatör
    // sorunun anahtar mı, paket mi, sorgu mu olduğunu buradan ayırt eder.
    const debugResponse = fakeResponse();
    await matchesHandler({
      method: "GET",
      url: "/api/matches?date=2026-07-23&debug=1",
      headers: { "x-forwarded-for": "203.0.113.45" }
    }, debugResponse);
    const debugAttempt = debugResponse.payload.meta.attempts.find((attempt) => attempt.provider === "api-football");
    assert.match(debugAttempt.detail, /Free plans do not have access to this season/);
    assert.ok(!JSON.stringify(debugResponse.payload).includes("test-free-plan-key"));
  } finally {
    global.fetch = previousFetch;
    envNames.forEach((name) => {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    });
  }
}

function testProviderChainOrder() {
  const envNames = [...utils.API_KEY_ENV_NAMES, "APIFOOTBALL_API_KEY", "FOOTBALL_PRIMARY_PROVIDER", "FOOTBALL_MATCH_PROVIDER"];
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));

  try {
    envNames.forEach((name) => delete process.env[name]);
    process.env.APIFOOTBALL_API_KEY = "test-api-football-key";
    process.env.FOOTBALL_API_KEY = "test-football-data-key";

    assert.deepEqual(
      providers.getProviderChain("matches").map((provider) => provider.name),
      ["api-football", "football-data", "thesportsdb-daily", "mock"]
    );

    delete process.env.APIFOOTBALL_API_KEY;
    assert.deepEqual(
      providers.getProviderChain("matches").map((provider) => provider.name),
      ["football-data", "thesportsdb-daily", "mock"]
    );

    delete process.env.FOOTBALL_API_KEY;
    assert.deepEqual(providers.getProviderChain("matches").map((provider) => provider.name), ["thesportsdb-daily", "mock"]);
  } finally {
    envNames.forEach((name) => {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    });
  }
}

/**
 * Kürasyonlu veri seti bir gün geride kalabiliyor: 23 Temmuz'daki
 * Beşiktaş - Midtjylland maçı dosyada hâlâ "SCHEDULED" duruyordu.
 * Sağlayıcı takvimi maç durumunu ileri taşımalı, ama doğrulanmış bir
 * skoru asla ezmemeli.
 */
async function testCuratedAndCalendarMerge() {
  const finished = await mockProvider.getMatches({ date: "2026-07-23" });
  assert.equal(finished.length, 1);
  assert.equal(finished[0].status, "FINISHED");
  assert.equal(finished[0].score.home, 1);
  assert.equal(finished[0].score.away, 0);
  assert.ok(finished[0].analysisPage || finished[0].summary || finished[0].id, "editoryal alanlar korunmali");

  const today = await mockProvider.getMatches({ date: "2026-07-25" });
  assert.ok(today.length > 0, "fikstur takvimi bugunun maclarini saglamali");
  assert.ok(today.every((match) => match.homeTeam && match.awayTeam && match.league && match.kickoff));
}

/**
 * Saha bilgisinde sağlayıcı asla otorite değildir. Sezon öncesi kamp
 * maçlarında sağlayıcı ev sahibinin varsayılan stadyumunu döndürüyor ve bu,
 * doğrulanmış `country` alanıyla çelişiyor (Slovenya kampındaki Çaykur
 * Rizespor maçına Hırvatistan'daki Opus Arena gibi). Doğrulanmamış kayıt
 * yalnızca ayrı ve etiketli bir alanda taşınmalı.
 */
/**
 * Saha kuralının kendisi — canlı veriden BAĞIMSIZ, üç dalın hepsi.
 *
 * Kural canlı fikstür takvimindeki belirli bir hazırlık maçı üzerinden
 * sınanıyordu; o maç sağlayıcı penceresinden çıkınca test kırıldı. Sözleşme
 * artık sabit girdilerle doğrulanıyor, böylece koruma sağlayıcı verisi
 * değişse de yerinde kalıyor.
 */
function testVenueRuleIsDeterministic() {
  const resolve = mockProvider.resolveProviderVenue;

  // 1. Doğrulanmış saha ASLA ezilmez: tahmin hiç taşınmaz.
  assert.equal(resolve("Vodafone Park", "Opus Arena"), null,
    "doğrulanmış saha varken sağlayıcı tahmini taşınmamalı");
  assert.equal(resolve("Sportpark Juliana", "Stade du Tivoli"), null);

  // 2. Açıklanmamış saha tahminle DOLDURULMAZ; tahmin ayrı alana geçer.
  assert.equal(resolve("Açıklanmadı", "Opus Arena"), "Opus Arena",
    "açıklanmamış sahada tahmin ayrı alanda taşınmalı");
  assert.equal(resolve("", "Opus Arena"), "Opus Arena");
  assert.equal(resolve("TBD", "Opus Arena"), "Opus Arena");

  // 3. Tahmin yoksa uydurulmaz.
  assert.equal(resolve("Açıklanmadı", undefined), null);
  assert.equal(resolve("Açıklanmadı", ""), null);
}

async function testVenueAuthority() {
  const today = await mockProvider.getMatches({ date: "2026-07-25" });
  const byTeam = (name) => today.find((match) => `${match.homeTeam} ${match.awayTeam}`.includes(name));

  const camp = byTeam("Hull City");
  assert.ok(camp, "Konyaspor kamp maci listelenmeli");
  assert.equal(camp.venue, "Športni park Aluminij", "dogrulanmis saha saglayici tarafindan ezilmemeli");
  assert.equal(camp.providerVenue, undefined, "dogrulanmis saha varken saglayici kaydi tasinmaz");

  const undisclosed = byTeam("Osijek");
  assert.ok(undisclosed, "Caykur Rizespor maci listelenmeli");
  assert.equal(undisclosed.venue, "Açıklanmadı", "aciklanmamis saha tahminle doldurulmamali");

  // Sağlayıcı tahmini TAŞINIYORSA doğru etiketle taşınmalı. Tahminin VARLIĞI
  // burada şart koşulmuyor: tahmin, sağlayıcının eventsnext/eventslast
  // penceresinden çıkan bir hazırlık maçına bağlıydı ve maç pencereden
  // düşünce kayboldu — kural bozulmadığı hâlde test kırılıyordu. Kuralın
  // kendisi aşağıda sabit girdilerle sınanıyor.
  if (undisclosed.providerVenue !== undefined) {
    assert.equal(undisclosed.providerVenueStatus, "unverified",
      "sağlayıcı tahmini yalnızca doğrulanmamış etiketiyle taşınabilir");
    assert.notEqual(undisclosed.providerVenue, undisclosed.venue,
      "tahmin doğrulanmış alanın yerine geçmemeli");
  }

  // Saha birincil kaynaktan doğrulandığında sağlayıcı tahmini artık
  // taşınmaz. (Samsunspor - RAAL sahası RAAL'in resmî maç raporundan
  // Sportpark Juliana olarak teyit edildi; önceden "Açıklanmadı" idi.)
  const verifiedLater = byTeam("RAAL La Louvière");
  assert.ok(verifiedLater, "Samsunspor maci listelenmeli");
  assert.equal(verifiedLater.venue, "Sportpark Juliana");
  assert.equal(verifiedLater.providerVenue, undefined, "dogrulanmis saha varken saglayici tahmini eklenmez");
}

function testCuratedLeagueFilterUsesCatalog() {
  // "sampiyonlar-ligi" slug'ı "UEFA Şampiyonlar Ligi" satırıyla birebir
  // eşleşmediği için lig filtresi kürasyonlu veride hiç sonuç dönmüyordu.
  return Promise.all([
    mockProvider.getMatches({ date: "2026-07-21", league: "Şampiyonlar Ligi" }),
    mockProvider.getMatches({ date: "2026-07-24", league: "hazirlik-maci" })
  ]).then(([championsLeague, friendlies]) => {
    assert.equal(championsLeague.length, 1);
    assert.ok(friendlies.length > 0);
  });
}

/**
 * Production'da iki farklı APIFOOTBALL_* değişkeni doluydu: biri geçerli
 * biçimde 32 karakter, diğeri eksik kopyalanmış 31 karakter. Sistem
 * yalnızca öncelik listesindeki ilk ismi okuduğu için, doğru anahtar
 * ortamda dururken canlı veri tamamen kayboluyordu.
 */
async function testApiKeyCandidateRecovery() {
  const envNames = [...utils.APIFOOTBALL_API_KEY_ENV_NAMES];
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const previousFetch = global.fetch;
  const goodKey = "b".repeat(32);
  const brokenKey = "a".repeat(31);
  const usedKeys = [];

  try {
    envNames.forEach((name) => delete process.env[name]);
    process.env.APIFOOTBALL_API_KEY = brokenKey;
    process.env.API_FOOTBALL_API_KEY = goodKey;

    // Biçimi geçerli anahtar, ismi arkada olsa da önce denenmeli.
    assert.deepEqual(apiFootball.apiKeyCandidates(), [goodKey, brokenKey]);
    assert.equal(apiFootball.looksLikeApiKey(brokenKey), false);

    global.fetch = async (url, options) => {
      const key = options.headers["x-apisports-key"];
      usedKeys.push(key);
      if (key !== goodKey) {
        return { ok: true, status: 200, json: async () => ({ errors: { token: "Error/Missing application key." }, response: [] }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          errors: [],
          response: [{
            fixture: { id: 7, date: "2026-07-25T15:00:00+00:00", status: { short: "NS" } },
            league: { name: "Club Friendlies" },
            teams: { home: { name: "Ev" }, away: { name: "Dep" } },
            goals: { home: null, away: null }
          }]
        })
      };
    };

    const matches = await apiFootball.getMatches({ date: "2026-07-25" });
    assert.equal(matches.length, 1);
    assert.equal(usedKeys[0], goodKey, "gecerli bicimli anahtar once denenmeli");

    // ÖNBELLEK: aynı sorgu TTL içinde ağa HİÇ çıkmamalı — kota koruması.
    usedKeys.length = 0;
    await apiFootball.getMatches({ date: "2026-07-25" });
    assert.deepEqual(usedKeys, [], "aynı sorgu TTL içinde önbellekten dönmeli, kota harcamamalı");

    // Çalışan anahtar hatırlanmalı: önbellek temizlendikten sonra ikinci
    // istek TEK çağrıyla dönmeli (bozuk anahtar yeniden denenmemeli).
    clearProviderCache();
    usedKeys.length = 0;
    await apiFootball.getMatches({ date: "2026-07-25" });
    assert.deepEqual(usedKeys, [goodKey], "dogrulanan anahtar surec icinde hatirlanmali");
  } finally {
    global.fetch = previousFetch;
    envNames.forEach((name) => {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    });
  }
}

function testApiFootballErrorClassification() {
  assert.equal(
    apiFootball.classifyPayloadError(["Invalid application key"]).code,
    "PROVIDER_AUTH_ERROR"
  );
  assert.equal(
    apiFootball.classifyPayloadError(["You have reached the request limit"]).code,
    "PROVIDER_RATE_LIMIT"
  );
  assert.equal(
    apiFootball.classifyPayloadError(["Your subscription plan does not allow this endpoint"]).code,
    "PROVIDER_PLAN_ERROR"
  );
  assert.equal(
    apiFootball.classifyPayloadError(["No results for this season"]).code,
    "PROVIDER_DATA_UNAVAILABLE"
  );
  // Production'da dönen gerçek metin. "season" kelimesi yüzünden geçici
  // veri yokluğu sanılıp zincirin durmasına yol açmamalı.
  assert.equal(
    apiFootball.classifyPayloadError(["Free plans do not have access to this season, try from 2022 to 2024."]).code,
    "PROVIDER_PLAN_ERROR"
  );
  assert.equal(
    apiFootball.classifyPayloadError(["You are not subscribed to this API."]).code,
    "PROVIDER_PLAN_ERROR"
  );
  assert.equal(
    apiFootball.classifyPayloadError(["Your account is suspended, check on https://dashboard.api-football.com."]).code,
    "PROVIDER_ACCOUNT_SUSPENDED"
  );
}

function testSeasonDerivation() {
  // Avrupa sezonu temmuzda başlar: 2026-07-25 -> "2026", 2027-03-01 -> "2026".
  assert.equal(apiFootball.seasonForDate("2026-07-25"), "2026");
  assert.equal(apiFootball.seasonForDate("2026-12-31"), "2026");
  assert.equal(apiFootball.seasonForDate("2027-03-01"), "2026");
  assert.equal(apiFootball.seasonForDate("2027-08-01"), "2027");
}

function testLiveMatchDetailNormalization() {
  const match = {
    id: "99",
    homeTeam: "Ev SK",
    awayTeam: "Dep SK",
    live: true,
    score: { home: 1, away: 0 }
  };
  const lineups = apiFootball.normalizeFixtureLineups([
    {
      team: { name: "Ev SK" },
      formation: "4-2-3-1",
      startXI: [{ player: { name: "Oyuncu Bir" } }],
      substitutes: [{ player: { name: "Yedek Bir" } }]
    }
  ]);
  const events = apiFootball.normalizeFixtureEvents([
    {
      time: { elapsed: 37 },
      team: { name: "Ev SK" },
      player: { name: "Golcu" },
      assist: { name: "Asistci" },
      type: "Goal",
      detail: "Normal Goal"
    }
  ]);
  const statistics = apiFootball.normalizeFixtureStatistics([
    { team: { name: "Ev SK" }, statistics: [
      { type: "Ball Possession", value: "61%" },
      { type: "Total Shots", value: 12 },
      { type: "Shots on Goal", value: 5 },
      { type: "expected_goals", value: "1.42" }
    ] },
    { team: { name: "Dep SK" }, statistics: [
      { type: "Ball Possession", value: "39%" },
      { type: "Total Shots", value: 5 },
      { type: "Shots on Goal", value: 2 },
      { type: "expected_goals", value: "0.44" }
    ] }
  ], match);
  const analysis = apiFootball.buildLiveMatchAnalysis(match, statistics, events);

  assert.equal(lineups[0].players[0], "Oyuncu Bir");
  assert.equal(events[0].time, "37'");
  assert.equal(events[0].value, "Golcu · Asist: Asistci · Normal Goal");
  // Sağlayıcı "Ball Possession"/"61%" gönderiyor; kayda kanonik ad ve SAYI
  // girmeli. Eskiden ham hâliyle yazılıyordu ve analiz katmanı okuyamıyordu.
  const possession = statistics.find((item) => item.type === "Topla oynama");
  assert.ok(possession, "Ball Possession kanonik ada çevrilmeli");
  assert.equal(possession.home, 61);
  assert.equal(possession.away, 39);
  assert.equal(possession.unit, "%");
  const rawTypes = ["Ball Possession", "Total Shots", "Shots on Goal", "expected_goals"];
  assert.ok(!statistics.some((item) => rawTypes.includes(item.type)),
    "ham sağlayıcı tür adı kayda sızmamalı");
  const xg = statistics.find((item) => item.type === "Gol beklentisi (xG)");
  assert.equal(xg.home, 1.42, "metin xG değeri sayıya çevrilmeli");
  assert.equal(analysis.confidence, "Yüksek");
  assert.ok(analysis.signals.length >= 6);
  assert.match(analysis.summary, /Ev SK/);

  const eventDrivenAnalysis = apiFootball.buildLiveMatchAnalysis(match, [], apiFootball.normalizeFixtureEvents([
    {
      time: { elapsed: 37 },
      team: { name: "Ev SK" },
      player: { name: "Golcu" },
      type: "Goal",
      detail: "Normal Goal"
    },
    {
      time: { elapsed: 52 },
      team: { name: "Ev SK" },
      player: { name: "Savunmaci" },
      type: "Card",
      detail: "Red Card"
    }
  ]));
  assert.equal(eventDrivenAnalysis.confidence, "Orta");
  assert.ok(eventDrivenAnalysis.signals.some((signal) => signal.label === "Disiplin dengesi"));
  assert.ok(eventDrivenAnalysis.signals.some((signal) => signal.label === "Gol akışı"));
}

async function testDateOnlyLeagueFiltering() {
  const previousFetch = global.fetch;
  const previousKey = process.env.APIFOOTBALL_API_KEY;
  let requestedUrl = "";

  try {
    process.env.APIFOOTBALL_API_KEY = "test-api-football-key";
    global.fetch = async (url) => {
      requestedUrl = String(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          errors: [],
          response: [
            {
              fixture: { id: 1, date: "2026-07-22T18:00:00Z", status: { short: "2H" } },
              league: { name: "UEFA Champions League" },
              teams: { home: { name: "Ev" }, away: { name: "Dep" } },
              goals: { home: 1, away: 0 }
            },
            {
              fixture: { id: 2, date: "2026-07-22T19:00:00Z", status: { short: "NS" } },
              league: { name: "Premier League" },
              teams: { home: { name: "Home" }, away: { name: "Away" } },
              goals: { home: null, away: null }
            }
          ]
        })
      };
    };

    const matches = await apiFootball.getMatches({
      date: "2026-07-22",
      league: 2,
      requestedCompetition: "sampiyonlar-ligi"
    });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].league, "UEFA Champions League");
    assert.match(requestedUrl, /date=2026-07-22/);
    assert.ok(!requestedUrl.includes("league="));
    assert.ok(!requestedUrl.includes("season="));
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.APIFOOTBALL_API_KEY;
    else process.env.APIFOOTBALL_API_KEY = previousKey;
  }
}

async function testPlayerLeagueSlugFallback() {
  const response = fakeResponse();
  await playersHandler({
    method: "GET",
    url: "/api/players?league=super-lig",
    headers: { "x-forwarded-for": "203.0.113.81" }
  }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.ok, true);
  assert.ok(Array.isArray(response.payload.data));
  assert.ok(response.payload.data.length > 0);
  assert.ok(response.payload.data.every((player) => player.league === "Süper Lig"));
}

async function testFootballDataCompetitionFallback() {
  const previousFetch = global.fetch;
  const previousKey = process.env.FOOTBALL_API_KEY;
  const previousBaseUrl = process.env.FOOTBALL_API_BASE_URL;

  try {
    process.env.FOOTBALL_API_KEY = "test-key";
    process.env.FOOTBALL_API_BASE_URL = "https://provider.test/v4";
    global.fetch = async (url) => {
      const requestUrl = String(url);
      if (requestUrl.includes("/competitions/PL/matches")) {
        return { ok: false, status: 403, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          matches: [
            { id: 1, utcDate: "2026-05-24T15:00:00Z", status: "FINISHED", competition: { name: "Premier League" }, homeTeam: { name: "Home" }, awayTeam: { name: "Away" }, score: { fullTime: { home: 2, away: 1 } } },
            { id: 2, utcDate: "2026-05-24T18:00:00Z", status: "FINISHED", competition: { name: "Regional Test League" }, homeTeam: { name: "Other" }, awayTeam: { name: "Club" }, score: { fullTime: { home: 0, away: 0 } } }
          ]
        })
      };
    };

    const matches = await footballData.getMatches({ date: "2026-05-24", league: "PL", requestedCompetition: "premier-league" });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].league, "Premier League");
    assert.deepEqual(matches[0].score, { home: 2, away: 1 });

    // Turnuva belirtilmeyen istekte football-data abonelikteki her ligi
    // döndürüyor; katalog dışı ligler de günlük listede korunmalı.
    const unscoped = await footballData.getMatches({ date: "2026-05-24" });
    assert.deepEqual(unscoped.map((match) => match.league), ["Premier League", "Regional Test League"]);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.FOOTBALL_API_KEY;
    else process.env.FOOTBALL_API_KEY = previousKey;
    if (previousBaseUrl === undefined) delete process.env.FOOTBALL_API_BASE_URL;
    else process.env.FOOTBALL_API_BASE_URL = previousBaseUrl;
  }
}

testQuerySanitizing();
testCachePolicies();
testRateLimit();
testResponseFreshness();
testUnknownProviderValues();
testCompetitionCatalog();
testMissingKeyFallback();
testConfiguredProviderPreference();
testApiFootballErrorClassification();
testSeasonDerivation();
testProviderChainOrder();
testLiveMatchDetailNormalization();
await testPlayerLeagueSlugFallback();
await testDateOnlyLeagueFiltering();
await testFootballDataCompetitionFallback();
await testPlanErrorFailsOverToCuratedData();
await testCuratedAndCalendarMerge();
await testCuratedLeagueFilterUsesCatalog();
await testHeadRequestSupport();
await testApiKeyCandidateRecovery();
testVenueRuleIsDeterministic();
await testVenueAuthority();

/**
 * date=all tarih filtresini kapatan sözleşmedir: takım radarındaki fikstür
 * kartı tek bir güne değil, takımın tüm doğrulanmış maçlarına bakar. Bu
 * davranış sessizce geri alınırsa kart maçı olan takımlarda bile boşalır,
 * bu yüzden hem doğrulama katmanı hem sağlayıcı burada sınanır.
 */
async function testDateAllReturnsEveryMatch() {
  assert.equal(utils.validateDateParam("all"), null, "date=all kabul edilmeli");
  assert.equal(utils.validateDateParam("ALL"), null, "date=ALL büyük harfle de kabul edilmeli");
  assert.ok(utils.validateDateParam("yarin"), "geçersiz tarih hâlâ reddedilmeli");
  assert.equal(utils.validateDateParam("2026-07-23"), null, "geçerli tarih kabul edilmeli");

  const { mockProvider } = await import("../services/providers/index.js");
  const all = await mockProvider.getMatches({ date: "all" });
  const singleDay = await mockProvider.getMatches({ date: "2026-07-25" });

  assert.ok(all.length > singleDay.length, "date=all tek günden fazla maç döndürmeli");
  assert.ok(singleDay.length > 0, "tek gün filtresi çalışmaya devam etmeli");
  assert.ok(
    singleDay.every((match) => String(match.kickoff || "").slice(0, 10) === "2026-07-25"),
    "tek gün filtresi yalnızca o günü döndürmeli"
  );
}

await testDateAllReturnsEveryMatch();

/**
 * Maç yayın politikası — POLİTİKA DEĞİŞTİ.
 *
 * Eski kural eksik verili her maçı eliyordu ve okuyucu açısından sonuç maçın
 * HİÇ VAR OLMAMASIydı. Yeni kural iki soruyu ayırıyor: karşılaşma gerçek mi
 * (öyle değilse yayımlanmaz), ayrıntısı tam mı (değilse yayımlanır ama
 * "Veri bekleniyor" işaretlenir).
 *
 * Test bu ayrımı koruyor: uydurma fikstür hâlâ sızmamalı, ama verisi geç
 * gelen gerçek bir maç da sessizce kaybolmamalı.
 */
async function testMatchPublishingPolicy() {
  const { evaluateMatch, filterPublishable } = await import("../services/matchEligibility.js")
    .then((m) => m.default || m);

  const base = {
    id: "t", homeTeam: "A", awayTeam: "B", league: "Süper Lig",
    kickoff: "2026-07-26T20:00:00+03:00", status: "FINISHED",
    score: { home: 1, away: 0 }, source: "manual_verified", dataStatus: "verified"
  };
  const now = new Date("2026-07-26T23:00:00+03:00");

  const complete = evaluateMatch(base, { now });
  assert.equal(complete.eligible, true, "tam ve doğrulanmış maç geçmeli");
  assert.equal(complete.publishState, "complete", "eksiksiz maç complete olmalı");
  assert.equal(complete.gaps.length, 0, "eksiksiz maçta boşluk olmamalı");

  // --- Hâlâ ELENEN durumlar: karşılaşmanın gerçekliği şüpheli. ---

  assert.equal(
    evaluateMatch({ ...base, source: "mock" }, { now }).eligible, false,
    "onaylanmamış kaynak elenmeli — uydurma fikstür yayımlanmaz"
  );
  assert.equal(
    evaluateMatch({ ...base, homeTeam: "" }, { now }).eligible, false,
    "takımı olmayan kayıt elenmeli"
  );
  assert.equal(
    evaluateMatch({ ...base, kickoff: "bilinmiyor" }, { now }).eligible, false,
    "başlama saati okunamayan kayıt elenmeli"
  );

  // --- Artık ELENMEYEN durumlar: yayımlanır, eksiklik işaretlenir. ---

  const noScore = evaluateMatch({ ...base, score: { home: null, away: null } }, { now });
  assert.equal(noScore.eligible, true, "biten maç skorsuz diye gizlenmemeli");
  assert.equal(noScore.publishState, "awaiting-data");
  assert.ok(noScore.gaps.some((gap) => gap.field === "score"), "eksik skor boşluk olarak işaretlenmeli");

  const noLeague = evaluateMatch({ ...base, league: "" }, { now });
  assert.equal(noLeague.eligible, true, "turnuva adı eksik diye maç gizlenmemeli");
  assert.ok(noLeague.gaps.some((gap) => gap.field === "league"));

  const friendly = { ...base, competitionId: "hazirlik-maci", league: "Hazırlık Maçı" };
  const unverifiedFriendly = evaluateMatch({ ...friendly, dataStatus: "provider" }, { now });
  assert.equal(unverifiedFriendly.eligible, true, "doğrulanmamış hazırlık maçı da yayımlanmalı");
  assert.equal(unverifiedFriendly.publishState, "awaiting-data");
  assert.ok(unverifiedFriendly.gaps.some((gap) => gap.field === "verification"));

  assert.equal(
    evaluateMatch(friendly, { now }).publishState, "complete",
    "doğrulanmış hazırlık maçında boşluk kalmamalı"
  );

  // Başlama saati geçmiş ama hâlâ "başlayacak" diyen kayıt: gizlenmez,
  // sonucunun beklendiği söylenir.
  const wellAfterKickoff = new Date("2026-07-27T01:00:00+03:00");
  const stale = evaluateMatch({ ...base, status: "SCHEDULED", score: {} }, { now: wellAfterKickoff });
  assert.equal(stale.eligible, true, "saati geçmiş kayıt gizlenmemeli");
  assert.ok(stale.gaps.some((gap) => gap.label === "Sonuç bekleniyor"), "sonuç beklendiği söylenmeli");

  const during = evaluateMatch({ ...base, status: "SCHEDULED", score: {} }, { now: new Date("2026-07-26T21:00:00+03:00") });
  assert.equal(during.eligible, true, "maç sürerken kayıt yayımlanmalı");

  const { eligible, excluded, pending } = filterPublishable(
    [base, { ...base, id: "x", source: "mock" }, { ...base, id: "y", score: {} }],
    { now }
  );
  assert.equal(eligible.length, 2, "süzgeç yalnızca gerçekliği şüpheli olanı elemeli");
  assert.equal(excluded.length, 1, "süzgeç eleneni gerekçesiyle döndürmeli");
  assert.ok(excluded[0].reason, "eleme gerekçesi boş olmamalı");
  assert.equal(pending.length, 1, "eksik verili maç pending listesine düşmeli");
  assert.ok(pending[0].fields.includes("score"), "hangi alanın beklendiği bildirilmeli");

  // Yayımlanan kayıtlar durum bilgisini taşımalı; arayüz kendi kuralını uydurmasın.
  const annotated = eligible.find((match) => match.id === "y");
  assert.equal(annotated.publishState, "awaiting-data");
  assert.ok(annotated.awaitingFields.includes("score"));

  // Yayın yüzeylerinin tükettiği liste politikadan geçmiş olmalı.
  const provider = await import("../services/providers/mockProvider.js").then((m) => m.default || m);
  const published = provider.curatedMatches();
  const raw = provider.allCuratedMatchesUnfiltered();
  assert.ok(published.length <= raw.length, "yayımlanan liste ham listeden büyük olamaz");
  assert.ok(
    published.every((match) => evaluateMatch(match, { now: new Date(match.kickoff) }).eligible ||
      evaluateMatch(match).eligible),
    "yayımlanan her maç politikayı geçmeli"
  );
}

await testMatchPublishingPolicy();

function testFixtureDetailUsesLiveCacheTtl() {
  // mac-detay.html ve /api/live-latency tek fikstür kimliğiyle sorgular
  // (getMatchDetail -> getFixtures({ fixtureId })); bu yol günlük listenin
  // 60 sn TTL'ini almamalı, "matches-live"in 15 sn TTL'ini almalı — yoksa
  // canlı bir maçın detay sayfası sağlayıcı katmaninda bir dakikaya kadar
  // bayat kalır (bkz. cacheResourceFor'daki gerekçe).
  assert.equal(apiFootball.cacheResourceFor("/fixtures", { id: "123" }), "matches-live");
  assert.equal(apiFootball.cacheResourceFor("/fixtures", { live: "all" }), "matches-live");
  // Günün fikstür listesi (kimlik yok, canlı bayrağı yok) uzun TTL'de kalmalı.
  assert.equal(apiFootball.cacheResourceFor("/fixtures", { date: "2026-08-28" }), "matches");
  assert.ok(
    DEFAULT_TTLS["matches-live"] < DEFAULT_TTLS.matches,
    "matches-live TTL'i matches TTL'inden kısa olmalı"
  );
}

testFixtureDetailUsesLiveCacheTtl();

/**
 * /api/standings, services/standingsIntegrity.js:checkStandings'i hiç
 * çağırmıyordu — validateStandings yalnızca "team ve points var mı" diye
 * bakan bir şekil kontrolü, O=G+B+M / P=3G+B gibi aritmetik tutarsızlığı
 * yakalamıyor. Bu test yalnızca TELİN gerçekten takılı olduğunu doğruluyor;
 * checkStandings'in kendi kural testleri scripts/test-opening-week.mjs'te.
 */
async function testStandingsIntegrityIsWired() {
  const envNames = [...utils.API_KEY_ENV_NAMES, "APIFOOTBALL_API_KEY", "FOOTBALL_PRIMARY_PROVIDER"];
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  try {
    envNames.forEach((name) => delete process.env[name]);

    const response = fakeResponse();
    // Lig artık açıkça bildirilir; ligsiz istek bilerek reddediliyor
    // (bkz. testStandingsRequiresExplicitLeague).
    await standingsHandler({ method: "GET", url: "/api/standings?league=super-lig", headers: {} }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.ok, true);
    assert.ok(response.payload.meta, "yanit meta tasimali");
    assert.ok(response.payload.meta.integrity, "meta.integrity eklenmeli");
    assert.ok(Array.isArray(response.payload.meta.integrity.violations), "violations dizi olmali");
    // Kürasyonlu (mock) tablo zaten tutarlı olmalı — boş dizi, kapının
    // yanlışlıkla sağlam veriyi de işaretlemediğini gösteriyor.
    assert.equal(response.payload.meta.integrity.violations.length, 0, "kurasyonlu tablo ihlal içermemeli");
  } finally {
    envNames.forEach((name) => {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    });
  }
}

/**
 * LİG ZORUNLU — SÜPER LİG VARSAYILANI YOK.
 *
 * Uç nokta eskiden `league` gelmediğinde sessizce "super-lig" koyuyordu; bu,
 * ligini bildirmeyen her yüzeye (maç sayfası widget'ları dahil) Türkiye
 * Süper Lig tablosunu servis ediyordu. Yanlış ligin tablosunu göstermektense
 * açık hata dönmek doğrudur.
 */
async function testStandingsRequiresExplicitLeague() {
  const response = fakeResponse();
  await standingsHandler({ method: "GET", url: "/api/standings", headers: {} }, response);
  assert.equal(response.payload.ok, false, "ligsiz istek basarili sayilmamali");
  assert.equal(response.payload.error.code, "MISSING_LEAGUE");
  assert.equal(response.payload.data.length, 0, "ligsiz istekte tablo donmemeli");
}

await testStandingsRequiresExplicitLeague();
await testStandingsIntegrityIsWired();

console.log("FutbolRadar API resilience tests passed");
