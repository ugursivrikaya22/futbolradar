#!/usr/bin/env node
/**
 * Paylaşım çubuğu — gerçek tarayıcıda.
 *
 *  - Masaüstü (1280): X, WhatsApp, Telegram, Facebook ve "Linki kopyala"
 *    görünür; yerel "Paylaş" düğmesi gizli kalır.
 *  - Canlı maç: X metni "Ev 1-0 Dep (dk 34') – canlı takip futbolradar'da"
 *    olur ve sonuna sayfanın kanonik adresi eklenir.
 *  - Linki kopyala panoya kanonik adresi yazar.
 *  - Mobil (390, dokunmatik, navigator.share var): tek "Paylaş" düğmesi
 *    telefonun menüsünü açar; destek yoksa düğmeler görünür.
 *  - Canlı skor kartı (`data-share-card`): çubuk kartın içine basılır ve
 *    kartın maç adresini paylaşır.
 *  - İngilizce maç sayfasında metinler İngilizce.
 * Dış ağ istekleri engellenir; API çağrıları boş yanıtla karşılanır.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")); } catch (error) {
  console.log("test-share-bar-browser: Playwright bulunamadı; atlandı (PLAYWRIGHT_MODULE ile yol verin).");
  process.exit(0);
}

const root = process.cwd();
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  let file = path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(root)) { response.writeHead(403); response.end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file) && fs.existsSync(file + ".html")) file += ".html";
  if (!fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const TR_PAGE = "/mac/ac-milan-atalanta-18-ekim-2026.html";
const EN_PAGE = "/en/match/" + fs.readdirSync(path.join(root, "en/match")).find((name) => name.startsWith("ac-milan-atalanta"));
const CANONICAL = "https://www.futbolradar.com/mac/ac-milan-atalanta-18-ekim-2026";

async function guard(context) {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: [] }) });
    return route.continue();
  });
}

async function makeLive(page) {
  await page.evaluate(() => {
    const root = document.querySelector("[data-msp-state]");
    root.setAttribute("data-msp-state", "live");
    root.querySelector("[data-msp-score]").innerHTML = "<b data-msp-score-home>1</b><span>-</span><b data-msp-score-away>0</b>";
    const minute = root.querySelector("[data-msp-minute]");
    minute.textContent = "34'";
    minute.hidden = false;
  });
}

const browser = await chromium.launch();
let checks = 0;
try {
  // ── Masaüstü ────────────────────────────────────────────────────────────
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  await guard(desktop);
  await desktop.addInitScript(() => { window.__opened = []; window.open = (url) => { window.__opened.push(url); return {}; }; });
  const page = await desktop.newPage();
  await page.goto(base + TR_PAGE, { waitUntil: "load" });
  const bar = page.locator("section.column-share[data-share-bar]");
  await bar.waitFor();
  await page.waitForFunction(() => document.querySelector("[data-share-bar]")?.getAttribute("data-share-ready") === "1", null, { timeout: 10000 });
  for (const platform of ["x", "whatsapp", "telegram", "facebook"]) {
    assert.ok(await bar.locator(`[data-share-platform="${platform}"]`).isVisible(), `${platform} görünmeli`);
  }
  assert.ok(await bar.locator("[data-share-copy]").isVisible(), "Linki kopyala görünmeli");
  assert.equal(await bar.locator("[data-share-native]").isVisible(), false, "masaüstünde yerel paylaş gizli");
  checks += 1;

  // Canlı değilken metin sayfa başlığı.
  await bar.locator('[data-share-platform="x"]').click();
  let opened = await page.evaluate(() => window.__opened.pop());
  let params = new URL(opened).searchParams;
  assert.equal(params.get("url"), CANONICAL);
  assert.equal(params.get("text"), await page.evaluate(() => document.querySelector('meta[property="og:title"]').content));
  checks += 1;

  // Canlıyken skorlu metin.
  await makeLive(page);
  await bar.locator('[data-share-platform="x"]').click();
  opened = await page.evaluate(() => window.__opened.pop());
  params = new URL(opened).searchParams;
  assert.equal(params.get("text"), "AC Milan 1-0 Atalanta (dk 34') – canlı takip futbolradar'da");
  assert.equal(params.get("url"), CANONICAL);
  await bar.locator('[data-share-platform="whatsapp"]').click();
  opened = await page.evaluate(() => window.__opened.pop());
  assert.equal(new URL(opened).searchParams.get("text"), `AC Milan 1-0 Atalanta (dk 34') – canlı takip futbolradar'da ${CANONICAL}`);
  await bar.locator('[data-share-platform="telegram"]').click();
  opened = await page.evaluate(() => window.__opened.pop());
  assert.ok(opened.startsWith("https://t.me/share/url?"));
  assert.equal(new URL(opened).searchParams.get("url"), CANONICAL);
  await bar.locator('[data-share-platform="facebook"]').click();
  opened = await page.evaluate(() => window.__opened.pop());
  assert.equal(new URL(opened).searchParams.get("u"), CANONICAL);
  checks += 1;

  await bar.locator("[data-share-copy]").click();
  await page.waitForFunction(() => document.querySelector("[data-share-status]").textContent.length > 0);
  assert.equal(await bar.locator("[data-share-status]").textContent(), "Bağlantı kopyalandı.");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), CANONICAL);
  checks += 1;

  // Canlı skor kartı.
  await page.evaluate(() => {
    const card = document.createElement("article");
    card.setAttribute("data-share-card", "");
    card.setAttribute("data-share-url", "/mac/galatasaray-fenerbahce-1-ocak-2027");
    card.setAttribute("data-share-title", "Galatasaray - Fenerbahçe");
    card.setAttribute("data-share-home", "Galatasaray");
    card.setAttribute("data-share-away", "Fenerbahçe");
    card.setAttribute("data-share-live", "1");
    card.setAttribute("data-share-hs", "2");
    card.setAttribute("data-share-as", "2");
    card.setAttribute("data-share-minute", "78");
    card.id = "test-card";
    document.querySelector("main").prepend(card);
    window.FutbolRadarShareEnsure();
  });
  const cardBar = page.locator("#test-card [data-share-bar]");
  await cardBar.waitFor();
  await cardBar.locator('[data-share-platform="x"]').click();
  opened = await page.evaluate(() => window.__opened.pop());
  params = new URL(opened).searchParams;
  assert.equal(params.get("text"), "Galatasaray 2-2 Fenerbahçe (dk 78') – canlı takip futbolradar'da");
  assert.equal(params.get("url"), `${base}/mac/galatasaray-fenerbahce-1-ocak-2027`);
  checks += 1;
  await desktop.close();

  // ── Mobil: yerel paylaşım menüsü ────────────────────────────────────────
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
  await guard(mobile);
  await mobile.addInitScript(() => { window.__shared = []; navigator.share = (data) => { window.__shared.push(data); return Promise.resolve(); }; });
  const phone = await mobile.newPage();
  await phone.goto(base + TR_PAGE, { waitUntil: "load" });
  await phone.waitForFunction(() => document.querySelector("[data-share-bar]")?.getAttribute("data-share-ready") === "1", null, { timeout: 10000 });
  const mbar = phone.locator("section.column-share[data-share-bar]");
  assert.ok(await mbar.locator("[data-share-native]").isVisible(), "mobilde Paylaş düğmesi görünmeli");
  assert.equal(await mbar.locator("[data-share-actions]").isVisible(), false, "yerel menü varken düğmeler gizli");
  await makeLive(phone);
  await mbar.locator("[data-share-native]").tap();
  const shared = await phone.evaluate(() => window.__shared.pop());
  assert.equal(shared.text, "AC Milan 1-0 Atalanta (dk 34') – canlı takip futbolradar'da");
  assert.equal(shared.url, CANONICAL);
  checks += 1;
  await mobile.close();

  // Mobil, navigator.share yok → düğmeler görünür.
  const plain = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await guard(plain);
  await plain.addInitScript(() => { try { delete Navigator.prototype.share; } catch (error) { /* yok */ } });
  const fallbackPage = await plain.newPage();
  await fallbackPage.goto(base + TR_PAGE, { waitUntil: "load" });
  await fallbackPage.waitForFunction(() => document.querySelector("[data-share-bar]")?.getAttribute("data-share-ready") === "1", null, { timeout: 10000 });
  const fbar = fallbackPage.locator("section.column-share[data-share-bar]");
  assert.equal(await fbar.locator("[data-share-native]").isVisible(), false);
  assert.ok(await fbar.locator('[data-share-platform="telegram"]').isVisible());
  checks += 1;
  await plain.close();

  // ── İngilizce ───────────────────────────────────────────────────────────
  const english = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await guard(english);
  await english.addInitScript(() => { window.__opened = []; window.open = (url) => { window.__opened.push(url); return {}; }; });
  const enPage = await english.newPage();
  await enPage.goto(base + EN_PAGE, { waitUntil: "load" });
  await enPage.waitForFunction(() => document.querySelector("[data-share-bar]")?.getAttribute("data-share-ready") === "1", null, { timeout: 10000 });
  const enBar = enPage.locator("section.column-share[data-share-bar]");
  const enText = await enBar.innerText();
  for (const label of ["Share on X", "Share on WhatsApp", "Share on Telegram", "Share on Facebook", "Copy link"]) assert.ok(enText.includes(label), label);
  assert.doesNotMatch(enText, /paylaş|kopyala/i);
  await makeLive(enPage);
  await enBar.locator('[data-share-platform="x"]').click();
  const enOpened = await enPage.evaluate(() => window.__opened.pop());
  assert.match(new URL(enOpened).searchParams.get("text"), /^AC Milan 1-0 Atalanta \(34'\) – follow live on futbolradar$/);
  checks += 1;
  await english.close();
} finally {
  await browser.close();
  server.close();
}
console.log(`test-share-bar-browser: ${checks} tarayıcı kontrolü geçti (masaüstü, canlı metin, kopyala, canlı kart, mobil yerel menü, yedek düğmeler, EN).`);
