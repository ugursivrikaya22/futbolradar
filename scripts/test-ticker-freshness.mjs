#!/usr/bin/env node
/**
 * KAYAN ŞERİT TAZELİK KURALI TESTLERİ (services/tickerFreshness.js,
 * docs/ticker-freshness.md). Manşetler (TR/EN) ve Transfer Radarı aynı
 * kuralı paylaşır:
 *
 *   1. Yalnızca son 48 saat; uzun expiresAt / önemli işareti uzatamaz.
 *   2. Oynanmış maçın ön izlemesi düşer; skor varsa yerine sonuç girer.
 *   3. Doldurma yok: taze öğe yoksa daha az öğe (yedek de 48 saate tabi).
 *   4. EN şeritte bağlantılar İngilizce sayfaya (ya da İngilizce kaynağa) gider.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { buildTickerFeed } from "./lib/tickerFeed.mjs";
import { englishHref, isEnglishHref, buildEnTickerItems } from "./lib/enTicker.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
const {
  STRIP_MAX_AGE_HOURS,
  applyStripRules,
  findPreviewMatch,
  isMatchDone,
  isPreviewItem,
  isWithinStripWindow,
  previewVerdict,
  stripExpiresAt
} = require("../services/tickerFreshness.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const NOW = new Date("2026-11-30T23:30:00+03:00");
const DERBY = {
  id: "besiktas-galatasaray-2026-11-30",
  homeTeam: "Beşiktaş",
  awayTeam: "Galatasaray",
  kickoff: "2026-11-30T21:00:00+03:00",
  status: "FINISHED",
  league: "Süper Lig",
  source: "api-football",
  score: { home: 1, away: 2 }
};
const YOUTH = { ...DERBY, id: "besiktas-u19-galatasaray-u19", homeTeam: "Beşiktaş U19", awayTeam: "Galatasaray U19", kickoff: "2026-11-30T14:00:00+03:00" };

test("48 saat penceresi", () => {
  assert.equal(STRIP_MAX_AGE_HOURS, 48);
  assert.equal(isWithinStripWindow("2026-11-29T00:00:00+03:00", { now: NOW }), true);
  assert.equal(isWithinStripWindow("2026-11-28T23:00:00+03:00", { now: NOW }), false, "48 saat + 30 dk eski");
  assert.equal(isWithinStripWindow("2026-12-02T00:00:00+03:00", { now: NOW }), false, "gelecek tarih");
  assert.equal(isWithinStripWindow("", { now: NOW }), false, "tarihsiz öğe şeride girmez");
  assert.equal(stripExpiresAt("2026-11-30T00:00:00Z", "2027-02-05T00:00:00Z"), "2026-12-02T00:00:00.000Z", "uzun expiresAt 48 saati aşamaz");
  assert.equal(stripExpiresAt("2026-11-30T00:00:00Z", "2026-11-30T05:00:00Z"), "2026-11-30T05:00:00.000Z", "kısa expiresAt geçerli");
});

test("ön izleme tanıma", () => {
  for (const text of [
    "Maça Doğru | Beşiktaş - Galatasaray",
    "Göztepe maçı hazırlıklarımız tamamlandı",
    "Göztepe-Trabzonspor maçı saat kaçta, hangi kanalda? Muhtemel 11'ler",
    "Espanyol - Getafe: horario, dónde ver hoy en TV",
    "Arsenal v Chelsea preview: team news"
  ]) assert.equal(isPreviewItem({ text }), true, text);
  for (const text of [
    "Beşiktaş U19 1-2 Galatasaray U19",
    "Fenerbahçe, Erzurumspor FK'yı 3-0 yendi",
    "Yıldız Entegre ile imzalar atıldı"
  ]) assert.equal(isPreviewItem({ text }), false, text);
  assert.equal(isPreviewItem({ text: "Köşe yazısı", category: "fixture" }), true, "maç programı kategorisi önizlemedir");
});

test("ön izleme doğru maçla eşleşir (altyapı maçıyla değil, 'Pazartesi' ≠ 'Pazar')", () => {
  const novi = { id: "novi-pazar", homeTeam: "Novi Pazar", awayTeam: "FK Crvena Zvezda", kickoff: "2026-11-29T18:00:00+03:00", status: "FINISHED", score: { home: 0, away: 3 } };
  const matches = [YOUTH, novi, DERBY];
  assert.equal(findPreviewMatch({ text: "Beşiktaş maçı hazırlıkları tamamlandı", at: "2026-11-29T21:17:00+03:00" }, matches).id, DERBY.id);
  assert.equal(findPreviewMatch({ text: "Köşe: Pazartesi gecesi Dolmabahçe'de sadece üç puan oynanmayacak", team: "Beşiktaş", category: "fixture", at: "2026-11-28T22:30:00+03:00" }, matches).id, DERBY.id);
});

test("maç bitince ön izleme düşer, bitmeden kalır", () => {
  const preview = { text: "Maça Doğru | Beşiktaş - Galatasaray", at: "2026-11-29T21:52:00+03:00" };
  const before = previewVerdict(preview, [{ ...DERBY, status: "SCHEDULED", score: { home: null, away: null } }], { now: new Date("2026-11-30T20:00:00+03:00") });
  assert.equal(before.drop, false);
  assert.equal(before.expiresAt, "2026-11-30T21:00:00.000Z", "istemci için bitiş: başlama + 3 saat");
  assert.equal(previewVerdict(preview, [DERBY], { now: NOW }).drop, true, "FINISHED → düşer");
  const stale = { ...DERBY, status: "SCHEDULED", score: { home: null, away: null } };
  assert.equal(isMatchDone(stale, { now: new Date("2026-12-01T00:30:00+03:00") }), true, "durum güncellenmese de başlama + 3 saat sonra oynanmış sayılır");
  assert.equal(isMatchDone({ ...stale, status: "POSTPONED" }, { now: new Date("2026-12-02T00:00:00+03:00") }), false, "ertelenen maç oynanmış sayılmaz");
});

test("düşen ön izlemenin yerine sonuç gelir; skor yoksa uydurulmaz", () => {
  const items = [
    { id: "a", text: "Maça Doğru | Beşiktaş - Galatasaray", at: "2026-11-29T21:52:00+03:00" },
    { id: "b", text: "Beşiktaş maçı hazırlıkları tamamlandı", at: "2026-11-29T21:17:00+03:00" },
    { id: "c", text: "Yıldız Entegre ile imzalar atıldı", at: "2026-11-30T15:37:00+03:00" },
    { id: "d", text: "Eski duyuru", at: "2026-11-20T10:00:00+03:00" }
  ];
  const result = applyStripRules(items, { now: NOW, matches: [DERBY] });
  assert.deepEqual(result.items.map((item) => item.id), ["c"]);
  assert.equal(result.results.length, 1, "aynı maç için tek sonuç satırı");
  assert.equal(result.results[0].homeScore, 1);
  assert.equal(result.results[0].sourceName, "Lisanslı veri sağlayıcı", "sonucun kaynağı var");
  const noScore = applyStripRules(items.slice(0, 1), { now: NOW, matches: [{ ...DERBY, status: "SCHEDULED", kickoff: "2026-11-30T19:00:00+03:00", score: { home: null, away: null } }] });
  assert.equal(noScore.items.length, 0, "maç saati geçti → ön izleme düşer");
  assert.equal(noScore.results.length, 0, "skor yoksa sonuç satırı üretilmez");
});

/** Bant beslemesini geçici veriyle koşturur (dosyalar geri yüklenir). */
function withTempData(writes, run) {
  const files = ["matches.json", "transfers.json", "news.json", "news-ticker.json", "fixture-calendar.json", "ticker-state.json"];
  const backups = new Map(files.map((file) => {
    const full = path.join(root, "data", file);
    return [full, fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null];
  }));
  try {
    for (const file of files) {
      if (file === "ticker-state.json") continue;
      fs.writeFileSync(path.join(root, "data", file), JSON.stringify(writes[file] ?? []), "utf8");
    }
    const state = path.join(root, "data", "ticker-state.json");
    if (fs.existsSync(state)) fs.unlinkSync(state);
    return run();
  } finally {
    for (const [full, content] of backups) {
      if (content === null) { if (fs.existsSync(full)) fs.unlinkSync(full); } else fs.writeFileSync(full, content, "utf8");
    }
  }
}

