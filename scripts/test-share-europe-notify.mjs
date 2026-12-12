#!/usr/bin/env node
/**
 * Avrupa maçları, paylaşım çubuğu, X/Open Graph kartı ve maç bildirimi.
 *
 *  1. İleri takvim: Avrupa kupa haftası ve beş büyük lig maçları maç günü
 *     gelmeden takvime (dolayısıyla kalıcı maç sayfası siciline) girer;
 *     ileri günlerin küresel listesinden başka lig satırı tutulmaz.
 *  2. Paylaşım çubuğu: X, WhatsApp, Telegram, Facebook ve "Linki kopyala";
 *     maç, maç raporu, analiz ve köşe yazısı yüzeyleri.
 *  3. X kartı / Open Graph: eksik etiketler tamamlanır; başlık, H1, kanonik
 *     ve JSON-LD değişmez.
 *  4. Bildirim yükü: gol, devre arası ve maç sonu için Türkçe + İngilizce.
 *  5. Canlı paylaşım metni: "Ev 1-0 Dep (dk 34') – canlı takip futbolradar'da".
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import { lookaheadDates, LOOKAHEAD_LEAGUE_IDS, synchronizeLiveFixtures } from "./sync-live-fixtures.mjs";

const require = createRequire(import.meta.url);
const { pageShareHtml, shareSurface } = require("../services/columnShare.js");
const { improveOrganicSharing, completeSocialMeta } = require("../services/organicSharing.js");
const pushNotifier = require("../services/pushNotifier.js");

let checks = 0;
const ok = (name, fn) => { fn(); checks += 1; };

// ── 1. İleri takvim ───────────────────────────────────────────────────────
const now = new Date("2026-12-06T12:00:00+03:00");
ok("tam koşu 7 ileri günü sorar", () => {
  assert.deepEqual(lookaheadDates("full", "2026-12-06", now),
    ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"]);
});
ok("saatlik koşu sırayla tek gün sorar, canlı koşu hiç sormaz", () => {
  const hourly = lookaheadDates("hourly", "2026-12-06", now);
  assert.equal(hourly.length, 1);
  assert.ok(hourly[0] >= "2026-12-08" && hourly[0] <= "2026-12-14");
  assert.deepEqual(lookaheadDates("live", "2026-12-06", now), []);
});
ok("ileri liste Süper Lig ve 8 Avrupa yarışmasını kapsar", () => {
  for (const id of ["203", "39", "140", "135", "78", "61", "2", "3", "848"]) assert.ok(LOOKAHEAD_LEAGUE_IDS.includes(id), id);
});

const ucl = { id: "9001", providerId: "9001", providerLeagueId: "2", league: "UEFA Champions League", country: "World", source: "api-football",
  homeTeam: "Arsenal", awayTeam: "Bayern Munich", kickoff: "2026-12-09T20:00:00Z", status: "NS", score: { home: null, away: null } };
const other = { ...ucl, id: "9002", providerId: "9002", providerLeagueId: "999", league: "Başka Lig", country: "Elsewhere", homeTeam: "Ev", awayTeam: "Dep" };
const asked = [];
const provider = {
  getFixtures: async (query) => { asked.push(query.date || "live"); return query.date === "2026-12-09" ? [ucl, other] : []; },
  getMatchDetail: async () => null
};
const synced = await synchronizeLiveFixtures({ provider, backupProvider: { getMatches: async () => [] }, now, mode: "full", previous: { matches: [] } });
ok("ileri günden yalnızca hedef yarışma satırı takvime girer", () => {
  assert.ok(asked.includes("2026-12-09"), "ileri gün sorulmalı");
  const ids = synced.output.matches.map((row) => String(row.providerId));
  assert.ok(ids.includes("9001"), "Şampiyonlar Ligi maçı takvimde olmalı");
  assert.ok(!ids.includes("9002"), "ileri günün başka lig satırı tutulmamalı");
});

// ── 2. Paylaşım çubuğu ────────────────────────────────────────────────────
const url = "https://www.futbolradar.com/mac/arsenal-bayern-munih-9-aralik-2026";
const bar = pageShareHtml({ url, title: "Arsenal - Bayern Münih", locale: "tr" });
ok("çubuk dört ağı ve linki kopyala düğmesini taşır", () => {
  for (const platform of ["x", "whatsapp", "telegram", "facebook"]) assert.match(bar, new RegExp(`data-share-platform="${platform}"`));
  assert.match(bar, /data-share-copy="https:\/\/www\.futbolradar\.com\/mac\/arsenal-bayern-munih-9-aralik-2026"/);
  assert.match(bar, /Linki kopyala/);
  assert.match(bar, /data-share-native hidden/);
  assert.match(bar, /data-share-bar/);
  assert.match(bar, /https:\/\/t\.me\/share\/url\?url=https%3A%2F%2Fwww\.futbolradar\.com%2Fmac%2F/);
});
ok("İngilizce çubuk İngilizce metin taşır", () => {
  const en = pageShareHtml({ url: "https://www.futbolradar.com/en/match/x", title: "Arsenal - Bayern", locale: "en" });
  for (const label of ["Share on X", "Share on WhatsApp", "Share on Telegram", "Share on Facebook", "Copy link"]) assert.ok(en.includes(label), label);
  assert.doesNotMatch(en, /paylaş|kopyala/i);
});
ok("paylaşım yüzeyleri: maç, rapor, analiz, köşe yazısı", () => {
  assert.equal(shareSurface("/mac/a-b-1-ocak-2027"), "match");
  assert.equal(shareSurface("/en/match/a-b-january-1-2027"), "match");
  assert.equal(shareSurface("/mac-raporu/a-b-2026-10-10.html"), "report");
  assert.equal(shareSurface("/en/match-report/a-b-2026-10-10"), "report");
  assert.equal(shareSurface("/analizler.html"), "analysis");
  assert.equal(shareSurface("/en/analysis.html"), "analysis");
  assert.equal(shareSurface("/fenerbahce-gornik-zabrze-mac-analizi.html"), "analysis");
  assert.equal(shareSurface("/kose-yazilari/bir-yazi"), "column");
});

// ── 3. X kartı / Open Graph ───────────────────────────────────────────────
const ld = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"SportsEvent","name":"A - B"}</script>';
const sample = `<!doctype html><html lang="tr"><head><title>A 1-0 B | FutbolRadar</title>
<link rel="canonical" href="https://www.futbolradar.com/mac-raporu/a-b-2026-10-10.html" />
<meta name="description" content="Açıklama" /><meta property="og:title" content="A 1-0 B Maç Raporu" />
<meta property="og:description" content="Açıklama" /><meta property="og:image" content="https://www.futbolradar.com/assets/og-image.png" />
${ld}</head><body><main><h1>A 1-0 B Maç Raporu</h1><p>Metin</p></main></body></html>`;
const upgraded = improveOrganicSharing(sample);
const meta = (attribute, name) => upgraded.match(new RegExp(`<meta[^>]*${attribute}="${name}"[^>]*content="([^"]*)"`))?.[1];
ok("X kartı büyük görselli ve eksiksiz", () => {
  assert.equal(meta("name", "twitter:card"), "summary_large_image");
  assert.equal(meta("name", "twitter:site"), "@Futbolradarcom");
  assert.equal(meta("name", "twitter:title"), "A 1-0 B Maç Raporu");
  assert.equal(meta("name", "twitter:description"), "Açıklama");
  assert.equal(meta("name", "twitter:image"), "https://www.futbolradar.com/assets/og-image.png");
  assert.equal(meta("property", "og:image:width"), "1200");
  assert.equal(meta("property", "og:image:height"), "630");
  assert.ok(meta("property", "og:image:alt"));
});
ok("başlık, H1, kanonik ve JSON-LD değişmez; rapora paylaşım çubuğu gelir", () => {
  assert.match(upgraded, /<title>A 1-0 B \| FutbolRadar<\/title>/);
  assert.match(upgraded, /<h1>A 1-0 B Maç Raporu<\/h1>/);
  assert.ok(upgraded.includes(ld));
  assert.match(upgraded, /rel="canonical" href="https:\/\/www\.futbolradar\.com\/mac-raporu\/a-b-2026-10-10\.html"/);
  assert.match(upgraded, /data-share-platform="telegram"/);
  assert.equal(improveOrganicSharing(upgraded), upgraded, "ikinci koşu değişiklik yapmaz");
});
ok("İngilizce görsel açıklaması İngilizce", () => {
  const html = completeSocialMeta('<head><meta property="og:title" content="A - B"><meta property="og:image" content="https://www.futbolradar.com/assets/og-image.png"></head>', "A - B", "en");
  assert.match(html, /og:image:alt" content="A - B — FutbolRadar share image"/);
});

// ── 4. Bildirim yükü ──────────────────────────────────────────────────────
const match = { id: "m1", providerId: "9001", homeTeam: "Arsenal", awayTeam: "Bayern Munich", kickoff: ucl.kickoff, score: { home: 1, away: 0 }, minute: 34 };
ok("gol, devre arası ve maç sonu bildirimi Türkçe + İngilizce", () => {
  const goal = pushNotifier.buildPayload({ type: "goal", side: "home", match }, []);
  assert.match(goal.title, /GOL! Arsenal 1-0 Bayern Munich/);
  assert.match(goal.en.title, /GOAL! Arsenal 1-0 Bayern Munich/);
  const half = pushNotifier.buildPayload({ type: "halftime", match }, []);
  assert.match(half.title, /İlk yarı/);
  assert.equal(half.en.title, "⏸ Half-time");
  const full = pushNotifier.buildPayload({ type: "fulltime", match: { ...match, score: { home: 2, away: 1 } } }, []);
  assert.equal(full.en.title, "🏁 Full-time");
  assert.equal(full.en.body, "Arsenal 2-1 Bayern Munich");
  assert.ok(full.en.url.startsWith("/en/"));
});

// ── 5. Canlı paylaşım metni (share-bar.js) ────────────────────────────────
function loadShareBar(lang) {
  const listeners = {};
  const context = {
    window: { location: { href: "https://www.futbolradar.com/mac/x" }, matchMedia: () => ({ matches: false }) },
    document: {
      documentElement: { lang },
      readyState: "complete",
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (name, fn) => { listeners[name] = fn; }
    },
    navigator: { userAgent: "node" },
    URL, encodeURIComponent
  };
  context.window.document = context.document;
  vm.runInNewContext(fs.readFileSync(new URL("../share-bar.js", import.meta.url), "utf8"), context);
  return context.window.FutbolRadarShare;
}
ok("canlı metin biçimi TR/EN", () => {
  const tr = loadShareBar("tr");
  assert.equal(tr.liveText({ home: "Galatasaray", away: "Fenerbahçe", hs: "1", as: "0", minute: "34" }),
    "Galatasaray 1-0 Fenerbahçe (dk 34') – canlı takip futbolradar'da");
  assert.equal(tr.liveText({ home: "A", away: "B", hs: "1", as: "1", minute: "", halftime: true }), "A 1-1 B (Devre arası) – canlı takip futbolradar'da");
  const en = loadShareBar("en");
  assert.equal(en.liveText({ home: "Arsenal", away: "Chelsea", hs: "2", as: "1", minute: "67" }),
    "Arsenal 2-1 Chelsea (67') – follow live on futbolradar");
});

ok("yeni istemci metinlerinde veri kaynağı adı geçmez", () => {
  for (const file of ["share-bar.js"]) {
    const text = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /api-?football|api-sports|sportsdb|football-data/i, file);
  }
});

console.log(`test-share-europe-notify: ${checks} kontrol geçti (ileri takvim, paylaşım çubuğu, X/OG kartı, bildirim yükü, canlı metin).`);
