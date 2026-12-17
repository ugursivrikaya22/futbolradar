#!/usr/bin/env node
/**
 * Süper Lig gol krallığının TFF'den alınması — AĞSIZ test.
 * Satırlar yapay örnektir; data/ altına yazılmaz, gerçek istatistik olarak sunulmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tff = require("../services/tffSource.js");
const { buildLeagueLeaders, leadersMateriallyDifferent, BASE_ROWS } = require("../services/superLigTffLeaders.js");
const { leadersStampHtml, leadersState } = require("../services/leadersStamp.js");
const { VALID_FOR_MS } = require("../services/superLigTffFixtures.js");
const { synchronize } = await import("./sync-super-lig-leaders-tff.mjs");

const NOW = Date.parse("2026-12-01T09:00:00Z");
let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
}

const CLUBS = ["3604", "3592", "3590", "3596"]; // Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor
/** 30 satır: goller 12'den aşağı, 20. sırada eşitlik olacak şekilde. */
function sampleRows() {
  const goals = [12, 11, 9, 9, 8, 7, 7, 6, 6, 5, 5, 5, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1];
  return goals.map((count, index) => ({
    tffPlayerId: String(9000 + index), name: `ORNEK OYUNCU${index === 0 ? "" : ` ${String.fromCharCode(65 + index)}`}`.trim() + (index === 0 ? " BIR" : ""),
    clubId: CLUBS[index % CLUBS.length], clubName: "X", goals: count
  }));
}
const players = [
  { id: "o-bir-galatasaray", name: "O. Bir", currentTeam: "Galatasaray", providerId: "111" },
  { id: "yer-tutucu", name: "Ornek Oyuncu B", currentTeam: "Fenerbahçe", providerId: "mock-ornek" },
  { id: "elle-eslenen", name: "Baska Yazim", currentTeam: "Beşiktaş", providerId: "333" }
];
const previous = {
  league: { id: "203", name: "Süper Lig" }, season: "2026", updatedAt: "2026-11-30T12:07:16.718Z", source: "eski-kayit",
  topScorers: [{ rank: 1, providerId: "111", slug: "o-bir-galatasaray", name: "O. Bir", team: "Galatasaray", teamLogo: "L", photo: "P", goals: 11, assists: 4, appearances: 13, minutes: 1000 }],
  topAssists: [{ rank: 1, providerId: "111", slug: "o-bir-galatasaray", name: "O. Bir", team: "Galatasaray", assists: 4 }]
};

function pageHtml(rows) {
  return rows.map((row, index) => {
    const ctl = `ctl${String(index + 1).padStart(2, "0")}`;
    return `<tr><td><b><a id="x_rptGolKralligi_${ctl}_lblOyuncu" href="Default.aspx?pageID=30&amp;kisiID=${row.tffPlayerId}">${row.name}</a></b><br />` +
      `<a id="x_rptGolKralligi_${ctl}_lblKulup" href="Default.aspx?pageID=28&amp;kulupID=${row.clubId}">${row.clubName}</a><td align="right"><b>` +
      `<span id="x_rptGolKralligi_${ctl}_lblGolSayisi">${row.goals}</span></b></td></tr>`;
  }).join("");
}

await check("ayrıştırıcı: oyuncu, kulüp ve gol sayısı", () => {
  const rows = sampleRows();
  assert.deepEqual(tff.parseTopScorers(pageHtml(rows)), rows);
  assert.deepEqual(tff.parseTopScorers("<html></html>"), []);
});

