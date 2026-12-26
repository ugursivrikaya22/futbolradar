#!/usr/bin/env node
/**
 * OYUNCU SAYFASI: "PERFORMANS VERİSİ BEKLENİYOR" KUTUSU YOK.
 *
 * 1. Kurallar (services/playerSeasonBasics.js) sentetik girdiyle:
 *    süre aldı / süre almadı / bilinmiyor; kapsama eşiği; ad vetosu;
 *    kalecide gol yemediği maç; ölçülmemiş kart basılmaz.
 * 2. Profil kartı (player-profile.js): kutu yerine not ya da temel sayılar;
 *    kayıt yoksa bölüm hiç çizilmez.
 * 3. Futbolcu 360 (TR + EN): aynı cümle iki dilde, yeni başlık açılmadan.
 * 4. Üretilmiş dizin (data/player-season-basics.json) kurallarla tutarlı
 *    ve public aynasıyla aynı.
 *
 * Hiçbir denetim ağa çıkmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { renderPlayer360 } from "./lib/player360.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { computeSeasonBasics, MIN_COVERED_MATCHES } = require("../services/playerSeasonBasics.js");
const profileView = require("../player-profile.js");

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${name}\n       ${error.message}`);
  }
}

console.log("player-season-basics");

/* --- 1. Kurallar ---------------------------------------------------- */
const sameClub = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
const DATES = ["2026-08-15", "2026-08-22", "2026-08-29", "2026-09-12", "2026-09-19", "2026-10-03"];
const fixture = (date, home, away, homeGoals, awayGoals, extra = {}) => ({
  id: `${home}-${away}-${date}`, homeTeam: home, awayTeam: away, kickoff: `${date}T20:00:00+03:00`,
  league: "Süper Lig", status: "FINISHED", score: { home: homeGoals, away: awayGoals }, ...extra
});
const row = (providerPlayerId, name, date, extra = {}) => ({
  providerPlayerId: String(providerPlayerId), name, team: "Kulüp", matchId: `Kulüp-Rakip-${date}`,
  date, competition: "Süper Lig", minutes: 90, ...extra
});
const fixtures = DATES.map((date, index) => fixture(date, "Kulüp", "Rakip", 1, index % 2));
const players = [
  { id: "starter", name: "A. Oynayan", providerId: "1", currentTeam: "Kulüp", position: "Midfielder" },
  { id: "keeper", name: "K. Kaleci", providerId: "2", currentTeam: "Kulüp", position: "Goalkeeper" },
  { id: "bench", name: "Y. Yedek", providerId: "3", currentTeam: "Kulüp", position: "Defender" },
  { id: "mock", name: "M. Sahte", providerId: "mock-m-sahte", currentTeam: "Kulüp", position: "Defender" },
  { id: "elsewhere", name: "B. Başka", providerId: "5", currentTeam: "Kulüp", position: "Forward" },
  { id: "renamed", name: "D. Dilmen", providerId: "6", currentTeam: "Kulüp", position: "Forward" }
];
const historyRows = [
  ...DATES.map((date, index) => row(1, "A. Oynayan", date, { minutes: 80, goals: index === 0 ? 2 : undefined, assists: 1 })),
  ...DATES.map((date) => row(2, "K. Kaleci", date)),
  // Hazırlık maçı resmî değildir; sıfır dakikalı satır "süre aldı" sayılmaz.
  row(3, "Y. Yedek", "2026-07-20", { competition: "Hazırlık Maçı", matchId: "hazirlik" }),
  row(3, "Y. Yedek", DATES[0], { minutes: 0 }),
  { ...row(5, "B. Başka", DATES[1]), team: "Eski Kulüp", matchId: "eski" },
  // Aynı kişi önbellekte BAŞKA bir sağlayıcı kimliğiyle duruyor.
  row(99, "Deniz Dilmen", DATES[2])
];
const nameMatches = (player, name) => name.split(" ").at(-1) === player.name.split(" ").at(-1);
const compute = (extra = {}) => computeSeasonBasics({ players, historyRows, fixtures, sameClub, nameMatches, ...extra });

check("süre alan oyuncu: maç, dakika, gol, asist toplamı; kart alanı yok", () => {
  const basics = compute().starter;
  assert.deepEqual(
    { status: basics.status, matches: basics.matches, minutes: basics.minutes, goals: basics.goals, assists: basics.assists },
    { status: "played", matches: 6, minutes: 480, goals: 2, assists: 6 }
  );
  assert.equal(basics.asOf, "2026-10-03");
  assert.ok(!("yellowCards" in basics) && !("redCards" in basics), "önbellekte kart yok; ölçülmemiş sıfır yazılmaz");
  assert.ok(!("cleanSheets" in basics), "saha oyuncusunda gol yemediği maç basılmaz");
});

