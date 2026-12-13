#!/usr/bin/env node
/**
 * Ücretsiz sonuç kaynakları: kulüp adı eşleştirme, TFF kupa ayrıştırma,
 * sicil kaydına sonuç bulma ve geçmiş maç sayfası metinleri.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { candidateEntries, mergeLedger, resolveAgainst, unresolvedEntries } from "./sync-free-match-results.mjs";

const require = createRequire(import.meta.url);
const free = require("../services/freeMatchResults.js");
const root = process.cwd();

// 1. Kulüp adı eşleştirme — sponsor ve hukuki ekler düşer, farklı kulüp karışmaz.
for (const [a, b] of [
  ["Gaziantep FK", "GAZİANTEP FUTBOL KULÜBÜ A.Ş."],
  ["Alanyaspor", "CORENDON ALANYASPOR"],
  ["Bandırmaspor", "BANDIRMA SPOR"],
  ["Sebat Gençlikspor", "SEBAT SPOR KULÜBÜ"],
  ["Karabük İdman Yurdu", "KARABÜK İDMANYURDU SPOR"],
  ["Iğdır FK", "ALAGÖZ HOLDİNG IĞDIR FUTBOL KULÜBÜ"],
  ["Vanspor FK", "ARTI DEĞER VAN SPOR FUTBOL KULÜBÜ"],
  ["Real Madrid", "Real Madrid"],
  ["VfB Stuttgart", "VfB Stuttgart"]
]) assert.ok(free.clubMatches(a, b), `${a} ↔ ${b} eşleşmeli`);
for (const [a, b] of [
  ["Manchester City", "Manchester United"],
  ["Bursaspor", "BURSA YILDIRIM SPOR KULÜBÜ"],
  ["Ankaraspor", "KEÇTAŞ ANKARA KEÇİÖRENGÜCÜ"],
  ["İstanbulspor", "İstanbul Başakşehir"],
  ["Nilüfer Belediye", "GEMLİK SÜMERBEY FUTBOL SPOR A.Ş."]
]) assert.ok(!free.clubMatches(a, b), `${a} ↔ ${b} eşleşmemeli`);

// 2. Tarih biçimleri.
assert.equal(free.parseDay("1 Aralık 2026 15:00"), "2026-12-01");
assert.equal(free.parseDay("21.10.2026"), "2026-10-21");
assert.equal(free.istanbulDayOf("2026-10-21T22:00:00+03:00"), "2026-10-21");
assert.equal(free.istanbulDayOf("2026-10-21T23:30:00Z"), "2026-10-22");

// 3. TFF kupa sayfası ayrıştırma: oynanmamış maç ("-") alınmaz.
const cupHtml = `
<span id="x_kupaMaclari_ctl05_lblTarih">1 Aralık 2026 15:00</span>
<a id="x_kupaMaclari_ctl05_lblTakim1" href="#">BALIKESİRSPOR</a>
<a id="x_kupaMaclari_ctl05_lblSkor" href="Default.aspx?pageID=29&amp;macId=375049"><b>3-1</b></a>
<a id="x_kupaMaclari_ctl05_lblTakim2" href="#">İSTANBULSPOR A.Ş.</a>
<span id="x_kupaMaclari_ctl06_lblTarih">2 Aralık 2026 13:30</span>
<a id="x_kupaMaclari_ctl06_lblTakim1" href="#">SİLİVRİSPOR</a>
<a id="x_kupaMaclari_ctl06_lblSkor" href="Default.aspx?pageID=29&amp;macId=375050"><b>-</b></a>
<a id="x_kupaMaclari_ctl06_lblTakim2" href="#">BURSASPOR</a>`;
const cup = free.parseTffCupMatches(cupHtml);
assert.equal(cup.length, 1);
assert.deepEqual(cup[0], { date: "2026-12-01", home: "BALIKESİRSPOR", away: "İSTANBULSPOR A.Ş.", score: { home: 3, away: 1 }, tffMatchId: "375049" });

// 4. Sicil kaydına sonuç: iki takım + gün eşleşmeli.
const entry = { slug: "balikesirspor-istanbulspor-1-aralik-2026", homeTeam: "Balıkesirspor", awayTeam: "İstanbulspor", kickoff: "2026-12-01T19:00:00+03:00", competitionId: "turkiye-kupasi", status: "SCHEDULED", score: { home: null, away: null } };
assert.equal(free.findFreeResult(entry, cup.map((row) => ({ ...row, competitionId: "turkiye-kupasi" }))).score.home, 3);
assert.equal(free.findFreeResult({ ...entry, kickoff: "2026-12-02T19:00:00+03:00" }, cup), null, "farklı gün eşleşmemeli");
assert.equal(free.findFreeResult({ ...entry, awayTeam: "Bursaspor" }, cup), null, "tek taraf eşleşmesi yetmez");

// 5. Tarihsiz lig satırı yalnızca aynı yarışmada kullanılır.
const seasonRow = { date: null, home: "BODRUM FK", away: "TURKA ESENLER EROKSPOR", score: { home: 0, away: 0 }, competitionId: "1-lig" };
const bodrum = { slug: "bodrum", homeTeam: "Bodrum FK", awayTeam: "Esenler Erokspor", kickoff: "2026-09-03T20:00:00+03:00", competitionId: "1-lig", status: "SCHEDULED", score: { home: null, away: null } };
assert.ok(free.findFreeResult(bodrum, [seasonRow]));
assert.equal(free.findFreeResult({ ...bodrum, competitionId: "turkiye-kupasi" }, [seasonRow]), null);

// 6. Tarama penceresi: saati geçmiş ve skorsuz olanlar; bitmiş/gelecek maç değil.
const now = Date.parse("2026-12-02T12:00:00+03:00");
const pending = unresolvedEntries([
  entry,
  { ...entry, slug: "future", kickoff: "2026-12-05T19:00:00+03:00" },
  { ...entry, slug: "done", status: "FINISHED", score: { home: 1, away: 0 } },
  { ...entry, slug: "old", kickoff: "2025-01-01T19:00:00+03:00" }
], now, 120);
assert.deepEqual(pending.map((item) => item.slug), ["balikesirspor-istanbulspor-1-aralik-2026"]);

// 7. Takvimdeki aynı maç sicil kaydını çoğaltmaz.
const merged = candidateEntries([entry], [{ homeTeam: "Balıkesirspor", awayTeam: "İstanbulspor", kickoff: entry.kickoff, competitionId: "turkiye-kupasi", status: "SCHEDULED" }]);
assert.equal(merged.length, 1);

// 8. Defter birleştirme: aynı skor yeniden yazılmaz, yeni skor eklenir.
const found = resolveAgainst([entry], cup.map((row) => ({ ...row, competitionId: "turkiye-kupasi" })), "2026-12-02T00:00:00Z");
assert.equal(found.length, 1);
const first = mergeLedger({ results: [] }, found);
assert.equal(first.added, 1);
assert.equal(mergeLedger(first.ledger, found).added, 0);

// 9. Depodaki doğrulanmış yerel sonuç (takım sayfası) bulunur.
const rows = free.collectFreeResultRows(root);
const rm = free.findFreeResult({ slug: "x", homeTeam: "Real Madrid", awayTeam: "RB Leipzig", kickoff: "2026-10-21T22:00:00+03:00", competitionId: "sampiyonlar-ligi" }, rows);
assert.ok(rm && rm.score.home === 4 && rm.score.away === 1, "Real Madrid 4-1 RB Leipzig takım sayfasından okunmalı");

// 10. Örnek sayfalar (üretilmişse): bekleme metni yok, sonuç başlığı var.
const page = (rel) => { try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return null; } };
for (const rel of [
  "en/match/como-manchester-united-october-21-2026.html",
  "en/match/real-madrid-rb-leipzig-october-21-2026.html",
  "en/match/galatasaray-samsunspor-november-21-2026.html",
  "en/match/balikesirspor-istanbulspor-december-1-2026.html",
  "mac/como-manchester-united-21-ekim-2026.html",
  "mac/balikesirspor-istanbulspor-1-aralik-2026.html"
]) {
  const html = page(rel);
  if (!html) continue;
  assert.ok(!/once the final score is verified|nihai skor doğrulandığında|Kick-off Time, TV Channel|Saat Kaçta, Hangi Kanalda/.test(html), `${rel}: bekleme/maç öncesi metni kalmamalı`);
  assert.ok(!/When is [^<"]+\?/.test(html), `${rel}: geçmiş maçta "When is" sorusu olmamalı`);
}
const rmPage = page("en/match/real-madrid-rb-leipzig-october-21-2026.html");
if (rmPage) assert.match(rmPage, /<title>Real Madrid 4-1 RB Leipzig Result/);
const balPage = page("en/match/balikesirspor-istanbulspor-december-1-2026.html");
if (balPage) assert.match(balPage, /<title>Balıkesirspor 3-1 İstanbulspor Result/);
const comoPage = page("en/match/como-manchester-united-october-21-2026.html");
if (comoPage) assert.match(comoPage, /msp-no-result/);

console.log("free match results: ok");
