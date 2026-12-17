#!/usr/bin/env node
/**
 * MAÇ BAZLI PUSH — UÇTAN UCA DENEME (gerçek tarayıcı + gerçek sunucu kodu).
 *
 *   node scripts/test-match-push-e2e.cjs [ekran-görüntüsü-klasörü]
 *
 * Ne gerçek, ne taklit:
 *   GERÇEK  maç sayfası (mac/<slug>.html), site.js → live-follow.js → pwa.js,
 *           sw.js (service worker push/notificationclick işleyicileri),
 *           /api/match-push (server/matchPushRoute.js, api/[...route].js),
 *           canlı skor hub'ı (LiveScoreHub) → pushNotifier → webPush
 *           (RFC 8291 şifreleme + VAPID imzası).
 *   TAKLİT  canlı skor verisi (test olayları; dış veri isteği YOK),
 *           Supabase (bellek içi tablo), push servisi (fetch kancası: VAPID
 *           imzasını doğrular, yükü abonenin özel anahtarıyla çözer, sonra
 *           CDP `ServiceWorker.deliverPushMessage` ile tarayıcıya iletir),
 *           tarayıcının push aboneliği (headless Chromium'da üretici push
 *           servisi yok; abonelik nesnesi testin ürettiği P-256 anahtarlarıyla).
 *   VAPID   anahtarları test başında BELLEKTE üretilir; diske yazılmaz.
 */
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const SHOTS = path.resolve(process.argv[2] || path.join(os.tmpdir(), "match-push-e2e"));
fs.mkdirSync(SHOTS, { recursive: true });

process.env.FOOTBALL_MATCH_PROVIDER = "mock"; // dış veri isteği yok
// Sunucu saati maçın oynandığı ana (14 Aralık 21:00 TSİ) kaydırılır: aksi hâlde
// test, maç tarihi geçince "maç sona erdi" (410) yanıtı alıp kırılır.
const REAL_NOW = Date.now;
const CLOCK_OFFSET = REAL_NOW() - Date.parse("2026-12-14T18:00:00.000Z");
Date.now = () => REAL_NOW() - CLOCK_OFFSET;
const webPush = require("../services/webPush");
const vapid = webPush.generateVapidKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
process.env.VAPID_SUBJECT = "mailto:test@example.com";

const SLUG = "gaziantep-fk-besiktas-14-aralik-2026";
const { b64u, b64uDecode } = { b64u: webPush.base64UrlEncode, b64uDecode: webPush.base64UrlDecode };

/* ------------------------------------------------------------------ */
/* Bellek içi abonelik tablosu (Supabase yerine)                       */
/* ------------------------------------------------------------------ */
const store = require("../services/matchPushStore");
let table = [];
Object.assign(store, {
  isConfigured: () => true,
  async add(row) {
    table = table.filter((r) => !(r.endpoint === row.endpoint && r.match_key === row.matchKey));
    table.push({ endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth, match_key: row.matchKey, match_url: row.matchUrl, expires_at: new Date(row.expiresAt).toISOString() });
  },
  async remove(endpoint, key) { table = table.filter((r) => !(r.endpoint === endpoint && r.match_key === key)); },
  async removeEndpoint(endpoint) { table = table.filter((r) => r.endpoint !== endpoint); },
  async retainOnly(endpoint, keys) { table = table.filter((r) => r.endpoint !== endpoint || keys.includes(r.match_key)); },
  async listByMatchKeys(keys) { return table.filter((r) => keys.includes(r.match_key) && Date.parse(r.expires_at) > Date.now()); },
  async deleteMatch(keys) { table = table.filter((r) => !keys.includes(r.match_key)); },
  async purgeExpired() { table = table.filter((r) => Date.parse(r.expires_at) > Date.now()); }
});
const notifier = require("../services/pushNotifier");
const claimed = new Set(); // push_reminder_log yerine (sunucu örnekleri arasında ortak)
notifier.setEventLogForTests({ async claim(key) { if (claimed.has(key)) return false; claimed.add(key); return true; } });

