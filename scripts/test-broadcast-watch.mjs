#!/usr/bin/env node
/**
 * YAYIN İZLEYİCİSİ TESTLERİ — ağ YOK, saat sabit, kaynaklar fixture HTML.
 *
 *  1. Kanal bulunan maç: iki kaynak aynı kanalı söyler → "verified", etiket
 *     kanalı yazar, schema broadcaster'a girer.
 *  2. Bulunamayan maç: hiçbir kaynak listelemez → "pending", yedek metin
 *     "Yayıncı kuruluş henüz açıklamadı, son kontrol: SS:DD"; maça ≤1 saat
 *     kala bir kez uyarı.
 *  3. Kaynaklar arasında çelişki: kanal YAYINLANMAZ (resmî tek kaynak varsa
 *     yalnızca "doğrulanmamış" olarak).
 *  + tek kaynak → doğrulanmamış; elle giriş asla ezilmez/taranmaz;
 *    06:00 kuralı ve 30/10 dk aralıkları; ayrıştırıcılar; uç nokta yetkisi.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sources = require("../services/broadcastSources.js");
const watch = require("../services/broadcastWatch.js");
const schedule = require("../services/broadcastSchedule.js");
const routes = require("../server/broadcastRoutes.js");
const { createFetchText } = require("../services/broadcastFetch.js");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("broadcast-watch");

// ── Fixture kaynak sayfaları ─────────────────────────────────────────────
function nextData(props) {
  return `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: props } })}</script></body></html>`;
}
function beinPage(rows) {
  return nextData({ listTvGuides: rows.map(([date, time, name]) => ({ event_date: date, event_time: time, name })) });
}
function fotomacArticle(lines) {
  return `<html><body><article>${lines.map((l) => `<p>${l}</p>`).join("\n")}</article></body></html>`;
}
const FOTOMAC_SITEMAP = `<?xml version="1.0"?><urlset>
<url><loc>https://www.fotomac.com.tr/haberler/2026/11/30/30-kasim-2026-mac-programi-hangi-maclar-var-123</loc></url>
</urlset>`;
const FOTOMAC_URL = "https://www.fotomac.com.tr/haberler/2026/11/30/30-kasim-2026-mac-programi-hangi-maclar-var-123";

// 30 Kasım 2026 Pazartesi — beIN haftası bu güne denk gelir.
const DAY = "2026-11-30";
const match = (home, away, clock, extra = {}) => ({
  id: `${home}-${away}`, providerId: `${home}-${away}`, homeTeam: home, awayTeam: away,
  kickoff: `${DAY}T${clock}:00+03:00`, competitionId: "super-lig", league: "Süper Lig", status: "SCHEDULED", ...extra
});
const FOUND = match("Samsunspor", "Gençlerbirliği", "16:00");
const MISSING = match("Kocaelispor", "Göztepe", "19:00");
const CONFLICT = match("Trabzonspor", "Kasımpaşa", "20:00");

function fakeFetch(pages) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    for (const [needle, body] of pages) if (url.includes(needle)) return { ok: true, url, body };
    return { ok: true, url, body: beinPage([]) };
  };
  fn.calls = calls;
  return fn;
}

const PAGES = [
  ["beinsports.com.tr/yayin-akisi/beinsports/", beinPage([["11/30/2026", "16:00", "Samsunspor - Gençlerbirliği"], ["11/30/2026", "20:00", "Trabzonspor - Kasımpaşa"]])],
  ["fotomac.com.tr/sitemap", FOTOMAC_SITEMAP],
  ["fotomac.com.tr/haberler", fotomacArticle([
    "16.00 Samsunspor - Gençlerbirliği &mdash; beIN SPORTS 1",
    "20.00 Trabzonspor - Kasımpaşa &mdash; beIN SPORTS 2"
  ])]
];

// broadcastSchedule paketlenmiş veriyi okur; testte bellekteki kopya verilir.
function withData({ scan = { records: [], checks: [] }, overrides = { records: [] }, verifications = [] }, fn) {
  const restore = schedule.__setBroadcastDataForTests({ scan, overrides, verifications });
  try { return fn(); } finally { restore(); }
}

const at = (clock) => new Date(`${DAY}T${clock}:00+03:00`);

// ── 1-3: üç ana senaryo ──────────────────────────────────────────────────
let afterScan;
await check("kanal bulunan maç: iki kaynak aynı kanal → verified, schema broadcaster", async () => {
  const fetchText = fakeFetch(PAGES);
  const r = await watch.runBroadcastWatch({ now: at("06:05"), matches: [FOUND, MISSING, CONFLICT], state: null, manualRecords: [], log: null, fetchText, days: 1 });
  afterScan = r;
  assert.equal(r.summary.dailyScan, true, "06:00 sonrası ilk koşu günlük taramadır");
  const rec = r.state.records.find((x) => x.homeTeam === "Samsunspor");
  assert.ok(rec, "kayıt yazılmalı");
  assert.equal(rec.state, "verified");
  assert.equal(rec.turkey, "beIN SPORTS 1");
  assert.ok(rec.sources.length >= 2, "iki kaynak kaydedilmeli");
  const label = withData({ scan: r.state }, () => schedule.broadcastLabel(FOUND, "tr"));
  assert.equal(label.state, "verified");
  assert.match(label.text, /beIN SPORTS 1/);
  assert.doesNotMatch(label.text, /doğrulanmamış/);
  assert.deepEqual(withData({ scan: r.state }, () => schedule.schemaBroadcastChannels(FOUND)), ["beIN SPORTS 1"]);
  // Her deneme kütüğe: maç, kaynak, sonuç, zaman.
  const entry = r.log.find((e) => e.match.includes("Samsunspor") && e.source === "bein");
  assert.ok(entry && entry.at && entry.result === "bulundu" && entry.kickoff === "16:00");
});

await check("bulunamayan maç: pending + 'henüz açıklamadı, son kontrol: SS:DD' + 1 saat kala tek uyarı", async () => {
  const label = withData({ scan: afterScan.state }, () => schedule.broadcastLabel(MISSING, "tr"));
  assert.equal(label.state, "pending");
  assert.equal(label.channel, "");
  assert.equal(label.text, "Yayıncı kuruluş henüz açıklamadı, son kontrol: 06:05");
  assert.match(withData({ scan: afterScan.state }, () => schedule.broadcastLabel(MISSING, "en")).text, /^Broadcaster not announced yet, last checked: 06:05$/);
  assert.deepEqual(withData({ scan: afterScan.state }, () => schedule.schemaBroadcastChannels(MISSING)), []);
  // 18:15 → maça 45 dk: uyarı bir kez.
  const r1 = await watch.runBroadcastWatch({ now: at("18:15"), matches: [MISSING], state: afterScan.state, manualRecords: [], log: afterScan.log, fetchText: fakeFetch(PAGES), days: 1 });
  assert.equal(r1.alerts.length, 1, "maça 1 saat kala uyarı");
  assert.match(r1.alerts[0].match, /Kocaelispor/);
  const r2 = await watch.runBroadcastWatch({ now: at("18:30"), matches: [MISSING], state: r1.state, manualRecords: [], log: r1.log, fetchText: fakeFetch(PAGES), days: 1 });
  assert.equal(r2.alerts.length, 0, "aynı maç için ikinci uyarı yok");
  // Uydurma yok: hiçbir kayıt yazılmadı.
  assert.equal(r2.state.records.some((x) => x.homeTeam === "Kocaelispor"), false);
});

await check("çelişen kaynaklar: kanal doğrulanmış YAYINLANMAZ, resmî kaynak yalnızca 'doğrulanmamış'", async () => {
  const d = sources.decideBroadcast([
    { source: "bein", official: true, channels: ["beIN SPORTS 1"] },
    { source: "fotomac", official: false, channels: ["beIN SPORTS 2"] }
  ]);
  assert.equal(d.state, "conflict");
  assert.equal(d.conflict, true);
  assert.deepEqual(d.channels, ["beIN SPORTS 1"]);
  const none = sources.decideBroadcast([
    { source: "fotomac", official: false, channels: ["beIN SPORTS 2"] },
    { source: "x", official: false, channels: ["TRT 1"] }
  ]);
  assert.equal(none.state, "conflict");
  assert.deepEqual(none.channels, []);
  const rec = afterScan.state.records.find((x) => x.homeTeam === "Trabzonspor");
  assert.ok(!rec || rec.state !== "verified", "çelişkili maç doğrulanmış yazılmamalı");
  const label = withData({ scan: afterScan.state }, () => schedule.broadcastLabel(CONFLICT, "tr"));
  assert.notEqual(label.state === "verified" && !label.unverified, true);
  assert.deepEqual(withData({ scan: afterScan.state }, () => schedule.schemaBroadcastChannels(CONFLICT)), [], "çelişkili kanal schema'ya girmez");
});

// ── Ek kurallar ──────────────────────────────────────────────────────────
await check("tek kaynak → 'doğrulanmamış' etiketi, schema'ya girmez", async () => {
  const d = sources.decideBroadcast([{ source: "bein", official: true, channels: ["beIN SPORTS 1"] }]);
  assert.equal(d.state, "unverified");
  const scan = { records: [{ date: DAY, homeTeam: "Kocaelispor", awayTeam: "Göztepe", turkey: "beIN SPORTS 3", state: "unverified", sources: ["bein"] }] };
  const label = withData({ scan }, () => schedule.broadcastLabel(MISSING, "tr"));
  assert.match(label.text, /beIN SPORTS 3 \(doğrulanmamış\)/);
  assert.equal(label.unverified, true);
  assert.deepEqual(withData({ scan }, () => schedule.schemaBroadcastChannels(MISSING)), []);
});

await check("elle giriş otomatik taramayı ezer ve hiç taranmaz/silinmez", async () => {
  const manual = [{ date: DAY, homeTeam: "Samsunspor", awayTeam: "Gençlerbirliği", turkey: "TRT 1", sourceUrl: "https://www.trt1.com.tr/yayin-akisi", verifiedAt: "2026-11-30T05:00:00Z", manual: true }];
  const fetchText = fakeFetch(PAGES);
  const r = await watch.runBroadcastWatch({ now: at("06:05"), matches: [FOUND], state: null, manualRecords: manual, log: null, fetchText, days: 1 });
  assert.equal(r.summary.manual, 1);
  assert.equal(r.state.records.some((x) => x.homeTeam === "Samsunspor"), false, "otomatik kayıt yazılmaz");
  assert.equal(r.log.some((e) => e.match.includes("Samsunspor") && e.source === "bein"), false, "kaynak denenmez");
  assert.ok(schedule.isManualMatch(FOUND, manual));
  const label = withData({ scan: afterScan.state, overrides: { records: manual } }, () => schedule.broadcastLabel(FOUND, "tr"));
  assert.match(label.text, /TRT 1/, "elle giriş otomatik 'beIN SPORTS 1' kaydını ezer");
});

await check("06:00 günlük tarama ve 30/10 dk yeniden deneme aralıkları", async () => {
  const r = await watch.runBroadcastWatch({ now: at("05:50"), matches: [MISSING], state: null, manualRecords: [], log: null, fetchText: fakeFetch(PAGES), days: 1 });
  assert.equal(r.summary.dailyScan, false, "06:00'dan önce günlük tarama yok");
  const base = { lastCheckedAt: at("10:00").toISOString() };
  const due = (clock, kickoff = MISSING) => watch.dueDecision({ nowMs: at(clock).getTime(), match: kickoff, check: base });
  assert.equal(due("10:20").due, false, "maça >3 saat: 30 dk dolmadan tekrar yok");
  assert.equal(due("10:31").due, true, "maça >3 saat: 30 dk sonra tekrar");
  const near = { lastCheckedAt: at("16:30").toISOString() };
  assert.equal(watch.dueDecision({ nowMs: at("16:36").getTime(), match: MISSING, check: near }).due, false);
  assert.equal(watch.dueDecision({ nowMs: at("16:41").getTime(), match: MISSING, check: near }).due, true, "maça <3 saat: 10 dk");
  assert.equal(watch.dueDecision({ nowMs: at("19:05").getTime(), match: MISSING, check: near }).due, false, "başlamış maç denenmez");
});

await check("ayrıştırıcılar: beIN, Fotomaç, S Sport, TRT 1 (tekrar yayın elenir)", async () => {
  const bein = sources.parseBeinChannelPage(beinPage([["11/30/2026", "16:00", "Samsunspor - Gençlerbirliği"]]), "beIN SPORTS 1");
  assert.equal(bein.length, 1);
  assert.equal(bein[0].channels[0], "beIN SPORTS 1");
  assert.equal(sources.findFotomacProgramUrl(FOTOMAC_SITEMAP, DAY), FOTOMAC_URL);
  const foto = sources.parseFotomacProgram(fotomacArticle(["16.00 Samsunspor - Gençlerbirliği &mdash; beIN SPORTS 1", "19.00 A - B &mdash; teyit bekleniyor"]), DAY);
  assert.equal(foto.length >= 1, true);
  assert.deepEqual(foto.find((x) => /Samsunspor/.test(x.home || x.title || "")).channels, ["beIN SPORTS 1"]);
  assert.equal(foto.some((x) => (x.channels || []).length && /A/.test(x.home || "") && x.away === "B"), false, "'teyit bekleniyor' kanal sayılmaz");
  const ics = Buffer.from("BEGIN:VEVENT\nDTSTART:20261130T170000Z\nEND:VEVENT").toString("base64");
  const ss = sources.parseSSportSchedule(`<ul><li><span>20:00</span><h3>Galatasaray – Monaco</h3><img alt="S Sport"><a href="data:text/calendar;base64,${ics}">ekle</a></li></ul>`);
  assert.equal(ss.length, 1);
  assert.match(ss[0].channels.join(","), /S Sport/);
  const trt = sources.parseTrt1Schedule(nextData({ tvChannels: [{ title: "TRT 1", past: [], current: null, upcoming: [
    { title: "UEFA Avrupa Ligi: Fenerbahçe - Roma", starttime: "2026-11-30T20:45:00Z", isRepeat: false },
    { title: "UEFA Avrupa Ligi: Fenerbahçe - Roma (Tekrar)", starttime: "2026-12-01T02:00:00Z", isRepeat: true }
  ] }] }));
  assert.equal(trt.length, 1, "tekrar yayın elenmeli");
  assert.equal(trt[0].channels[0], "TRT 1");
});

await check("eşleştirme: aynı şehir kulübü karışmaz, ±15 dk tolerans", async () => {
  assert.equal(sources.sameTeam("Manchester City", "Manchester United"), false);
  assert.equal(sources.sameTeam("Amed SF", "Amed Sportif Faaliyetler"), true);
  const row = { date: DAY, time: "16:10", home: "Samsunspor", away: "Gençlerbirliği", channels: ["beIN SPORTS 1"] };
  assert.equal(sources.rowMatches({ ...FOUND, __day: DAY }, row), true);
  assert.equal(sources.rowMatches({ ...FOUND, __day: DAY }, { ...row, time: "17:00" }), false);
});

await check("izinli kaynak dışı adres çekilmez (fetch hiç çağrılmaz)", async () => {
  let called = 0;
  const fetchText = createFetchText({ fetcher: async () => { called += 1; return new Response("x"); }, timeoutMs: 50 });
  const res = await fetchText("https://tr.wikipedia.org/wiki/S%C3%BCper_Lig");
  assert.equal(res.ok, false);
  assert.equal(called, 0);
});

// ── Uç noktalar: yetkisiz yazım yok ─────────────────────────────────────
function fakeRes() {
  return { statusCode: 0, headers: {}, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; }, end(b) { this.body = b || ""; return this; }, json(o) { this.body = JSON.stringify(o); return this; } };
}
await check("uç noktalar: cron/override anahtarsız 401, override geçersiz kaynak 400, durum herkese açık", async () => {
  const saved = { CRON_SECRET: process.env.CRON_SECRET, EDITOR_TOKEN: process.env.EDITOR_TOKEN };
  process.env.CRON_SECRET = "test-cron";
  process.env.EDITOR_TOKEN = "test-editor";
  try {
    const r1 = fakeRes();
    await routes.handleBroadcastWatch({ method: "GET", headers: {}, query: {} }, r1);
    assert.equal(r1.statusCode, 401);
    const r2 = fakeRes();
    await routes.handleBroadcastOverride({ method: "POST", headers: {}, query: {}, body: {} }, r2);
    assert.equal(r2.statusCode, 401);
    const r3 = fakeRes();
    await routes.handleBroadcastOverride({ method: "POST", headers: { authorization: "Bearer wrong" }, query: {}, body: {} }, r3);
    assert.equal(r3.statusCode, 401);
    assert.ok(routes.validateOverride({ date: DAY, homeTeam: "A", awayTeam: "B", channels: ["TRT 1"], sourceUrl: "https://tr.wikipedia.org/x" }).error, "Wikipedia kaynağı reddedilir");
    assert.ok(routes.validateOverride({ date: DAY, homeTeam: "A", awayTeam: "B", channels: [] }).error, "kanalsız elle giriş reddedilir");
    const ok = routes.validateOverride({ date: DAY, homeTeam: "A", awayTeam: "B", channels: ["TRT 1"], sourceUrl: "https://www.trt1.com.tr/yayin-akisi" });
    assert.equal(ok.value.turkey, "TRT 1");
    const items = routes.buildStatus({ schedule: afterScan.state, overrides: { records: [] }, verifications: [], today: DAY });
    assert.equal(items[routes.statusKey(DAY, "Samsunspor", "Gençlerbirliği")].state, "verified");
    assert.equal(items[routes.statusKey(DAY, "Kocaelispor", "Göztepe")].lastChecked, "06:05");
    // Sayfadaki satır anahtarı ile durum anahtarı aynı biçimde.
    assert.equal(schedule.broadcastKey(FOUND), routes.statusKey(DAY, "Samsunspor", "Gençlerbirliği"));
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

console.log(`broadcast-watch OK (${passed} bölüm)`);
