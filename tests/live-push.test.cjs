"use strict";

/**
 * Canlı skor → MAÇ BAZLI push bildirimi zinciri.
 * Gerçek ağ yok: push servisi, abonelik deposu ve olay kilidi taklit edilir.
 *
 * KURAL: bildirim yalnızca o maça (★ favori + 🔔 açık) abone olan cihazlara
 * gider; olaylar yalnızca gol, kırmızı kart, penaltı; aynı olay iki kez
 * gitmez; maç bitince abonelik silinir.
 */
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const webPush = require("../services/webPush");
const store = require("../services/matchPushStore");
const notifier = require("../services/pushNotifier");
const pushConfig = require("../services/pushConfig");
const identity = require("../services/matchPushIdentity");
const { LiveScoreHub, detectMatchEvents, matchSnapshot } = require("../services/liveScoreStream");
const { handleMatchPush } = require("../server/matchPushRoute");

const ROOT = path.resolve(__dirname, "..");
const SLUG = "gaziantep-fk-besiktas-14-aralik-2026";
const ORIGINAL_STORE = { ...store };
const ORIGINAL_SEND = webPush.sendNotification;
const ORIGINAL_ENV = { ...process.env };

function liveMatch(extra = {}) {
  return {
    id: "1700001",
    providerId: "1700001",
    homeTeam: "Gaziantep FK",
    awayTeam: "Besiktas",
    homeTeamId: "3573",
    awayTeamId: "549",
    status: "LIVE",
    providerStatus: "1H",
    minute: 34,
    kickoff: "2026-12-14T17:00:00.000Z",
    score: { home: 0, away: 1 },
    events: [],
    ...extra
  };
}

let sent;
let rows; // sahte tablo: { endpoint, p256dh, auth, match_key, match_url, expires_at }
let claims;
let calls;

beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = "BTestPublicKey";
  process.env.VAPID_PRIVATE_KEY = "test-private-key";
  sent = [];
  claims = new Set();
  calls = [];
  const future = new Date(Date.now() + 3600e3).toISOString();
  rows = [
    { endpoint: "https://push.example/fan-a", p256dh: "k", auth: "a", match_key: `page:${SLUG}`, match_url: null, expires_at: future },
    { endpoint: "https://push.example/fan-b", p256dh: "k", auth: "a", match_key: "pid:1700001", match_url: "/mac-detay.html?id=1700001", expires_at: future },
    { endpoint: "https://push.example/other-match", p256dh: "k", auth: "a", match_key: "page:baska-mac-14-aralik-2026", match_url: null, expires_at: future }
  ];
  store.isConfigured = () => true;
  store.listByMatchKeys = async (keys) => { calls.push(["list", keys]); return rows.filter((row) => keys.includes(row.match_key)); };
  store.deleteMatch = async (keys) => { calls.push(["deleteMatch", keys]); rows = rows.filter((row) => !keys.includes(row.match_key)); };
  store.removeEndpoint = async (endpoint) => { calls.push(["removeEndpoint", endpoint]); rows = rows.filter((row) => row.endpoint !== endpoint); };
  store.purgeExpired = async () => { calls.push(["purge"]); };
  store.add = async (row) => { calls.push(["add", row]); };
  store.remove = async (endpoint, key) => { calls.push(["remove", endpoint, key]); };
  store.retainOnly = async (endpoint, keys) => { calls.push(["retain", endpoint, keys]); };
  webPush.sendNotification = async (subscription, payload) => {
    sent.push({ endpoint: subscription.endpoint, payload });
    return { ok: true, status: 201, expired: false };
  };
  // Paylaşılan kalıcı kilit: iki "sunucu örneği" aynı tabloyu görür.
  notifier.setEventLogForTests({ async claim(key) { if (claims.has(key)) return false; claims.add(key); return true; } });
});

afterEach(() => {
  Object.assign(store, ORIGINAL_STORE);
  webPush.sendNotification = ORIGINAL_SEND;
  process.env = { ...ORIGINAL_ENV };
  notifier.setEventLogForTests(null);
});

