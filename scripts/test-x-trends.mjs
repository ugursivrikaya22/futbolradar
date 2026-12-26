#!/usr/bin/env node
/** X gündem paylaşımı (services/socialAutopost/xTrends.js) — ağsız testler. */
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const t = require("../services/socialAutopost/xTrends.js");
const { weightedLength } = require("../services/xAutopost/compose.js");

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`✓ ${name}`); };
const okAsync = async (name, fn) => { await fn(); n += 1; console.log(`✓ ${name}`); };

const NOW = new Date("2026-12-19T00:20:00+03:00");
const data = {
  columns: { columns: [
    { slug: "kasimpasa-fenerbahce-mac-sonu-emre-belozoglu-sayilar-18-aralik-2026", title: "Kasımpaşa 0-0 Fenerbahçe: Emre Geldi, Tablo Pek Değişmedi", spot: "Emre Belözoğlu döneminde maç başı puan 2,00.", keywords: ["Fenerbahçe", "Kasımpaşa", "Emre Belözoğlu"], date: "2026-12-18T22:10:00+03:00", status: "published" },
    { slug: "eski-yazi", title: "Galatasaray eski yazı", date: "2026-12-01T10:00:00+03:00", status: "published" }
  ] },
  news: [
    { slug: "amedspor-goztepe-3-0", status: "verified", title: "Amedspor, Göztepe'yi 3-0 yendi: Orban iki, Dia Saba bir gol attı", summary: "", publishedAt: "2026-12-18T21:00:00+03:00", team: "Amedspor", category: "Süper Lig" }
  ],
  newsTicker: { items: [
    { id: "fenerbahce-taraftar-aziz-yildirim-istifa-2026-12-18", category: "club-agenda", confidence: "confirmed", team: "Fenerbahçe", text: "Kasımpaşa ile 0-0 berabere kalan Fenerbahçe'de taraftarlar, Başkan Aziz Yıldırım ve yönetimini istifaya davet etti", timestamp: "2026-12-18T22:20:00+03:00", expiresAt: "2026-12-20T22:00:00+03:00" },
    { id: "soylenti", category: "transfer-rumour", confidence: "reported", text: "Dia Saba için iddia", timestamp: "2026-12-18T22:00:00+03:00" }
  ] }
};

ok("maç etiketi iki takıma çözülür", () => {
  assert.deepEqual(t.trendTerms("#KASvFB"), { kind: "match", all: ["Kasımpaşa", "Fenerbahçe"] });
  assert.equal(t.trendTerms("#ABCvXYZ").kind, "phrase");
});

ok("hashtag sözcüklere bölünür", () => {
  assert.equal(t.splitHashtag("#AzizYıldırımİstifa"), "Aziz Yıldırım İstifa");
});

ok("Türkçe karakterden bağımsız eşleşme", () => {
  assert.ok(t.matches("Başkan Aziz Yıldırım ve yönetimini istifaya davet etti", t.trendTerms("#AzizYıldırımİstifa")));
  assert.ok(t.matches("Dia Saba bir gol attı", t.trendTerms("Dia Saba")));
  assert.ok(!t.matches("Galatasaray kazandı", t.trendTerms("Dia Saba")));
});

ok("eşleşen içerik yoksa aday yok; futbol dışı kategori elenir", () => {
  const r = t.trendCandidates([{ trend_name: "Indiana" }, { trend_name: "#Bitcoin", category: "Crypto" }], data, { now: NOW });
  assert.equal(r.items.length, 0);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["no-site-content", "category"]);
});

ok("köşe yazısı haberden önce gelir; söylenti kaydı kullanılmaz", () => {
  const r = t.trendCandidates([{ trend_name: "#KASvFB" }, { trend_name: "Dia Saba" }, { trend_name: "#AzizYıldırımİstifa" }], data, { now: NOW });
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].item.source, "column");
  assert.equal(r.items[1].item.key, "news:amedspor-goztepe-3-0");
  assert.equal(r.items[2].item.source, "ticker");
});

ok("eski köşe yazısı (72 sa dışı) eşleşmez", () => {
  const r = t.trendCandidates([{ trend_name: "Galatasaray" }], { ...data, news: [], newsTicker: { items: [] } }, { now: NOW });
  assert.equal(r.items.length, 0);
});

