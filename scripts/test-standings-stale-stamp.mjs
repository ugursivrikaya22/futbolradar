#!/usr/bin/env node
/**
 * Puan durumu damgası: bayat tablo taze gibi sunulmaz — AĞSIZ test.
 * Kaynaktan veri gelmeyen liglerin tablosu "Puan durumu güncelleniyor."
 * diye başlar ve son güncelleme zamanını göstermeye devam eder.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { STALE_AFTER_MS, isStaleStandings, standingsStampHtml } = require("../services/standingsStamp.js");
const { DEFAULT_MAX_AGE_HOURS } = require("../services/dataStaleness.js");

const UPDATED = "2026-11-06T02:20:44.000Z";
const at = (hours) => Date.parse(UPDATED) + hours * 3600000;

assert.equal(STALE_AFTER_MS, DEFAULT_MAX_AGE_HOURS * 3600000, "eşik veri bayatlığı eşiğiyle aynı olmalı");

// Taze: yalnızca son güncelleme (ve varsa kaynak).
const fresh = standingsStampHtml(UPDATED, "tr", "tff", at(47));
assert.match(fresh, /^<p class="data-stamp" data-resource-updated>Son güncelleme: <time datetime="2026-11-06T02:20:44\.000Z">/);
assert.match(fresh, /· Kaynak: TFF<\/p>$/);
assert.doesNotMatch(fresh, /güncelleniyor|data-stale/);
assert.equal(isStaleStandings(UPDATED, at(48)), false);

// Bayat: "güncelleniyor" + son güncelleme zamanı korunur.
const stale = standingsStampHtml(UPDATED, "tr", "api-football", at(49));
assert.match(stale, /^<p class="data-stamp" data-resource-updated data-stale="true">Puan durumu güncelleniyor\. Son güncelleme: <time datetime="2026-11-06T02:20:44\.000Z">6\.11\.2026 05:20 TSİ<\/time><\/p>$/);
assert.match(standingsStampHtml(UPDATED, "en", undefined, at(600)), /Standings are being updated\. Last updated: <time /);
assert.equal(isStaleStandings(UPDATED, at(49)), true);

// Zaman damgası yoksa satır üretilmez; bilinmeyen yaş, yaş iddiası değildir.
assert.equal(standingsStampHtml(null, "tr", "tff", at(999)), "");
assert.equal(isStaleStandings("", at(999)), false);

// İstemci aynı eşiği ve aynı metni kullanır.
for (const file of ["data-refresh.js", "public/data-refresh.js"]) {
  const client = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(client, /STANDINGS_STALE_MS = 48 \* 60 \* 60 \* 1000/, file);
  assert.match(client, /standingsUpdating: "Puan durumu güncelleniyor\. "/, file);
  assert.match(client, /standingsUpdating: "Standings are being updated\. "/, file);
  assert.equal((client.match(/view\.live, "standings"\)/g) || []).length, 2, `${file}: iki puan tablosu yüzeyi de kuralı kullanmalı`);
}

// Yayımlanan kayıt: 6 Kasım'da kalan liglerin tablosu bugün bayat sayılır.
const doc = JSON.parse(fs.readFileSync(path.join(root, "data", "league-standings.json"), "utf8"));
const now = Date.parse("2026-12-01T00:00:00Z");
const staleLeagues = Object.entries(doc).filter(([, entry]) => entry && isStaleStandings(entry.updatedAt, now)).map(([id]) => id);
assert.ok(!staleLeagues.includes("super-lig"), "Süper Lig tablosu TFF'den güncel olmalı");

console.log(`standings-stale-stamp: tüm testler geçti (1 Aralık itibarıyla bayat lig: ${staleLeagues.length}).`);
