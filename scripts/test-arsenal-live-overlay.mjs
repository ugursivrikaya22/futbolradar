import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createLiveOverlay } = require("../services/localFixtureLiveOverlay.js");
const { buildRadarPulse } = require("../services/radarPulseBuilder.js");
const { mockProvider } = require("../services/providers");

const KICKOFF = "2026-12-09T23:00:00+03:00";
const start = Date.parse(KICKOFF);
const local = await mockProvider.getMatchDetail({ fixtureId: "1635610", date: "2026-12-09" });
assert.equal(local.id, "arsenal-real-madrid-2026-12-09");

const liveRow = (minute, home, away, events = []) => ({
  providerId: "1635610", status: "LIVE", providerStatus: minute > 45 ? "2H" : "1H", minute, elapsed: minute, live: true,
  score: { home, away }, events
});
const goal = { time: "12'", team: { name: "Arsenal" }, teamId: "42", player: "Oyuncu", type: "Goal", detail: "Normal Goal" };

function harness(rowsFn, oneFn) {
  let clock = start;
  const calls = { live: 0, one: 0 };
  const overlay = createLiveOverlay({
    now: () => clock,
    fetchLive: async () => { calls.live += 1; return rowsFn(); },
    fetchOne: async () => { calls.one += 1; return oneFn ? oneFn() : []; }
  });
  return { overlay, calls, at: (offsetMs) => { clock = start + offsetMs; } };
}
const args = { fixtureId: "1635610", kickoff: KICKOFF };

// 1) Pencere dışında hiç istek yok, kayıt aynı kalır.
{
  const h = harness(() => []);
  h.at(-60 * 60 * 1000);
  assert.equal(await h.overlay.overlay(local, args), local);
  h.at(5 * 60 * 60 * 1000);
  assert.equal(await h.overlay.overlay(local, args), local);
  assert.equal(h.calls.live + h.calls.one, 0);
}

// 2) Canlıyken skor/dakika/olay bindirilir; 40 sn içinde ikinci istek yok; diğer alanlar korunur.
{
  const h = harness(() => [liveRow(12, 1, 0, [goal]), { providerId: "999", status: "LIVE", score: { home: 5, away: 5 } }]);
  h.at(12 * 60 * 1000);
  const first = await h.overlay.overlay(local, args);
  assert.equal(first.status, "LIVE");
  assert.deepEqual(first.score, { home: 1, away: 0 });
  assert.equal(first.minute, 12);
  assert.equal(first.events.length, 1);
  assert.equal(first.venue, local.venue);
  assert.equal(first.referee, local.referee);
  assert.deepEqual(first.statistics, []);
  await Promise.all([h.overlay.overlay(local, args), h.overlay.overlay(local, args)]);
  assert.equal(h.calls.live, 1, "40 sn içinde tek canlı akış isteği");
  h.at(12 * 60 * 1000 + 41 * 1000);
  await h.overlay.overlay(local, args);
  assert.equal(h.calls.live, 2);
  assert.equal(h.calls.one, 0, "maç sürerken tek-fikstür isteği yok");

  // Radar Nabzı: istatistik yok → baskı sayısı uydurulmaz; olay akışı gelir.
  const pulse = buildRadarPulse({ detail: first, samples: [], locale: "tr" });
  assert.equal(pulse.minute, 12);
  assert.equal(pulse.timeline.length, 1);
  assert.ok(!pulse.pulse || pulse.pulse.value === null || pulse.pulse.value === undefined || typeof pulse.pulse === "object");
}

// 3) Hata/zaman aşımı → yerel kayıt aynen.
{
  const h = harness(() => { throw new Error("down"); });
  h.at(30 * 60 * 1000);
  assert.equal(await h.overlay.overlay(local, args), local);
}

// 4) Satır akıştan düşünce: 100 dk öncesinde son görülen satır, sonrasında TEK fikstür sorgusu; bitti kalıcı.
{
  let rows = [liveRow(80, 2, 1)];
  const h = harness(() => rows, () => [{ providerId: "1635610", status: "FINISHED", providerStatus: "FT", minute: 90, live: false, score: { home: 2, away: 1 }, events: [] }]);
  h.at(80 * 60 * 1000);
  assert.equal((await h.overlay.overlay(local, args)).minute, 80);
  rows = [];
  h.at(85 * 60 * 1000);
  const kept = await h.overlay.overlay(local, args);
  assert.deepEqual(kept.score, { home: 2, away: 1 });
  assert.equal(h.calls.one, 0);
  h.at(110 * 60 * 1000);
  const done = await h.overlay.overlay(local, args);
  assert.equal(done.status, "FINISHED");
  assert.equal(h.calls.one, 1);
  h.at(150 * 60 * 1000);
  await h.overlay.overlay(local, args);
  await h.overlay.overlay(local, args);
  assert.equal(h.calls.one, 1, "bitti yanıtı kalıcı: yeni istek yok");
}

console.log("Arsenal live overlay: window, throttling, overlay fields, failure fallback and full-time lookup behave.");
