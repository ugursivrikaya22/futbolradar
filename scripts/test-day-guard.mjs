#!/usr/bin/env node
/**
 * GÜN KORUYUCU (site.js `day-guard`) — "bugün" kutuları yalnızca bugünü gösterir.
 *
 * Hata: 7 Aralık'ta ana sayfanın "Bugünün Maç Yayınları" kutusunda ve yayın
 * sayfasında 6 Aralık'taki Beşiktaş – Samsunspor duruyordu; statik gövde bir
 * sonraki derlemeye kadar dünün maçlarını "bugün" diye gösteriyordu.
 *
 * Denetlenen:
 *   1. Gün anahtarı Türkiye saatine (Europe/Istanbul) göre döner — UTC'ye göre değil.
 *   2. Eski güne ait kap boşaltılır ("Bugün maç yok") ya da gizlenir; bugünün kabına dokunulmaz.
 *   3. Gece yarısı zamanlayıcısı bir sonraki TSİ 00:00'a kurulur.
 *   4. Sayfalar ve üreticiler kapları gün damgasıyla işaretler.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function loadGuard(search = "") {
  const source = read("site.js");
  const start = source.indexOf("// day-guard:start");
  const end = source.indexOf("// day-guard:end");
  assert.ok(start !== -1 && end > start, "site.js day-guard bloğu işaretli olmalı");
  const module = { exports: {} };
  const context = { module, globalThis: undefined, location: { search }, Intl, Date, Math, Number, String, Array, URLSearchParams, isFinite, isNaN };
  context.globalThis = context;
  vm.runInNewContext(source.slice(start, end), context);
  return module.exports;
}

function fakeNode(attrs, { keep = [] } = {}) {
  const node = {
    attrs: { ...attrs },
    innerHTML: "ESKI_ICERIK",
    textContent: "ESKI_ETIKET",
    hidden: false,
    appended: [],
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    querySelectorAll(selector) { return selector === "[data-day-guard-keep]" ? keep : []; },
    appendChild(child) { this.appended.push(child); }
  };
  return node;
}

function fakeDocument(nodes) {
  return {
    querySelectorAll(selector) {
      const name = selector.replace(/^\[|\]$/g, "");
      return nodes.filter((node) => node.getAttribute(name) !== null);
    }
  };
}

const guard = loadGuard();

// 7 Aralık 2026 00:30 TSİ = 6 Aralık 21:30 UTC. UTC'ye bakan kod hâlâ "6 Aralık" derdi.
const AFTER_MIDNIGHT = Date.parse("2026-12-06T21:30:00Z");
const BEFORE_MIDNIGHT = Date.parse("2026-12-06T20:59:59Z"); // 6 Aralık 23:59:59 TSİ

// ── 1. Gün anahtarı TSİ ──────────────────────────────────────────────────────
assert.equal(guard.istanbulDayKey(AFTER_MIDNIGHT), "2026-12-07", "TSİ 00:30 yeni gündür");
assert.equal(guard.istanbulDayKey(BEFORE_MIDNIGHT), "2026-12-06", "TSİ 23:59 hâlâ eski gündür");
assert.equal(guard.istanbulDayKey(AFTER_MIDNIGHT, 1), "2026-12-08", "yarın sayfası bir gün ileri bakar");

// ── 2. Eski içerik kalkar, bugünün içeriği kalır ─────────────────────────────
{
  const keepLink = { id: "crosslink" };
  const staleBox = fakeNode({ "data-day-guard": "empty", "data-matches-day": "2026-12-06" }, { keep: [keepLink] });
  const staleStrip = fakeNode({ "data-day-guard": "hide", "data-matches-day": "2026-12-06" });
  const freshBox = fakeNode({ "data-day-guard": "empty", "data-matches-day": "2026-12-07" });
  const tomorrowStale = fakeNode({ "data-day-guard": "empty", "data-day-offset": "1", "data-matches-day": "2026-12-07" });
  const label = fakeNode({ "data-day-label": "", "data-day-offset": "0", "data-matches-day": "2026-12-06" });
  const doc = fakeDocument([staleBox, staleStrip, freshBox, tomorrowStale, label]);

  const changed = guard.apply(doc, AFTER_MIDNIGHT);
  assert.equal(changed, 4, "eski üç kap ve tarih etiketi düzeltilir");

  assert.ok(!staleBox.innerHTML.includes("ESKI_ICERIK"), "dünün maçları gösterilmez");
  assert.match(staleBox.innerHTML, /Bugün maç yok/, "yerine 'Bugün maç yok' yazar");
  assert.match(staleBox.innerHTML, /7 Aralık/, "boş kutu bugünün tarihini söyler");
  assert.equal(staleBox.getAttribute("data-matches-day"), "2026-12-07");
  assert.deepEqual(staleBox.appended, [keepLink], "çapraz bağlantı gibi kalıcı öğeler korunur");

  assert.equal(staleStrip.hidden, true, "gizle kipindeki eski kap gizlenir");
  assert.equal(staleStrip.innerHTML, "", "gizlenen kabın eski içeriği de silinir");
  assert.equal(freshBox.innerHTML, "ESKI_ICERIK", "bugüne ait kaba dokunulmaz");
  assert.match(tomorrowStale.innerHTML, /Yarın maç yok/, "yarın sayfası 'Yarın maç yok' der");
  assert.match(label.textContent, /^7 Aralık Pazartesi$/, "tarih etiketi bugüne döner");

  assert.equal(guard.apply(doc, AFTER_MIDNIGHT), 0, "ikinci çalıştırma bir şey değiştirmez");
}

// `data-empty-hide` bölümü varsa kap değil BÖLÜM gizlenir; app.js bugünün
// içeriğini basınca bölümü applyEmptyHide ile açabilsin.
{
  const section = { hidden: false };
  const headlines = fakeNode({ "data-day-guard": "hide", "data-matches-day": "2026-12-06" });
  headlines.closest = (selector) => (selector === "[data-empty-hide]" ? section : null);
  guard.apply(fakeDocument([headlines]), AFTER_MIDNIGHT);
  assert.equal(section.hidden, true, "saran bölüm gizlenir");
  assert.equal(headlines.hidden, false, "kabın kendisi gizlenmez (app.js açamazdı)");
}

// Gece yarısından bir saniye önce dünün kutusu hâlâ bugündür.
{
  const box = fakeNode({ "data-day-guard": "empty", "data-matches-day": "2026-12-06" });
  assert.equal(guard.apply(fakeDocument([box]), BEFORE_MIDNIGHT), 0);
  assert.equal(box.innerHTML, "ESKI_ICERIK");
}

// `?date=` ile belirli gün istenmişse koruyucu karışmaz.
{
  const dated = loadGuard("?date=2026-12-06");
  const box = fakeNode({ "data-day-guard": "empty", "data-matches-day": "2026-12-06" });
  assert.equal(dated.apply(fakeDocument([box]), AFTER_MIDNIGHT), 0);
}

// ── 3. Gece yarısı zamanlayıcısı ─────────────────────────────────────────────
assert.equal(guard.msUntilIstanbulMidnight(Date.parse("2026-12-07T20:00:00Z")), 3600 * 1000, "TSİ 23:00 → 1 saat");
assert.equal(guard.msUntilIstanbulMidnight(AFTER_MIDNIGHT), 23.5 * 3600 * 1000, "TSİ 00:30 → 23,5 saat");

// ── 4. Sayfalar ve üreticiler işaretli ──────────────────────────────────────
{
  const home = read("index.html");
  assert.match(home, /class="card broadcast-box-card" data-day-guard="empty" data-matches-day="\d{4}-\d{2}-\d{2}"/, "ana sayfa yayın kutusu gün damgalı");
  assert.match(home, /data-api-target="today-matches"[^>]*data-day-guard="empty"/, "ana sayfa bugünün maçları korunur");
  assert.match(home, /data-api-target="today-superlig-matches"[^>]*data-day-guard="hide"/, "Süper Lig şeridi korunur");

  const today = read("bugunun-maclari.html");
  assert.match(today, /data-api-target="matches-page"[^>]*data-day-guard="empty"/, "Bugünün Maçları listesi korunur");

  for (const file of ["bugun-hangi-mac-hangi-kanalda.html", "yarinki-maclar-hangi-kanalda.html"]) {
    const html = read(file);
    assert.match(html, /id="broadcast-schedule-page"[^>]*data-day-guard="empty" data-matches-day="\d{4}-\d{2}-\d{2}"/, `${file}: liste gün damgalı`);
    assert.match(html, /class="hero-meta" data-day-label data-matches-day="\d{4}-\d{2}-\d{2}"/, `${file}: tarih etiketi gün damgalı`);
    assert.match(html, /class="broadcast-schedule-crosslink" data-day-guard-keep/, `${file}: çapraz bağlantı korunur`);
  }

  const prerender = read("scripts/prerender-core-pages.mjs");
  assert.match(prerender, /sdata-day-guard=/, "ön işleyici gün koruyucu kapları her derlemede damgalar");

  const { PAGES, applyDayGuardAttributes } = await import(new URL("./generate-broadcast-schedule-page.mjs", import.meta.url));
  const shell = '<span class="hero-meta" data-day-label data-matches-day="2026-01-01" data-day-offset="0"><!-- prerender:broadcast-date-label:start -->\n<section class="grid" id="broadcast-schedule-page" data-day-guard="empty" data-matches-day="2026-01-01" data-day-offset="0">';
  const tomorrow = PAGES.find((page) => page.offset === 1);
  const out = applyDayGuardAttributes(shell, tomorrow, "2026-12-08");
  assert.equal((out.match(/data-matches-day=/g) || []).length, 2, "damga tekrar etmez");
  assert.match(out, /id="broadcast-schedule-page" data-day-guard="empty" data-matches-day="2026-12-08" data-day-offset="1">/);
  assert.match(out, /class="hero-meta" data-day-label data-matches-day="2026-12-08" data-day-offset="1">/);
}

// app.js gece yarısı olayını dinler ve günün listesini yeniden çizer.
{
  const app = read("app.js");
  assert.match(app, /futbolradar:day-changed[\s\S]{0,200}forceReload\("matches"\)/, "app.js gün dönünce listeyi API'den yeniler");
  assert.equal(read("public/site.js"), read("site.js"), "public/site.js kökteki ile aynı");
  assert.equal(read("public/app.js"), read("app.js"), "public/app.js kökteki ile aynı");
}

console.log("day-guard: tüm kontroller geçti");
