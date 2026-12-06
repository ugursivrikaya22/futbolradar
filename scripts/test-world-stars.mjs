#!/usr/bin/env node
/**
 * Dünya Yıldızları sözleşme testi: seçim listesi, TR/EN sayfa başlıkları,
 * JSON-LD Person, site haritası, eksik veride bölüm gizleme, kaynak adı
 * sızıntısı, EN'de "soccer", menü ve otomatik bağlantı kuralları.
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildMatchers, linkHtml, aliasesFor } from "./inject-world-star-links.mjs";
import { renderPlayerPage, rewriteSitemap } from "./generate-world-stars-pages.mjs";

const require = createRequire(import.meta.url);
const WS = require("../services/worldStars.js");
const { NAV_KEYS, ROUTES, dynamicRoutePairs } = require("../services/i18n.js");

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}\n${error.stack}`);
    process.exitCode = 1;
  }
}
const mainOf = (html) => html.slice(html.search(/<main\b/), html.lastIndexOf("</main>"));
const ldOf = (html) => JSON.parse((html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1]);

const config = WS.loadConfig();

test("config: 50 oyuncu, altı lig, benzersiz kimlik, geçerli mevki", () => {
  assert.equal(config.players.length, 50);
  const ids = new Set(config.players.map((p) => p.id));
  assert.equal(ids.size, 50);
  for (const league of Object.keys(WS.LEAGUES)) {
    assert.ok(config.players.some((p) => p.league === league), `${league} temsil edilmiyor`);
  }
  for (const p of config.players) {
    assert.ok(WS.POSITIONS[p.position], `${p.id} mevki`);
    assert.ok(p.providerId, `${p.id} providerId`);
    assert.ok(!/^[A-Z]\.\s/.test(p.name), `${p.id} tam ad değil: ${p.name}`);
  }
  assert.ok(config.selectedAt && config.nextReviewAt, "aylık seçim damgası");
});

test("her oyuncu için TR + EN sayfa: başlık, H1, kanonik, hreflang, JSON-LD Person", () => {
  for (const p of config.players) {
    for (const [rel, title] of [
      [`dunya-yildizlari/${p.id}.html`, `${p.name} istatistikleri ve analizi 2026-27`],
      [`en/world-stars/${p.id}.html`, `${p.name} stats and analysis 2026-27`]
    ]) {
      const html = read(rel);
      const esc = title.replaceAll("&", "&amp;").replaceAll("'", "&#039;");
      assert.ok(html.includes(`<title>${esc}</title>`), `${rel} başlık`);
      assert.ok(new RegExp(`<h1>${esc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</h1>`).test(html), `${rel} H1`);
      assert.ok(html.includes(`<link rel="canonical" href="https://www.futbolradar.com/${rel}"`), `${rel} kanonik`);
      assert.ok(html.includes('hreflang="en"') && html.includes('hreflang="tr-TR"'), `${rel} hreflang`);
      const ld = ldOf(html);
      const person = ld["@graph"].find((n) => n["@type"] === "Person");
      assert.ok(person && person.name === p.name, `${rel} Person`);
    }
  }
});

test("merkez sayfalar: filtre (lig + mevki), 50 kart, menüde", () => {
  for (const rel of ["dunya-yildizlari.html", "en/world-stars.html"]) {
    const html = read(rel);
    assert.ok(html.includes('id="ws-filter"') && html.includes('name="league"') && html.includes('name="position"'), `${rel} filtre`);
    assert.equal((html.match(/<li data-league="/g) || []).length, 50, `${rel} kart sayısı`);
  }
  assert.ok(NAV_KEYS.tr.primary.some((i) => i.key === "nav.worldStars" && i.preferredHref === "dunya-yildizlari.html"));
  assert.ok(NAV_KEYS.en.primary.some((i) => i.key === "nav.worldStars" && i.preferredHref === "en/world-stars.html"));
  assert.ok(ROUTES.some((r) => r.key === "worldStars"));
  assert.ok(read("dunya-yildizlari.html").includes(">Dünya Yıldızları<") || read("dunya-yildizlari.html").includes("Dünya Yıldızları"));
});

test("site haritası: merkez + tüm oyuncu sayfaları (TR + EN)", () => {
  const xml = read("sitemap.xml");
  assert.ok(xml.includes("<loc>https://www.futbolradar.com/dunya-yildizlari.html</loc>"));
  assert.ok(xml.includes("<loc>https://www.futbolradar.com/en/world-stars.html</loc>"));
  for (const p of config.players) {
    assert.ok(xml.includes(`<loc>https://www.futbolradar.com/dunya-yildizlari/${p.id}.html</loc>`), `${p.id} TR`);
    assert.ok(xml.includes(`<loc>https://www.futbolradar.com/en/world-stars/${p.id}.html</loc>`), `${p.id} EN`);
  }
  assert.equal(dynamicRoutePairs("world-stars").length >= 50, true, "rota çiftleri");
  // Yeniden yazma eski kaydı düşürür, diğerlerine dokunmaz.
  const sample = `<?xml version="1.0"?>\n<urlset>\n  <url>\n    <loc>https://www.futbolradar.com/dunya-yildizlari/eski.html</loc>\n  </url>\n  <url>\n    <loc>https://www.futbolradar.com/x.html</loc>\n  </url>\n</urlset>\n`;
  const out = rewriteSitemap(sample, []);
  assert.ok(!out.includes("eski.html") && out.includes("x.html"));
});

test("veri kaynağı adı hiçbir sayfada görünmüyor; EN sayfalar 'soccer' kullanıyor", () => {
  const banned = /api-football|api-sports|apifootball|\bTFF\b|Transfermarkt|Understat|Sofascore|TheSportsDB|beinsports\.com/i;
  const files = ["dunya-yildizlari.html", "en/world-stars.html", ...config.players.flatMap((p) => [`dunya-yildizlari/${p.id}.html`, `en/world-stars/${p.id}.html`])];
  for (const rel of files) {
    const html = read(rel);
    // preconnect/dns-prefetch etiketleri okuyucuya görünmez ve yayından önce
    // scripts/scrub-provider-traces.mjs tarafından tüm sitede silinir.
    const own = (html.slice(0, html.indexOf("<body")) + mainOf(html)).replace(/<link\b[^>]*rel="(?:preconnect|dns-prefetch)"[^>]*>/g, "");
    assert.ok(!banned.test(own), `${rel} kaynak adı: ${(own.match(banned) || [])[0]}`);
    if (rel.startsWith("en/")) {
      const main = mainOf(html);
      assert.ok(/soccer/i.test(html), `${rel} soccer yok`);
      assert.ok(!/\bfootball\b/i.test(main.replace(/<[^>]+>/g, " ")), `${rel} gövdede 'football'`);
    }
  }
});

// ── eksik veri: bölüm gizlenir, uydurma yok ──
const stubSources = (over = {}) => ({
  leaders: { cache: {} },
  superLigLeaders: null,
  history: { rows: [] },
  historyIndex: new Map(),
  calendar: { matches: [] },
  superLigFixtures: { rounds: [] },
  radar: { items: [] },
  players: [],
  helpers: {
    sameClub: (a, b) => a === b,
    teamSlug: () => null,
    applyVerifiedBroadcast: (m) => m,
    broadcastChannel: (m) => (m.broadcast && m.broadcast.turkey) || null,
    playerUrls: null
  },
  ...over
});
const NOW = new Date("2026-12-06T12:00:00+03:00");
const oneStar = { players: [{ id: "test-oyuncu", name: "Test Oyuncu", providerId: "999", league: "premier-league", position: "FW" }] };

test("veri yoksa: istatistik/son maç/analiz/sıradaki maç/karşılaştırma bölümleri çizilmez, sayfa noindex", () => {
  const [m] = WS.buildWorldStars({ config: oneStar, sources: stubSources(), analysisState: null, now: NOW });
  assert.equal(m.stats, null);
  assert.equal(m.recent.length, 0);
  assert.equal(m.next, null);
  assert.equal(m.analysis, null);
  assert.equal(m.compare, null);
  const html = renderPlayerPage(m, "tr", { now: NOW });
  for (const id of ["ws-sezon", "ws-son-maclar", "ws-analiz", "ws-sirada", "ws-karsilastir"]) {
    assert.ok(!html.includes(`id="${id}"`), `${id} gizlenmeli`);
  }
  assert.ok(/<meta name="robots" content="noindex,follow"/.test(html));
});

test("veri varsa: istatistik, sıra, son maçlar, sıradaki maç (kanal) ve analiz gerçek değerlerden", () => {
  const leaders = { cache: { "topscorers:39:2026": { updatedAt: "2026-12-01T00:00:00Z", rows: [{ rank: 2, providerId: "999", name: "T. Oyuncu", team: "Örnek FC", goals: 7, assists: 3, appearances: 10, minutes: 900 }] } } };
  const history = { rows: [1, 2, 3, 4, 5, 6].map((i) => ({ providerPlayerId: "999", matchId: `m${i}`, date: `2026-11-0${i}`, opponent: `Rakip ${i}`, team: "Örnek FC", competition: "Premier League", minutes: 90, goals: i % 2, rating: 7, shots: 3, passAccuracy: 80 })) };
  const calendar = { matches: [{ id: "x", kickoff: "2026-12-08T20:00:00+03:00", homeTeam: "Örnek FC", awayTeam: "Başka FC", status: "NS", league: "Premier League", broadcast: { turkey: "Kanal 1" } }] };
  const src = stubSources({ leaders, history, historyIndex: WS.historyIndex(history), calendar });
  const [m] = WS.buildWorldStars({ config: oneStar, sources: src, analysisState: null, now: NOW });
  assert.equal(m.stats.goals, 7);
  assert.equal(m.stats.goalRank, 2);
  assert.equal(m.stats.goalsPer90, 0.7);
  assert.equal(m.recent.length, 5, "en fazla 5 maç");
  assert.equal(m.recent[0].date, "2026-11-06", "en yeni maç önce");
  assert.equal(m.next.channel, "Kanal 1");
  assert.ok(m.analysis.tr.includes("10 maçta 7 gol, 3 asist"));
  assert.ok(m.analysis.tr.includes("Premier Lig'de"));
  assert.ok(m.analysis.en.includes("7 goals and 3 assists in 10 Premier League matches"));
  const html = renderPlayerPage(m, "en", { now: NOW });
  assert.ok(html.includes("Kanal 1") && html.includes('id="ws-sirada"') && html.includes("bugun-hangi-mac-hangi-kanalda.html"));
});

test("sıradaki maç: saati kesinleşmemiş (yer tutucu saatli) maç gösterilmez", () => {
  const tbd = { id: "t", kickoff: "2026-12-08T12:00:00+03:00", time: "12:00", homeTeam: "Örnek FC", awayTeam: "Başka FC", status: "SCHEDULED", providerStatus: "TBD", kickoffConfirmed: false, league: "Premier League" };
  const leaders = { cache: { "topscorers:39:2026": { updatedAt: "2026-12-01T00:00:00Z", rows: [{ rank: 1, providerId: "999", name: "T. Oyuncu", team: "Örnek FC", goals: 7, assists: 3, appearances: 10, minutes: 900 }] } } };
  const [m] = WS.buildWorldStars({ config: oneStar, sources: stubSources({ leaders, calendar: { matches: [tbd] } }), analysisState: null, now: NOW });
  assert.equal(m.next, null);
  const [m2] = WS.buildWorldStars({ config: oneStar, sources: stubSources({ leaders, calendar: { matches: [{ ...tbd, providerStatus: "NS", kickoffConfirmed: true }] } }), analysisState: null, now: NOW });
  assert.ok(m2.next && m2.next.kickoff === tbd.kickoff);
});

test("haftalık analiz: 8 günden taze kayıt kullanılır, bayat kayıt yok sayılır", () => {
  const leaders = { cache: { "topscorers:39:2026": { rows: [{ rank: 1, providerId: "999", team: "Örnek FC", goals: 5, assists: 0, appearances: 5, minutes: 450 }] } } };
  const src = stubSources({ leaders });
  const fresh = { generatedAt: "2026-12-02T00:00:00Z", players: { "test-oyuncu": { tr: "DONDURULMUŞ", en: "FROZEN" } } };
  const [a] = WS.buildWorldStars({ config: oneStar, sources: src, analysisState: fresh, now: NOW });
  assert.equal(a.analysis.tr, "DONDURULMUŞ");
  const stale = { ...fresh, generatedAt: "2026-11-20T00:00:00Z" };
  const [b] = WS.buildWorldStars({ config: oneStar, sources: src, analysisState: stale, now: NOW });
  assert.notEqual(b.analysis.tr, "DONDURULMUŞ");
});

// ── otomatik bağlantı ──
const stars = [
  { id: "erling-haaland", name: "Erling Haaland", aliases: ["Erling Haaland"] },
  { id: "fermin", name: "Fermín", aliases: ["Fermín"] },
  { id: "kylian-mbappe", name: "Kylian Mbappé", aliases: ["Kylian Mbappé"] }
];
const matchers = buildMatchers(stars);

test("bağlantı: gövdedeki ilk geçiş bağlanır; head, başlık, mevcut bağlantı ve betik dokunulmaz", () => {
  const html = `<html><head><title>Erling Haaland raporu</title><script type="application/ld+json">{"name":"Erling Haaland"}</script></head><body><main><h1>Erling Haaland gol attı</h1><p><a href="/x">Erling Haaland</a></p><p>Bu maçta Erling Haaland iki kez, sonra yine Erling Haaland.</p><script>var n="Kylian Mbappe";</script><p>Kylian Mbappe ve Fermín de vardı.</p></main></body></html>`;
  const r = linkHtml(html, { matchers, locale: "tr", fileRel: "mac-raporu/a.html" });
  assert.deepEqual([...r.linked].sort(), ["erling-haaland", "kylian-mbappe"]);
  // `<a href="/x">` zaten bir bağlantı, içi atlanır; ilk düz metin geçişi bağlanır.
  assert.ok(r.html.includes('Bu maçta <a class="ws-autolink" href="../dunya-yildizlari/erling-haaland.html">Erling Haaland</a> iki kez, sonra yine Erling Haaland.'));
  assert.ok(r.html.includes('<a class="ws-autolink" href="../dunya-yildizlari/kylian-mbappe.html">Kylian Mbappe</a>'), "aksansız yazım");
  assert.ok(!r.html.includes('href="../dunya-yildizlari/fermin.html"'), "kısa tek ad bağlanmaz");
  assert.ok(r.html.includes("<h1>Erling Haaland gol attı</h1>"), "H1 aynı");
  assert.ok(r.html.startsWith(html.slice(0, html.indexOf("<main>"))), "head aynı");
  assert.ok(r.html.includes('var n="Kylian Mbappe";'), "betik aynı");
  const again = linkHtml(r.html, { matchers, locale: "tr", fileRel: "mac-raporu/a.html" });
  assert.equal(again.linked.length, 0, "idempotent");
});

test("bağlantı: EN sayfalar EN oyuncu sayfasına gider; aliases kısaltma içermez", () => {
  const r = linkHtml("<main><p>Erling Haaland scored.</p></main>", { matchers, locale: "en", fileRel: "en/match-report/a.html" });
  assert.ok(r.html.includes('href="../world-stars/erling-haaland.html"'));
  assert.deepEqual(aliasesFor({ name: "Harry Kane", aliases: ["H. Kane", "Harry Kane"] }), ["Harry Kane"]);
});

test("yayın zinciri: üretici ve bağlantı adımı postprocess zincirinde", async () => {
  const chain = read("scripts/lib/postprocessChain.mjs");
  assert.ok(chain.includes('script: "generate-world-stars-pages.mjs"'));
  assert.ok(chain.includes('script: "inject-world-star-links.mjs"'));
  const wf = read(".github/workflows/world-stars.yml");
  assert.ok(wf.includes("select-world-stars.mjs --apply") && wf.includes("refresh-world-star-analyses.mjs --apply"));
});

if (process.exitCode) {
  console.error(`[world-stars] test başarısız`);
} else {
  console.log(`[world-stars] ${passed} test geçti`);
}
