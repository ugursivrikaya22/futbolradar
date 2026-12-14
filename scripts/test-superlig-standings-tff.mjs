import assert from "node:assert/strict";
import fs from "node:fs";
import { parseTffStandings, validateTffRows, applyTffToTeams, parseWeekResults, tableFromResults, crossCheckWithResults, liveMatches } from "./sync-superlig-standings-tff.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { standingsStampHtml } = require("../services/standingsStamp.js");
const { tffSuperLigStandings } = require("../services/tffStandings.js");

const NAMES = ["GALATASARAY A.Ş.", "TRABZONSPOR A.Ş.", "BEŞİKTAŞ A.Ş.", "AMED SPORTİF FAALİYETLER", "FENERBAHÇE A.Ş.", "İSTANBUL BAŞAKŞEHİR FK", "KASIMPAŞA A.Ş.", "KOCAELİSPOR", "ÇAYKUR RİZESPOR A.Ş.", "GÖZTEPE A.Ş.", "ARCA ÇORUM FK", "GENÇLERBİRLİĞİ", "ERZURUMSPOR FK", "CORENDON ALANYASPOR", "TÜMOSAN KONYASPOR", "SAMSUNSPOR A.Ş.", "GAZİANTEP FUTBOL KULÜBÜ A.Ş.", "EYÜPSPOR"];
const td = (v) => `<td><span>${v}</span></td>`;
const html = `<table class="s-table"><tr><td>&nbsp;</td>${td("O")}</tr>` + NAMES.map((n, i) => {
  const w = 10 - Math.floor(i / 2), d = 0, l = 13 - w - d, gf = 20 + i, ga = 10 + i;
  return `<tr><td><b><a>${i + 1}.${n}</a></b></td>${[13, w, d, l, gf, ga, gf - ga, w * 3 + d].map(td).join("")}</tr>`;
}).join("") + "</table>";

const rows = parseTffStandings(html);
assert.equal(rows.length, 18);
assert.equal(rows[0].tffName, "GALATASARAY A.Ş.");
assert.deepEqual(validateTffRows(rows), []);

const bad = rows.map((r) => ({ ...r }));
bad[3].points += 1;
assert.ok(validateTffRows(bad).some((p) => p.includes("3G+B")), "tutarsız puan yakalanmalı");
assert.ok(validateTffRows(rows.slice(0, 17)).length, "17 satır reddedilmeli");

const teams = JSON.parse(fs.readFileSync("data/teams.json", "utf8")).filter((t) => t.league === "Süper Lig");
const { teams: next } = applyTffToTeams(teams, rows, "2026-11-30T20:00:00.000Z");
const gs = next.find((t) => t.id === "galatasaray");
assert.equal(gs.played, 13);
assert.equal(gs.standingsSource, "tff");
assert.equal(gs.form.length, 5);

const doc = { "super-lig": { source: "tff", updatedAt: "2026-11-30T20:30:08.290Z", season: "2026", table: next.map((t, i) => ({ ...t, rank: i + 1, team: t.name })) } };
assert.equal(tffSuperLigStandings("super-lig", doc).data.length, 18);
assert.equal(tffSuperLigStandings("premier-league", doc), null);
assert.equal(tffSuperLigStandings("super-lig", { "super-lig": { ...doc["super-lig"], source: "api-football" } }), null);

const stamp = standingsStampHtml("2026-11-30T20:30:08.290Z", "tr", "tff");
assert.match(stamp, /Son güncelleme: <time datetime="2026-11-30T20:30:08.290Z">30\.11\.2026 23:30 TSİ<\/time> · Kaynak: TFF/);
assert.match(standingsStampHtml("2026-11-30T20:30:08.290Z", "en"), /Last updated: .*23:30 TRT<\/time><\/p>/);
// Yedek form yolu: yeni sonuç BAŞA eklenir (depodaki form en yeni maç başta).
{
  const team = { id: "galatasaray", league: "Süper Lig", played: 12, won: 10, drawn: 1, lost: 1,
    form: ["win", "win", "win", "win", "loss"].map((r) => ({ win: { label: "G", result: "win" }, loss: { label: "M", result: "loss" } })[r]) };
  const row = { ...rows[0], teamId: "galatasaray", played: 13, won: 10, drawn: 2, lost: 1 };
  const [updated] = applyTffToTeams([team], [row], "2026-11-30T21:00:00Z").teams;
  assert.deepEqual(updated.form.map((f) => f.label), ["B", "G", "G", "G", "G"]);
}

// Haftalık sonuçlar → tablo → cetvelle çapraz doğrulama; form maç sonuçlarından.
const week = (n, body) => `<div>2026-2027 Sezonu Fikstürü</div><span>${n}.Hafta</span>${body}<div>2026-2027 Sezonu Puan Cetveli</div>`;
const match = (d, t, h, hg, ag, a) => `<td>${d}</td><td>${t}</td><td>${h}</td><td>${hg}</td><td>-</td><td>${ag}</td><td>${a}</td><td>Detaylar</td>`;
const w1 = parseWeekResults(week(1, match("01.11.2026", "19:00", "GALATASARAY A.Ş.", 2, 0, "SAMSUNSPOR A.Ş.")));
const w2 = parseWeekResults(week(2, match("08.11.2026", "19:00", "SAMSUNSPOR A.Ş.", 1, 1, "GALATASARAY A.Ş.") +
  "<td>15.11.2026</td><td>21:00</td><td>BEŞİKTAŞ A.Ş.</td><td>-</td><td>GALATASARAY A.Ş.</td><td>Detaylar</td>"));
assert.equal(w1.week, 1);
assert.equal(w2.pending.length, 1, "skorsuz maç ayrı tutulur");
const computed = tableFromResults([...w1.results, ...w2.results]);
assert.deepEqual(computed.get("GALATASARAY A.Ş.").form, ["D", "W"], "form en yeni maç başta");
const gsRow = { tffName: "GALATASARAY A.Ş.", played: 2, won: 1, drawn: 1, lost: 0, goalsFor: 3, goalsAgainst: 1, points: 4 };
assert.deepEqual(crossCheckWithResults([gsRow], computed), []);
assert.ok(crossCheckWithResults([{ ...gsRow, points: 7 }], computed).some((p) => p.includes("points")), "cetvel/sonuç farkı yakalanmalı");
const withForm = applyTffToTeams([{ id: "galatasaray", league: "Süper Lig" }], [{ ...rows[0], teamId: "galatasaray" }], "2026-11-30T21:00:00Z", new Map([["GALATASARAY A.Ş.", ["D", "W"]]])).teams[0];
assert.deepEqual(withForm.form.map((f) => f.label), ["B", "G"], "doğrulanmış form sonuçlardan yazılır");

// Canlı maç koruması: başlama saatinden 150 dk içinde (skorlu ya da skorsuz) yazma yok.
const kickoff = Date.parse("2026-11-30T21:00:00+03:00");
const derby = [{ date: "2026-11-30T21:00:00+03:00", home: "BEŞİKTAŞ A.Ş.", away: "GALATASARAY A.Ş." }];
assert.equal(liveMatches(derby, kickoff + 60 * 60 * 1000).length, 1, "maç sürerken engellenir");
assert.equal(liveMatches(derby, kickoff + 151 * 60 * 1000).length, 0, "maç bitince serbest");
assert.equal(liveMatches(derby, kickoff - 60 * 1000).length, 0, "başlamamış maç engel değil");

console.log("superlig-standings-tff OK");