/* ------------------------------------------------------------------ */
/* Taklit push servisi: VAPID doğrula, yükü çöz, tarayıcıya ilet       */
/* ------------------------------------------------------------------ */
const device = crypto.createECDH("prime256v1");
device.generateKeys();
const deviceKeys = { p256dh: b64u(device.getPublicKey()), auth: b64u(crypto.randomBytes(16)) };
const ENDPOINT = "https://push.e2e.invalid/device-1";
const pushInbox = [];
let deliver = async () => {};

function hkdf(salt, ikm, info, length) {
  const prk = crypto.createHmac("sha256", salt).update(ikm).digest();
  return crypto.createHmac("sha256", prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, length);
}
function decrypt(body) {
  const salt = body.subarray(0, 16);
  const idLen = body[20];
  const senderPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);
  const secret = device.computeSecret(senderPublic);
  const ikm = hkdf(b64uDecode(deviceKeys.auth), secret, Buffer.concat([Buffer.from("WebPush: info\0"), device.getPublicKey(), senderPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString("utf8"));
}
function verifyVapid(header) {
  const m = String(header).match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(m, "VAPID başlığı");
  assert.equal(m[2], vapid.publicKey, "imza ortamdaki genel anahtarla");
  const [h, p, s] = m[1].split(".");
  const key = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(b64uDecode(m[2]).subarray(1, 33)), y: b64u(b64uDecode(m[2]).subarray(33)) }, format: "jwk" });
  assert.ok(crypto.verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, b64uDecode(s)), "VAPID JWT imzası geçerli");
  assert.equal(JSON.parse(b64uDecode(p).toString()).aud, "https://push.e2e.invalid");
}
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  if (String(url).startsWith("https://push.e2e.invalid/")) {
    verifyVapid(options.headers.Authorization);
    const payload = decrypt(Buffer.from(options.body));
    pushInbox.push({ endpoint: String(url), payload });
    await deliver(payload);
    return new Response(null, { status: 201 });
  }
  return realFetch(url, options);
};

