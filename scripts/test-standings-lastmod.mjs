#!/usr/bin/env node
/**
 * Bekçi: takım puan durumu sayfalarının site haritası <lastmod> değeri son
 * tablo senkronundan eski olamaz (Google eski başlığı göstermesin).
 * Üretici: scripts/generate-team-standings-pages.mjs.
 */
import assert from "node:assert/strict";
import fs from "node:fs";

const istanbul = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const raw = JSON.parse(fs.readFileSync("data/teams.json", "utf8"));
const teams = Array.isArray(raw) ? raw : raw.teams || [];
const xml = fs.readFileSync("sitemap.xml", "utf8");
let checked = 0;
for (const m of xml.matchAll(/<url>\s*<loc>https:\/\/www\.futbolradar\.com\/([a-z0-9-]+)-puan-durumu<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) {
  const [, slug, lastmod] = m;
  const html = fs.existsSync(`${slug}-puan-durumu.html`) ? fs.readFileSync(`${slug}-puan-durumu.html`, "utf8") : "";
  if (!html.includes('id="team-standings-page"')) continue;
  const id = (html.match(/data-highlight-team="([^"]+)"/) || [])[1];
  const team = teams.find((t) => String(t.id) === id);
  const synced = (html.match(/Son tablo senkronu: <time datetime="([^"]+)"/) || [])[1] || (team && (team.lastStandingsSyncedAt || team.lastProviderSeenAt));
  if (!synced) continue;
  assert.ok(lastmod >= istanbul(new Date(synced)), `${slug}-puan-durumu: lastmod ${lastmod} < tablo senkronu ${istanbul(new Date(synced))}`);
  checked += 1;
}
const source = fs.readFileSync("scripts/generate-team-standings-pages.mjs", "utf8");
assert.match(source, /lastmod tablo senkronuna çekildi/, "mevcut URL'nin lastmod'u güncellenmeli");
assert.ok(teams.length > 0);
console.log(`standings lastmod: ${checked} takım sayfası tablo senkronuyla güncel`);
