#!/usr/bin/env node
/**
 * Bekçi: kulüp logoları kendi /assets klasörümüzden; yalnızca dosyası depoda
 * olan logo yerel yola çevrilir (404 yok). Ayrıca madde 1'in şablon kuralları:
 * takım puan durumu satırında yalnızca "Son tablo senkronu", oyuncu radarında
 * kaynak cümlesi yok, manşet şeridi künyesi "FutbolRadar".
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { localizeLogoUrls, localizeLogoUrlsDeep } = require("../services/teamLogos.js");

assert.equal(localizeLogoUrls('<img src="https://media.api-sports.io/football/teams/645.png">'), '<img src="/assets/logos/teams/645.png">');
assert.equal(localizeLogoUrls("https://media.api-sports.io/football/teams/99999999.png"), "https://media.api-sports.io/football/teams/99999999.png", "depoda olmayan logo özgün adreste kalır");
assert.equal(localizeLogoUrls("https://media.api-sports.io/football/players/5.png"), "https://media.api-sports.io/football/players/5.png", "oyuncu fotoğrafı kapsam dışı");
assert.deepEqual(localizeLogoUrlsDeep({ rows: [{ logo: "https://media.api-sports.io/football/teams/42.png", n: 1 }] }), { rows: [{ logo: "/assets/logos/teams/42.png", n: 1 }] });

// Takip edilen tüm liglerin kulüp logoları depoda.
const standings = JSON.parse(fs.readFileSync("data/league-standings.json", "utf8"));
const missing = [];
for (const league of Object.values(standings)) {
  for (const row of (league && Array.isArray(league.table) ? league.table : [])) {
    const m = /api-sports\.io\/football\/teams\/(\d+)\.png/.exec(row.logo || "");
    if (m && !fs.existsSync(`assets/logos/teams/${m[1]}.png`)) missing.push(m[1]);
  }
}
assert.deepEqual(missing, [], "assets/logos/teams eksik");

const chain = fs.readFileSync("scripts/lib/postprocessChain.mjs", "utf8");
assert.match(chain, /localize-team-logos\.mjs/);
assert.ok(JSON.parse(fs.readFileSync("vercel.json", "utf8")).rewrites.some((r) => r.source.startsWith("/assets/logos/")));
assert.match(fs.readFileSync("api/_utils.js", "utf8"), /localizeLogoUrlsDeep\(/);

// Şablon kuralları.
assert.doesNotMatch(fs.readFileSync("scripts/generate-team-standings-pages.mjs", "utf8"), /<p class="muted">Veri:/, "takım sayfasında yalnızca Son tablo senkronu kalır");
assert.doesNotMatch(fs.readFileSync("scripts/lib/trendPlayerCategoriesHtml.mjs", "utf8"), /source: "(?:Kaynak|Source):/, "oyuncu radarı kaynak cümlesi yok");
assert.match(fs.readFileSync("services/tickerFreshness.js", "utf8"), /return "FutbolRadar";/, "şerit künyesi FutbolRadar");
console.log("team logos: yerel logolar ve madde 1 şablon kuralları OK");