/* ------------------------------------------------------------------ */
/* VAPID: yalnızca ortam değişkeni                                     */
/* ------------------------------------------------------------------ */

test("VAPID keys come only from the environment, nothing is embedded in the repo", () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const config = pushConfig.vapidConfig();
  assert.equal(config.publicKey, "");
  assert.equal(config.privateKey, "");
  assert.equal(pushConfig.hasVapidKeys(), false);
  assert.equal(notifier.isConfigured(), false);
  process.env.VAPID_PUBLIC_KEY = "BTestPublicKey";
  process.env.VAPID_PRIVATE_KEY = "x";
  assert.equal(notifier.isConfigured(), true);

  // Depodaki istemci/sunucu kodunda VAPID anahtarı biçiminde (65 bayt, base64url) değer yok.
  const files = ["services/pushConfig.js", "pwa.js", "public/pwa.js", "live-follow.js", "sw.js", "scripts/inject-pwa.mjs", ".env.example", "index.html"];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.doesNotMatch(text, /["'=]B[A-Za-z0-9_-]{86}\b/, `${file}: VAPID anahtarı depoda olmamalı`);
    assert.doesNotMatch(text, /fr-vapid-public-key"\s+content=/, `${file}: anahtar sayfaya gömülmemeli`);
  }
});

/* ------------------------------------------------------------------ */
/* Bildirim metni                                                      */
/* ------------------------------------------------------------------ */

test("goal text is short: 'GOL! Gaziantep FK 0-1 Beşiktaş (34')' and opens the match page", () => {
  const prev = matchSnapshot(liveMatch({ minute: 33, score: { home: 0, away: 0 } }), "2026-12-14T17:33:00.000Z");
  const next = matchSnapshot(liveMatch({
    events: [{ type: "Goal", detail: "Normal Goal", time: "34'", teamId: "549", team: { name: "Besiktas" }, player: "C. Immobile" }]
  }), "2026-12-14T17:34:00.000Z");
  const events = detectMatchEvents(new Map([[prev.id, prev]]), [next], true);
  assert.deepEqual(events.map((event) => event.type), ["goal"]);
  const payload = notifier.buildPayload(events[0]);
  assert.equal(payload.title, "GOL! Gaziantep FK 0-1 Beşiktaş (34')");
  assert.equal(payload.body, "Immobile");
  assert.equal(payload.url, `/mac/${SLUG}`);
  assert.doesNotMatch(JSON.stringify(payload), /api-?football|api-sports|sportmonks|sofascore|thesportsdb/i);
});

test("red card and penalty texts", () => {
  const match = liveMatch({ minute: 52 });
  const red = notifier.buildPayload({ type: "red-card", side: "home", match, ordinal: 1, card: { player: "A. Kaya", time: "52'" } });
  assert.equal(red.title, "KIRMIZI KART! Gaziantep FK 0-1 Beşiktaş (52')");
  assert.equal(red.body, "Kaya · Gaziantep FK");
  const pen = notifier.buildPayload({ type: "penalty", side: "away", match, penalty: { time: "61'", key: "k1" } });
  assert.equal(pen.title, "PENALTI! Gaziantep FK 0-1 Beşiktaş (61')");
  assert.equal(pen.body, "Beşiktaş lehine");
  const penGoal = notifier.buildPayload({ type: "goal", side: "away", match: liveMatch({ score: { home: 0, away: 2 } }), scorer: { player: "C. Immobile", time: "62'", penalty: true } });
  assert.equal(penGoal.title, "GOL! Gaziantep FK 0-2 Beşiktaş (62', pen.)");
  assert.equal(notifier.buildPayload({ type: "kickoff", match }), null);
  assert.equal(notifier.buildPayload({ type: "halftime", match }), null);
});

/* ------------------------------------------------------------------ */
/* Yalnızca abone olunan maç                                           */
/* ------------------------------------------------------------------ */

test("an event goes only to devices subscribed to THAT match, once each", async () => {
  const event = { type: "goal", side: "away", match: liveMatch(), scorer: { player: "C. Immobile", time: "34'" } };
  const summary = await notifier.notifyMatchEvents([event]);
  assert.equal(summary.sent, 2);
  assert.deepEqual(sent.map((row) => row.endpoint).sort(), ["https://push.example/fan-a", "https://push.example/fan-b"]);
  assert.ok(!sent.some((row) => row.endpoint.includes("other-match")), "başka maçın abonesine gitmemeli");
  // Abonenin kaydettiği sayfa varsa o açılır.
  assert.equal(sent.find((row) => row.endpoint.endsWith("fan-b")).payload.url, "/mac-detay.html?id=1700001");
  assert.equal(sent.find((row) => row.endpoint.endsWith("fan-a")).payload.url, `/mac/${SLUG}`);
});

test("a match nobody subscribed to sends nothing", async () => {
  rows = [];
  const summary = await notifier.notifyMatchEvents([{ type: "goal", side: "home", match: liveMatch({ id: "9", providerId: "9", homeTeam: "Arsenal", awayTeam: "Chelsea" }) }]);
  assert.equal(summary.sent, 0);
  assert.equal(sent.length, 0);
});

test("the same event is never sent twice, even from a second server instance", async () => {
  const event = { type: "goal", side: "away", match: liveMatch(), scorer: { player: "C. Immobile", time: "34'" } };
  await notifier.notifyMatchEvents([event]);
  // İkinci sunucu örneği: süreç içi bellek boş, kalıcı kilit ortak.
  notifier.setEventLogForTests({ async claim(key) { if (claims.has(key)) return false; claims.add(key); return true; } });
  const second = await notifier.notifyMatchEvents([event]);
  assert.equal(second.sent, 0);
  assert.equal(second.duplicates, 1);
  assert.equal(sent.length, 2);
  assert.ok([...claims].every((key) => key.startsWith("mpush:goal:1700001:0-1")));
});

test("kickoff, halftime and lineups never produce a phone notification", async () => {
  const summary = await notifier.notifyMatchEvents([
    { type: "kickoff", match: liveMatch() },
    { type: "halftime", match: liveMatch({ providerStatus: "HT" }) },
    { type: "lineup", teams: ["Besiktas"], match: liveMatch() }
  ]);
  assert.equal(summary.sent, 0);
  assert.equal(sent.length, 0);
});

test("full time deletes the match's subscriptions and sends nothing", async () => {
  const summary = await notifier.notifyMatchEvents([{ type: "fulltime", match: liveMatch({ providerStatus: "FT" }) }]);
  assert.equal(sent.length, 0);
  assert.equal(summary.finished, 1);
  assert.deepEqual(rows.map((row) => row.endpoint), ["https://push.example/other-match"]);
  const deleted = calls.find((call) => call[0] === "deleteMatch")[1];
  assert.ok(deleted.includes(`page:${SLUG}`) && deleted.includes("pid:1700001"));
});

test("devices answered with 404/410 lose all their match subscriptions", async () => {
  webPush.sendNotification = async () => ({ ok: false, status: 410, expired: true });
  const summary = await notifier.notifyMatchEvents([{ type: "goal", side: "away", match: liveMatch() }]);
  assert.equal(summary.sent, 0);
  assert.deepEqual(calls.filter((call) => call[0] === "removeEndpoint").map((call) => call[1]).sort(),
    ["https://push.example/fan-a", "https://push.example/fan-b"]);
});

/* ------------------------------------------------------------------ */
/* Uçtan uca: canlı skor hub'ı → bildirim                              */
/* ------------------------------------------------------------------ */

test("live hub: goal, red card and penalty from the existing feed reach subscribers; FT removes them", async () => {
  const feed = [];
  const timers = [];
  const pending = [];
  const hub = new LiveScoreHub({
    provider: { name: "test" },
    fetchMatches: async () => feed.shift() || [],
    onMatchEvents: (events) => { pending.push(notifier.notifyMatchEvents(events)); },
    setTimer: (fn) => { timers.push(fn); return { unref() {} }; },
    clearTimer: () => {}
  });
  const goal = { id: "g1", type: "Goal", detail: "Normal Goal", time: "34'", teamId: "549", team: { name: "Besiktas" }, player: "C. Immobile" };
  const red = { id: "r1", type: "Card", detail: "Red Card", time: "52'", teamId: "3573", team: { name: "Gaziantep FK" }, player: "A. Kaya" };
  const pen = { id: "p1", type: "Var", detail: "Penalty confirmed", time: "61'", teamId: "549", team: { name: "Besiktas" } };
  feed.push(
    [liveMatch({ minute: 33, score: { home: 0, away: 0 } })],
    [liveMatch({ minute: 34, events: [goal] })],
    [liveMatch({ minute: 34, events: [goal] })], // aynı durum: yeni bildirim yok
    [liveMatch({ minute: 52, events: [goal, red] })],
    [liveMatch({ minute: 61, events: [goal, red, pen] })],
    [liveMatch({ minute: 90, providerStatus: "FT", status: "FINISHED", events: [goal, red, pen] })]
  );
  const unsubscribe = hub.subscribe(() => {});
  await hub.inFlight;
  for (let i = 0; i < 5; i += 1) {
    timers.shift()();
    await hub.inFlight;
  }
  unsubscribe();
  await Promise.all(pending);
  const titles = sent.filter((row) => row.endpoint.endsWith("fan-a")).map((row) => row.payload.title);
  assert.deepEqual(titles, [
    "GOL! Gaziantep FK 0-1 Beşiktaş (34')",
    "KIRMIZI KART! Gaziantep FK 0-1 Beşiktaş (52')",
    "PENALTI! Gaziantep FK 0-1 Beşiktaş (61')"
  ]);
  assert.equal(sent.length, 6, "iki abone × üç olay");
  assert.deepEqual(rows.map((row) => row.endpoint), ["https://push.example/other-match"], "maç bitince abonelik silinmeli");
});

/* ------------------------------------------------------------------ */
/* Kimlik çözümü ve abonelik ucu                                       */
/* ------------------------------------------------------------------ */

test("match identity: page slug, live id and team-name lookups agree", () => {
  identity.resetForTests();
  const page = identity.resolveMatch([SLUG]);
  assert.equal(page.matchKey, `page:${SLUG}`);
  assert.equal(page.url, `/mac/${SLUG}`);
  assert.equal(page.expiresAt, Date.parse("2026-12-14T20:00:00+03:00") + identity.MATCH_WINDOW_MS);
  assert.ok(identity.keysForLiveMatch(liveMatch()).includes(`page:${SLUG}`), "canlı akıştaki ASCII adlar aynı sayfayı bulmalı");
  assert.equal(identity.resolveMatch(["yok-boyle-bir-mac"]), null);
  assert.equal(identity.safePath("javascript:alert(1)"), null);
  assert.equal(identity.safePath("//evil.example/x"), null);
  assert.equal(identity.safePath("/mac/x"), "/mac/x");
});

function fakeRes() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    getHeader(name) { return this.headers[name.toLowerCase()]; },
    end(text) { this.body = text ? JSON.parse(text) : null; this.ended = true; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
async function call(method, body) {
  const res = fakeRes();
  await handleMatchPush({ method, body, headers: { "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}` }, socket: {} }, res);
  return res;
}
const SUB = { endpoint: "https://push.example/device", keys: { p256dh: "pk", auth: "au" } };

test("subscription endpoint: GET exposes only the env public key; POST/DELETE/PUT validate the match", async (t) => {
  // Saat maçın oynandığı ana sabitlenir; aksi hâlde test maç tarihi geçince kırılır.
  const realNow = Date.now;
  Date.now = () => Date.parse("2026-12-14T18:00:00.000Z");
  t.after(() => { Date.now = realNow; });
  let res = await call("GET");
  assert.deepEqual(res.body.data, { configured: true, publicKey: "BTestPublicKey" });
  delete process.env.VAPID_PRIVATE_KEY;
  res = await call("GET");
  assert.deepEqual(res.body.data, { configured: false, publicKey: null });
  process.env.VAPID_PRIVATE_KEY = "x";

  res = await call("POST", { subscription: SUB, matchIds: ["uydurma-mac"] });
  assert.equal(res.statusCode, 400);
  assert.equal(calls.filter((c) => c[0] === "add").length, 0);

  // Sonuç: maç bitmiş (fixture tarihi geçmiş) ise abonelik açılmaz.
  res = await call("POST", { subscription: SUB, matchIds: ["fenerbahce-gornik-zabrze-21-temmuz-2026"] });
  assert.equal(res.statusCode, 410);

  res = await call("POST", { subscription: SUB, matchIds: [SLUG], href: "javascript:alert(1)" });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const added = calls.find((c) => c[0] === "add")[1];
  assert.equal(added.matchKey, `page:${SLUG}`);
  assert.equal(added.matchUrl, `/mac/${SLUG}`);

  res = await call("DELETE", { endpoint: SUB.endpoint, matchIds: [SLUG] });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls.find((c) => c[0] === "remove").slice(1), [SUB.endpoint, `page:${SLUG}`]);

  res = await call("PUT", { endpoint: SUB.endpoint, keep: [{ matchIds: [SLUG] }, { matchIds: ["uydurma"] }] });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls.find((c) => c[0] === "retain").slice(1), [SUB.endpoint, [`page:${SLUG}`]]);
});

test("store builds PostgREST filters that only touch the given device/match", async () => {
  Object.assign(store, ORIGINAL_STORE);
  const seen = [];
  store.setRequestForTests(async (pathname, options) => { seen.push([options.method, decodeURIComponent(pathname)]); return []; });
  try {
    await store.remove("https://push.example/d", `page:${SLUG}`);
    await store.retainOnly("https://push.example/d", [`page:${SLUG}`]);
    await store.retainOnly("https://push.example/d", []);
    await store.deleteMatch([`page:${SLUG}`, "pid:1"]);
    await store.listByMatchKeys(["pid:1"]);
  } finally {
    store.setRequestForTests(null);
  }
  assert.deepEqual(seen.map((s) => s[0]), ["DELETE", "DELETE", "DELETE", "DELETE", "GET"]);
  assert.match(seen[0][1], /endpoint=eq\.https:\/\/push\.example\/d&match_key=eq\.page:/);
  assert.match(seen[1][1], /match_key=not\.in\.\("page:gaziantep/);
  assert.equal(seen[2][1], "push_match_subscriptions?endpoint=eq.https://push.example/d");
  assert.match(seen[3][1], /match_key=in\.\("page:.*","pid:1"\)/);
  assert.match(seen[4][1], /match_key=in\.\("pid:1"\)&expires_at=gt\./);
});

/* ------------------------------------------------------------------ */
/* SSE kapalıyken: /api/matches'in zaten okuduğu canlı satırlar        */
/* ------------------------------------------------------------------ */

function observerHub(clock) {
  return new LiveScoreHub({
    provider: { name: "test" },
    fetchMatches: async () => { throw new Error("observe() veri isteği atmamalı"); },
    now: () => clock.now,
    onMatchEvents: notifier.notifyMatchEvents,
    setTimer: () => ({ unref() {} }),
    clearTimer: () => {}
  });
}

test("observe(): /api/matches rows trigger the push without any SSE client and without a provider request", async () => {
  const { observeLiveScoresForPush } = require("../services/liveScoreStream");
  const clock = { now: Date.parse("2026-12-14T17:33:00.000Z") };
  const hub = observerHub(clock);
  // Bugünün listesi: canlı maç + başlamamış maç (yok sayılır).
  const notStarted = { ...liveMatch(), id: "1700009", providerId: "1700009", status: "SCHEDULED", providerStatus: "NS", score: { home: null, away: null } };
  assert.equal(await observeLiveScoresForPush([liveMatch({ minute: 33, score: { home: 0, away: 0 } }), notStarted], { hub, waitUntil: null }), false, "ilk görüntü taban çizgisidir");
  assert.equal(sent.length, 0);

  clock.now += 20000;
  const goalRows = [liveMatch({ events: [{ type: "Goal", detail: "Normal Goal", time: "34'", teamId: "549", team: { name: "Besiktas" }, player: "C. Immobile" }] }), notStarted];
  assert.equal(await observeLiveScoresForPush(goalRows, { hub, waitUntil: null }), true);
  assert.deepEqual(sent.map((item) => item.endpoint).sort(), ["https://push.example/fan-a", "https://push.example/fan-b"], "yalnızca bu maça abone olanlar");
  assert.equal(sent[0].payload.title, "GOL! Gaziantep FK 0-1 Beşiktaş (34')");

  // Aynı satırlar tekrar gelirse (CDN ıskası, ikinci okur) yeni olay yok.
  clock.now += 20000;
  await observeLiveScoresForPush(goalRows, { hub, waitUntil: null });
  assert.equal(sent.length, 2);

  // Başka bir sunucu örneği aynı golü kendi taban çizgisinden görse de olay kimliği tekilleştirir.
  const hub2 = observerHub(clock);
  await observeLiveScoresForPush([liveMatch({ minute: 33, score: { home: 0, away: 0 } })], { hub: hub2, waitUntil: null });
  clock.now += 20000;
  await observeLiveScoresForPush(goalRows, { hub: hub2, waitUntil: null });
  assert.equal(sent.length, 2, "aynı gol ikinci kez gitmez");
});

test("observe(): a long gap only re-baselines; finished match deletes its subscriptions", async () => {
  const { observeLiveScoresForPush } = require("../services/liveScoreStream");
  const clock = { now: Date.parse("2026-12-14T17:33:00.000Z") };
  const hub = observerHub(clock);
  await observeLiveScoresForPush([liveMatch({ minute: 33, score: { home: 0, away: 0 } })], { hub, waitUntil: null });
  clock.now += 11 * 60 * 1000; // 10 dakikadan uzun boşluk
  await observeLiveScoresForPush([liveMatch({ minute: 44, score: { home: 0, away: 1 } })], { hub, waitUntil: null });
  assert.equal(sent.length, 0, "boşluktan sonraki ilk görüntü eski golü yeni saymaz");

  clock.now += 20000;
  const registered = [];
  await observeLiveScoresForPush([liveMatch({ status: "FINISHED", providerStatus: "FT", minute: 90, score: { home: 0, away: 1 } })], { hub, waitUntil: (promise) => registered.push(promise) });
  assert.equal(registered.length, 1, "Vercel'de gönderim waitUntil ile yanıtı bekletmez");
  await Promise.all(registered);
  assert.ok(calls.some(([name, keys]) => name === "deleteMatch" && keys.includes(`page:${SLUG}`)), "maç bitince abonelik silinir");
  assert.equal(rows.some((row) => row.match_key === `page:${SLUG}` || row.match_key === "pid:1700001"), false);
  assert.equal(sent.length, 0, "maç sonu bildirimi gitmez");
});

test("/api/matches feeds the push watcher only for today's full list", () => {
  const { isCurrentListQuery } = require("../api/matches.js");
  const today = require("../services/matchStatus").istanbulDay(new Date().toISOString());
  assert.equal(isCurrentListQuery({}), true);
  assert.equal(isCurrentListQuery({ live: "all" }), true);
  assert.equal(isCurrentListQuery({ date: today, locale: "en" }), true);
  assert.equal(isCurrentListQuery({ date: "2020-01-01" }), false, "başka günün listesi");
  assert.equal(isCurrentListQuery({ league: "203" }), false, "kısmi liste bitiş sanılmasın");
});
