#!/usr/bin/env node
/**
 * 1. Lig / 2. Lig TFF puan cetveli + 48 saat kuralı + /api/standings — AĞSIZ test.
 *
 * TFF sayfaları tests/fixtures altındaki 30 Aralık 2026 kesitlerinden okunur.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { standingsSectionHtml } from "./lib/matchSeoPage.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const { buildOfficialEntry, parseTffStandings, sameTable } = require("../services/officialStandings.js");
const { isStaleStandings, standingsTableBlock } = require("../services/standingsStamp.js");

let failures = 0;
async function test(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { failures += 1; console.error(`not ok - ${name}\n  ${error && error.stack}`); }
}

const sources = JSON.parse(read("data/official-standings-sources.json")).leagues;
const NOW = "2026-12-30T21:00:00.000Z";

await test("kaynak listesinde Süper Lig yok (onu ayrı betik yazar)", () => {
  assert.deepEqual(Object.keys(sources).sort(), ["1-lig", "tff-2-lig"]);
  for (const config of Object.values(sources)) assert.match(config.url, /^https:\/\/www\.tff\.org\/default\.aspx\?pageID=\d+$/);
});

for (const [id, file, leader, played, points] of [
  ["1-lig", "tests/fixtures/tff-1-lig-2026-12-30.txt", "Bursaspor", 19, 45],
  ["tff-2-lig", "tests/fixtures/tff-2-lig-2026-12-30.txt", "Elazığspor", 17, 42]
]) {
  await test(`${id}: TFF cetveli ayrışır, denetimden geçer`, () => {
    const rows = parseTffStandings(read(file));
    assert.equal(rows.length, sources[id].expectedTeams);
    const { problems, entry } = buildOfficialEntry(rows, sources[id], null, NOW);
    assert.deepEqual(problems, []);
    assert.equal(entry.source, "tff");
    assert.equal(entry.updatedAt, NOW);
    assert.equal(entry.table[0].team, leader);
    assert.equal(entry.table[0].played, played);
    assert.equal(entry.table[0].points, points);
    for (const row of entry.table) assert.equal(row.played, row.won + row.drawn + row.lost, `${row.team} O=G+B+M`);
    assert.ok(sameTable(entry, buildOfficialEntry(rows, sources[id], entry, "2026-12-31T09:00:00.000Z").entry), "aynı cetvel aynı tablo");
  });

  await test(`${id}: tanınmayan kulüp ya da eksik satır tabloyu yazdırmaz`, () => {
    const rows = parseTffStandings(read(file));
    assert.ok(buildOfficialEntry(rows.slice(1), sources[id], null, NOW).problems.length > 0);
    const strange = rows.map((row, index) => (index === 0 ? { ...row, clubId: "999999" } : row));
    assert.ok(buildOfficialEntry(strange, sources[id], null, NOW).problems.length > 0);
  });
}

await test("48 saat kuralı: taze tabloda satırlar + Son güncelleme, eskide yalnızca 'güncelleniyor'", () => {
  const updated = "2026-12-28T12:00:00.000Z";
  const at = (hours) => Date.parse(updated) + hours * 3600000;
  const fresh = standingsTableBlock("<table>ROWS</table>", updated, "tr", "tff", at(47));
  assert.match(fresh, /^<table>ROWS<\/table><p class="data-stamp" data-resource-updated>Son güncelleme: <time datetime="2026-12-28T12:00:00\.000Z">28\.12\.2026 15:00 TSİ<\/time>/);
  const stale = standingsTableBlock("<table>ROWS</table>", updated, "tr", "tff", at(49));
  assert.doesNotMatch(stale, /ROWS/);
  assert.match(stale, /Puan durumu güncelleniyor\. Son güncelleme:/);
  assert.equal(isStaleStandings(updated, at(49)), true);
});

await test("maç sayfası: tarih + saat; 48 saatten eski tabloda satır yok", () => {
  const rows = parseTffStandings(read("tests/fixtures/tff-1-lig-2026-12-30.txt"));
  const { entry } = buildOfficialEntry(rows, sources["1-lig"], null, NOW);
  const ctx = { locale: "tr", homeTeam: "Bursaspor", awayTeam: entry.table[5].team };
  const resolved = (updatedAt) => ({ status: "ok", competitionId: "1-lig", season: "2026", league: "Trendyol 1. Lig", table: entry.table, updatedAt });
  const recent = new Date(Date.now() - 3600000).toISOString();
  const fresh = standingsSectionHtml(resolved(recent), ctx);
  assert.match(fresh, /data-standings-state="ok"/);
  assert.match(fresh, /<td>Bursaspor<\/td>/);
  // tr-TR kısa tarih günü sıfırsız yazar (1.01.2027); ayın 1-9'unda da geçsin.
  assert.match(fresh, /Son güncelleme: <time datetime="[^"]+">\d{1,2}\.\d{2}\.\d{4} \d{2}:\d{2} TSİ<\/time>/);
  const old = standingsSectionHtml(resolved(new Date(Date.now() - 72 * 3600000).toISOString()), ctx);
  assert.match(old, /data-standings-state="stale"/);
  assert.doesNotMatch(old, /<td>Bursaspor<\/td>/);
  assert.match(old, /Puan durumu güncelleniyor\./);
});

await test("/api/standings: yalnızca depodaki kayıt, ücretli kaynağa hiç gitmez", async () => {
  const source = read("api/standings.js");
  assert.doesNotMatch(source, /liveDataService|resolveFromProviders|getStandings\(/);
  const handler = require("../api/standings.js");
  const response = {
    headers: {}, statusCode: 0,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end(body) { try { this.payload = JSON.parse(body); } catch { /* boş */ } return this; }
  };
  await handler({ method: "GET", url: "/api/standings?league=1-lig", headers: {} }, response);
  const store = JSON.parse(read("data/league-standings.json"));
  assert.equal(response.payload.ok, true);
  assert.equal(response.payload.data.length, store["1-lig"].table.length);
  assert.equal(response.payload.updatedAt, store["1-lig"].updatedAt);
  assert.equal(typeof response.payload.meta.stale, "boolean");
});

await test("zamanlanmış iş: 1. Lig/2. Lig adımı ve damga istisnası bağlı", () => {
  const workflow = read(".github/workflows/official-data.yml");
  assert.match(workflow, /node scripts\/sync-tff-lower-league-standings\.mjs --apply/);
  assert.match(workflow, /\/data\/official-standings-sources\.json/);
  assert.match(read("scripts/discard-timestamp-only-data.mjs"), /standingsStampDue/);
  assert.match(read("scripts/sync-superlig-standings-tff.mjs"), /--refresh-unchanged-hours=/);
});

if (failures) {
  console.error(`${failures} test başarısız`);
  process.exit(1);
}
console.log("TFF alt lig puan durumu testleri geçti");
