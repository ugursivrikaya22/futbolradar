// Dün 23:00'te başlayan maç gece yarısından sonra da canlı görünmeli.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { istanbulDay, isDisplayableLive } = require("../services/matchStatus");
const { overlayLiveScore } = require("../services/liveDetailOverlay");

const now = Date.parse("2026-12-27T00:05:00+03:00");
const live = { id: "1557535", providerId: "1557535", providerLeagueId: "39", competitionId: "premier-league", homeTeam: "Newcastle", awayTeam: "Manchester City", kickoff: "2026-12-26T23:00:00+03:00", status: "HALFTIME", providerStatus: "HT", minute: 45, score: { home: 1, away: 2 }, fetchedAt: new Date(now).toISOString() };
const ended = { ...live, id: "2", providerId: "2", status: "FINISHED", providerStatus: "FT" };
const frozen = { ...live, id: "3", providerId: "3", fetchedAt: new Date(now - 3600000).toISOString() };
const next = { ...live, id: "4", providerId: "4", homeTeam: "Coventry", awayTeam: "Chelsea", kickoff: "2026-12-27T17:00:00+03:00", status: "SCHEDULED", providerStatus: "NS", score: { home: null, away: null } };

const app = fs.readFileSync("app.js", "utf8");
const extract = (name) => app.match(new RegExp(`  function ${name}\\([\\s\\S]*?\\n  \\}`))[0];
const context = vm.createContext({
  URLSearchParams, window: { location: { search: "" } },
  todayInIstanbul: () => "2026-12-27", matchDateValue: (m) => istanbulDay(m.kickoff), istanbulDayOf: istanbulDay,
  matchCompetitionMatches: () => true, isTurkishMatch: () => false,
  LiveGuard: { isLive: (m) => isDisplayableLive(m, { nowMs: now }) },
  featuredIsLiveMatch: (m) => isDisplayableLive(m, { nowMs: now }), isLiveMatch: (m) => isDisplayableLive(m, { nowMs: now })
});
vm.runInContext([extract("filterFallbackData"), extract("isLiveMatchInFutbolRadarScope"), app.match(/\/\/ today-match-card-selection:start([\s\S]*?)\/\/ today-match-card-selection:end/)[1]].join("\n"), context);
context.rows = [live, ended, frozen, next];
context.now = now;
const ids = (code) => Array.from(vm.runInContext(code, context), (m) => m.id);
assert.deepEqual(ids('filterFallbackData("matches", rows)'), ["1557535", "4"], "canlı maç kalır; dünün biten ve donmuş kaydı girmez");
assert.deepEqual(ids("selectTodayMatchCards(rows, { nowMs: now })"), ["1557535", "4"]);
context.live = live; context.base = [next];
assert.equal(vm.runInContext("isLiveMatchInFutbolRadarScope(live, base)", context), true);
context.window.location.search = "?date=2026-12-28";
assert.deepEqual(ids('filterFallbackData("matches", rows)'), [], "başka gün istenince taşınmaz");

// Maç sayfası: kimliksiz kayıt canlı listeden skor alır, ek detay isteği açılmaz.
const detail = { id: "newcastle-manchester-city-2026-12-26", homeTeam: "Newcastle", awayTeam: "Manchester City", kickoff: live.kickoff, status: "SCHEDULED", providerStatus: "TIMED", score: { home: null, away: null }, events: [] };
const slugOf = (m) => `${m.homeTeam}-${m.awayTeam}`;
const calls = [];
const provider = (responses) => ({ getMatches: async (query) => { calls.push(query); return responses[query.live ? "live" : "day"] || []; } });
const seen = await overlayLiveScore(detail, provider({ live: [live] }), { nowMs: now, slugOf });
assert.deepEqual([seen.id, seen.status, seen.minute, seen.score.home, seen.score.away], [detail.id, "HALFTIME", 45, 1, 2]);
assert.deepEqual(calls, [{ live: true }]);
const after = await overlayLiveScore(detail, provider({ day: [ended] }), { nowMs: now + 3600000, slugOf });
assert.equal(after.status, "FINISHED", "canlı akıştan düşen maç günün listesinden sonuçlanır");
assert.equal(await overlayLiveScore(detail, provider({ live: [{ ...live, homeTeam: "Leeds" }] }), { nowMs: now, slugOf }), detail, "başka maçın skoru yazılmaz");
assert.equal(await overlayLiveScore(detail, provider({ live: [{ ...live, score: { home: null, away: null } }] }), { nowMs: now, slugOf }), detail);
calls.length = 0;
await overlayLiveScore(detail, provider({}), { nowMs: Date.parse("2026-12-26T12:00:00+03:00"), slugOf });
assert.equal(calls.length, 0, "başlamamış maç için istek açılmaz");
console.log("PASS live-after-midnight");
