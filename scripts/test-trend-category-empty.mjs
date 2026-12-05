#!/usr/bin/env node
/**
 * Trend oyuncu sekmeleri: üç kategori de boşsa bölüm hiç basılmaz
 * ("Veri bekleniyor" / "Waiting for data" kutuları gösterilmez); en az bir
 * kategoride oyuncu varsa sekmeler basılır.
 */
import assert from "node:assert/strict";
import { renderTrendCategoryTabs, hasTrendCategoryData } from "./lib/trendPlayerCategoriesHtml.mjs";

const empty = { categories: { young: [], surprise: [], form: [] } };
for (const locale of ["tr", "en"]) {
  assert.equal(renderTrendCategoryTabs(empty, locale, () => "./x"), "", `${locale}: üç sekme boşsa bölüm basılmaz`);
  assert.equal(renderTrendCategoryTabs(null, locale, () => "./x"), "", `${locale}: sonuç yoksa bölüm basılmaz`);
}
assert.equal(hasTrendCategoryData(empty), false);

const card = { id: "ornek-oyuncu", name: "Örnek Oyuncu", team: "Örnekspor", initials: "ÖO", age: 20, minutes: 450, goals: 2, assists: 1, seasonRating: 7.1, lastRating: 7.4 };
const one = { categories: { young: [card], surprise: [], form: [] } };
assert.equal(hasTrendCategoryData(one), true);
const html = renderTrendCategoryTabs(one, "en", () => "./player/ornek-oyuncu.html");
assert.match(html, /data-trend-player-tabs/, "veri varsa sekmeler basılır");
assert.match(html, /Waiting for data/, "boş kalan sekme kendi açıklamasını taşır");
assert.match(html, /Örnek Oyuncu/);

console.log("trend-category-empty: ok");
