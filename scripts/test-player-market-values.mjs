#!/usr/bin/env node
/**
 * Oyuncu piyasa değerleri denetimi (data/player-market-values.json).
 *   • Her satır kimlik, pozitif değer, YYYY-AA-GG tarih ve izinli kaynak taşır.
 *   • Aynı oyuncu iki kez geçmez; ikinci kaynak varsa o da izinli olmalı.
 *   • data/players.json ve public kopyası dosyayla eşit (derleme bunu uygular).
 *   • Kart kapısı: tarihli + izinli kaynaklı değer, doğrulaması eskimiş kayıtta
 *     da yayımlanır; eski tarihli ya da izinsiz kaynaklı değer yayımlanmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { applyMarketValues, validRows } from "./apply-player-market-values.mjs";
import { formatMarketValue } from "./lib/player360.mjs";

const require = createRequire(import.meta.url);
const { isAllowedSourceUrl } = require("../services/sourceLinks.js");
const { publicPlayerView, marketValueHasProvenance } = require("../services/cardCredibility.js");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));

const doc = readJson("data/player-market-values.json");
const rows = doc.players;
assert.ok(Array.isArray(rows) && rows.length > 0, "değer listesi boş");
assert.equal(validRows(doc).length, rows.length, "geçersiz (tarihsiz, kaynaksız ya da izinsiz) satır var");
const ids = new Set();
for (const row of rows) {
  assert.ok(!ids.has(row.id), `tekrar eden oyuncu: ${row.id}`);
  ids.add(row.id);
  if (row.secondarySource) assert.ok(isAllowedSourceUrl(row.secondarySource.url), `ikinci kaynak izinli değil: ${row.id}`);
}

// Oyuncu dosyaları değer dosyasıyla eşit olmalı.
for (const rel of ["data/players.json", "public/data/players.json"]) {
  const { changed } = applyMarketValues(readJson(rel), doc);
  assert.equal(changed, 0, `${rel} değer dosyasıyla eşit değil — node scripts/apply-player-market-values.mjs`);
}

// Uygulama yalnız geçerli satırı yazar.
const sample = [{ id: "a" }, { id: "b" }, { id: "c" }];
const applied = applyMarketValues(sample, {
  players: [
    { id: "a", valueEur: 18000000, asOf: "2026-12-16", source: { name: "Milli Gazete", url: "https://www.milligazete.com.tr/x" } },
    { id: "b", valueEur: 5000000, asOf: "2026-12-16", source: { name: "X", url: "https://example.com/x" } },
    { id: "c", valueEur: 5000000, asOf: "", source: { name: "Milli Gazete", url: "https://www.milligazete.com.tr/x" } }
  ]
}).players;
assert.equal(applied[0].marketValueEur, 18000000);
assert.equal(applied[0].marketValueAsOf, "2026-12-16");
assert.equal(applied[1].marketValueEur, undefined, "izinsiz kaynaklı değer yazılmamalı");
assert.equal(applied[2].marketValueEur, undefined, "tarihsiz değer yazılmamalı");

// Kart kapısı.
const base = {
  marketValueEur: 18000000,
  marketValueAsOf: "2026-12-16",
  marketValueSource: { name: "Milli Gazete", url: "https://www.milligazete.com.tr/x" }
};
const now = new Date("2026-12-17T12:00:00Z");
assert.equal(marketValueHasProvenance(base, now), true);
assert.equal(marketValueHasProvenance({ ...base, marketValueAsOf: "2025-01-01" }, now), false, "eski değer yayımlanmamalı");
assert.equal(marketValueHasProvenance({ ...base, marketValueSource: { name: "X", url: "https://example.com/x" } }, now), false);
assert.equal(marketValueHasProvenance({ ...base, marketValueAsOf: undefined }, now), false);

const players = readJson("data/players.json");
const published = players.filter((p) => publicPlayerView(p).fields?.marketValueAsOf);
assert.ok(published.length >= 100, `kaynaklı değer yayımlanmalı (yayımlanan: ${published.length})`);
for (const p of published) {
  const f = publicPlayerView(p).fields;
  assert.ok(f.marketValueEur > 0 && f.marketValueSource && isAllowedSourceUrl(f.marketValueSource.url), `künyesiz değer: ${p.id}`);
}

assert.equal(formatMarketValue(65000000, "tr"), "65 milyon €");
assert.equal(formatMarketValue(6500000, "tr"), "6,5 milyon €");
assert.equal(formatMarketValue(65000000, "en"), "€65m");
assert.equal(formatMarketValue(800000, "tr"), "800 bin €");
assert.equal(formatMarketValue(0, "tr"), null);

console.log(`test-player-market-values: ${rows.length} satır, ${published.length} profilde kaynaklı değer yayımlanıyor; kapı ve biçim denetimleri geçti.`);
