import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const { dailyPagePriority, fixturePriority } = require("../services/dailyFixturePriority");
const league = (providerLeagueId, homeTeam = "European Club", awayTeam = "Visiting Club") => ({ providerLeagueId, homeTeam, awayTeam });
const byFile = (file) => {
  const text = readFileSync(new URL(file, import.meta.url), "utf8");
  const start = text.indexOf("  function dailyListRank");
  assert.notEqual(start, -1, file + " has daily view rules");
  const end = text.indexOf("\n  function ", text.indexOf("\n  function dailyListChannel", start) + 3);
  return runInNewContext(text.slice(start, end) + "\n({ dailyListRank, dailyListVerified, dailyListChannel })");
};
const clients = [byFile("../app.js"), byFile("../daily-fixtures-en.js")];
const required = [203, 2, 3, 848, 39, 140, 135, 78, 61];
assert.deepEqual(required.map((id) => dailyPagePriority(league(id))), [0, 2, 3, 4, 5, 6, 7, 8, 9]);
for (const id of [2, 3, 848]) assert.equal(dailyPagePriority(league(id, "Galatasaray")), 1);
assert.equal(dailyPagePriority(league(848, "Inter Turku")), 4);
assert.equal(fixturePriority(league(204)), 1, "existing homepage priority remains");
assert.ok(dailyPagePriority(league(204)) >= 10);
assert.ok(dailyPagePriority({ ...league(186), league: "Ligue 1", competitionId: "ligue-1" }) >= 10, "same-named overseas league");

const today = "2026-11-30";
// Official schedules: legaseriea.it (Round 12), laliga.com (Round 14),
// ekstraklasa.org (Round 16). Lech Poznań played on 29 Nov, not today.
const example = [
  { ...league(135, "Cagliari", "AC Milan"), kickoff: today + "T22:45:00+03:00" },
  { ...league(140, "Espanyol", "Getafe"), kickoff: today + "T23:00:00+03:00" },
  { ...league(135, "Lecce", "Atalanta"), kickoff: today + "T20:30:00+03:00" },
  { ...league(203, "Beşiktaş", "Galatasaray"), kickoff: today + "T21:00:00+03:00" },
  { ...league(106, "Lech Poznań", "Pogoń Szczecin"), kickoff: "2026-11-29T16:45:00+03:00" },
];
const dayInIstanbul = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
for (const client of clients) {
  const sorted = example.filter((row) => dayInIstanbul.format(new Date(row.kickoff)) === today)
    .map((row) => ({ ...row, dailyPagePriority: dailyPagePriority(row) }))
    .sort((a, b) => client.dailyListRank(a) - client.dailyListRank(b) || Date.parse(a.kickoff) - Date.parse(b.kickoff));
  assert.deepEqual(sorted.map((row) => row.homeTeam), ["Beşiktaş", "Espanyol", "Lecce", "Cagliari"]);
  const channel = { broadcast: { turkey: "beIN SPORTS 1" }, broadcastSourceUrl: "https://www.beinsports.com.tr/fixture", broadcastVerifiedAt: "2026-11-29T06:10:00Z" };
  assert.equal(client.dailyListChannel(channel), "beIN SPORTS 1");
  assert.equal(client.dailyListChannel({ ...channel, broadcastVerifiedAt: null }), "");
  assert.equal(client.dailyListChannel({ ...channel, broadcastSourceUrl: null }), "");
  assert.equal(client.dailyListVerified({ needsReview: true }), false);
  assert.equal(client.dailyListVerified({ dataStatus: "mock_needs_verification" }), false);
  assert.equal(client.dailyListVerified({ dataStatus: "provider", needsReview: false }), true);
}
assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /Kanal açıklanmadı/);
assert.match(readFileSync(new URL("../daily-fixtures-en.js", import.meta.url), "utf8"), /Channel not announced/);
assert.match(readFileSync(new URL("../bugunun-maclari.html", import.meta.url), "utf8"), /data-competition-filter="konferans-ligi"/);
console.log("PASS: TR/EN ranking, five leagues, three cups, Turkish clubs, verified TV, and 30 November fixture acceptance.");
