#!/usr/bin/env node
/**
 * OYUNCU PROFİL KARTI: VERİSİ OLMAYAN BÖLÜM BOŞ KUTU BASMAZ.
 *
 * Ölçümü (skor, form, sezon, maç kırılımı, analiz) olmayan oyuncuda eskiden
 * "Performans verisi bekleniyor" kutusu çiziliyordu. Sezon sayıları artık
 * 360 yığınında TFF maç kayıtlarından basılıyor; kart boş bir kutu basmak
 * yerine bölümü hiç çizmez. Ölçümü olan oyuncuda mevcut bölümler aynen kalır.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const view = require("../player-profile.js");

const field = (value) => ({ value, display: value, available: value !== null && value !== undefined });
const empty = { available: false, note: null };
const peers = { available: true, items: [{ id: "p2", name: "Eş Oyuncu", team: "Kulüp", position: "Kaleci", reason: "Rol yakınlığı", href: "futbolcu/es-oyuncu", rating: null }] };
function profile(extra = {}) {
  return {
    id: "p1", name: "Test Oyuncu", credibility: { verified: true },
    identity: { team: field("Kulüp"), league: field(null), position: field("Kaleci"), age: field(20), shirtNumber: field(null), photo: field(null), contract: empty, birthDate: empty },
    score: { available: false, components: [] }, season: { available: false, metrics: [] }, form: { available: false },
    recent: { available: false }, analysis: { available: false }, strengths: empty, weaknesses: empty,
    similarPlayers: peers, alternatives: peers, rumors: { available: false, confirmed: [] }, transferHistory: [], formerTeams: [],
    data: { provider: "x", status: "provider", ratingStatus: "estimated", metricCoverage: { available: 0, total: 10 }, matchLogAvailable: false, missingIdentityFields: [], updatedAt: "2026-11-06", transferUpdatedAt: "2026-07-26", note: null },
    ...extra
  };
}
const render = (item) => view.renderProfileHtml(item, { hrefPrefix: "../", rootPrefix: "../", omit: view.P360_SUPERSEDED });

console.log("player-profile-empty-sections");

// 1. Ölçüm yok → bölüm de kutu da yok; kartın geri kalanı basılır.
{
  const html = render(profile());
  assert.ok(!html.includes("player-measurement-section"), "boş 'Performans Verisi' bölümü çizilmemeli");
  assert.ok(!/Performans verisi bekleniyor|player-empty-block/.test(html), "'veri bekleniyor' kutusu basılmamalı");
  assert.ok(html.includes("Benzer Oyuncular"), "kartın diğer bölümleri yerinde");
  console.log("  ok  ölçüm yoksa bölüm çizilmez, kutu basılmaz");
}

// 1b. Eşleşen oyuncu yoksa "Benzer Oyuncular" / "Alternatifler" de çizilmez.
{
  const html = render(profile({ similarPlayers: empty, alternatives: empty }));
  assert.ok(!html.includes("player-peer-section"), "boş eş oyuncu bölümü çizilmemeli");
  assert.ok(!/hazır değil|player-empty-block/.test(html), "'hazır değil' kutusu basılmamalı");
  assert.ok(html.includes('data-card="player-detail"') && html.includes("player-actions"), "kart ve eylem bağlantıları yerinde");
  // 360 yığını olmayan, tek başına kullanılan kart eski davranışını korur.
  const standalone = view.renderProfileHtml(profile({ similarPlayers: empty, alternatives: empty }), { hrefPrefix: "./", rootPrefix: "../" });
  assert.ok(standalone.includes("Benzer Oyuncular"), "tek başına kartta bölüm başlığı kalır");
  console.log("  ok  eşleşen oyuncu yoksa yayımlanan sayfada bölüm çizilmez");
}

// 2. Ölçüm var → mevcut bölümler aynen; verisi olmayan alt bölüm kutu basmaz.
{
  const score = { available: true, value: 71, label: "İyi", confidence: { label: "Yüksek" }, formula: "f", components: [{ label: "Form", weight: 30, value: 70, available: true }] };
  const html = render(profile({ score, strengths: { available: true, items: [{ label: "Pas", detail: "d", value: 80 }] } }));
  assert.ok(html.includes("Oyuncu Skoru Kırılımı"), "skor bölümü basılır");
  assert.ok(html.includes("Güçlü Yönler"), "verisi olan alt bölüm basılır");
  assert.ok(!html.includes("Geliştirmesi Gereken Yönler"), "verisi olmayan alt bölüm hiç çizilmez");
  console.log("  ok  ölçüm varsa bölümler aynen; boş alt bölüm çizilmez");
}

// 3. Tarayıcıya giden kopya aynı dosya.
assert.equal(
  fs.readFileSync(path.join(root, "player-profile.js"), "utf8"),
  fs.readFileSync(path.join(root, "public", "player-profile.js"), "utf8"),
  "public/player-profile.js aynası eşit olmalı"
);
console.log("  ok  public aynası eşit");

console.log("\nplayer-profile-empty-sections: tüm denetimler geçti.");