test("Manşetler: oynanmış maçın ön izlemesi yerine sonuç, eski haber yok, eskiyle doldurma yok", () => {
  const curated = (id, text, timestamp, extra = {}) => ({
    id, text, timestamp, category: "club-agenda", confidence: "confirmed", team: "Beşiktaş",
    source: { name: "Bjk.com.tr", url: "https://bjk.com.tr/tr/haber/1" }, ...extra
  });
  const feed = withTempData({
    "fixture-calendar.json": { matches: [DERBY] },
    "news-ticker.json": { items: [
      curated("onizleme", "Maça Doğru | Beşiktaş - Galatasaray", "2026-11-29T21:52:00+03:00"),
      curated("eski", "Futbol A Takımımız Yurda Döndü", "2026-11-27T17:24:00+03:00"),
      curated("taze", "Beşiktaş'ta derbi sonrası açıklama yapıldı", "2026-11-30T23:10:00+03:00")
    ] }
  }, () => buildTickerFeed({ now: NOW }));
  const texts = feed.items.map((item) => item.text);
  assert.ok(texts.includes("Beşiktaş 1-2 Galatasaray"), `sonuç satırı girmeli: ${texts.join(" | ")}`);
  assert.ok(!texts.some((text) => /Maça Doğru/.test(text)), "ön izleme düşmeli");
  assert.ok(!texts.some((text) => /Yurda Döndü/.test(text)), "48 saatten eski haber girmemeli");
  assert.equal(feed.items.length, 2, "yalnızca taze öğeler; eksik yer eskiyle doldurulmaz");
  for (const item of feed.items) assert.ok(item.sourceName || item.publisher, `kaynaksız öğe: ${item.text}`);
});