check("kaleci: gol yemediği maç skor kaydından; yarım maç sayılmaz", () => {
  assert.equal(compute().keeper.cleanSheets, 3, "rakibin gol atamadığı üç tam maç");
  const partial = historyRows.map((item) => (item.providerPlayerId === "2" && item.date === DATES[0] ? { ...item, minutes: 45 } : item));
  assert.equal(compute({ historyRows: partial }).keeper.cleanSheets, 2);
});

check("hiç resmî dakikası olmayan oyuncu: 'süre almadı' — veri tarihiyle", () => {
  const basics = compute().bench;
  assert.equal(basics.status, "no-minutes");
  assert.equal(basics.asOf, "2026-10-03");
  assert.equal(basics.coveredMatches, 6);
});

check("kanıt yetmiyorsa kayıt ÜRETİLMEZ (bilinmiyor)", () => {
  const result = compute();
  assert.ok(!("mock" in result), "gerçek sağlayıcı kimliği olmayan kayıt");
  assert.ok(!("elsewhere" in result), "başka takımda resmî dakikası olan oyuncu");
  assert.ok(!("renamed" in result), "adı başka kimlikle önbellekte geçen oyuncu");
  assert.ok(!("bench" in compute({ appearsInMatchLog: (player) => player.id === "bench" })), "maç günlüğü oyuncuyu görüyorsa");
  assert.ok(!("bench" in compute({ isActivePlayer: (player) => player.id !== "bench" })), "kulüpten ayrılmış kayıt");

  // Kapsama eşiği: maçların çoğu önbellekte değilse "süre almadı" denmez.
  const moreFixtures = fixtures.concat(["2026-10-17", "2026-10-24", "2026-11-01"].map((date) => fixture(date, "Rakip", "Kulüp", 0, 0)));
  assert.ok(!("bench" in compute({ fixtures: moreFixtures })), "kapsama %75'in altında");
  // Kadro kaydı olan maç kapsanmış sayılır.
  const withLineups = moreFixtures.map((item) => (item.homeTeam === "Rakip"
    ? { ...item, lineups: { home: { startXI: [{ name: "x" }] }, away: { startXI: [{ name: "y" }] } } } : item));
  assert.equal(compute({ fixtures: withLineups }).bench.status, "no-minutes");
  // Çok az maç kapsanıyorsa da denmez.
  const few = historyRows.filter((item) => item.date <= DATES[MIN_COVERED_MATCHES - 2]);
  assert.ok(!("bench" in compute({ historyRows: few, fixtures: fixtures.slice(0, MIN_COVERED_MATCHES - 1) })), "eşiğin altında maç");
});

/* --- 2. Profil kartı ------------------------------------------------ */
const field = (value) => ({ value, display: value, available: value !== null && value !== undefined });
const empty = { available: false, note: null };
const peers = { available: true, items: [{ id: "p2", name: "Eş Oyuncu", team: "Kulüp", position: "Kaleci", reason: "Rol yakınlığı", href: "futbolcu/es-oyuncu", rating: null }] };
function profile(seasonBasics, extra = {}) {
  return {
    id: "p1", name: "Test Oyuncu", credibility: { verified: true },
    identity: { team: field("Kulüp"), league: field(null), position: field("Kaleci"), age: field(20), shirtNumber: field(null), photo: field(null), contract: empty, birthDate: empty },
    score: { available: false, components: [] }, season: { available: false, metrics: [] }, form: { available: false },
    recent: { available: false }, analysis: { available: false }, strengths: empty, weaknesses: empty,
    similarPlayers: peers, alternatives: peers, rumors: { available: false, confirmed: [] }, transferHistory: [], formerTeams: [],
    data: { provider: "API-Football", status: "provider", ratingStatus: "estimated", metricCoverage: { available: 0, total: 10 }, matchLogAvailable: false, missingIdentityFields: [], updatedAt: "2026-11-06", transferUpdatedAt: "2026-07-26", note: "API-Football kadro uç noktasından senkronlandı." },
    seasonBasics, ...extra
  };
}
const render = (item) => profileView.renderProfileHtml(item, { hrefPrefix: "../", rootPrefix: "../", omit: profileView.P360_SUPERSEDED });

check("profil kartı: 'süre almadı' notu, kutu yok", () => {
  const html = render(profile({ status: "no-minutes", season: "2026/27", club: "Kulüp", asOf: "2026-11-05" }));
  assert.ok(html.includes("Bu sezon henüz resmî maçta süre almadı."));
  assert.ok(html.includes("<h2>Performans Verisi</h2>"), "bölüm başlığı korunur");
  assert.ok(html.includes("Son veri tarihi: 05.11.2026"));
  assert.ok(!/Performans verisi bekleniyor|player-empty-block/.test(html), "bekleniyor kutusu basılmaz");
});