await check("gol listesi TFF'den yazılır; asist/maç/dakika alanı taşınmaz; eşitler kesilmez", () => {
  const result = buildLeagueLeaders({ rows: sampleRows(), previous, players, now: NOW });
  assert.equal(result.ok, true, (result.problems || []).join("; "));
  const { doc } = result;
  assert.equal(doc.source, "tff");
  assert.equal(doc.topScorers.length, 22, "20. sıradakiyle aynı gol sayısındakiler de listede");
  assert.ok(doc.topScorers.length >= BASE_ROWS);
  const first = doc.topScorers[0];
  assert.deepEqual([first.rank, first.name, first.slug, first.providerId, first.goals, first.team], [1, "O. Bir", "o-bir-galatasaray", "111", 12, "Galatasaray"]);
  for (const row of doc.topScorers) for (const field of ["assists", "appearances", "minutes"]) assert.equal(field in row, false, `${field} taşınmamalı`);
  assert.equal(Date.parse(doc.freshness.validUntil) - Date.parse(doc.freshness.verifiedAt), VALID_FOR_MS);
  assert.deepEqual(doc.crossCheck.previousRecord.differences, [{ player: "O. Bir", team: "Galatasaray", tff: 12, previous: 11, used: "TFF" }]);
});

await check("eşleşmeyen oyuncu bağlantısız ve TFF'deki adıyla kalır; yer tutucu kayda bağlanmaz", () => {
  const { doc } = buildLeagueLeaders({ rows: sampleRows(), previous, players, now: NOW });
  const second = doc.topScorers[1];
  assert.equal(second.slug, null);
  assert.equal(second.providerId, null);
  assert.equal(second.name, "ORNEK OYUNCU B");
});

await check("elle doğrulanmış eşleme kullanılır", () => {
  const { doc } = buildLeagueLeaders({ rows: sampleRows(), previous, players, aliases: { "9002": { slug: "elle-eslenen" } }, now: NOW });
  assert.equal(doc.topScorers[2].slug, "elle-eslenen");
  assert.equal(doc.topScorers[2].name, "Baska Yazim");
});

await check("asist listesi korunur ve 'kaynak yok' olarak işaretlenir; ilk zaman damgası kaybolmaz", () => {
  const first = buildLeagueLeaders({ rows: sampleRows(), previous, players, now: NOW }).doc;
  assert.deepEqual(first.topAssists, previous.topAssists);
  assert.equal(first.assistsStatus.state, "no-source");
  assert.equal(first.assistsStatus.updatedAt, previous.updatedAt);
  const second = buildLeagueLeaders({ rows: sampleRows(), previous: first, players, now: NOW + 3600000 }).doc;
  assert.equal(second.assistsStatus.updatedAt, previous.updatedAt);
  assert.equal(leadersMateriallyDifferent(first, second), false);
});

await check("kısa liste, tanınmayan kulüp ve bozuk sıra yazmayı durdurur", () => {
  assert.equal(buildLeagueLeaders({ rows: sampleRows().slice(0, 5), previous, players, now: NOW }).ok, false);
  assert.equal(buildLeagueLeaders({ rows: sampleRows().map((row, i) => (i === 3 ? { ...row, clubId: "1" } : row)), previous, players, now: NOW }).ok, false);
  assert.equal(buildLeagueLeaders({ rows: sampleRows().map((row, i) => (i === 3 ? { ...row, goals: 99 } : row)), previous, players, now: NOW }).ok, false);
});

await check("golcü toplamı maç sonuçlarındaki golü aşarsa yazılmaz", () => {
  const rows = sampleRows();
  const total = (clubId) => rows.filter((row) => row.clubId === clubId).reduce((sum, row) => sum + row.goals, 0);
  const fixturesFor = (galatasarayGoals) => ({
    lastVerifiedAt: new Date(NOW - 60000).toISOString(), freshness: { provider: "TFF" },
    rounds: [{ round: 1, matches: [
      { homeTeam: "Galatasaray", awayTeam: "Fenerbahçe", status: "FINISHED", score: { home: galatasarayGoals, away: total("3592") } },
      { homeTeam: "Beşiktaş", awayTeam: "Trabzonspor", status: "FINISHED", score: { home: total("3590") + 1, away: total("3596") } }
    ] }]
  });
  const fine = buildLeagueLeaders({ rows, previous, players, fixtures: fixturesFor(total("3604")), now: NOW });
  assert.equal(fine.ok, true);
  assert.equal(fine.summary.consistency.checked, true);
  assert.equal(fine.summary.consistency.ownGoalsImplied, 1);
  const broken = buildLeagueLeaders({ rows, previous, players, fixtures: fixturesFor(total("3604") - 1), now: NOW });
  assert.equal(broken.ok, false);
  assert.match(broken.problems[0], /maç sonuçlarıyla tutmuyor/);
});

