#!/usr/bin/env node
/**
 * DERBİ ANKETİ PAYLAŞIM SATIRI — GERÇEK TARAYICIDA, GERÇEK CİHAZ ÖLÇÜLERİNDE.
 *
 * `test-derby-poll.mjs` işaretlemeyi denetliyor; ama bağlantıların adresi,
 * telefondaki tek "Paylaş" düğmesi ve "Linki kopyala" YALNIZCA TARAYICIDA
 * kuruluyor (site.js). Bunu statik bir testle bilmenin yolu yok.
 *
 * Uç nokta (`/api/match-winner-vote`) sahtelenir: bir test canlı sayıma oy
 * yazmamalı. Sayfa, derlemedeki blokla AYNI üreticiden (`derbyPollBlock`)
 * kuruluyor; stil ve istemci gerçek sunucudan (`/page.css`, `/site.js`).
 * Kapanış saati sayfada ileri/geri alınır: test takvime bağlı kalmamalı.
 *
 * Çalıştırma:
 *   node scripts/test-derby-share-browser.mjs
 */
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { derbyPollBlock, derbyShareUrl, DERBY_SHARE_CAMPAIGN } from "./lib/derbyPoll.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const PORT = Number(process.env.DERBY_SHARE_BROWSER_PORT || 4193);
const BASE = `http://127.0.0.1:${PORT}`;
const SHARE_TEXT = { tr: "Derbiyi kim kazanır? Tahminini yap", en: "Who wins the derby? Make your prediction" };

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, message, timeout = 30000) {
  const end = Date.now() + timeout;
  do {
    if (await check()) return;
    await delay(150);
  } while (Date.now() < end);
  assert.fail(message);
}

function stagedPage({ locale = "tr", surface = "home", open = true } = {}) {
  const closes = open ? "2099-01-01T00:00:00Z" : "2000-01-01T00:00:00Z";
  const block = derbyPollBlock(locale, { surface })
    .replace(/data-derby-closes="[^"]+"/, `data-derby-closes="${closes}"`);
  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Derbi anketi</title>
    <link rel="stylesheet" href="/page.css" />
  </head>
  <body>
    <div class="site-shell"><main>${block}</main></div>
    <script src="/site.js" defer></script>
  </body>
</html>
`;
}

function pollState({ open = true } = {}) {
  return {
    data: {
      storage: "ready",
      votingOpen: open,
      alreadyVoted: false,
      choice: null,
      hasVotes: !open,
      results: open ? [] : [
        { optionId: "besiktas", label: "Beşiktaş", percent: 40 },
        { optionId: "draw", label: "Beraberlik", percent: 20 },
        { optionId: "galatasaray", label: "Galatasaray", percent: 40 }
      ]
    }
  };
}

/** Beklenen bağlantı: kanonik maç sayfası + kanal etiketi + #derby-anket. */
function expectedLink(locale, platform, surface) {
  return `${derbyShareUrl(locale)}?utm_source=${platform}&utm_medium=social&utm_campaign=${DERBY_SHARE_CAMPAIGN}&utm_content=${surface}#derby-anket`;
}

let server;
let browser;
const failures = [];

function check(name, run) {
  return run().then(
    () => console.log(`  ok  ${name}`),
    (error) => {
      failures.push(`${name}: ${error.message}`);
      console.error(`  FAIL ${name}: ${error.message}`);
    }
  );
}

async function openPage(options) {
  const { device, locale = "tr", surface = "home", open = true, nativeShare = null } = options;
  const context = await browser.newContext({
    viewport: device.viewport,
    hasTouch: device.mobile,
    isMobile: device.mobile,
    reducedMotion: "reduce",
    serviceWorkers: "block"
  });
  if (device.clipboard) await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const page = await context.newPage();

  // `navigator.share` tarayıcıya göre var/yok; davranış ikisinde de denenir.
  await page.addInitScript((mode) => {
    window.__shared = [];
    if (mode === "resolve") {
      navigator.share = (data) => { window.__shared.push(data); return Promise.resolve(); };
    } else if (mode === "reject") {
      navigator.share = () => Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    } else {
      try { delete Navigator.prototype.share; } catch (error) { /* yok */ }
      try { Object.defineProperty(navigator, "share", { value: undefined, configurable: true }); } catch (error) { /* yok */ }
    }
  }, nativeShare);

  await page.route(`${BASE}/derbi-test.html`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: stagedPage({ locale, surface, open }) }));
  await page.route(`${BASE}/api/match-winner-vote**`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(pollState({ open })) }));

  await page.goto(`${BASE}/derbi-test.html`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#derby-anket:not([hidden])");
  return { page, context };
}

const desktop = { name: "masaüstü 1440×900", viewport: { width: 1440, height: 900 }, mobile: false, clipboard: true };
const phone = { name: "mobil 390×844", viewport: { width: 390, height: 844 }, mobile: true, clipboard: false };

