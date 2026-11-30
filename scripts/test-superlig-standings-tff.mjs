import assert from "node:assert/strict";
import fs from "node:fs";
import { parseTffStandings, validateTffRows, applyTffToTeams } from "./sync-superlig-standings-tff.mjs";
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
console.log("superlig-standings-tff OK");