check("profil kartı: süre alan oyuncuda temel sayılar; kalecide gol yemediği maç", () => {
  const html = render(profile({ status: "played", season: "2026/27", club: "Kulüp", matches: 12, minutes: 1084, goals: 0, assists: 1, cleanSheets: 5, asOf: "2026-11-05", coveredMatches: 12, teamMatches: 15 }));
  for (const [label, value] of [["Maç", 12], ["Dakika", 1084], ["Gol", 0], ["Asist", 1], ["Gol yemediği maç", 5]]) {
    assert.ok(html.includes(`<span>${label}</span><b>${value}</b>`), `${label} kartı`);
  }
  assert.ok(html.includes("Kayıtlı maç: 12 / 15"), "kısmi kapsama açıkça yazılır");
  assert.ok(!/Sarı|Kırmızı|Kart/.test(html.split("player-peer-section")[0]), "ölçülmemiş kart basılmaz");
  assert.ok(!/bekleniyor/i.test(html));
});

check("profil kartı: kayıt yoksa bölüm HİÇ çizilmez", () => {
  for (const basics of [null, undefined, { status: "unknown" }]) {
    const html = render(profile(basics));
    assert.ok(!html.includes("player-measurement-section"), "boş bölüm çizilmemeli");
    assert.ok(!/bekleniyor/i.test(html), "hiçbir 'bekleniyor' metni");
  }
});

check("profil kartı: ölçüm varsa mevcut bölümler aynen basılır", () => {
  const html = render(profile({ status: "no-minutes" }, { score: { available: true, value: 71, label: "İyi", confidence: { label: "Yüksek" }, formula: "f", components: [{ label: "Form", weight: 30, value: 70, available: true }] } }));
  assert.ok(html.includes("Oyuncu Skoru Kırılımı"));
  assert.ok(!html.includes("süre almadı"), "ölçümü olan oyuncuda not basılmaz");
});

/* --- 3. Futbolcu 360 (TR + EN) -------------------------------------- */
function model(seasonBasics, matchLog = { available: false, rows: [], totals: {} }) {
  return {
    id: "p1", season: "2026/27", verified: true,
    identity: { name: "Test Oyuncu", team: "Kulüp", position: "Kaleci", age: 20 },
    seasonStats: { available: false, core: [], positional: [] }, seasonBasics, profileEvidence: null,
    matchLog, formSeries: [], availability: { available: false, status: "unknown" },
    career: { available: false, stints: [], formerTeams: [] }, honours: { available: false, rows: [] },
    transfers: { available: false, rows: [] }, news: { transfer: [], general: [] },
    compare: { available: false, peers: [] }, internalLinks: []
  };
}
const headings = (html) => (html.match(/<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>/g) || []).map((item) => item.replace(/<[^>]+>/g, ""));

check("360: iki dilde aynı cümle; başlık yapısı değişmez", () => {
  const none = { status: "no-minutes", season: "2026/27", club: "Kulüp", asOf: "2026-11-05" };
  const tr = renderPlayer360(model(none), { locale: "tr", seasonBasics: "note" });
  const en = renderPlayer360(model(none), { locale: "en" });
  assert.ok(tr.includes("Bu sezon henüz resmî maçta süre almadı."));
  assert.ok(en.includes("No official minutes this season yet."));
  assert.ok(!tr.includes("Oynamadığı anlamına gelmez") && !en.includes("does not mean they did not play"), "çelişen boş durum notu basılmaz");
  for (const locale of ["tr", "en"]) {
    assert.deepEqual(
      headings(renderPlayer360(model(none), { locale })),
      headings(renderPlayer360(model(null), { locale })),
      `${locale}: H1–H3 kümesi aynı kalmalı`
    );
  }
});

check("360: süre alan oyuncuda EN sayfa sayıları maç bölümünde basar; TR sayfada kart taşır", () => {
  const played = { status: "played", season: "2026/27", club: "Kulüp", matches: 12, minutes: 1084, goals: 0, assists: 1, cleanSheets: 5, asOf: "2026-11-05", coveredMatches: 12, teamMatches: 12 };
  const en = renderPlayer360(model(played), { locale: "en" });
  for (const text of ["Appearances</span><b>12", "Minutes</span><b>1,084", "Goals</span><b>0", "Assists</span><b>1", "Clean Sheets</span><b>5", "official matches for Kulüp", "Data as of 05 Nov 2026"]) {
    assert.ok(en.includes(text), `EN: ${text}`);
  }
  assert.ok(!en.includes("Recorded matches:"), "tam kapsamada kapsama notu basılmaz");
  const tr = renderPlayer360(model(played), { locale: "tr", seasonBasics: "note" });
  assert.ok(!tr.includes('data-p360="season-basics"'), "TR'de sayılar profil kartında; 360 yığınında tekrar edilmez");
  assert.deepEqual(headings(en), headings(renderPlayer360(model(null), { locale: "en" })));
});

