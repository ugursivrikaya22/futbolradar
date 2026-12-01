#!/usr/bin/env node
/**
 * Görünen sağlayıcı adı (API-Football) FutbolRadar olur; davranışa ve
 * veri kimliklerine (script, href, src, data-*) dokunulmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { scrubProviderHtml, scrubProviderText } from "./lib/providerCredit.mjs";

const html = [
  '<a class="news-ticker-item" href="../en/results.html" aria-label="Kudrivka 2-2 FC Kharkiv — source: API-Football" title="Source: API-Football">',
  '<span class="news-ticker-text">Kudrivka 2-2 FC Kharkiv</span><span class="news-ticker-source">API-Football</span></a>',
  '<p class="trend-category-source">Source: API-Football match ratings and verified season statistics.</p>',
  '<span>API-Football · FutbolRadar Player Data Layer</span><span>Kaynak: api-football</span>',
  '<a href="https://www.api-football.com/" rel="nofollow noopener noreferrer">API-Football (sitenin maç verisi sağlayıcısı)</a>',
  '<meta name="description" content="Season statistics sourced from API-Football.">',
  '<script>window.provider = "api-football"; var credit = "API-Football";</script>',
  '<div data-provider="api-football"><img src="https://media.api-sports.io/football/teams/645.png" alt="Galatasaray"></div>'
].join("");
const out = scrubProviderHtml(html);
const visible = out.replace(/<script\b[\s\S]*?<\/script>/g, "").replace(/\s(?:href|src|data-[a-z-]+)="[^"]*"/g, "");
assert.doesNotMatch(visible, /api[- ]football/i, "görünen metinde sağlayıcı adı kalmaz");
assert.match(out, /aria-label="Kudrivka 2-2 FC Kharkiv — source: FutbolRadar"/);
assert.match(out, /<span class="news-ticker-source">FutbolRadar<\/span>/);
assert.match(out, />FutbolRadar Player Data Layer</, "tekrar eden künye sadeleşir");
assert.doesNotMatch(out, /api-football\.com/, "sağlayıcı sitesine bağlantı kalmaz");
assert.match(out, /<script>window.provider = "api-football"; var credit = "API-Football";<\/script>/, "betik aynen kalır");
assert.match(out, /data-provider="api-football"/, "veri kimliği aynen kalır");
assert.equal(scrubProviderHtml("<p>FutbolRadar</p>"), "<p>FutbolRadar</p>");
assert.equal(scrubProviderText("FutbolRadar / API-Football"), "FutbolRadar");

// Kaynakta düzeltilen yüzeyler.
const { renderTrendCategoryTabs } = await import("./lib/trendPlayerCategoriesHtml.mjs");
const card = { id: "x", name: "X Y", team: "Z", initials: "XY", age: 20, minutes: 300, seasonRating: 7.2, lastRating: 7.1 };
for (const locale of ["tr", "en"]) {
  const tabs = renderTrendCategoryTabs({ categories: { young: [card], surprise: [], form: [] } }, locale, () => "./x");
  assert.doesNotMatch(tabs, /api[- ]football/i, `${locale}: oyuncu radarı kaynak cümlesi yok`);
}
for (const file of ["en-live-scores.js", "matchday-summary.js", "radar-pulse.js"]) {
  const code = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  assert.doesNotMatch(code, /["'][^"'\n]*API-Football[^"'\n]*["']/, `${file}: okura basılan metinde sağlayıcı adı yok`);
}
console.log("provider-credit: ok");
