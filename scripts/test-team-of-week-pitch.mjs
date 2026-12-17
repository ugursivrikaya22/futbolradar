#!/usr/bin/env node
/**
 * HAFTANIN 11'İ SAHA GÖRSELİ TESTLERİ.
 *
 * Kural: "Haftanın 11'i" yazıları HER ZAMAN saha dizilişli görselle çıkar.
 *   1. Yayımlanmış her Haftanın 11'i yazısının (14 Aralık 2026 ve sonrası)
 *      `teamOfWeek` alanı var ve geçerli (11 oyuncu, 1 kaleci).
 *   2. featuredImage SVG'si ve PNG eşi depoda; SVG üreticinin çıktısıyla aynı.
 *   3. İngilizce eşi de saha görseli (paylaşım kartı değil) ve PNG'si var.
 *   4. Geçersiz kayıt görsel üretmez.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { teamOfWeekPitchSvg, normalizeTeamOfWeek } from "./lib/teamOfWeekPitch.mjs";
import { teamOfWeekImages } from "./generate-team-of-week-images.mjs";

const root = process.cwd();
const store = JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8"));
const RULE_SINCE = Date.parse("2026-12-14T00:00:00+03:00");
let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok  ${name}`); } catch (error) { failures += 1; console.log(`  FAIL ${name}: ${error.message}`); }
}

const isTeamOfWeek = (entry) => /haftan[ıi]n 11/i.test(`${entry.articleSection || ""} ${entry.title || ""}`);
const targets = store.columns.filter((entry) => entry.status === "published" && isTeamOfWeek(entry) && Date.parse(entry.date) >= RULE_SINCE);

check("en az bir Haftanın 11'i yazısı kural kapsamında", () => assert.ok(targets.length >= 1));

for (const entry of targets) {
  check(`${entry.slug}: teamOfWeek geçerli`, () => assert.ok(normalizeTeamOfWeek(entry.teamOfWeek), "11 oyuncu ve 1 kaleci gerekli"));
  check(`${entry.slug}: TR saha SVG + PNG depoda ve güncel`, () => {
    const svg = path.join(root, entry.featuredImage || "");
    assert.match(entry.featuredImage || "", /^assets\/columns\/[^/]+\.svg$/);
    assert.ok(fs.existsSync(svg), `${entry.featuredImage} yok`);
    assert.equal(fs.readFileSync(svg, "utf8"), teamOfWeekPitchSvg(entry.teamOfWeek, "tr"), "SVG eskimiş: node scripts/generate-team-of-week-images.mjs");
    assert.ok(fs.existsSync(svg.replace(/\.svg$/, ".png")), "PNG yok: ONLY_MISSING=1 node scripts/generate-og-images.mjs");
  });
  if (entry.en && entry.en.slug) {
    check(`${entry.slug}: EN saha SVG + PNG depoda`, () => {
      const svg = path.join(root, "assets/columns/en", `${entry.en.slug}.svg`);
      assert.ok(fs.existsSync(svg), "EN SVG yok");
      assert.equal(fs.readFileSync(svg, "utf8"), teamOfWeekPitchSvg(entry.teamOfWeek, "en"), "EN görseli saha değil ya da eskimiş");
      assert.ok(fs.existsSync(svg.replace(/\.svg$/, ".png")), "EN PNG yok");
    });
  }
}

check("üretici listesi kural kapsamındaki yazıları içeriyor", () => {
  const files = new Set(teamOfWeekImages(store).map((row) => row.file));
  for (const entry of targets) assert.ok(files.has(entry.featuredImage), entry.slug);
});

check("geçersiz kayıt görsel üretmez", () => {
  assert.equal(teamOfWeekPitchSvg({ players: [{ name: "Tek", line: "GK" }] }), "");
  assert.equal(teamOfWeekPitchSvg(null), "");
});

check("görselde oyuncu adları ve #futbolradar var", () => {
  const entry = targets[0];
  const svg = teamOfWeekPitchSvg(entry.teamOfWeek, "tr");
  for (const player of entry.teamOfWeek.players) assert.ok(svg.includes(player.name.replace(/&/g, "&amp;").replace(/'/g, "&#39;")), player.name);
  assert.ok(svg.includes("#futbolradar"));
});

if (failures) {
  console.error(`\nteam-of-week-pitch testi BAŞARISIZ: ${failures} kontrol düştü.`);
  process.exit(1);
}
console.log("\nHaftanın 11'i saha görseli testleri geçti.");
