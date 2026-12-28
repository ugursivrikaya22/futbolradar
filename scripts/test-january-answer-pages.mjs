#!/usr/bin/env node
/**
 * Ocak 2027 cevap sayfaları: metindeki tarih ve saatler sitenin kendi
 * verisiyle aynı kalır, eskiyen kupa ve transfer takvimi geri gelmez.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isAllowedSourceUrl } = require("../services/sourceLinks.js");
const load = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const pages = load("data/search-demand/content-plan.json").pages;
const guide = (slug) => { const page = pages.find((p) => p.slug === slug); assert.ok(page, slug); return page; };

// 17. hafta: rehberdeki dokuz maç TFF fikstürüyle aynı gün ve saatte.
const fixtures = [];
(function walk(node) {
  if (Array.isArray(node)) node.forEach(walk);
  else if (node && typeof node === "object") { if (node.homeTeam && node.awayTeam) fixtures.push(node); else Object.values(node).forEach(walk); }
})(load("data/super-lig-fixtures.json"));
const second = guide("super-lig-ikinci-yari-ne-zaman-basliyor");
const text = second.sections[0].paragraphs.join(" ");
const week = new Map(fixtures.filter((m) => m.kickoff >= "2027-01-15" && m.kickoff < "2027-01-19").map((m) => [`${m.homeTeam}|${m.awayTeam}`, m]));
assert.equal(week.size, 9, "17. haftada dokuz maç");
const short = (name) => name.replace("Amed Sportif Faaliyetler", "Amedspor").replace("İstanbul Başakşehir", "Başakşehir").replace(/^Arca /, "");
for (const match of week.values()) {
  const line = `${short(match.homeTeam)} - ${short(match.awayTeam)} ${match.kickoff.slice(11, 16).replace(":", ".")}`;
  assert.ok(text.includes(line), `rehberde yok: ${line}`);
  const paragraph = second.sections[0].paragraphs.find((p) => p.includes(line));
  assert.ok(paragraph.startsWith(`${Number(match.kickoff.slice(8, 10))} Ocak`), `gün: ${line}`);
}

for (const slug of ["super-lig-ikinci-yari-ne-zaman-basliyor", "super-lig-yabanci-kurali-2026-2027", "sampiyonlar-ligi-ilk-8-kurali"]) {
  for (const source of guide(slug).sources) assert.ok(isAllowedSourceUrl(source.url), source.url);
}

const cup = load("data/turkiye-kupasi-tff.json");
assert.equal(cup.roundCalendar.find((r) => r.round === "Çeyrek final").dates, "9-11 Şubat 2027", "TFF 25 Eylül 2026'da çeyrek finali erteledi");
if (cup.nextRound?.pairings) assert.equal(new Set(cup.nextRound.pairings.flat()).size, cup.nextRound.teams, "her takım bir kez");

const trend = fs.readFileSync("scripts/generate-trend-seo-pages.mjs", "utf8");
assert.doesNotMatch(trend, /4 Eylül 2026'da sona erecek|Yaz penceresi kapanacak/, "kapanmış dönem gelecek zamanla anlatılmaz");
console.log("Ocak cevap sayfaları testi geçti.");
