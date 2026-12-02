"use strict";

/**
 * Canlı skor → favori takım push bildirimi zinciri.
 * Gerçek ağ yok: push servisi, abonelik deposu ve olay kilidi taklit edilir.
 */
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const webPush = require("../services/webPush");
const store = require("../services/pushSubscriptionStore");
const notifier = require("../services/pushNotifier");
const pushConfig = require("../services/pushConfig");
const { LiveScoreHub, detectMatchEvents, matchSnapshot, detectFinishedByDisappearance } = require("../services/liveScoreStream");

const ORIGINAL = {
  send: webPush.sendNotification,
  listByTeam: store.listByTeam,
  remove: store.removeSubscription,
  markSent: store.markSent,
  storeConfigured: store.isConfigured,
  env: { ...process.env }
};

function liveMatch(extra = {}) {
  return {
    id: "1500001",
    providerId: "1500001",
    homeTeam: "Besiktas",
    awayTeam: "Galatasaray",
    homeTeamId: "549",
    awayTeamId: "645",
    status: "LIVE",
    providerStatus: "1H",
    minute: 30,
    kickoff: "2026-11-30T17:00:00.000Z",
    score: { home: 0, away: 1 },
    events: [],
    ...extra
  };
}

let sent;
let removed;
let subscribersByKey;
let claims;

beforeEach(() => {
  process.env.VAPID_PRIVATE_KEY = "test-private-key";
  sent = [];
  removed = [];
  claims = new Set();
  subscribersByKey = {
    besiktas: [{ endpoint: "https://push.example/bjk", p256dh: "k", auth: "a", notification_types: ["goal", "fulltime"] }],
    galatasaray: [
      { endpoint: "https://push.example/gs", p256dh: "k", auth: "a", notification_types: ["goal"] },
      { endpoint: "https://push.example/bjk", p256dh: "k", auth: "a", notification_types: ["goal", "fulltime"] }
    ]
  };
  store.isConfigured = () => true;
  store.listByTeam = async (key) => subscribersByKey[key] || [];
  store.removeSubscription = async (endpoint) => { removed.push(endpoint); };
  store.markSent = async () => {};
  webPush.sendNotification = async (subscription, payload) => {
    sent.push({ endpoint: subscription.endpoint, payload });
    return { ok: true, status: 201, expired: false };
  };
  // Paylaşılan kalıcı kilit: iki "sunucu örneği" aynı tabloyu görür.
  notifier.setEventLogForTests({ async claim(key) { if (claims.has(key)) return false; claims.add(key); return true; } });
});

afterEach(() => {
  webPush.sendNotification = ORIGINAL.send;
  store.listByTeam = ORIGINAL.listByTeam;
  store.removeSubscription = ORIGINAL.remove;
  store.markSent = ORIGINAL.markSent;
  store.isConfigured = ORIGINAL.storeConfigured;
  process.env = { ...ORIGINAL.env };
  notifier.setEventLogForTests(null);
});

test("public VAPID key ships in the repo, private key only from the environment", () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const config = pushConfig.vapidConfig();
  assert.match(config.publicKey, /^B[A-Za-z0-9_-]{86}$/);
  assert.equal(config.privateKey, "");
  assert.equal(pushConfig.hasVapidKeys(), false);
  assert.equal(notifier.isConfigured(), false);
  process.env.VAPID_PRIVATE_KEY = "x";
  assert.equal(notifier.isConfigured(), true);
});

test("provider ASCII team names resolve to favourite-team ids and Turkish display names", () => {
  assert.equal(notifier.slugForTeamName("Besiktas", undefined, "549"), "besiktas");
  assert.equal(notifier.slugForTeamName("Besiktas"), "besiktas");
  assert.equal(notifier.slugForTeamName("Istanbul Basaksehir"), "564");
  assert.equal(notifier.slugForTeamName("Juventus"), null);
  assert.equal(notifier.displayTeamName("Besiktas", "549"), "Beşiktaş");
  assert.equal(notifier.shortPlayerName("D. Vlahović"), "Vlahović");
  assert.equal(notifier.shortPlayerName("Mauro Icardi"), "Mauro Icardi");
});

test("goal payload names the scorer and minute from the live event feed", () => {
  const prev = matchSnapshot(liveMatch(), "2026-11-30T17:30:00.000Z");
  const next = matchSnapshot(liveMatch({
    minute: 31,
    score: { home: 1, away: 1 },
    events: [{ type: "Goal", detail: "Normal Goal", time: "31'", teamId: "549", team: { name: "Besiktas" }, player: "D. Vlahović" }]
  }), "2026-11-30T17:31:00.000Z");
  const events = detectMatchEvents(new Map([[prev.id, prev]]), [next], true);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].scorer, { player: "D. Vlahović", time: "31'", ownGoal: false, penalty: false });
  const payload = notifier.buildPayload(events[0]);
  assert.equal(payload.title, "⚽ GOL! Beşiktaş 1-1 Galatasaray");
  assert.equal(payload.body, "Vlahović 31'");
  assert.equal(`${payload.title} – ${payload.body}`, "⚽ GOL! Beşiktaş 1-1 Galatasaray – Vlahović 31'");
  assert.doesNotMatch(JSON.stringify(payload), /api-?football|api-sports/i);
});

