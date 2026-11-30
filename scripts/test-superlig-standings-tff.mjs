/**
 * TFF puan durumu senkronu: ayrıştırma, sonuçlardan yeniden hesaplama ile
 * doğrulama ve canlı maç koruması — ağ isteği olmadan, küçük örnek HTML ile.
 */
import assert from "node:assert/strict";
import { parseStandings, parseWeekResults, tableFromResults, verify, liveMatches, applyToTeams, TFF_CLUBS } from "./sync-superlig-standings-tff.mjs";

const row = (n, club, name, o, g, b, m, a, y, p) => `<tr><td><a id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_lnkTakim" href="Default.aspx?pageId=28&amp;kulupID=${club}">${n}.${name}</a></td>` +
  `<span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_lblOyun">${o}</span><span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_Label4">${g}</span>` +
  `<span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_lblKazanma">${b}</span><span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_lblPuan">${m}</span>` +
  `<span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_Label1">${a}</span><span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_Label2">${y}</span>` +
  `<span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_Label5">${a - y}</span><span id="x_grvACetvel_ctl${String(n).padStart(2, "0")}_Label3">${p}</span></tr>`;

const cetvel = `<div>2026-2027 Sezonu Puan Cetveli</div>${row(1, "3604", "GALATASARAY A.Ş.", 2, 1, 1, 0, 3, 1, 4)}${row(2, "3597", "SAMSUNSPOR A.Ş.", 2, 0, 1, 1, 1, 3, 1)}`;
const standings = parseStandings(cetvel);
assert.equal(standings.length, 2);
assert.deepEqual(standings[0], { rank: 1, clubId: "3604", tffName: "GALATASARAY A.Ş.", played: 2, won: 1, drawn: 1, lost: 0, goalsFor: 3, goalsAgainst: 1, goalDifference: 2, points: 4 });

const week = (n, body) => `<div>2026-2027 Sezonu Fikstürü</div><span>${n}.Hafta</span>${body}<div>2026-2027 Sezonu Puan Cetveli</div>`;
const match = (d, t, h, hg, ag, a) => `<td>${d}</td><td>${t}</td><td>${h}</td><td>${hg}</td><td>-</td><td>${ag}</td><td>${a}</td><td>Detaylar</td>`;
const w1 = parseWeekResults(week(1, match("01.11.2026", "19:00", "GALATASARAY A.Ş.", 2, 0, "SAMSUNSPOR A.Ş.")));
const w2 = parseWeekResults(week(2, match("08.11.2026", "19:00", "SAMSUNSPOR A.Ş.", 1, 1, "GALATASARAY A.Ş.") +
  `<td>15.11.2026</td><td>21:00</td><td>BEŞİKTAŞ A.Ş.</td><td>-</td><td>GALATASARAY A.Ş.</td><td>Detaylar</td>`));
assert.equal(w1.week, 1);
assert.deepEqual(w1.results.map((r) => [r.home, r.homeGoals, r.awayGoals, r.away]), [["GALATASARAY A.Ş.", 2, 0, "SAMSUNSPOR A.Ş."]]);
assert.equal(w2.pending.length, 1, "skorsuz maç ayrı tutulur");

const computed = tableFromResults([...w1.results, ...w2.results]);
assert.deepEqual(computed.get("GALATASARAY A.Ş.").form, ["D", "W"], "form en yeni maç başta");
// Örnek cetvel 18 takım değil; yalnızca satır karşılaştırması denetlenir.
assert.deepEqual(verify(standings, computed).filter((p) => !p.includes("18")), []);

const tampered = structuredClone(standings);
tampered[0].points = 7;
assert.ok(verify(tampered, computed).some((p) => p.includes("points")), "cetvel/sonuç farkı yakalanmalı");

// Canlı maç koruması: başlama saatinden 150 dk içinde (skorlu ya da skorsuz) yazma yok.
const kickoff = Date.parse("2026-11-30T21:00:00+03:00");
const derby = [{ date: "2026-11-30T21:00:00+03:00", home: "BEŞİKTAŞ A.Ş.", away: "GALATASARAY A.Ş." }];
assert.equal(liveMatches(derby, kickoff + 60 * 60 * 1000).length, 1, "maç sürerken engellenir");
assert.equal(liveMatches(derby, kickoff + 151 * 60 * 1000).length, 0, "maç bitince serbest");
assert.equal(liveMatches(derby, kickoff - 60 * 1000).length, 0, "başlamamış maç engel değil");

// teams.json'a yazım: yalnızca eşleşen takımlar, kaynak tff.
const teams = [{ name: "Galatasaray", league: "Süper Lig" }, { name: "Samsunspor", league: "Süper Lig" }, { name: "Başka", league: "Süper Lig" }];
const { teams: next, updated } = applyToTeams(teams, standings, computed, "2026-11-30T21:00:00Z");
assert.equal(updated, 2);
assert.equal(next[0].points, 4);
assert.equal(next[0].standingsSource, "tff");
assert.deepEqual(next[0].form.map((f) => f.label), ["B", "G"]);
assert.equal(next[2].points, undefined);
assert.equal(Object.keys(TFF_CLUBS).length, 18);

console.log("superlig-standings-tff OK");