try {
  server = spawn(process.execPath, ["scripts/serve-static.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "ignore", "ignore"]
  });
  await until(async () => {
    try {
      return (await fetch(`${BASE}/page.css`)).ok;
    } catch (error) {
      return false;
    }
  }, "önizleme sunucusu açılmadı");

  browser = await chromium.launch({ headless: true });

  // ── Masaüstü: dört ağ + kopyala, tek satır, doğru adresler ─────────────
  {
    const { page, context } = await openPage({ device: desktop });
    console.log(`[derby-share] ${desktop.name}`);

    await check("paylaşım satırı anketin altında görünür", async () => {
      await page.waitForSelector("[data-derby-share]:not([hidden])");
      const order = await page.evaluate(() => {
        const share = document.querySelector("[data-derby-share]");
        const form = document.querySelector("[data-derby-form]");
        return share.getBoundingClientRect().top >= form.getBoundingClientRect().bottom;
      });
      assert.ok(order, "paylaşım satırı oy formunun altında olmalı");
    });

    await check("X, Facebook, WhatsApp, Telegram ve Linki kopyala görünür; Paylaş gizli", async () => {
      const visible = await page.$$eval("[data-derby-share] .poll-share__button", (nodes) =>
        nodes.filter((node) => !node.hidden && node.offsetParent !== null).map((node) => node.textContent.trim()));
      assert.deepEqual(visible, ["X", "Facebook", "WhatsApp", "Telegram", "Linki kopyala"]);
    });

    await check("her ağ kendi UTM etiketini ve paylaşım metnini taşır", async () => {
      const hrefs = await page.$$eval("[data-derby-share-net]", (nodes) =>
        Object.fromEntries(nodes.map((node) => [node.getAttribute("data-derby-share-net"), node.href])));
      const text = SHARE_TEXT.tr;
      const x = new URL(hrefs.x);
      assert.equal(x.origin + x.pathname, "https://twitter.com/intent/tweet");
      assert.equal(x.searchParams.get("text"), text);
      assert.equal(x.searchParams.get("url"), expectedLink("tr", "x", "home"));

      const facebook = new URL(hrefs.facebook);
      assert.equal(facebook.origin + facebook.pathname, "https://www.facebook.com/sharer/sharer.php");
      assert.equal(facebook.searchParams.get("u"), expectedLink("tr", "facebook", "home"));

      const whatsapp = new URL(hrefs.whatsapp);
      assert.equal(whatsapp.origin + whatsapp.pathname, "https://api.whatsapp.com/send");
      assert.equal(whatsapp.searchParams.get("text"), `${text} ${expectedLink("tr", "whatsapp", "home")}`, "önce metin, ardından link");

      const telegram = new URL(hrefs.telegram);
      assert.equal(telegram.origin + telegram.pathname, "https://t.me/share/url");
      assert.equal(telegram.searchParams.get("url"), expectedLink("tr", "telegram", "home"));
      assert.equal(telegram.searchParams.get("text"), text);

      const sources = Object.values(hrefs).map((href) => decodeURIComponent(href).match(/utm_source=(\w+)/)[1]);
      assert.equal(new Set(sources).size, 4, "dört ağ dört ayrı utm_source");
    });

    await check("bağlantılar yeni sekmede, opener sızdırmadan açılır", async () => {
      const attrs = await page.$$eval("[data-derby-share-net]", (nodes) => nodes.map((node) => [node.target, node.rel]));
      for (const [target, rel] of attrs) {
        assert.equal(target, "_blank");
        assert.match(rel, /noopener/);
      }
    });

    await check("beş düğme tek satırda, dokunma hedefi ≥ 44px", async () => {
      const boxes = await page.$$eval("[data-derby-share] .poll-share__button:not([hidden])", (nodes) =>
        nodes.map((node) => node.getBoundingClientRect()).map((box) => ({ top: Math.round(box.top), height: box.height })));
      assert.equal(new Set(boxes.map((box) => box.top)).size, 1, "masaüstünde tek satır");
      for (const box of boxes) assert.ok(box.height >= 44, `düğme yüksekliği ${box.height}px`);
    });

    await check("Linki kopyala: panoya copy etiketli link, durum mesajı", async () => {
      await page.click("[data-derby-share-copy]");
      await page.waitForSelector("[data-derby-share-status]:not([hidden])");
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(clip, expectedLink("tr", "copy", "home"));
      assert.equal((await page.textContent("[data-derby-share-status]")).trim(), "Link kopyalandı.");
    });

    await check("paylaşım tıklaması dataLayer'a poll_share yazar", async () => {
      await page.$eval("[data-derby-share-net='telegram']", (node) => {
        node.addEventListener("click", (event) => event.preventDefault(), { once: true });
        node.click();
      });
      const events = await page.evaluate(() => (window.dataLayer || []).filter((row) => row.event === "poll_share").map((row) => row.platform));
      assert.deepEqual(events, ["copy", "telegram"]);
    });

    await context.close();
  }

  // ── Telefon + navigator.share: yalnızca tek "Paylaş" ──────────────────
  {
    const { page, context } = await openPage({ device: phone, surface: "match", nativeShare: "resolve" });
    console.log(`[derby-share] ${phone.name} (navigator.share var)`);

    await check("yalnızca tek Paylaş düğmesi görünür", async () => {
      await page.waitForSelector("[data-derby-share]:not([hidden])");
      const visible = await page.$$eval("[data-derby-share] .poll-share__button", (nodes) =>
        nodes.filter((node) => !node.hidden && node.offsetParent !== null).map((node) => node.textContent.trim()));
      assert.deepEqual(visible, ["Paylaş"]);
      const box = await page.$eval("[data-derby-share-native]", (node) => node.getBoundingClientRect().height);
      assert.ok(box >= 44, `Paylaş düğmesi ${box}px`);
    });

    await check("Paylaş telefonun menüsünü metin + native etiketli linkle açar", async () => {
      await page.tap("[data-derby-share-native]");
      await until(() => page.evaluate(() => window.__shared.length === 1), "navigator.share çağrılmadı", 5000);
      const [data] = await page.evaluate(() => window.__shared);
      assert.equal(data.text, SHARE_TEXT.tr);
      assert.equal(data.url, expectedLink("tr", "native", "match"));
    });

    await check("yatay kaydırma yok", async () => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `${overflow}px taşma`);
    });

    await context.close();
  }

  // ── Telefon, yerel menü reddediyor: düz bağlantılara düşer ────────────
  {
    const { page, context } = await openPage({ device: phone, nativeShare: "reject" });
    console.log(`[derby-share] ${phone.name} (navigator.share reddediyor)`);
    await check("ret sonrası dört ağ ve kopyala geri gelir", async () => {
      await page.tap("[data-derby-share-native]");
      await page.waitForSelector("[data-derby-share][data-derby-share-mode='links']");
      const visible = await page.$$eval("[data-derby-share] .poll-share__button", (nodes) =>
        nodes.filter((node) => !node.hidden && node.offsetParent !== null).map((node) => node.textContent.trim()));
      assert.deepEqual(visible, ["X", "Facebook", "WhatsApp", "Telegram", "Linki kopyala"]);
    });
    await context.close();
  }

  // ── Telefon, navigator.share yok: 2 + 2 + 1 ızgara ───────────────────
  {
    const { page, context } = await openPage({ device: phone, nativeShare: null });
    console.log(`[derby-share] ${phone.name} (navigator.share yok)`);
    await check("dar ekranda iki sütun, kopyala tam satır", async () => {
      await page.waitForSelector("[data-derby-share]:not([hidden])");
      const rows = await page.$$eval("[data-derby-share] .poll-share__button:not([hidden])", (nodes) =>
        nodes.map((node) => node.getBoundingClientRect()).map((box) => ({ top: Math.round(box.top), width: Math.round(box.width), height: box.height })));
      assert.equal(rows.length, 5);
      assert.equal(new Set(rows.map((row) => row.top)).size, 3, "üç satır");
      assert.ok(rows[4].width > rows[0].width * 1.8, "kopyala tam genişlik");
      for (const row of rows) assert.ok(row.height >= 44, `düğme yüksekliği ${row.height}px`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `${overflow}px taşma`);
    });
    await context.close();
  }

  // ── İngilizce sayfa ───────────────────────────────────────────────────
  {
    const { page, context } = await openPage({ device: desktop, locale: "en" });
    console.log(`[derby-share] ${desktop.name} (EN)`);
    await check("İngilizce metin ve İngilizce maç sayfası", async () => {
      await page.waitForSelector("[data-derby-share]:not([hidden])");
      const href = await page.$eval("[data-derby-share-net='x']", (node) => node.href);
      const x = new URL(href);
      assert.equal(x.searchParams.get("text"), SHARE_TEXT.en);
      assert.equal(x.searchParams.get("url"), expectedLink("en", "x", "home"));
      assert.equal((await page.textContent("[data-derby-share-copy]")).trim(), "Copy link");
    });
    await context.close();
  }

  // ── Kapanmış anket: davet satırı gizli ────────────────────────────────
  {
    const { page, context } = await openPage({ device: desktop, open: false });
    console.log(`[derby-share] ${desktop.name} (anket kapalı)`);
    await check("kapanmış ankette paylaşım satırı gizlenir", async () => {
      await page.waitForSelector("[data-derby-results]:not([hidden])");
      assert.equal(await page.$eval("[data-derby-share]", (node) => node.hidden), true);
    });
    await context.close();
  }
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}

if (failures.length) {
  console.error(`\n[derby-share] ${failures.length} kontrol başarısız.`);
  process.exit(1);
}
console.log("\n[derby-share] tüm kontroller geçti.");
