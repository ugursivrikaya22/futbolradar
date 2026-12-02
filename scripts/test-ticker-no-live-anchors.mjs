/**
 * Haber bandı canlı skor sayfasına ÇAPA (#maç) vermez.
 *
 * canli-skor.html / en/live-football-scores.html maçları istemcide çizer;
 * statik sayfada maç çapası yoktur. Bantta "canli-skor.html#<maç>" gibi
 * bir bağlantı, derlemedeki bağlantı denetimini (audit-interaction-routes)
 * kırık çapa saydırıp Vercel dağıtımını durduruyordu (30 Kasım 2026:
 * Kudrivka–FC Kharkiv, Sardarapat–Ararat-Armenia).
 */
import assert from "node:assert/strict";
import { apiFootballScoreItems } from "./lib/worldFootballTicker.mjs";
import { resultTickerItem } from "./lib/tickerFeed.mjs";

const nowMs = Date.parse("2026-11-30T16:00:00Z");
const base = { source: "api-football", league: "Premier League", score: { home: 2, away: 1 } };
const matches = [
  { ...base, id: "biten-2026-11-30", homeTeam: "A", awayTeam: "B", status: "FINISHED", kickoff: "2026-11-30T11:00:00Z" },
  { ...base, id: "canli-2026-11-30", homeTeam: "C", awayTeam: "D", status: "LIVE", kickoff: "2026-11-30T15:00:00Z" }
];

for (const locale of ["tr", "en"]) {
  const items = apiFootballScoreItems(matches, { nowMs, locale });
  assert.equal(items.length, 2, `${locale}: iki skor satırı`);
  for (const item of items) assert.doesNotMatch(item.href, /#/, `${locale}: ${item.text} çapalı bağlantı: ${item.href}`);
  const finished = items.find((item) => item.text.includes("A 2-1 B"));
  assert.equal(finished.href, locale === "en" ? "en/results.html" : "mac-sonuclari.html");
}

const result = resultTickerItem({ id: "r", matchId: "biten-2026-11-30", home: "A", away: "B", homeScore: 1, awayScore: 0 });
assert.doesNotMatch(result.href, /#/, `sonuç satırı çapalı: ${result.href}`);

console.log("ticker-no-live-anchors OK");
