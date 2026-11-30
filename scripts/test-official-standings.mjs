/**
 * PUAN DURUMU — RESMÎ KAYNAK, TEK KAYIT, "SON GÜNCELLEME" VE 48 SAAT KURALI.
 *
 * Ağ isteği ATMAZ: TFF sayfası tests/fixtures altındaki 30 Kasım 2026
 * kopyasından okunur. Denetlenenler:
 *   1. TFF puan cetveli doğru ayrıştırılır ve tutarsız/tanınmayan satır
 *      tabloyu yazdırmaz.
 *   2. Depodaki tek kayıt (league-standings.json) ile teams.json yansıması
 *      aynı tablo ve aynı damgadır; kayıtta sağlayıcı adı yoktur.
 *   3. Maç sayfası bölümü tablonun altına "Son güncelleme: tarih saat" yazar;
 *      48 saatten eski tabloda satır basmaz, "güncelleniyor" yazar.
 *   4. /api/standings aynı kaydı servis eder, eski kaydı servis etmez.
 *   5. Tarayıcı tarafı eşik (site.js, data-refresh.js) 48 saattir.
 *   6. Sağlayıcı adı derleme çıktısından temizlenir.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { mirrorIntoTeams } from "./sync-official-standings.mjs";
import { standingsSectionHtml } from "./lib/matchSeoPage.mjs";
import { scrubProviderName } from "./scrub-provider-name.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const { buildOfficialEntry, parseTffStandings, sameTable } = require("../services/officialStandings.js");
const freshness = require("../services/standingsFreshness.js");
const sources = JSON.parse(read("data/official-standings-sources.json"));
const store = JSON.parse(read("data/league-standings.json"));
const teams = JSON.parse(read("data/teams.json"));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const fixture = read("tests/fixtures/tff-super-lig-2026-11-30.txt");
const config = sources.leagues["super-lig"];

test("TFF puan cetveli ayrıştırılır (30 Kasım 2026)", () => {
  const rows = parseTffStandings(fixture);
  assert.equal(rows.length, 18);
  const { problems, entry } = buildOfficialEntry(rows, config, store["super-lig"], "2026-11-30T19:00:00.000Z");
  assert.deepEqual(problems, []);
  const byName = Object.fromEntries(entry.table.map((row) => [row.team, row]));
  // Kullanıcının bildirdiği gerçek durum: GS 12 maç 10G 1B 1M 31 P; BJK 12 maç 8G 1B 3M 25 P.
  assert.deepEqual(["played", "won", "drawn", "lost", "points"].map((k) => byName.Galatasaray[k]), [12, 10, 1, 1, 31]);
  assert.deepEqual(["played", "won", "drawn", "lost", "points"].map((k) => byName["Beşiktaş"][k]), [12, 8, 1, 3, 25]);
  assert.equal(entry.source, "tff");
  assert.equal(entry.updatedAt, "2026-11-30T19:00:00.000Z");
  assert.ok(entry.table.every((row) => row.providerId && row.logo !== undefined));
});

test("tutarsız ya da tanınmayan satır tabloyu yazdırmaz", () => {
  const rows = parseTffStandings(fixture);
  const broken = rows.map((row, index) => (index === 0 ? { ...row, played: row.played + 1 } : row));
  assert.ok(buildOfficialEntry(broken, config, null, "x").problems.some((p) => p.includes("G+B+M")));
  const unknown = rows.map((row, index) => (index === 3 ? { ...row, clubId: "999999" } : row));
  assert.ok(buildOfficialEntry(unknown, config, null, "x").problems.some((p) => p.includes("tanımlı değil")));
  assert.ok(buildOfficialEntry(rows.slice(0, 17), config, null, "x").problems.some((p) => p.includes("takım sayısı")));
  assert.ok(buildOfficialEntry([], config, null, "x").problems.length > 0, "boş sayfa yazılmaz");
  // Puan silme cezası (P < 3G+B) alt liglerde gerçek: kabul edilir.
  const deducted = rows.map((row, index) => (index === 17 ? { ...row, points: row.points - 3 } : row));
  assert.deepEqual(buildOfficialEntry(deducted, config, null, "x").problems, []);
});

test("tek kayıt: league-standings.json ile teams.json aynı tablo ve aynı damga", () => {
  for (const id of Object.keys(sources.leagues)) {
    const entry = store[id];
    assert.ok(entry && entry.table.length === sources.leagues[id].expectedTeams, `${id} kaydı var`);
    assert.equal(entry.source, "tff", `${id} kaynağı TFF`);
    assert.doesNotMatch(JSON.stringify(entry), /api[- ]?football|api-sports\.io\/football\/leagues/i, `${id} kaydında sağlayıcı adı yok`);
  }
  const superLig = store["super-lig"];
  const mirrored = teams.filter((team) => superLig.table.some((row) => String(row.providerId) === String(team.providerId)));
  assert.equal(mirrored.length, 18, "18 takımın tamamı teams.json'da");
  for (const team of mirrored) {
    const row = superLig.table.find((item) => String(item.providerId) === String(team.providerId));
    assert.deepEqual(
      ["rank", "played", "won", "drawn", "lost", "goalsFor", "goalsAgainst", "points"].map((k) => team[k]),
      ["rank", "played", "won", "drawn", "lost", "goalsFor", "goalsAgainst", "points"].map((k) => row[k]),
      `${team.name}: teams.json ile league-standings.json ayrışmış (node scripts/sync-official-standings.mjs --apply)`
    );
    assert.equal(team.lastStandingsSyncedAt, superLig.updatedAt, `${team.name}: damga aynı`);
  }
  const { teams: next, touched } = mirrorIntoTeams(teams, superLig);
  assert.equal(touched, 18);
  assert.equal(next.length, teams.length);
  assert.ok(sameTable(superLig, superLig));
});

test("Son güncelleme: tarih saat (İstanbul)", () => {
  assert.equal(freshness.standingsUpdatedLine("2026-11-30T19:05:00Z"), "Son güncelleme: 30 Kasım 2026 22:05");
  assert.equal(freshness.standingsUpdatedLine("2026-11-30T19:05:00Z", "en"), "Last updated: 30 November 2026 22:05 TRT");
  assert.equal(freshness.standingsUpdatedLine(null), "");
});

test("48 saat kuralı", () => {
  const now = Date.parse("2026-12-02T19:00:00Z");
  assert.equal(freshness.MAX_AGE_HOURS, 48);
  assert.equal(freshness.isStandingsStale("2026-11-30T19:00:01Z", now), false, "47:59 taze");
  assert.equal(freshness.isStandingsStale("2026-11-30T18:59:59Z", now), true, "48:00:01 eski");
  assert.equal(freshness.isStandingsStale("2026-11-06T02:20:44Z", now), true, "6 Kasım tablosu eski");
  assert.equal(freshness.isStandingsStale(null, now), true, "tarihsiz tablo eski sayılır");
});

const ctx = { locale: "tr", homeTeam: "Beşiktaş", awayTeam: "Galatasaray" };
// Sabit 30 Kasım fikstürü: depodaki canlı tablo her hafta değişir.
const fixtureTable = buildOfficialEntry(parseTffStandings(fixture), config, store["super-lig"], "2026-11-30T19:00:00.000Z").entry.table;
const resolved = (updatedAt) => ({ status: "ok", competitionId: "super-lig", season: "2026", league: "Süper Lig", table: fixtureTable, updatedAt });

test("maç sayfası: taze tablo + altında Son güncelleme", () => {
  const updatedAt = "2026-11-30T19:05:00.000Z";
  const html = standingsSectionHtml(resolved(updatedAt), ctx, { fullHref: "../super-lig-puan-durumu", now: Date.parse("2026-12-01T10:00:00Z") });
  assert.match(html, /data-standings-state="ok"/);
  assert.match(html, /data-standings-updated-at="2026-11-30T19:05:00.000Z"/);
  assert.match(html, /<td>Galatasaray<\/td><td>12<\/td><td>10<\/td><td>1<\/td><td>1<\/td><td>13<\/td><td><strong>31<\/strong>/);
  assert.match(html, /<td>Beşiktaş<\/td><td>12<\/td><td>8<\/td><td>1<\/td><td>3<\/td>/);
  assert.match(html, /<\/table><\/div>.*Son güncelleme: 30 Kasım 2026 22:05/s, "damga tablonun altında");
});

test("maç sayfası: 48 saatten eski tabloda satır yok, 'güncelleniyor' var", () => {
  const html = standingsSectionHtml(resolved("2026-11-06T02:20:44.818Z"), ctx, { fullHref: "../super-lig-puan-durumu", now: Date.parse("2026-11-30T19:00:00Z") });
  assert.match(html, /data-standings-state="stale"/);
  assert.match(html, /Puan durumu güncelleniyor\./);
  assert.doesNotMatch(html, /<table/);
  assert.match(html, /Son güncelleme: 6 Kasım 2026 05:20/);
});

test("/api/standings aynı kaydı servis eder, eski kaydı servis etmez", async () => {
  const handler = require("../api/standings.js");
  const call = (query, now) => new Promise((resolve) => {
    const realNow = Date.now;
    Date.now = () => now;
    const res = {
      headers: {}, statusCode: 200,
      setHeader(key, value) { this.headers[key] = value; }, getHeader(key) { return this.headers[key]; },
      status(code) { this.statusCode = code; return this; },
      end(body) { Date.now = realNow; resolve(JSON.parse(body)); }
    };
    Promise.resolve(handler({ method: "GET", query, url: "/api/standings", headers: {} }, res)).catch((error) => { Date.now = realNow; throw error; });
  });
  const fresh = Date.parse(store["super-lig"].updatedAt) + 3600_000;
  const ok = await call({ league: "super-lig" }, fresh);
  assert.equal(ok.ok, true);
  assert.equal(ok.updatedAt, store["super-lig"].updatedAt);
  assert.deepEqual(ok.data.map((row) => [row.team, row.points]), store["super-lig"].table.map((row) => [row.team, row.points]));
  const stale = await call({ league: "super-lig" }, Date.parse(store["super-lig"].updatedAt) + 49 * 3600_000);
  assert.equal(stale.ok, false);
  assert.match(JSON.stringify(stale), /STANDINGS_STALE/);
  const missing = await call({}, fresh);
  assert.equal(missing.ok, false);
  assert.doesNotMatch(read("api/standings.js"), /resolveFromProviders|getStandings\(/, "uç nokta dış sağlayıcıya gitmez");
});

test("tarayıcı tarafı: aynı 48 saat eşiği ve aynı damga biçimi", () => {
  const site = read("site.js");
  const refresh = read("data-refresh.js");
  assert.match(site, /var MAX_AGE_MS = 48 \* 60 \* 60 \* 1000;/);
  assert.match(site, /data-standings-updated-at/);
  assert.match(refresh, /var STANDINGS_MAX_AGE_MS = 48 \* 60 \* 60 \* 1000;/);
  assert.match(refresh, /stale-standings/);
  assert.match(read("app.js"), /freshness\.rowsStale\(teams\)/);
});

test("derleme: TFF senkronu derlemenin başında, ad temizliği sonunda", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.build, /^node scripts\/sync-official-standings\.mjs --apply && /);
  assert.match(pkg.scripts.postbuild, /scrub-provider-name\.mjs && node scripts\/minify-served-assets\.mjs"?$/);
  const workflow = read(".github/workflows/official-standings.yml");
  assert.match(workflow, /sync-official-standings\.mjs --apply --skip-unchanged-hours=12/);
  assert.doesNotMatch(workflow, /secrets\./, "iş akışı gizli anahtar kullanmaz");
});

test("sağlayıcı adı temizliği", () => {
  assert.equal(scrubProviderName("Veri: API-Football · Özet"), "Veri: FutbolRadar · Özet");
  assert.equal(scrubProviderName("FutbolRadar Player Data Layer · API-Football"), "FutbolRadar Player Data Layer");
  assert.equal(scrubProviderName("ölçümüdür (API-Football);"), "ölçümüdür;");
  const ids = '<a href="/x/api-football" data-source="api-football">kaynak: API Football</a>';
  assert.equal(scrubProviderName(ids), '<a href="/x/api-football" data-source="api-football">kaynak: FutbolRadar</a>', "adres ve kimlik değişmez");
});

// async test'in tamamlanmasını bekle
await new Promise((resolve) => setTimeout(resolve, 50));
console.log(`official-standings OK (${passed} test)`);