ok("gönderi metni: gündem etiketi + #futbolradar, 280 içinde, bağlantı varsayılan yok", () => {
  const [c] = t.trendCandidates([{ trend_name: "Dia Saba" }], data, { now: NOW }).items;
  const tw = t.composeTrendTweet(c, { now: NOW });
  assert.match(tw.text, /^📈 #DiaSaba gündemde/);
  assert.match(tw.text, /#futbolradar$/);
  assert.ok(!/https?:\/\//.test(tw.text));
  assert.ok(weightedLength(tw.text) <= 280);
  assert.equal(tw.key, "trend:2026-12-19:diasaba");
  const withLink = t.composeTrendTweet(c, { now: NOW, includeLink: true });
  assert.match(withLink.text, /futbolradar\.com\/haber\/|futbolradar\.com/);
});

ok("tavanlar ve sessiz saat", () => {
  const cfg = t.config({});
  assert.equal(t.gate({ postedLast24h: 0, postedLastHour: 0, postedInGap: 0, hour: 3, cfg }), "quiet-hours");
  assert.equal(t.gate({ postedLast24h: 8, postedLastHour: 0, postedInGap: 0, hour: 14, cfg }), "day-cap");
  assert.equal(t.gate({ postedLast24h: 1, postedLastHour: 2, postedInGap: 0, hour: 14, cfg }), "hour-cap");
  assert.equal(t.gate({ postedLast24h: 1, postedLastHour: 1, postedInGap: 1, hour: 14, cfg }), "min-gap");
  assert.equal(t.gate({ postedLast24h: 1, postedLastHour: 1, postedInGap: 0, hour: 14, cfg }), null);
});

function fakeStore(existing = []) {
  const rows = new Map(existing.map((k) => [k, { status: "posted" }]));
  return {
    rows,
    async countSince() { return 0; },
    async existing(keys) { return new Set(keys.filter((k) => rows.has(k))); },
    async recent() { return []; },
    async claim({ key }) { if (rows.has(key)) return false; rows.set(key, { status: "pending" }); return true; },
    async finish({ key, status }) { rows.set(key, { status }); },
    async release(key) { rows.delete(key); }
  };
}
const liveEnv = { X_TRENDS_ENABLED: "1", X_API_KEY: "k", X_API_SECRET: "s", X_ACCESS_TOKEN: "t", X_ACCESS_TOKEN_SECRET: "ts", X_TRENDS_QUIET_HOURS: "off" };

await okAsync("kuru koşu: hiçbir şey gönderilmez", async () => {
  const s = await t.runXTrends({ env: {}, now: NOW, data, trends: [{ trend_name: "#KASvFB" }], log: () => {}, fetcher: () => { throw new Error("ağ olmamalı"); } });
  assert.equal(s.mode, "dry-run");
  assert.equal(s.dryRun.length, 1);
});

await okAsync("canlı: koşu başına 1 gönderi, gündem isteği X API'ye", async () => {
  const calls = [];
  const fetcher = async (url, opts) => {
    calls.push({ url, method: (opts && opts.method) || "GET" });
    if (url.includes("personalized_trends")) return { ok: true, json: async () => ({ data: [{ trend_name: "#KASvFB", category: "Sports" }, { trend_name: "Dia Saba", category: "Sports" }] }) };
    return { ok: true, json: async () => ({ data: { id: "123" } }) };
  };
  const store = fakeStore();
  const s = await t.runXTrends({ env: liveEnv, now: new Date("2026-12-19T14:00:00+03:00"), data, store, fetcher, log: () => {} });
  assert.equal(s.mode, "live");
  assert.equal(s.posted.length, 1);
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
  assert.ok(calls[0].url.includes("personalized_trends"));
  assert.ok([...store.rows.keys()].some((k) => k.startsWith("trend-item:column:")));
});

await okAsync("canlı: aynı içerik ikinci kez atılmaz, sıradaki gündeme geçer", async () => {
  const fetcher = async (url) => url.includes("personalized_trends")
    ? { ok: true, json: async () => ({ data: [{ trend_name: "#KASvFB" }, { trend_name: "Dia Saba" }] }) }
    : { ok: true, json: async () => ({ data: { id: "9" } }) };
  const store = fakeStore(["trend-item:column:kasimpasa-fenerbahce-mac-sonu-emre-belozoglu-sayilar-18-aralik-2026"]);
  const s = await t.runXTrends({ env: liveEnv, now: new Date("2026-12-19T14:00:00+03:00"), data, store, fetcher, log: () => {} });
  assert.equal(s.posted.length, 1);
  assert.match(s.posted[0].key, /diasaba/);
});

await okAsync("canlı: tavan doluysa gündem isteği yapılmaz", async () => {
  let called = 0;
  const store = { ...fakeStore(), async countSince() { return 99; } };
  const s = await t.runXTrends({ env: liveEnv, now: new Date("2026-12-19T14:00:00+03:00"), data, store, fetcher: async () => { called += 1; return { ok: true, json: async () => ({}) }; }, log: () => {} });
  assert.equal(called, 0);
  assert.equal(s.skipped[0].reason, "day-cap");
});

console.log(`\nx-trends: ${n} test geçti`);
