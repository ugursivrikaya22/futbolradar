#!/usr/bin/env node
/**
 * İstatistik merkezi ilk görünümü ham HTML'de olmalı (Google JavaScript'siz
 * okur) ve veri yoksa "hazırlanıyor" yazısı sonsuza kadar kalmamalı.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  applyEnglishHub,
  applyTurkishHub,
  createClientRenderer,
  loadStatisticsData,
  renderEnglishHub,
  renderTurkishHub
} from "./prerender-statistics-hub.mjs";

const trHtml = fs.readFileSync("istatistik-merkezi.html", "utf8");
const enHtml = fs.readFileSync("en/stats-hub.html", "utf8");

// 1) Yayındaki ham HTML gömülü listeleri taşır.
assert.doesNotMatch(trHtml, /hazırlanıyor/i, "TR ham HTML'de 'hazırlanıyor' kalmamalı");
assert.match(trHtml, /data-stats-prerendered="true"/, "TR hub gömülü olarak işaretli");
for (const heading of ["Gol liderleri", "Asist liderleri", "AI rating", "Puan liderleri", "Form puanı", "Son biten maçlar"]) {
  assert.ok(trHtml.includes(`<h3>${heading}</h3>`), `TR ham HTML'de '${heading}' paneli var`);
}
assert.match(trHtml, /data-stat-result-count[^>]*>\d+ oyuncu · \d+ takım · \d+ maç</, "TR sonuç sayacı gömülü");
assert.ok((trHtml.match(/class="stats-leader-list"/g) || []).length >= 6, "TR lider listeleri dolu");

assert.match(enHtml, /data-stats-hub-en/, "EN liderler bölümü var");
for (const caption of ["Top scorers", "Top assists", "Highest rated players", "Points leaders", "Latest results"]) {
  assert.ok(enHtml.includes(`<caption>${caption}</caption>`), `EN ham HTML'de '${caption}' tablosu var`);
}

// 2) Gömülü işaretleme istemcinin filtresiz çizimiyle aynı kaynaktan gelir.
const data = loadStatisticsData();
const tr = renderTurkishHub(data, createClientRenderer());
assert.ok(tr.available);
assert.equal(applyTurkishHub(trHtml, tr), trHtml, "TR gömme idempotent ve güncel");
assert.equal(applyEnglishHub(enHtml, renderEnglishHub(data)), enHtml, "EN gömme idempotent ve güncel");

// 3) Veri yoksa kısa "Veri yok".
const empty = { players: [], teams: [], matches: [], transfers: [] };
const trEmpty = renderTurkishHub(empty, createClientRenderer());
assert.equal(trEmpty.available, false);
assert.equal(trEmpty.countText, "Veri yok");
assert.match(trEmpty.hubHtml, /<strong>Veri yok<\/strong>/);
const trEmptyPage = applyTurkishHub(trHtml, trEmpty);
assert.match(trEmptyPage, /data-stats-prerendered="false"/);
assert.doesNotMatch(trEmptyPage, /hazırlanıyor|Gol liderleri/);
assert.match(renderEnglishHub(empty), /No data available right now\./);

// 4) Kaynak şablonlarda da "hazırlanıyor" yok.
const app = fs.readFileSync("app.js", "utf8");
const init = app.slice(app.indexOf("  function initStatisticsHub(target) {"), app.indexOf("  var LiveScoresTicker"));
assert.doesNotMatch(init, /hazırlanıyor/);
assert.match(init, /data-stats-prerendered/);

console.log("Statistics hub prerender tests passed: raw HTML leaders (TR + EN), idempotent build, no-data state.");