/* ------------------------------------------------------------------ */
/* Test canlı skor akışı → mevcut LiveScoreHub                          */
/* ------------------------------------------------------------------ */
const { LiveScoreHub } = require("../services/liveScoreStream");
let feed = [];
const hubOptions = { provider: { name: "test" }, fetchMatches: async () => feed, onMatchEvents: (events) => { pending.push(notifier.notifyMatchEvents(events)); }, setTimer: () => ({ unref() {} }), clearTimer: () => {} };
const pending = [];
const hub = new LiveScoreHub(hubOptions);
const hub2 = new LiveScoreHub(hubOptions); // ikinci sıcak sunucu örneği
globalThis.__futbolRadarLiveScoreHub = hub;
hub.subscribe(() => {});
hub2.subscribe(() => {});
async function until(check, label) {
  for (let i = 0; i < 100; i += 1) { if (check()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`zaman aşımı: ${label}`);
}
async function step(matches) {
  feed = matches;
  await hub.poll();
  await hub2.poll();
  await Promise.all(pending.splice(0));
}
const ev = {
  goal: { id: "e1", type: "Goal", detail: "Normal Goal", time: "34'", teamId: "549", team: { name: "Besiktas" }, player: "C. Immobile" },
  red: { id: "e2", type: "Card", detail: "Red Card", time: "52'", teamId: "3573", team: { name: "Gaziantep FK" }, player: "A. Kaya" },
  pen: { id: "e3", type: "Var", detail: "Penalty confirmed", time: "61'", teamId: "549", team: { name: "Besiktas" } },
  goal2: { id: "e4", type: "Goal", detail: "Penalty", time: "62'", teamId: "549", team: { name: "Besiktas" }, player: "C. Immobile" }
};
const test = (extra) => ({ id: "990001", providerId: "990001", homeTeam: "Gaziantep FK", awayTeam: "Besiktas", homeTeamId: "3573", awayTeamId: "549", status: "LIVE", providerStatus: "1H", kickoff: "2026-12-14T17:00:00+00:00", minute: 33, score: { home: 0, away: 0 }, events: [], ...extra });
const other = (extra) => ({ id: "990002", providerId: "990002", homeTeam: "Arsenal", awayTeam: "Chelsea", status: "LIVE", providerStatus: "1H", kickoff: "2026-12-14T17:00:00+00:00", minute: 33, score: { home: 0, away: 0 }, events: [], ...extra });

/* ------------------------------------------------------------------ */
/* Yerel site sunucusu: statik dosyalar + gerçek api/[...route].js     */
/* ------------------------------------------------------------------ */
const apiHandler = require("../api/[...route].js");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const apiLog = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    if (url.pathname === "/api/match-push") apiLog.push(req.method);
    req.query = Object.fromEntries(url.searchParams);
    try { return await apiHandler(req, res); } catch (error) { res.statusCode = 500; return res.end(); }
  }
  let file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file) && fs.existsSync(`${file}.html`)) file = `${file}.html`;
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
  if (path.basename(file) === "sw.js") res.setHeader("Service-Worker-Allowed", "/");
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://localhost:${server.address().port}`;
  // Bildirim izni yalnızca tam Chromium'da (yeni headless kip) verilebiliyor; headless_shell reddediyor.
  const browser = await chromium.launch({ channel: "chromium" });
  const report = [];
  const ok = (label) => { report.push(label); console.log(`  ok  ${label}`); };
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, locale: "tr-TR", timezoneId: "Europe/Istanbul" });
    await context.grantPermissions(["notifications"], { origin });
    await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort()); // dış istek yok
    // Tarayıcı saati de maçın oynandığı ana kaydırılır (sunucu saatiyle aynı fark).
    await context.addInitScript((offset) => {
      const RealDate = Date;
      const realNow = RealDate.now.bind(RealDate);
      class ShiftedDate extends RealDate {
        constructor(...args) { super(...(args.length ? args : [realNow() - offset])); }
        static now() { return realNow() - offset; }
      }
      globalThis.Date = ShiftedDate;
    }, CLOCK_OFFSET);
    await context.addInitScript(({ endpoint, keys, appKey }) => {
      // Headless Chromium'un üretici push servisi yok: abonelik nesnesini test anahtarlarıyla ver.
      const raw = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
      let subscribed = null;
      const make = (key) => ({ endpoint, options: { applicationServerKey: key.buffer }, toJSON: () => ({ endpoint, expirationTime: null, keys }), unsubscribe: async () => { subscribed = null; return true; } });
      PushManager.prototype.subscribe = async function (opts) { window.__subscribeCalls = (window.__subscribeCalls || 0) + 1; subscribed = make(new Uint8Array(opts.applicationServerKey)); return subscribed; };
      PushManager.prototype.getSubscription = async function () { return subscribed || (localStorage.getItem("e2e-sub") ? make(raw(appKey)) : null); };
    }, { endpoint: ENDPOINT, keys: deviceKeys, appKey: vapid.publicKey });

    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const cdp = await context.newCDPSession(page);
    let registrationId = null;
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const found = registrations.find((r) => r.scopeURL === `${origin}/` && !r.isDeleted);
      if (found) registrationId = found.registrationId;
    });
    await cdp.send("ServiceWorker.enable");
    deliver = async (payload) => {
      assert.ok(registrationId, "service worker kaydı");
      await cdp.send("ServiceWorker.deliverPushMessage", { origin: `${origin}/`, registrationId, data: JSON.stringify(payload) });
    };

    await page.goto(`${origin}/mac/${SLUG}`, { waitUntil: "load" });
    await page.evaluate(() => navigator.serviceWorker.ready);
    const bell = page.locator('[data-match-center] .match-follow-button').first();
    await bell.waitFor({ timeout: 15000 });
    await page.waitForFunction(() => { const b = document.querySelector('[data-match-center] .match-follow-button'); return b && !b.disabled; }, null, { timeout: 15000 });
    const controls = page.locator('[data-match-center] .md-scoreboard-actions, [data-match-center] .match-follow-button').first();
    await bell.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, "01-mac-sayfasi-bildirim-kapali.png") });
    const note = await page.locator('[data-match-center] .match-push-ios-note').first().textContent();
    assert.match(note, /iPhone'da bildirim yalnızca siteyi ana ekrana ekleyince çalışır/);
    ok("🔔 düğmesinin yanında iPhone notu var");

    // 1. Henüz abonelik yok: gol olsa da hiçbir şey gitmez.
    await step([test({}), other({})]);
    await step([test({ minute: 34, score: { home: 0, away: 1 }, events: [ev.goal] }), other({ minute: 34, score: { home: 1, away: 0 }, events: [{ id: "x1", type: "Goal", detail: "Normal Goal", time: "34'", player: "B. Saka" }] })]);
    assert.equal(pushInbox.length, 0);
    ok("abonelik yokken gol olsa da bildirim gitmedi");

    // 2. 🔔 aç → maç favoriye girer, abonelik sunucuya yazılır.
    await bell.click();
    await page.waitForFunction(() => /Telefon bildirimi açık/.test(document.querySelector('[data-match-center] .follow-selection-help')?.textContent || ""), null, { timeout: 15000 });
    await page.evaluate(() => localStorage.setItem("e2e-sub", "1"));
    assert.equal(await page.evaluate(() => window.FutbolRadarFavorites.hasMatch(document.querySelector('[data-match-center] .match-follow-button').getAttribute("data-follow-match"))), true, "🔔 maçı favoriye ekledi");
    assert.deepEqual(table.map((r) => [r.endpoint, r.match_key]), [[ENDPOINT, `page:${SLUG}`]]);
    assert.equal(Date.parse(table[0].expires_at), Date.parse("2026-12-14T20:00:00+03:00") + 4 * 3600e3);
    await page.screenshot({ path: path.join(SHOTS, "02-favori-ve-bildirim-acik.png") });
    ok(`🔔 + ★: abonelik kaydedildi (${table[0].match_key}, bitiş ${table[0].expires_at})`);

    // 3. Gol / kırmızı kart / penaltı — yalnız abone olunan maçtan; iki sunucu örneği, tek bildirim.
    await step([test({ minute: 34, score: { home: 0, away: 1 }, events: [ev.goal] }), other({ minute: 35, score: { home: 1, away: 0 } })]);
    await step([test({ minute: 40, score: { home: 0, away: 2 }, events: [ev.goal, { ...ev.goal, id: "e1b", time: "40'" }] }), other({ minute: 40, score: { home: 2, away: 0 }, events: [{ id: "x2", type: "Goal", detail: "Normal Goal", time: "40'", player: "B. Saka" }] })]);
    await step([test({ minute: 52, score: { home: 0, away: 2 }, events: [ev.goal, { ...ev.goal, id: "e1b", time: "40'" }, ev.red] }), other({ minute: 52, score: { home: 2, away: 0 }, events: [{ id: "x3", type: "Card", detail: "Red Card", time: "52'", player: "R. James" }] })]);
    await step([test({ minute: 61, score: { home: 0, away: 2 }, events: [ev.goal, { ...ev.goal, id: "e1b", time: "40'" }, ev.red, ev.pen] }), other({ minute: 61, score: { home: 2, away: 0 } })]);
    const titles = pushInbox.map((m) => m.payload.title);
    assert.deepEqual(titles, [
      "GOL! Gaziantep FK 0-2 Beşiktaş (40')",
      "KIRMIZI KART! Gaziantep FK 0-2 Beşiktaş (52')",
      "PENALTI! Gaziantep FK 0-2 Beşiktaş (61')"
    ]);
    ok(`yalnız abone olunan maçtan, her olay bir kez: ${titles.join(" | ")}`);
    assert.ok(!titles.some((t) => /Arsenal|Chelsea/.test(t)));
    ok("abone olunmayan maçın (Arsenal-Chelsea) gol ve kartı gitmedi");
    assert.ok(pushInbox.every((m) => m.payload.url === `/mac/${SLUG}`));
    assert.doesNotMatch(JSON.stringify(pushInbox), /api-?football|api-sports|sportmonks|sofascore|thesportsdb/i);
    ok("bildirimlerde veri kaynağı adı yok; adres maçın sayfası");

    // Tarayıcının service worker'ı gösterdi mi?
    let shown = [];
    for (let i = 0; i < 50 && shown.length < 3; i += 1) {
      shown = await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((list) => list.map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data && n.data.url, icon: n.icon }))));
      if (shown.length < 3) await page.waitForTimeout(200);
    }
    assert.equal(shown.length, 3);
    ok(`service worker 3 bildirimi gösterdi (ayrı etiketler: ${shown.map((n) => n.tag).join(", ")})`);

    // Bildirimlerin ekran görüntüsü: tarayıcıdan okunan gerçek başlık/gövde/simge.
    const view = await context.newPage();
    await view.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8"><body style="margin:0;font:15px -apple-system,Segoe UI,Roboto,sans-serif;background:linear-gradient(160deg,#0b1520,#16324a);min-height:100vh;padding:28px 14px;box-sizing:border-box">
      <div style="color:#fff;text-align:center;font-size:56px;font-weight:200;margin:12px 0 2px">21:05</div>
      <div style="color:#cfe0ee;text-align:center;margin-bottom:22px">Pazartesi, 14 Aralık</div>
      ${pushInbox.map((m) => shown.find((n) => n.tag === m.payload.tag)).filter(Boolean).reverse().map((n) => `<div style="background:rgba(255,255,255,.86);border-radius:18px;padding:12px 14px;margin:10px 0;display:flex;gap:10px;align-items:flex-start;box-shadow:0 4px 18px rgba(0,0,0,.25)">
        <img src="${n.icon}" width="38" height="38" style="border-radius:9px">
        <div style="min-width:0"><div style="font-size:12px;color:#4b5563">FutbolRadar · şimdi</div>
        <div style="font-weight:700;color:#111">${n.title}</div><div style="color:#222">${n.body}</div></div></div>`).join("")}
      <p style="color:#9fb0c0;font-size:11px;text-align:center;margin-top:18px">Service worker'ın gösterdiği bildirimler (registration.getNotifications()) — test maçı verisi</p></body></html>`);
    await view.screenshot({ path: path.join(SHOTS, "03-telefon-bildirimleri.png") });
    await view.close();

    // 4. Tıklama: sw.js notificationclick → maçın sayfası.
    const sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const clicked = await sw.evaluate(async () => {
      const [n] = await self.registration.getNotifications();
      const opened = [];
      const original = self.clients.openWindow.bind(self.clients);
      self.clients.openWindow = (url) => { opened.push(url); return original(url).catch(() => null); };
      self.clients.matchAll = async () => [];
      const event = new NotificationEvent("notificationclick", { notification: n });
      const waits = [];
      event.waitUntil = (p) => waits.push(p);
      self.dispatchEvent(event);
      await Promise.all(waits).catch(() => {});
      return opened;
    });
    assert.deepEqual(clicked, [`/mac/${SLUG}`]);
    const target = await context.newPage();
    await target.goto(`${origin}${clicked[0]}`, { waitUntil: "load" });
    await target.screenshot({ path: path.join(SHOTS, "04-bildirime-tiklayinca-mac-sayfasi.png") });
    await target.close();
    ok(`bildirime tıklayınca açılan adres: ${clicked[0]}`);

    // 5. ★ kaldır → abonelik silinir, sonraki gol gitmez.
    const before = pushInbox.length;
    await page.locator('[data-match-center] .match-star-button').first().click();
    await page.waitForFunction(() => !Object.keys(JSON.parse(localStorage.getItem("futbolradar:match-push:v1") || "{}")).length);
    await until(() => table.length === 0, "favoriden çıkarınca sunucudaki abonelik silindi");
    assert.equal(await page.locator('[data-match-center] .match-follow-button').first().getAttribute("aria-pressed"), "false", "🔔 de kapandı");
    await step([test({ minute: 70, score: { home: 1, away: 2 }, events: [ev.goal, { ...ev.goal, id: "e1b", time: "40'" }, ev.red, ev.pen, { id: "e5", type: "Goal", detail: "Normal Goal", time: "70'", teamId: "3573", player: "X. Test" }] }), other({ minute: 70, score: { home: 2, away: 0 } })]);
    assert.equal(pushInbox.length, before);
    await page.screenshot({ path: path.join(SHOTS, "05-favoriden-cikinca-kapali.png") });
    ok("★ kaldırılınca abonelik silindi ve 70. dakika golü gitmedi");

    // 6. 🔔 tekrar aç, sonra 🔔 kapat → abonelik silinir.
    await page.locator('[data-match-center] .match-follow-button').first().click();
    await page.waitForFunction(() => /Telefon bildirimi açık/.test(document.querySelector('[data-match-center] .follow-selection-help')?.textContent || ""));
    await until(() => table.length === 1, "🔔 tekrar açıldı");
    await page.locator('[data-match-center] .match-follow-button').first().click();
    await until(() => table.length === 0, "🔔 kapatılınca abonelik silindi");
    ok("🔔 kapatılınca abonelik silindi");

    // 7. Tekrar aç; maç bitince abonelik kendiliğinden silinir.
    await page.locator('[data-match-center] .match-follow-button').first().click();
    await page.waitForFunction(() => /Telefon bildirimi açık/.test(document.querySelector('[data-match-center] .follow-selection-help')?.textContent || ""));
    await until(() => table.length === 1, "🔔 yeniden açıldı");
    await step([test({ minute: 90, providerStatus: "FT", status: "FINISHED", score: { home: 1, away: 2 } }), other({ minute: 90, providerStatus: "FT", status: "FINISHED", score: { home: 2, away: 0 } })]);
    assert.equal(table.length, 0, "maç sonu: abonelik silindi");
    assert.equal(pushInbox.length, before, "maç sonu bildirimi gönderilmez");
    ok("maç bitince (FT) abonelik kendiliğinden silindi, bildirim gitmedi");

    // 8. iPhone (ana ekrana eklenmemiş Safari): izin istenmez, kurulum kartı ve not görünür.
    const iphone = await browser.newContext({ ...require("playwright").devices["iPhone 13"], locale: "tr-TR" });
    await iphone.route(/^https?:\/\/(?!localhost)/, (route) => route.abort());
    const ip = await iphone.newPage();
    await ip.goto(`${origin}/mac/${SLUG}`, { waitUntil: "load" });
    const ipBell = ip.locator('[data-match-center] .match-follow-button').first();
    await ip.waitForFunction(() => { const b = document.querySelector('[data-match-center] .match-follow-button'); return b && !b.disabled; }, null, { timeout: 15000 });
    await ipBell.scrollIntoViewIfNeeded();
    await ipBell.click();
    await ip.waitForFunction(() => /ana ekrana ekleyin/.test(document.querySelector('[data-match-center] .follow-selection-help')?.textContent || ""));
    await ip.waitForTimeout(300);
    await ip.screenshot({ path: path.join(SHOTS, "06-iphone-ana-ekran-notu.png") });
    assert.equal(table.length, 0, "iPhone'da ana ekrana eklenmeden abonelik açılmaz");
    assert.equal(await ipBell.getAttribute("aria-pressed"), "false", "telefon bildirimi açılmadıysa 🔔 açık görünmez");
    ok("iPhone (Safari, ana ekrana eklenmemiş): not + kurulum kartı, abonelik açılmadı");
    await iphone.close();

    assert.deepEqual(errors, [], "sayfa hatası yok");
    console.log(`\nmatch-push e2e: ${report.length} kontrol geçti. Ekran görüntüleri: ${SHOTS}`);
  } finally {
    await browser.close();
    server.close();
    hub.stop();
    hub2.stop();
  }
})().catch((error) => { console.error(error); process.exit(1); });
