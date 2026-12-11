#!/usr/bin/env node
/**
 * Bekçi: oyuncu radarı kategori sekmeleri (Genç yetenekler / Sürpriz /
 * Formdakiler) boşken "Veri bekleniyor / Waiting for data" kutusu basılmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { renderTrendCategoryTabs } from "./lib/trendPlayerCategoriesHtml.mjs";

const href = () => "./player/x.html";
for (const locale of ["tr", "en"]) {
  assert.equal(renderTrendCategoryTabs({ categories: { young: [], surprise: [], form: [] } }, locale, href), "", `${locale}: tümü boşsa bölüm yok`);
  assert.equal(renderTrendCategoryTabs(null, locale, href), "", `${locale}: sonuç yoksa bölüm yok`);
  const card = { id: "p1", name: "Oyuncu Bir", team: "Takım", initials: "OB", age: 20, minutes: 900, goals: 3, assists: 1, seasonRating: 7.2, lastRating: 7.5 };
  const html = renderTrendCategoryTabs({ categories: { young: [], surprise: [card], form: [] } }, locale, href);
  assert.match(html, /data-trend-panel="surprise"/);
  assert.doesNotMatch(html, /data-trend-panel="young"|data-trend-panel="form"|data-empty/, `${locale}: boş sekme basılmaz`);
  assert.match(html, /id="trend-player-tab-surprise" class="standings-tabs__radio" checked/, `${locale}: ilk dolu sekme seçili`);
}
for (const file of ["index.html", "en/index.html"]) {
  const html = fs.readFileSync(file, "utf8");
  for (const m of html.matchAll(/data-trend-panel="(\w+)">([\s\S]*?)<\/section>/g)) {
    assert.ok(!m[2].includes("data-empty"), `${file}: boş ${m[1]} sekmesi yayında`);
  }
}
assert.match(fs.readFileSync("page.css", "utf8"), /\.trend-category-shell:not\(:has\(\[data-trend-player-tabs\]\)\)\s*\{\s*display:\s*none/);
console.log("trend tabs: boş kategori sekmesi basılmıyor");