await check("damga: gol için kaynak ve son güncelleme; süre dolunca ve asistte 'güncelleniyor'", () => {
  const { doc } = buildLeagueLeaders({ rows: sampleRows(), previous, players, now: NOW });
  const fresh = leadersStampHtml(doc, "goals", "tr", NOW + 1000);
  assert.match(fresh, /Son güncelleme: <time datetime="2026-12-01T09:00:00.000Z">/);
  assert.match(fresh, /Kaynak: TFF/);
  assert.doesNotMatch(fresh, /güncelleniyor/);
  const stale = leadersStampHtml(doc, "goals", "tr", NOW + VALID_FOR_MS + 1000);
  assert.match(stale, /Gol krallığı güncelleniyor\. Son güncelleme: /);
  assert.match(stale, /data-stale="true"/);
  const assists = leadersStampHtml(doc, "assists", "tr", NOW);
  assert.match(assists, /Asist krallığı güncelleniyor\. Son güncelleme: <time datetime="2026-11-30T12:07:16.718Z">/);
  assert.doesNotMatch(assists, /Kaynak: TFF/);
  assert.match(leadersStampHtml(doc, "assists", "en", NOW), /The assist chart is being updated\. Last updated: /);
  assert.equal(leadersState(previous, "assists", NOW).stale, false);
});

await check("uçtan uca: yalnızca TFF adresi istenir; TFF'ye ulaşılamazsa belge üretilmez", async () => {
  const requested = [];
  const result = await synchronize({ previous, players, fixtures: null, now: NOW, fetchPage: async (url) => { requested.push(url); return pageHtml(sampleRows()); } });
  assert.equal(result.ok, true);
  assert.deepEqual(requested, [tff.superLigTopScorersUrl()]);
  await assert.rejects(synchronize({ previous, players, fetchPage: async () => { throw new Error("ağ yok"); } }), /ağ yok/);
});

await check("yayımlanan kayıt: gol listesi TFF kaynaklı, sayfalar ve istemci aynı kuralı kullanıyor", () => {
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data", "league-leaders.json"), "utf8"));
  assert.equal(doc.source, "tff");
  assert.ok(doc.topScorers.length >= BASE_ROWS);
  assert.ok(doc.topScorers.every((row) => row.source === "tff" && Number.isInteger(row.goals) && !("assists" in row)));
  assert.equal(doc.assistsStatus.state, "no-source");
  const aliases = JSON.parse(fs.readFileSync(path.join(root, "data", "tff-player-aliases.json"), "utf8")).aliases;
  const playerIds = new Set(JSON.parse(fs.readFileSync(path.join(root, "data", "players.json"), "utf8")).map((player) => player.id));
  for (const [id, alias] of Object.entries(aliases)) {
    assert.match(id, /^\d+$/);
    assert.ok(playerIds.has(alias.slug), `${alias.slug} oyuncu deposunda yok`);
    assert.ok(alias.evidence && alias.evidence.length > 20);
  }
  const client = fs.readFileSync(path.join(root, "data-refresh.js"), "utf8");
  assert.match(client, /Asist krallığı güncelleniyor\./);
  assert.match(client, /Gol krallığı güncelleniyor\./);
  for (const file of ["scripts/prerender-core-pages.mjs", "scripts/generate-en-pages.mjs"]) {
    assert.match(fs.readFileSync(path.join(root, file), "utf8"), /leadersStampHtml\(leagueLeaders, "assists"/);
  }
});

if (failed) { console.error(`\n${failed} test başarısız.`); process.exit(1); }
console.log("\nsuper-lig-leaders-tff: tüm testler geçti.");