test("EN bağlantı kuralı", () => {
  assert.equal(englishHref("https://www.haberturk.com/spor/x", "post-match"), "en/results.html", "Türkçe kaynak → İngilizce sonuç sayfası");
  assert.equal(englishHref("https://www.bbc.co.uk/sport/football/1", "club-agenda"), "https://www.bbc.co.uk/sport/football/1", "İngilizce kaynak korunur");
  assert.equal(englishHref("https://www.futbolradar.com/transfer-radari.html", "transfer-rumour"), "en/transfer-radari.html");
  assert.equal(englishHref("https://news.google.com/rss/articles/x", "official"), "en/news.html");
  assert.equal(isEnglishHref("en/news.html"), true);
  assert.equal(isEnglishHref("haber/x"), false);
  assert.equal(isEnglishHref("https://www.fanatik.com.tr/x"), false);
});

test("gerçek veri: EN Manşetler yalnızca İngilizce bağlantı ve 48 saat", () => {
  const items = buildEnTickerItems();
  for (const item of items) {
    assert.ok(isEnglishHref(item.href), `EN öğe Türkçe sayfaya bağlanıyor: ${item.text} → ${item.href}`);
    assert.ok(!/[ğışİĞŞ]/.test(item.text) || /Beşiktaş|Başakşehir|Kasımpaşa|Eyüpspor|Göztepe|Gençlerbirliği|Çaykur|Oğuz|Bertuğ|Ağır|Yıldırım|Kocaelispor|Gaziantep|Çorum|Fenerbahçe|Alanyaspor/.test(item.text), `EN öğe Türkçe görünüyor: ${item.text}`);
    if (item.at && !/^kickoff-/.test(item.id || "")) assert.ok(isWithinStripWindow(item.at), `EN öğe 48 saatten eski: ${item.text}`);
  }
});

console.log(`test-ticker-freshness: ${passed} test geçti`);