check("360: kayıt yoksa mevcut boş durum notu aynen kalır", () => {
  const tr = renderPlayer360(model(null), { locale: "tr", seasonBasics: "note" });
  assert.ok(tr.includes("Oynamadığı anlamına gelmez"));
  assert.ok(!tr.includes("süre almadı"));
});

/* --- 4. Üretilmiş dizin --------------------------------------------- */
check("dizin: geçerli kayıtlar, public aynası aynı, örnek oyuncu doğru", () => {
  const file = path.join(root, "data", "player-season-basics.json");
  const raw = fs.readFileSync(file, "utf8");
  assert.equal(raw, fs.readFileSync(path.join(root, "public", "data", "player-season-basics.json"), "utf8"), "public aynası eşit olmalı");
  const index = JSON.parse(raw);
  const knownPlayers = new Map(JSON.parse(fs.readFileSync(path.join(root, "data", "players.json"), "utf8")).map((player) => [player.id, player]));
  const entries = Object.entries(index.players);
  assert.ok(entries.length > 100, "dizin beklenmedik biçimde boş");
  for (const [id, record] of entries) {
    const player = knownPlayers.get(id);
    assert.ok(player, `${id}: players.json'da yok`);
    assert.match(String(player.providerId), /^\d+$/, `${id}: gerçek sağlayıcı kimliği şart`);
    assert.ok(["played", "no-minutes"].includes(record.status), `${id}: durum`);
    assert.match(String(record.asOf), /^\d{4}-\d{2}-\d{2}$/, `${id}: veri tarihi`);
    if (record.status === "played") {
      assert.ok(record.matches > 0 && record.minutes > 0, `${id}: süre alan oyuncunun maçı ve dakikası olmalı`);
      assert.ok(record.goals >= 0 && record.assists >= 0, `${id}: negatif sayı`);
    } else {
      assert.ok(record.coveredMatches >= MIN_COVERED_MATCHES, `${id}: kapsama eşiği`);
      assert.ok(record.coveredMatches / record.teamMatches >= 0.75, `${id}: kapsama oranı`);
      assert.ok(!("matches" in record), `${id}: 'süre almadı' kaydında sayı olmamalı`);
    }
  }
});

check("kaynakta 'Performans verisi bekleniyor' metni kalmadı", () => {
  for (const file of ["player-profile.js", "public/player-profile.js"]) {
    assert.ok(!fs.readFileSync(path.join(root, file), "utf8").includes("Performans verisi bekleniyor\","), `${file}: kutu başlığı`);
  }
  assert.equal(fs.readFileSync(path.join(root, "player-profile.js"), "utf8"), fs.readFileSync(path.join(root, "public", "player-profile.js"), "utf8"));
});

check("oyuncu sayfası üreticisi dizini sayfalardan önce yeniler; ağ çağrısı yok", () => {
  const generator = fs.readFileSync(path.join(root, "scripts", "generate-player-profile-pages.mjs"), "utf8");
  const call = generator.indexOf('"build-player-season-basics.mjs"');
  assert.ok(call > 0, "üretici dizin betiğini çağırmıyor");
  assert.ok(call < generator.indexOf("function pageHtml("), "dizin, sayfa üretiminden önce yenilenmeli");
  // Kapsama oranı resmî lig fikstürüne göre hesaplanır: maç kayıtları yeni
  // bitmiş maçları almıyorsa oran olduğundan yüksek çıkmamalı.
  assert.ok(fs.readFileSync(path.join(root, "scripts", "build-player-season-basics.mjs"), "utf8").includes("data/super-lig-fixtures.json"),
    "dizin üreteci resmî lig fikstürünü saymıyor");
  for (const file of ["scripts/build-player-season-basics.mjs", "services/playerSeasonBasics.js"]) {
    assert.ok(!/\bfetch\(|https?\.request|node:https/.test(fs.readFileSync(path.join(root, file), "utf8")), `${file} ağa çıkmamalı`);
  }
});

if (failures) {
  console.error(`\nplayer-season-basics: ${failures} denetim düştü.`);
  process.exit(1);
}
console.log("\nplayer-season-basics: tüm denetimler geçti.");
