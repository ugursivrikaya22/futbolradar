/**
 * Lig simülatörü çekirdeği — tablo aritmetiği, TFF eşitlik kuralları
 * (Futbol Müsabaka Talimatı md. 9), bölgeler, link kodlaması, rastgele doldurma.
 *   node --test tests/league-simulator.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sim = require("../services/leagueSimulator.js");

const teams = (...ids) => ids.map((id, i) => ({ id, name: id.toUpperCase(), officialRank: i + 1 }));
const m = (home, away, homeGoals, awayGoals) => ({ home, away, homeGoals, awayGoals });
const order = (rows) => rows.map((r) => r.id);
const row = (rows, id) => rows.find((r) => r.id === id);
const TFF = { tiebreak: "tff", legs: 2 };

test("aritmetik: galibiyet 3, beraberlik 1; O/G/B/M/AG/YG/Av işlenir", () => {
  const rows = sim.rankTable(teams("a", "b"), [m("a", "b", 3, 1), m("b", "a", 2, 2)], TFF);
  const a = row(rows, "a");
  assert.deepEqual([a.played, a.won, a.drawn, a.lost, a.goalsFor, a.goalsAgainst, a.goalDifference, a.points], [2, 1, 1, 0, 5, 3, 2, 4]);
  const b = row(rows, "b");
  assert.deepEqual([b.played, b.won, b.drawn, b.lost, b.points], [2, 0, 1, 1, 1]);
});

test("puan silme cezası puandan düşülür, G/B/M'ye dokunmaz", () => {
  const list = teams("a", "b");
  list[0].deduction = 3;
  const rows = sim.rankTable(list, [m("a", "b", 1, 0)], TFF);
  assert.equal(row(rows, "a").points, 0);
  assert.equal(row(rows, "a").won, 1);
  assert.deepEqual(order(rows), ["a", "b"]);
});

test("önce puan: averajı çok iyi olan ama puanı az olan geride kalır", () => {
  const rows = sim.rankTable(teams("a", "b", "c"), [m("a", "c", 9, 0), m("b", "c", 1, 0), m("b", "a", 1, 0)], TFF);
  assert.deepEqual(order(rows), ["b", "a", "c"]);
});

test("TFF iki takım: ikili averaj genel averajdan önce gelir", () => {
  // A ve B 7'şer puan. A genel averajda önde ama ikili maçlarda B üstün (4-1 puan).
  const results = [
    m("a", "b", 0, 1), m("b", "a", 1, 1),
    m("a", "c", 7, 0), m("c", "a", 0, 1),
    m("b", "c", 1, 0), m("c", "b", 3, 0)
  ];
  const rows = sim.rankTable(teams("a", "b", "c"), results, TFF);
  assert.equal(row(rows, "a").points, 7);
  assert.equal(row(rows, "b").points, 7);
  assert.equal(row(rows, "c").points, 3);
  assert.ok(row(rows, "a").goalDifference > row(rows, "b").goalDifference);
  const ab = order(rows).filter((id) => id !== "c");
  assert.deepEqual(ab, ["b", "a"]);
  assert.equal(row(rows, "a").tiebreak, "h2h");
  // Aynı veride "standard" kural genel averaja bakar.
  assert.deepEqual(order(sim.rankTable(teams("a", "b", "c"), results, { tiebreak: "standard" })).filter((id) => id !== "c"), ["a", "b"]);
});

test("TFF iki takım: ikili puan eşitse ikili averaj (gol farkı) belirler", () => {
  // A-B 3-0, B-A 1-0: ikili puan 3-3, ikili averaj A +2. Genel averajda B önde.
  const results = [m("a", "b", 3, 0), m("b", "a", 1, 0), m("a", "c", 1, 0), m("c", "a", 0, 0), m("b", "c", 6, 0), m("c", "b", 0, 0)];
  const rows = sim.rankTable(teams("b", "a", "c"), results, TFF);
  assert.equal(row(rows, "a").points, 7);
  assert.equal(row(rows, "b").points, 7);
  assert.equal(row(rows, "a").tiebreak, "h2h");
  assert.ok(row(rows, "b").goalDifference > row(rows, "a").goalDifference, "genel averajda B önde");
  assert.deepEqual(order(rows).filter((id) => id !== "c"), ["a", "b"]);
});

test("TFF: deplasman golü üstünlük sağlamaz; ikili eşitlikte genel averaja geçilir", () => {
  // A-B 2-1, B-A 1-0 → ikili puan 3-3, ikili averaj 0-0. B deplasmanda 1, A deplasmanda 0 attı;
  // deplasman golü sayılsaydı B öne geçerdi. Genel averajda A önde.
  const results = [m("a", "b", 2, 1), m("b", "a", 1, 0), m("a", "c", 3, 0), m("c", "a", 1, 1), m("b", "c", 1, 0), m("c", "b", 1, 1)];
  const rows = sim.rankTable(teams("b", "a", "c"), results, TFF);
  assert.equal(row(rows, "a").points, row(rows, "b").points);
  assert.ok(row(rows, "a").goalDifference > row(rows, "b").goalDifference);
  assert.deepEqual(order(rows).slice(0, 2), ["a", "b"]);
  assert.equal(row(rows, "a").tiebreak, "overall");
});

test("TFF: ikili maçlar tamamlanmadıysa genel averaj uygulanır", () => {
  // Yalnızca ilk maç oynandı (B kazandı), rövanş yok → genel averaj, A önde.
  const results = [m("a", "b", 0, 1), m("a", "c", 5, 0), m("c", "a", 0, 0), m("c", "b", 1, 0), m("b", "c", 1, 1)];
  const rows = sim.rankTable(teams("b", "a", "c"), results, TFF);
  assert.equal(row(rows, "a").points, 4);
  assert.equal(row(rows, "b").points, 4);
  assert.deepEqual(order(rows).filter((id) => id !== "c"), ["a", "b"]);
  assert.equal(row(rows, "a").tiebreak, "overall");
});

test("TFF üç takım: kendi aralarındaki maçların mini cetveli (puan) belirler", () => {
  // A, B, C 7'şer puan. Mini cetvel: B 7, A 5, C 4. Genel averaj tersini söylüyor (C +2, A 0, B -2).
  const results = [
    m("a", "b", 1, 0), m("b", "a", 1, 1),
    m("a", "c", 0, 0), m("c", "a", 1, 0),
    m("b", "c", 2, 0), m("c", "b", 0, 1),
    m("a", "d", 0, 0), m("d", "a", 0, 0),
    m("b", "d", 0, 3), m("d", "b", 1, 0),
    m("c", "d", 5, 0), m("d", "c", 1, 0)
  ];
  const rows = sim.rankTable(teams("c", "a", "b", "d"), results, TFF);
  assert.deepEqual(["a", "b", "c"].map((id) => row(rows, id).points), [7, 7, 7]);
  assert.deepEqual(["a", "b", "c"].map((id) => row(rows, id).goalDifference), [0, -2, 2]);
  assert.deepEqual(order(rows).filter((id) => id !== "d"), ["b", "a", "c"]);
});

test("TFF üç takım: mini cetvelde puan eşitse mini averaj, sonra mini atılan gol", () => {
  // A, B, C birbirini birer kez yener (mini puan 6'şar). Mini averaj: A +3, B 0, C -3.
  const results = [
    m("a", "b", 3, 0), m("b", "a", 1, 0),
    m("b", "c", 3, 0), m("c", "b", 1, 0),
    m("c", "a", 2, 1), m("a", "c", 2, 0)
  ];
  const rows = sim.rankTable(teams("c", "b", "a"), results, TFF);
  assert.deepEqual(order(rows), ["a", "b", "c"]);
  assert.ok(rows.every((r) => r.tiebreak === "h2h"));

  const goals = [
    m("a", "b", 3, 2), m("b", "a", 1, 0),
    m("b", "c", 2, 1), m("c", "b", 1, 0),
    m("c", "a", 1, 0), m("a", "c", 1, 0)
  ];
  // Mini averaj hepsinde 0; mini atılan gol B 5, A 4, C 3.
  const r2 = sim.rankTable(teams("c", "b", "a"), goals, TFF);
  assert.deepEqual(order(r2), ["b", "a", "c"]);
});

test("TFF üç takım: mini cetvelde kalan eşitlik için maçlara TEKRAR bakılmaz, genel averaja geçilir", () => {
  // A, B, C 8'er puan. Mini cetvel: üçü de 5 puan ve 0 averaj; mini golde A (5) önde,
  // B ve C 3'er golle tam eşit. B–C ikili maçlarında C üstün (1-0, 0-0) ama talimat
  // yeniden ikili bakmayı yasaklar: genel averaj (B +4, C 0) belirler.
  const results = [
    m("b", "a", 2, 1), m("a", "b", 1, 1),
    m("c", "a", 1, 1), m("a", "c", 2, 1),
    m("c", "b", 1, 0), m("b", "c", 0, 0),
    m("b", "d", 5, 0), m("d", "b", 1, 0),
    m("a", "d", 1, 0), m("d", "a", 1, 0),
    m("c", "d", 1, 0), m("d", "c", 1, 0)
  ];
  const rows = sim.rankTable(teams("c", "b", "a", "d"), results, TFF);
  assert.deepEqual(["a", "b", "c"].map((id) => row(rows, id).points), [8, 8, 8]);
  assert.ok(row(rows, "b").goalDifference > row(rows, "c").goalDifference);
  assert.deepEqual(order(rows).filter((id) => id !== "d"), ["a", "b", "c"]);
  assert.equal(row(rows, "a").tiebreak, "h2h");
  assert.equal(row(rows, "c").tiebreak, "overall");
});

test("tam eşitlik: resmî sıra korunur ve 'unresolved' işaretlenir", () => {
  const rows = sim.rankTable(teams("b", "a"), [m("a", "b", 1, 1), m("b", "a", 1, 1)], TFF);
  assert.deepEqual(order(rows), ["b", "a"]);
  assert.ok(rows.every((r) => r.tiebreak === "unresolved"));
  const notes = sim.tieNotes(rows);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].unresolved, true);
});

test("bölgeler: sondan sayım ve çakışmasız aralıklar", () => {
  const zones = [{ key: "champion", from: 1, to: 1 }, { key: "europe", from: 2, to: 4 }, { key: "relegation", from: -3, to: -1 }];
  assert.equal(sim.zoneFor(1, 18, zones), "champion");
  assert.equal(sim.zoneFor(4, 18, zones), "europe");
  assert.equal(sim.zoneFor(15, 18, zones), "");
  assert.equal(sim.zoneFor(16, 18, zones), "relegation");
  assert.equal(sim.zoneFor(18, 18, zones), "relegation");
});

const payload = {
  tiebreak: "tff",
  legs: 2,
  zones: [{ key: "champion", from: 1, to: 1 }, { key: "relegation", from: -1, to: -1 }],
  teams: teams("a", "b", "c"),
  played: [[0, 1, 1, 0], [1, 2, 2, 0], [2, 0, 0, 0]],
  fixtures: [{ id: "x", g: 3, home: 1, away: 0 }, { id: "y", g: 4, home: 2, away: 1 }, { id: "z", g: 5, home: 0, away: 2 }]
};

test("simulate: hızlı seçim 1-0/0-0/0-1, skor seçimi aynen; boş maç sayılmaz", () => {
  const base = sim.simulate(payload, {});
  assert.equal(base.applied, 0);
  assert.equal(base.open, 3);
  assert.equal(row(base.rows, "a").remaining, 2);
  const out = sim.simulate(payload, { x: "A", y: [4, 4] });
  assert.equal(out.applied, 2);
  assert.equal(row(out.rows, "a").points, 7);
  assert.equal(row(out.rows, "a").goalsFor, 2);
  assert.equal(row(out.rows, "c").goalsFor, 4);
  assert.equal(out.rows[0].zone, "champion");
  assert.equal(out.rows[2].zone, "relegation");
});

test("normalizePick: geçersiz girdiler reddedilir", () => {
  assert.equal(sim.normalizePick("Z"), null);
  assert.equal(sim.normalizePick([1]), null);
  assert.equal(sim.normalizePick([-1, 0]), null);
  assert.equal(sim.normalizePick([1.5, 0]), null);
  assert.equal(sim.normalizePick([31, 0]), null);
  assert.deepEqual(sim.normalizePick("D"), { home: 0, away: 0, result: "D", exact: false });
  assert.equal(sim.normalizePick([2, 3]).result, "A");
});

test("link kodlaması: gidiş-dönüş, büyük skorlar, boşluklar", () => {
  const fixtures = [{ id: "p", g: 150 }, { id: "q", g: 151 }, { id: "r", g: 152 }, { id: "s", g: 160 }];
  const picks = { p: "H", r: [12, 7], s: [3, 2] };
  const code = sim.encodePicks(fixtures, picks);
  assert.match(code, /^[0-9a-z]+~[0-9A-Za-z_.\-]+$/);
  assert.deepEqual(sim.decodePicks(fixtures, code), picks);
  assert.equal(sim.encodePicks(fixtures, {}), "");
  // Sonradan oynanan (artık listede olmayan) maçların simgesi yok sayılır.
  assert.deepEqual(sim.decodePicks(fixtures.slice(1), code), { r: [12, 7], s: [3, 2] });
  // Bozuk kod sessizce boş döner.
  assert.deepEqual(sim.decodePicks(fixtures, "zz"), {});
  assert.deepEqual(sim.decodePicks(fixtures, "~~~"), {});
});

test("tam sezon kodu kısa kalır (153 maç ≈ 160 karakter)", () => {
  const fixtures = Array.from({ length: 153 }, (_, i) => ({ id: `f${i}`, g: 153 + i }));
  const picks = {};
  fixtures.forEach((f, i) => { picks[f.id] = [i % 4, (i * 3) % 5]; });
  const code = sim.encodePicks(fixtures, picks);
  assert.ok(code.length <= 160, String(code.length));
  assert.deepEqual(sim.decodePicks(fixtures, code), picks);
});

test("randomScore: tohumlu üretici ile tekrarlanabilir, 0-6 arası", () => {
  let seed = 42;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const h = { played: 10, goalsFor: 20, goalsAgainst: 8 };
  const a = { played: 10, goalsFor: 9, goalsAgainst: 18 };
  for (let i = 0; i < 200; i += 1) {
    const [x, y] = sim.randomScore(h, a, rand);
    assert.ok(Number.isInteger(x) && x >= 0 && x <= 6);
    assert.ok(Number.isInteger(y) && y >= 0 && y <= 6);
  }
});

test("sayfa: tek H1, JSON-LD, kanonik, gömülü veri; sağlayıcı izi ve ağ isteği yok", async () => {
  const { renderPage } = await import("../scripts/generate-league-simulator-pages.mjs");
  const { SIMULATOR_LEAGUES } = await import("../scripts/lib/leagueSimulatorData.mjs");
  const league = SIMULATOR_LEAGUES.find((l) => l.id === "super-lig");
  const result = league.load(process.cwd());
  assert.equal(result.ok, true, result.reason);
  const n = result.data.teams.length;
  assert.equal(result.data.played.length + result.data.fixtures.length, n * (n - 1));
  const html = renderPage(league, result);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.futbolradar\.com\/super-lig-puan-durumu-simulatoru\.html" \/>/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(ld["@graph"].map((g) => g["@type"]), ["WebApplication", "BreadcrumbList", "FAQPage"]);
  const description = html.match(/<meta name="description" content="([^"]*)"/)[1];
  assert.ok(description.length <= 150, `açıklama ${description.length} karakter`);
  const data = JSON.parse(html.match(/<script type="application\/json" id="ls-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.fx.length, result.data.fixtures.length);
  assert.ok(data.teams.every((t) => /^[a-z0-9-]+$/.test(t[0])), "takım kimliği sayfa adresi (slug) olmalı");
  assert.doesNotMatch(html, /api-?football|api-sports|apisports|sağlayıcı/i);
  assert.doesNotMatch(html, /fetch\(|XMLHttpRequest/);
  assert.doesNotMatch(html, /href="#"/, "yer tutucu bağlantı yok (audit-interaction-routes)");
  assert.deepEqual(html.match(/<a\b(?![^>]*\b(?:href|id|name)\s*=)[^>]*>/gi) || [], [], "hedefsiz <a> yok (audit-interaction-routes)");
  assert.doesNotMatch(html, /href="https:\/\/(?:twitter\.com\/intent|www\.facebook\.com\/sharer|wa\.me)/, "dış paylaşım adresleri istemcide yazılır (kaynak izin listesi)");
});

test("gerçek veri: TFF kuralıyla hesaplanan güncel tablo resmî sırayla aynı", async () => {
  const { SIMULATOR_LEAGUES } = await import("../scripts/lib/leagueSimulatorData.mjs");
  const league = SIMULATOR_LEAGUES[0];
  const result = league.load(process.cwd());
  if (!result.data.aligned) return; // resmî tablo henüz son haftayı saymadı
  const out = sim.simulate({ ...result.data, fixtures: [], tiebreak: league.tiebreak, legs: league.legs, zones: league.zones }, {});
  assert.deepEqual(out.rows.map((r) => r.rank), out.rows.map((r) => r.officialRank));
});
