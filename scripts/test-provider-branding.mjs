#!/usr/bin/env node
/**
 * Bekçi: sağlayıcı adı (API-Football) ve CDN'i (api-sports) kullanıcıya
 * görünen çıktıya sızmaz. Bkz. services/providerBranding.js.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const B = require("../services/providerBranding.js");
const tr = (html) => B.neutralizeProviderHtml(`<html lang="tr"><body>${html}</body></html>`).replace(/^<html lang="tr"><body>|<\/body><\/html>$/g, "");
const en = (html) => B.neutralizeProviderHtml(`<html lang="en"><body>${html}</body></html>`).replace(/^<html lang="en"><body>|<\/body><\/html>$/g, "");

// 1) Manşet şeridi künyesi (EN): etiket "FutbolRadar", erişilebilirlik metninde kaynak yok.
const ticker = '<a class="news-ticker-item" aria-label="Kudrivka 2-2 FC Kharkiv — source: API-Football" title="Source: API-Football"><span class="news-ticker-text">Kudrivka 2-2 FC Kharkiv</span><span class="news-ticker-source">API-Football</span></a>';
const tickerOut = en(ticker);
assert.match(tickerOut, /aria-label="Kudrivka 2-2 FC Kharkiv"/);
assert.match(tickerOut, /title="Source: FutbolRadar"/);
assert.match(tickerOut, /<span class="news-ticker-source">FutbolRadar<\/span>/);

// 2) Takım puan durumu satırı: yalnızca "Son tablo senkronu" kalır.
assert.equal(tr('<p class="muted">Veri: API-Football · Son tablo senkronu: <time datetime="x">30 Kasım 2026 23:00 TSİ</time></p>'),
  '<p class="muted">Son tablo senkronu: <time datetime="x">30 Kasım 2026 23:00 TSİ</time></p>');

// 3) Oyuncu radarı kaynak cümlesi ve genel künyeler.
assert.equal(en("<p>Source: API-Football match ratings and verified season statistics.</p>"), "<p>Source: Match ratings and verified season statistics.</p>");
assert.equal(tr("<p>Veri: API-Football · Özet, maç verisinden otomatik derlenir.</p>"), "<p>Özet, maç verisinden otomatik derlenir.</p>");
assert.equal(tr("<p>Kaynak: api-football</p>"), "<p>Kaynak: FutbolRadar</p>");
assert.equal(tr("<p>API-Football’ın 8,3 puanı</p>"), "<p>Sağlayıcının 8,3 puanı</p>");
assert.equal(en("<p>API-Football&#039;s rating of 8.3</p>"), "<p>The data provider's rating of 8.3</p>");
assert.equal(tr('<ul><li><a href="https://www.api-football.com/">API-Football</a></li><li>TFF</li></ul>'), "<ul><li>TFF</li></ul>");
assert.equal(tr('<p>Veri: <a href="https://www.api-football.com/documentation-v3" rel="nofollow">API-Football</a> · /players/topscorers · /players/topassists · Kayıt: 6 Kasım 2026.</p>'), "<p>Kayıt: 6 Kasım 2026.</p>");
assert.equal(tr('<meta name="description" content="Gol kralları. API-Football kaynaklı sezon istatistikleri.">'),
  '<meta name="description" content="Gol kralları. Doğrulanmış sezon istatistikleri.">');

// 4) Logolar kendi /assets klasörümüzden; oyuncu fotoğrafı kapsam dışı.
assert.equal(B.localizeProviderMediaUrl("https://media.api-sports.io/football/teams/611.png"), "/assets/logos/teams/611.png");
assert.equal(B.localizeProviderMediaUrl("https://media.api-sports.io/football/leagues/203.png"), "/assets/logos/leagues/203.png");
assert.deepEqual(B.localizeProviderMediaDeep({ a: [{ logo: "https://media.api-sports.io/football/teams/1.png", n: 1 }] }), { a: [{ logo: "/assets/logos/teams/1.png", n: 1 }] });
assert.equal(tr('<img src="https://media.api-sports.io/football/teams/645.png" alt="">'), '<img src="/assets/logos/teams/645.png" alt="">');
// Script blokları (JSON-LD hariç) metin olarak değiştirilmez.
assert.equal(tr('<script>var s="API-Football";</script>'), '<script>var s="API-Football";</script>');
assert.deepEqual(B.findVisibleProviderMentions(tr("<p>Veri: API-Football</p><span title=\"API-Football\">x</span>")), []);

// 5) Takip edilen tüm liglerin kulüp logoları depoda.
const standings = JSON.parse(fs.readFileSync("data/league-standings.json", "utf8"));
const missing = new Set();
for (const league of Object.values(standings)) {
  for (const row of (league && Array.isArray(league.table) ? league.table : [])) {
    const m = /api-sports\.io\/football\/teams\/(\d+)\.png/.exec(row.logo || "");
    if (m && !fs.existsSync(`assets/logos/teams/${m[1]}.png`)) missing.add(m[1]);
  }
}
assert.equal(missing.size, 0, `assets/logos/teams eksik: ${[...missing].slice(0, 10).join(", ")}`);

// 6) Derleme zinciri ve sunum kuralı.
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
assert.match(pkg.scripts.postbuild, /scrub-provider-branding\.mjs && node scripts\/verify-production\.mjs/);
const vercel = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
assert.ok(vercel.rewrites.some((r) => r.source.startsWith("/assets/logos/")), "logo yedek yeniden yazma kuralı yok");

// 7) Şablonlar ve istemci betikleri künyeyi kendiliğinden üretmez.
for (const [file, banned] of [
  ["scripts/generate-team-standings-pages.mjs", /Veri: API-Football/],
  ["scripts/lib/trendPlayerCategoriesHtml.mjs", /API-Football/],
  ["services/tickerFreshness.js", /return "API-Football"/],
  ["en-live-scores.js", /Data: API-Football|Veri: API-Football/],
  ["matchday-summary.js", /Veri: API-Football/],
  ["radar-pulse.js", /\(API-Football\)/],
  ["scripts/lib/liveScoreWidget.mjs", /Veri: API-Football/],
  ["scripts/generate-standings-team-pages.mjs", /API-Football/],
  ["app.js", /media\.api-sports\.io\/football\/teams/],
  ["site.js", /media\.api-sports\.io\/football\/teams/]
]) {
  assert.ok(!banned.test(fs.readFileSync(file, "utf8")), `${file} hâlâ sağlayıcı izi üretiyor (${banned})`);
}

console.log("provider branding: künye, logo ve şablon kuralları OK");