test("goal without a provider event falls back to team and minute, never an invented name", () => {
  const payload = notifier.buildPayload({ type: "goal", side: "away", match: liveMatch({ minute: 44, score: { home: 0, away: 2 } }) });
  assert.equal(payload.title, "⚽ GOL! Beşiktaş 0-2 Galatasaray");
  assert.equal(payload.body, "Galatasaray golü · 44'");
});

test("goal reaches each subscriber once, honours preferences and is never sent twice", async () => {
  const event = { type: "goal", side: "home", match: liveMatch({ score: { home: 1, away: 1 } }), scorer: { player: "D. Vlahović", time: "31'" } };
  const first = await notifier.notifyMatchEvents([event]);
  assert.equal(first.sent, 2);
  assert.deepEqual(sent.map((row) => row.endpoint).sort(), ["https://push.example/bjk", "https://push.example/gs"]);

  // Aynı golü ikinci bir sunucu örneği (süreç içi bellek boş) de gördü.
  notifier.setEventLogForTests({ async claim(key) { if (claims.has(key)) return false; claims.add(key); return true; } });
  const second = await notifier.notifyMatchEvents([event]);
  assert.equal(second.sent, 0);
  assert.equal(second.duplicates, 1);
  assert.equal(sent.length, 2);
});

test("halftime and full time go to subscribers who chose match-end notifications", async () => {
  await notifier.notifyMatchEvents([
    { type: "halftime", match: liveMatch({ providerStatus: "HT", score: { home: 1, away: 1 } }) },
    { type: "fulltime", match: liveMatch({ providerStatus: "FT", score: { home: 2, away: 1 } }) }
  ]);
  assert.deepEqual(sent.map((row) => [row.endpoint, row.payload.title, row.payload.body]), [
    ["https://push.example/bjk", "⏸ İlk yarı sona erdi", "Beşiktaş 1-1 Galatasaray"],
    ["https://push.example/bjk", "🏁 Maç sona erdi", "Beşiktaş 2-1 Galatasaray"]
  ]);
});

test("subscriptions answered with 404 or 410 are deleted", async () => {
  webPush.sendNotification = async (subscription) => ({
    ok: false,
    status: subscription.endpoint.endsWith("gs") ? 410 : 404,
    expired: true
  });
  const summary = await notifier.notifyMatchEvents([{ type: "goal", side: "away", match: liveMatch({ score: { home: 0, away: 2 } }) }]);
  assert.equal(summary.sent, 0);
  assert.deepEqual(removed.sort(), ["https://push.example/bjk", "https://push.example/gs"]);
});

test("a late-stage match that leaves the live list is final only after two missing polls", () => {
  const prev = matchSnapshot(liveMatch({ providerStatus: "2H", minute: 90, score: { home: 2, away: 1 } }), "2026-11-30T18:50:00.000Z");
  const early = matchSnapshot(liveMatch({ id: "2", providerId: "2", providerStatus: "1H", minute: 20 }), "2026-11-30T18:50:00.000Z");
  const first = detectFinishedByDisappearance(new Map([[prev.id, prev], [early.id, early]]), [], new Map());
  assert.equal(first.events.length, 0);
  assert.deepEqual([...first.pending.keys()], [prev.id]);
  const second = detectFinishedByDisappearance(new Map(), [], first.pending);
  assert.deepEqual(second.events.map((event) => [event.type, event.match.score.home, event.match.score.away]), [["fulltime", 2, 1]]);
  // Geri dönen maç (geçici eksik yanıt) bitmiş sayılmaz.
  const back = detectFinishedByDisappearance(new Map(), [prev], first.pending);
  assert.equal(back.events.length, 0);
});

test("live hub emits goal, halftime and full time from its own polling only", async () => {
  const rows = [];
  const delivered = [];
  let timers = [];
  const hub = new LiveScoreHub({
    provider: { name: "test" },
    fetchMatches: async () => rows.splice(0, 1)[0] || [],
    onMatchEvents: (events) => { delivered.push(...events); },
    setTimer: (fn) => { timers.push(fn); return { unref() {} }; },
    clearTimer: () => {}
  });
  const live = (extra) => liveMatch({ providerStatus: "2H", minute: 70, ...extra });
  rows.push(
    [live({ providerStatus: "1H", minute: 44, score: { home: 0, away: 1 } })],
    [live({ providerStatus: "HT", minute: 45, score: { home: 0, away: 1 } })],
    [live({ minute: 86, score: { home: 1, away: 1 }, events: [{ type: "Goal", detail: "Normal Goal", time: "86'", teamId: "549", team: { name: "Besiktas" }, player: "D. Vlahović" }] })],
    [],
    []
  );
  const unsubscribe = hub.subscribe(() => {});
  await hub.inFlight;
  for (let i = 0; i < 4; i += 1) {
    const next = timers.shift();
    next();
    await hub.inFlight;
  }
  unsubscribe();
  assert.deepEqual(delivered.map((event) => event.type), ["halftime", "goal", "fulltime"]);
  assert.equal(delivered[1].scorer.player, "D. Vlahović");
  assert.equal(delivered[2].match.score.home, 1);
});
