#!/usr/bin/env node
/** Oyuncunun lig sezonu TFF maç kâğıtlarından: sayım kuralları, eşleşme güvenliği, resmî gol krallığıyla uyum. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { buildTffSeasonIndex, tffSeasonFor, withOfficialSquadEvidence } = require("../services/tffPlayerSeason.js");
const { publicPlayerView } = require("../services/cardCredibility.js");
const { buildCareer } = require("../services/player360Service.js");
const { getPlayers } = require("../services/playerService.js");
const load = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

const eleven = (prefix) => Array.from({ length: 11 }, (_, i) => `${prefix}${"abcdefghijk"[i]} Oyuncu${"abcdefghijk"[i]}`);
const team = (name, players, substitutes = []) => ({ team: name, players, substitutes, startingDetails: players.map((p, i) => ({ name: p, number: i + 1 })), substituteDetails: substitutes.map((p, i) => ({ name: p, number: 20 + i })) });
const event = (time, club, type, detail, value) => ({ time, team: { name: club }, type, detail, value });
const amed = [...eleven("A").slice(0, 9), "Gift Emmanuel Orban", "Rayan,ny Raveloson"];
const index = buildTffSeasonIndex({ updatedAt: "2026-12-22T00:00:00+03:00", matches: { m: {
  id: "m", homeTeam: "Amed Sportif Faaliyetler", awayTeam: "Göztepe", kickoff: "2026-12-18T20:00:00+03:00", score: { home: 2, away: 1 },
  lineups: [team("Amed Sportif Faaliyetler", amed, ["Yedek Bir", "Yedek İki"]), team("Göztepe", eleven("G"))],
  events: [event("10'", "Amed Sportif Faaliyetler", "Goal", "Penalty", "Gift Emmanuel Orban · Penalty"),
    event("30'", "Amed Sportif Faaliyetler", "Goal", "Own Goal", "Ga Oyuncua · Own Goal"),
    event("60'", "Amed Sportif Faaliyetler", "subst", "Substitution", "Yedek Bir · Asist: Rayan,ny Raveloson · Substitution"),
    event("70'", "Göztepe", "Card", "Red Card", "Gb Oyuncub · Red Card")]
} } });
const orban = tffSeasonFor({ id: "x", name: "G. Orban", fullName: "Gift Orban", team: "Amed" }, index);
assert.deepEqual([orban.totals.appearances, orban.totals.goals, orban.totals.penalties, orban.totals.minutes], [1, 1, 1, 90], "ikinci ad eşleşmeyi bozmaz");
const minutes = (fullName, club) => tffSeasonFor({ id: "x", name: fullName, fullName, team: club }, index)?.totals.minutes;
assert.equal(minutes("Rayan,ny Raveloson", "Amed"), 60, "adında virgül olan oyuncu bölünmez");
assert.equal(minutes("Yedek Bir", "Amed"), 30);
assert.equal(minutes("Yedek İki", "Amed"), undefined, "oynamayan yedek maça sayılmaz");
assert.equal(minutes("Gb Oyuncub", "Göztepe"), 70, "kırmızı kart dakikayı keser");
assert.equal(tffSeasonFor({ id: "x", name: "Ga Oyuncua", fullName: "Ga Oyuncua", team: "Göztepe" }, index).totals.goals, 0, "kendi kalesine gol yazılmaz");
assert.equal(tffSeasonFor({ id: "x", name: "Gift Orban", fullName: "Gift Orban", team: "Göztepe" }, index), null, "başka kulüpte eşleşme yok");

// Gerçek veri: iki resmî TFF kaynağı (gol krallığı listesi ve maç kâğıtları) birbirini tutar.
const real = buildTffSeasonIndex(load("data/tff-match-details.json"), { leaders: load("data/league-leaders.json"), aliases: load("data/tff-player-aliases.json"), departures: load("data/player-departures.json") });
const players = getPlayers(load("data/players.json"));
const byId = new Map(players.map((p) => [p.id, p]));
const scorers = Object.values(load("data/league-leaders.json")).find((rows) => Array.isArray(rows) && rows[0]?.officialName);
let checked = 0;
for (const row of scorers) {
  const season = tffSeasonFor(byId.get(row.slug), real);
  if (!season) continue;
  checked += 1;
  assert.ok(Math.abs(season.totals.goals - row.goals) <= 1, `${row.officialName}: maç kâğıdı ${season.totals.goals}, gol krallığı ${row.goals}`);
}
assert.ok(checked >= Math.floor(scorers.length * 0.7), `gol krallığından ${checked}/${scorers.length} oyuncu eşleşti`);

// Elle eklenen ad eşlemeleri: kayıt var, kulübünün maç kadrosunda geçiyor, iki oyuncu aynı ada bağlanmıyor.
const lineupNames = Object.entries(load("data/tff-player-aliases.json").lineupNames);
assert.equal(new Set(lineupNames.map(([, row]) => row.tffName)).size, lineupNames.length);
for (const [id, row] of lineupNames) {
  assert.ok(byId.has(id) && row.evidence, `${id}: kayıt ve kanıt gerekli`);
  assert.equal(tffSeasonFor(byId.get(id), real)?.rows[0].name, row.tffName, `${id}: ${row.tffName} kulübünün maç kadrosunda yok`);
}

const akdag = tffSeasonFor(byId.get("u-akdag-alanyaspor"), real);
assert.deepEqual([...new Set(akdag.rows.map((row) => row.team))], ["Beşiktaş", "Alanyaspor"], "sezon içi transferde iki kulübün maçları sayılır");

const now = new Date("2026-12-27T20:00:00+03:00");
const stale = { id: "s", name: "G. Orban", fullName: "Gift Orban", team: "Amed", currentTeam: "Amed", providerId: "1", sourceUrl: "https://x", lastVerifiedAt: "2026-07-01T00:00:00Z" };
assert.equal(publicPlayerView(stale, { now }).verified, false);
assert.equal(publicPlayerView(withOfficialSquadEvidence(stale, index), { now }).fields.currentTeam, "Amed", "resmî maç kadrosu kulübü kanıtlar");
assert.equal(publicPlayerView(withOfficialSquadEvidence(stale, { ...index, departures: { s: { date: "2026-12-27" } } }), { now }).verified, false, "ayrılan oyuncu eski kulübünde görünmez");
// Süre, site üretiminin ortasında dolmaz: 120. günün her saatinde karar aynıdır,
// kulüp ancak gün değişince gizlenir (28 Aralık 2026'daki kilitlenme).
{
  const seen = { ...stale, officialMatchSeenAt: "2026-08-30T21:30:00+03:00" };
  const at = (iso) => publicPlayerView(seen, { now: new Date(iso) }).verified;
  assert.equal(at("2026-12-28T21:20:00+03:00"), true);
  assert.equal(at("2026-12-28T21:40:00+03:00"), true, "aynı gün içinde karar değişmez");
  assert.equal(at("2026-12-29T02:59:00+03:00"), true);
  assert.equal(at("2026-12-29T03:01:00+03:00"), false, "gün değişince süre dolar");
}
// Yer tutucu kimlikli kayıt: kulüp TFF kadrosundan açılır, uydurma sayılar kayıttan düşer.
const mock = withOfficialSquadEvidence({ ...stale, providerId: "mock-orban-1", goals: 7, xg: 3.8, rating: 84, sourceUrl: "" }, index);
assert.equal(publicPlayerView(mock, { now }).fields.currentTeam, "Amed");
for (const key of ["goals", "xg", "rating", "providerId"]) assert.equal(mock[key], undefined, `${key} yer tutucu kayıttan taşınmaz`);
// Transfer kaydı geride kalmışsa eski kulüp "hâlen" görünmez.
const moved = buildCareer(withOfficialSquadEvidence({ ...stale, transferHistory: [{ date: "2026-06-29", toTeam: "Fenerbahçe", type: "Transfer" }] }, index)).stints;
assert.deepEqual(moved.map((row) => [row.club, Boolean(row.leftUnknown)]), [["Amed", false], ["Fenerbahçe", true]]);
console.log(`TFF oyuncu sezonu testi geçti (${checked} golcü karşılaştırıldı).`);
