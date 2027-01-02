#!/usr/bin/env node
/**
 * WHERE TO WATCH — ABD / İngiltere yayın satırı, saat dilimleri, sayfa,
 * menü, şerit, arama ve maç bazında tarama ayrıştırıcısı.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const intl = require("../services/intlBroadcast.js");
const rights = JSON.parse(fs.readFileSync(path.join(root, "data", "broadcast-rights-intl.json"), "utf8"));
const NOW = new Date("2026-12-06T12:00:00Z");

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`✗ ${name}\n  ${error.message}`);
    process.exitCode = 1;
  }
}

const pl = { homeTeam: "Arsenal", awayTeam: "Chelsea", kickoff: "2026-12-12T17:30:00+03:00", league: "Premier League", competitionId: "premier-league" };
const sl = { homeTeam: "Eyüpspor", awayTeam: "Galatasaray", kickoff: "2026-12-12T19:00:00+03:00", league: "Süper Lig", competitionId: "super-lig" };

intl.setData({ rights, matches: { records: [] } });

/* ---------------- hak tablosu ---------------- */
check("tablo: kapsamdaki her turnuva, her satırda https kaynak ve tarih", () => {
  for (const id of intl.WATCH_COMPETITION_IDS) {
    const row = rights.competitions[id];
    assert.ok(row, id);
    for (const region of ["us", "uk"]) {
      const entry = row[region];
      assert.ok(entry && entry.verifiedAt && entry.sources.length, `${id}/${region}`);
      for (const source of entry.sources) assert.match(source.url, /^https:\/\//);
      if (entry.status === "verified") assert.notEqual(entry.evidence, "trade-press", `${id}/${region} yalnızca sektör basını`);
    }
  }
  assert.ok(rights.reverifyEveryDays <= 31, "ayda bir yeniden doğrulama");
});

check("lig düzeyi: 'Available on X (check local listings)'", () => {
  const rows = intl.intlBroadcasts(pl, { now: NOW });
  assert.deepEqual(rows.map((row) => row.region), ["us", "uk"]);
  assert.equal(rows[0].text, "Available on NBC / USA Network / Peacock (check local listings)");
  assert.equal(rows[1].text, "Available on Sky Sports / TNT Sports (check local listings)");
});

check("doğrulanmamış satır gizli (İngiltere'de Süper Lig)", () => {
  const rows = intl.intlBroadcasts(sl, { now: NOW });
  assert.deepEqual(rows.map((row) => row.region), ["us"]);
});

check("süresi geçmiş satır gizli (maxAgeDays)", () => {
  assert.equal(intl.intlBroadcasts(pl, { now: new Date("2027-03-01T00:00:00Z") }).length, 0);
});

check("kapsam dışı / yanlış sağlayıcı numaralı lig: satır yok", () => {
  assert.equal(intl.intlBroadcasts({ ...pl, providerLeagueId: "585" }, { now: NOW }).length, 0);
  assert.equal(intl.intlBroadcasts({ ...pl, league: "Eredivisie", competitionId: "eredivisie" }, { now: NOW }).length, 0);
});

check("maç bazında kayıt lig satırının önüne geçer; kaynaksız kayıt yok sayılır", () => {
  intl.setData({ rights, matches: { records: [
    { date: "2026-12-12", homeTeam: "Arsenal FC", awayTeam: "Chelsea", uk: { channels: ["TNT Sports"], sourceUrl: "https://www.premierleague.com/en/news/1" } },
    { date: "2026-12-12", homeTeam: "Arsenal", awayTeam: "Chelsea", us: { channels: ["Telemundo"], sourceUrl: "" } }
  ] } });
  const rows = intl.intlBroadcasts(pl, { now: NOW });
  assert.equal(rows.find((row) => row.region === "uk").text, "TNT Sports");
  assert.equal(rows.find((row) => row.region === "uk").state, "match");
  assert.equal(rows.find((row) => row.region === "us").state, "league");
  intl.setData({ rights, matches: { records: [] } });
});

check("saatler: ET, PT, UK, TRT", () => {
  assert.deepEqual(intl.kickoffTimes("2026-12-12T17:30:00+03:00"), { et: "9:30 AM ET", pt: "6:30 AM PT", uk: "14:30 UK", tr: "17:30 TRT" });
  assert.equal(intl.kickoffTimes("2026-12-12T08:00:00+03:00").pt, "Fri 9:00 PM PT");
});

/* ---------------- sayfa ---------------- */
const { renderPage, TITLE } = await import("./generate-en-where-to-watch-page.mjs");
const page = renderPage({ now: NOW, matches: [pl, sl], registry: [] }).html;

check("sayfa: SEO başlığı ve 'soccer'", () => {
  for (const phrase of ["Where to Watch", "TV Channel", "Live Stream", "Kick-off Time (ET/UK)"]) assert.ok(TITLE.includes(phrase), phrase);
  assert.match(page, /soccer/i);
  assert.match(page, /<link rel="canonical" href="https:\/\/www\.futbolradar\.com\/en\/where-to-watch\.html"/);
});

check("sayfa: maç kartı ABD, İngiltere ve Türkiye satırı + dört saat", () => {
  assert.match(page, /Arsenal vs Chelsea/);
  assert.match(page, /9:30 AM ET/);
  assert.match(page, /6:30 AM PT/);
  assert.match(page, /14:30 UK/);
  assert.match(page, /17:30 TRT/);
  assert.match(page, /<dt>US<\/dt><dd>Available on NBC/);
  assert.match(page, /<dt>UK<\/dt><dd>Available on Sky Sports/);
  assert.match(page, /<dt>Türkiye<\/dt><dd>beIN SPORTS/);
});

check("sayfa: veri kaynağı görünmez, 'not been announced' yok, JSON-LD geçerli", () => {
  for (const entry of Object.values(rights.competitions).flatMap((row) => [row.us, row.uk]).filter(Boolean)) {
    for (const source of entry.sources || []) assert.ok(!page.includes(source.url), source.url);
  }
  assert.ok(!/not been announced/i.test(page));
  assert.ok(!/api-football|thesportsdb|sportmonks/i.test(page));
  const blocks = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.ok(blocks.length);
  for (const block of blocks) JSON.parse(block[1]);
});

check("sayfa: üretilmiş dosya ve site haritası", () => {
  assert.ok(fs.existsSync(path.join(root, "en", "where-to-watch.html")));
  for (const file of ["sitemap.xml", "sitemaps/sitemap-en.xml"]) {
    assert.ok(fs.readFileSync(path.join(root, file), "utf8").includes("<loc>https://www.futbolradar.com/en/where-to-watch.html</loc>"), file);
  }
});

/* ---------------- menü, şerit, maç sayfası ---------------- */
const { NAV_KEYS } = require("../services/i18n.js");
check("menü: EN birincil listede Transfer Radar'ın yanında; TR menüsü değişmedi", () => {
  const keys = NAV_KEYS.en.primary.map((item) => item.key);
  const at = keys.indexOf("nav.whereToWatch");
  assert.ok(at > 0);
  assert.equal(keys[at - 1], "nav.transferRadar");
  assert.ok(keys.includes("nav.columns"));
  assert.ok(!NAV_KEYS.tr.primary.some((item) => item.key === "nav.whereToWatch"));
});

const { siteHeader } = await import("./lib/layout.mjs");
check("üst çubuk: EN'de katlanmayan 'Where to Watch' düğmesi, TR'de yok", () => {
  const en = siteHeader({ base: "../", locale: "en" });
  assert.match(en, /class="nav-watch" href="\.\.\/en\/where-to-watch\.html"/);
  assert.ok(!siteHeader({ base: "./", locale: "tr" }).includes("nav-watch"));
});

const { whereToWatchStripHtml, matchTvChannelHtml } = await import("./lib/whereToWatch.mjs");
check("şerit ve maç sayfası TV bloğu", () => {
  assert.match(whereToWatchStripHtml("../"), /Where to watch today's matches →/);
  const block = matchTvChannelHtml(pl);
  assert.match(block, /TV channel/);
  assert.match(block, /<dt>US<\/dt>/);
  assert.match(block, /<dt>UK<\/dt>/);
  assert.match(block, /Kick-off time \(ET\/UK\)/);
  assert.equal(matchTvChannelHtml({ ...pl, league: "Eredivisie", competitionId: "eredivisie", broadcast: null }), "");
});

check("ortak yerleşim şeridi EN ana sayfa ve maç sayfalarına basar", () => {
  const src = fs.readFileSync(path.join(root, "scripts", "apply-shared-layout.mjs"), "utf8");
  assert.match(src, /shared-layout:wtw-strip:start/);
  assert.match(src, /en\/index\.html/);
  assert.match(src, /\^en\\\/match\\\//);
});

check("EN maç sayfaları TV bloğunu taşır (başlamamış/canlı maç)", () => {
  const src = fs.readFileSync(path.join(root, "scripts", "lib", "matchSeoPage.mjs"), "utf8");
  assert.match(src, /locale === "en" && \(state === "pre" \|\| state === "live"\) \? matchTvChannelHtml\(entry\)/);
});

/* ---------------- arama ---------------- */
check("arama: 'watch' kayıtları yalnızca EN'de, ilk sırada", () => {
  const src = fs.readFileSync(path.join(root, "site.js"), "utf8");
  const start = src.indexOf("function scoreEntry");
  const end = src.indexOf("function escapeHtml", start);
  const fold = (v) => String(v || "").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/\s+/g, " ").trim();
  // eslint-disable-next-line no-new-func
  const scoreEntry = new Function("foldTurkish", `${src.slice(start, end)}; return scoreEntry;`)(fold);
  const index = [
    { type: "team", title: "Galatasaray", subtitle: "Süper Lig", locale: "en" },
    { type: "watch", title: "Where to Watch", href: "en/where-to-watch.html", keywords: "where to watch tv channel live stream", locale: "en" },
    { type: "watch", title: "Eyüpspor vs Galatasaray", href: "en/where-to-watch.html#m-x", keywords: "where to watch eyupspor galatasaray", locale: "en" }
  ];
  const rank = (needle, locale) => index.map((entry) => ({ entry, score: scoreEntry(entry, fold(needle), locale) })).filter((r) => r.score >= 0).sort((a, b) => b.score - a.score).map((r) => r.entry.title);
  assert.equal(rank("galatasaray", "en")[0], "Eyüpspor vs Galatasaray");
  assert.equal(rank("where to watch", "en")[0], "Where to Watch");
  assert.equal(rank("eyüpspor vs gal", "en")[0], "Eyüpspor vs Galatasaray");
  assert.deepEqual(rank("galatasaray", "tr"), ["Galatasaray"]);
});

/* ---------------- tarama ayrıştırıcısı ---------------- */
const { parseBroadcastSelections } = await import("./lib/intlScheduleParser.mjs");
const { mergeRecords } = await import("./scan-intl-broadcast-schedule.mjs");
check("ayrıştırıcı: resmî duyuru satırları (UK ve US biçimi)", () => {
  const rows = parseBroadcastSelections("<h3>Saturday 12 December</h3><p>12:30 Arsenal v Chelsea (TNT Sports)</p><p>15:00 Spurs v Wolves*</p><h3>Sunday, Dec. 13</h3><p>Man Utd v. Everton, 11:30 a.m. ET, USA Network</p>", { year: 2026 });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { day: "2026-12-12", time: "12:30", homeTeam: "Arsenal", awayTeam: "Chelsea", channels: ["TNT Sports"] });
  assert.equal(rows[1].homeTeam, "Manchester United");
  assert.deepEqual(rows[1].channels, ["USA Network"]);
});

check("tarama birleştirme: yalnızca listedeki maç, eski kayıt budanır", () => {
  const { records, added } = mergeRecords({
    previous: [{ date: "2026-11-01", homeTeam: "A", awayTeam: "B", uk: { channels: ["X"], sourceUrl: "https://x" } }],
    parsed: [
      { day: "2026-12-12", homeTeam: "Arsenal", awayTeam: "Chelsea", channels: ["TNT Sports"], region: "uk", competition: "premier-league", sourceName: "PL", sourceUrl: "https://www.premierleague.com/en/news/1" },
      { day: "2026-12-12", homeTeam: "Nobody", awayTeam: "Else", channels: ["Sky Sports"], region: "uk", competition: "premier-league", sourceName: "PL", sourceUrl: "https://www.premierleague.com/en/news/1" }
    ],
    watchRows: [{ competitionId: "premier-league", match: pl }],
    now: NOW
  });
  assert.equal(added, 1);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].uk.channels, ["TNT Sports"]);
});

console.log(`[where-to-watch] ${passed} kontrol geçti${process.exitCode ? ", HATA var" : ""}.`);
