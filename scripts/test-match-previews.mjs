#!/usr/bin/env node
/**
 * MAÇ ÖNÜ ANALİZİ — SÖZLEŞME DENETİMİ.
 *
 *   1. SAF KURALLAR: kapsam, aşama (early / final 3 saat / frozen), başlık
 *      kalıpları (TR + EN), veri eksikse bölümlerin GİZLENMESİ, kanal kutusu,
 *      yorumun yalnızca verilen sayılardan kurulması, kaynak adı yok.
 *   2. DENETİM: 48 saatlik pencere; eksik dosya, eski aşama ve sicile
 *      girmemiş maç yakalanır; plan/verify dosyaya doğru yazar.
 *   3. ÜRETİLMİŞ AĞAÇ: sicildeki kapsam maçlarının HER BİRİNİN TR ve EN
 *      analizi diskte; maç sayfası ↔ analiz bağlantısı; sitemap girdisi;
 *      rewrite; sayfada veri kaynağı adı geçmez.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import {
  FINAL_UPDATE_MS,
  PREVIEW_COMPETITIONS,
  isPreviewEntry,
  matchPagePreviewLinkHtml,
  previewPageHtml,
  previewPathEn,
  previewPathTr,
  previewPhase,
  previewTitles,
  readPhaseFromHtml,
  standingsImpactLines,
  storyParagraph
} from "./lib/matchPreviewPage.mjs";
import { auditPreviews, coverageGaps, liveRun, MAX_RETRIES, planRun, verifyRun } from "./audit-match-previews.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`✗ ${name}`);
    throw error;
  }
}

const layout = {
  siteHeader: () => "<header></header>",
  siteFooter: () => "<footer></footer>",
  robots: "index,follow"
};

function baseModel(overrides = {}) {
  return {
    slug: "besiktas-samsunspor-6-aralik-2026",
    enSlug: "besiktas-samsunspor-december-6-2026",
    competitionId: "super-lig",
    kickoff: "2026-12-06T16:00:00+03:00",
    kickoffIso: "2026-12-06T16:00:00+03:00",
    phase: "early",
    names: { tr: { home: "Beşiktaş", away: "Samsunspor" }, en: { home: "Beşiktaş", away: "Samsunspor" } },
    competitionName: { tr: "Süper Lig", en: "Süper Lig" },
    roundLabel: { tr: "15. Hafta", en: "Matchweek 15" },
    venue: { tr: "Tüpraş Stadyumu", en: "Tüpraş Stadium" },
    channel: "beIN SPORTS 1",
    standings: null,
    forms: { home: [], away: [] },
    h2h: [],
    absences: null,
    lineups: null,
    links: { matchTr: "../mac/besiktas-samsunspor-6-aralik-2026", matchEn: "../../en/match/besiktas-samsunspor-december-6-2026", matchCanonical: "https://www.futbolradar.com/mac/besiktas-samsunspor-6-aralik-2026", home: null, away: null, standings: null },
    ...overrides
  };
}

/* ------------------------------------------------------------------ */
/* 1. SAF KURALLAR                                                      */
/* ------------------------------------------------------------------ */

check("kapsam: 9 yarışma, 1. Lig ve kupa dışarıda", () => {
  assert.deepEqual([...PREVIEW_COMPETITIONS].sort(), ["avrupa-ligi", "bundesliga", "konferans-ligi", "la-liga", "ligue-1", "premier-league", "sampiyonlar-ligi", "serie-a", "super-lig"]);
  const entry = { slug: "a", enSlug: "b", homeTeam: "A", awayTeam: "B", kickoff: "2026-12-06T16:00:00+03:00" };
  assert.equal(isPreviewEntry({ ...entry, competitionId: "premier-league" }), true);
  assert.equal(isPreviewEntry({ ...entry, competitionId: "1-lig" }), false);
  assert.equal(isPreviewEntry({ ...entry, competitionId: "turkiye-kupasi" }), false);
});

check("aşama: 3 saat kuralı ve donma", () => {
  const kickoff = Date.parse("2026-12-06T16:00:00+03:00");
  const entry = { kickoff: "2026-12-06T16:00:00+03:00" };
  assert.equal(previewPhase(entry, "pre", kickoff - FINAL_UPDATE_MS - 60000), "early");
  assert.equal(previewPhase(entry, "pre", kickoff - FINAL_UPDATE_MS), "final");
  assert.equal(previewPhase(entry, "pre", kickoff - 60000), "final");
  assert.equal(previewPhase(entry, "live", kickoff + 60000), "frozen");
  assert.equal(previewPhase(entry, "post", kickoff + 9e6), "frozen");
});

check("başlık kalıpları (TR + EN) ve çakışmada tarih eki", () => {
  const model = baseModel();
  assert.equal(previewTitles(model, "tr").title, "Beşiktaş – Samsunspor maç önü analizi: saat kaçta, hangi kanalda?");
  assert.equal(previewTitles(model, "en").title, "Beşiktaş vs Samsunspor preview: kick-off time, where to watch");
  assert.match(previewTitles(model, "tr", true).title, /hangi kanalda\? \(6 Aralık 2026\)$/);
});

check("veri eksikse bölüm gizlenir; kanal yoksa kutu yok; sayfa yine tam", () => {
  const model = baseModel({ channel: "" });
  const { html } = previewPageHtml(model, "tr", { layout });
  assert.match(html, /<h1 class="msp-h1">Beşiktaş – Samsunspor maç önü analizi<\/h1>/);
  assert.match(html, /Maç saati \(TSİ\)<\/dt><dd>16:00<\/dd>/);
  assert.match(html, /Tüpraş Stadyumu/);
  assert.doesNotMatch(html, /data-preview-channel/);
  for (const id of ["puan-durumu", "id=\"form\"", "aralarindaki-maclar", "sakat-cezali", "muhtemel-11"]) assert.ok(!html.includes(id), `${id} gizli olmalı`);
  assert.doesNotMatch(html, /açıklanmadı|bilinmiyor|\b(?:undefined|null|NaN)\b/);
  assert.match(html, /id="mac-hikayesi"/);
  assert.match(html, /data-preview-match-link/);
  assert.match(html, /href="\.\.\/mac\/besiktas-samsunspor-6-aralik-2026"/);
});

check("kanal varsa kutu basılır", () => {
  const { html } = previewPageHtml(baseModel(), "tr", { layout });
  assert.match(html, /data-preview-channel><span class="eyebrow">Yayın kanalı<\/span><strong>beIN SPORTS 1<\/strong>/);
});

const table = [
  { rank: 1, team: "Galatasaray", points: 35 },
  { rank: 2, team: "Beşiktaş", points: 30 },
  { rank: 3, team: "Fenerbahçe", points: 31 },
  { rank: 9, team: "Samsunspor", points: 20 }
];
const fullModel = baseModel({
  phase: "final",
  standings: {
    table,
    home: { raw: table[1], rank: 2, points: 30, played: 14, goalDifference: 12 },
    away: { raw: table[3], rank: 9, points: 20, played: 14, goalDifference: -2 },
    uefaLeaguePhase: false
  },
  forms: {
    home: [
      { result: "W", label: "Beşiktaş 2-0 X", date: "2026-11-30T19:00:00+03:00", goalsFor: 2, goalsAgainst: 0 },
      { result: "W", label: "Y 1-3 Beşiktaş", date: "2026-11-23T19:00:00+03:00", goalsFor: 3, goalsAgainst: 1 },
      { result: "W", label: "Beşiktaş 1-0 Z", date: "2026-11-16T19:00:00+03:00", goalsFor: 1, goalsAgainst: 0 }
    ],
    away: [
      { result: "L", label: "Samsunspor 0-1 Q", date: "2026-11-30T19:00:00+03:00", goalsFor: 0, goalsAgainst: 1 },
      { result: "D", label: "W 1-1 Samsunspor", date: "2026-11-23T19:00:00+03:00", goalsFor: 1, goalsAgainst: 1 },
      { result: "W", label: "Samsunspor 2-1 E", date: "2026-11-16T19:00:00+03:00", goalsFor: 2, goalsAgainst: 1 }
    ]
  },
  h2h: [{ date: "2026-03-01", homeTeam: "Samsunspor", awayTeam: "Beşiktaş", homeGoals: 1, awayGoals: 2, competition: "Süper Lig", homeSide: "away" }],
  absences: { home: [{ name: "Oyuncu A", status: "injured" }], away: [] },
  lineups: { home: { status: "predicted", formation: "4-2-3-1", players: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"] }, away: null }
});

check("tam veri: tüm bölümler, sıralama etkisi, form toplamları", () => {
  const { html } = previewPageHtml(fullModel, "tr", { layout });
  for (const id of ["puan-durumu", "id=\"form\"", "aralarindaki-maclar", "sakat-cezali", "muhtemel-11"]) assert.ok(html.includes(id), `${id} olmalı`);
  assert.match(html, /data-preview-phase="final"/);
  assert.match(html, /Attığı gol<\/dt><dd>6<\/dd><dt>Yediği gol<\/dt><dd>1<\/dd>/);
  const impact = standingsImpactLines(fullModel, "tr");
  assert.equal(impact[0], "Beşiktaş, rakibinin 10 puan önünde (2. ve 9. sıra).");
  // 33 puan: Galatasaray (35) hâlâ önde → en iyi 2. sıra; zaten 2. → yükselme iddiası yok.
  assert.equal(impact[1], "Beşiktaş kazanırsa 33 puana yükselir.");
  // Samsunspor 23 puan: 30, 31, 35 önde → en iyi 4. sıra.
  assert.equal(impact[2], "Samsunspor kazanırsa 23 puana yükselir ve en iyi ihtimalle 4. sıraya çıkabilir.");
});

check("erken aşamada sakat-cezalı ve muhtemel 11 basılmaz", () => {
  const { html } = previewPageHtml({ ...fullModel, phase: "early" }, "tr", { layout });
  assert.ok(!html.includes("sakat-cezali"));
  assert.ok(!html.includes("muhtemel-11"));
});

check("yorum yalnızca verilen sayılardan", () => {
  const tr = storyParagraph(fullModel, "tr");
  assert.match(tr, /^Süper Lig'de Beşiktaş ile Samsunspor karşı karşıya geliyor\./);
  assert.match(tr, /Ev sahibi 30 puanla 2\., konuk ekip 20 puanla 9\. sırada\./);
  assert.match(tr, /üst üste 3 galibiyetle geliyor/);
  assert.match(tr, /son 1 karşılaşmasında Beşiktaş 1, Samsunspor 0 galibiyet aldı/);
  const en = storyParagraph(fullModel, "en");
  assert.match(en, /Beşiktaş host Samsunspor in the Süper Lig/);
  assert.match(en, /run of 3 straight wins/);
  const bare = storyParagraph(baseModel(), "tr");
  assert.ok(!/puan|galibiyet|karşılaşma/.test(bare), "veri yokken sayı uydurulmaz");
});

check("EN sayfa: başlık, H1, canonical, hreflang karşılığı", () => {
  const { html, canonical } = previewPageHtml(fullModel, "en", { layout });
  assert.equal(canonical, "https://www.futbolradar.com/en/match-preview/besiktas-samsunspor-december-6-2026");
  assert.match(html, /<title>Beşiktaş vs Samsunspor preview: kick-off time, where to watch<\/title>/);
  assert.match(html, /<h1 class="msp-h1">Beşiktaş vs Samsunspor preview<\/h1>/);
  assert.match(html, /<html lang="en">/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  assert.equal(ld["@graph"][0]["@type"], "WebPage");
});

check("maç sayfası kartı yalnızca kapsam maçında", () => {
  const entry = { slug: "a-b-6-aralik-2026", enSlug: "a-b-december-6-2026", homeTeam: "A", awayTeam: "B", kickoff: "2026-12-06T16:00:00+03:00", competitionId: "la-liga" };
  assert.match(matchPagePreviewLinkHtml(entry, "tr"), /href="\.\.\/mac-onu-analiz\/a-b-6-aralik-2026"/);
  assert.match(matchPagePreviewLinkHtml(entry, "en"), /href="\.\.\/\.\.\/en\/match-preview\/a-b-december-6-2026"/);
  assert.equal(matchPagePreviewLinkHtml({ ...entry, competitionId: "1-lig" }, "tr"), "");
});

/* ------------------------------------------------------------------ */
/* 2. DENETİM (geçici kök)                                              */
/* ------------------------------------------------------------------ */

check("denetim: eksik, eski aşama, tamam; plan pending yazar, verify failures yazar", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "preview-audit-"));
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
  const now = Date.parse("2026-12-06T10:00:00+03:00");
  const mk = (slug, kickoff, competitionId = "premier-league") => ({ slug, enSlug: `${slug}-en`, identity: slug, homeTeam: `H${slug}`, awayTeam: `A${slug}`, kickoff, competitionId, status: "SCHEDULED", score: { home: null, away: null } });
  const pages = [
    mk("ok-early", "2026-12-07T20:00:00+03:00"),
    mk("ok-final", "2026-12-06T12:00:00+03:00"),
    mk("missing", "2026-12-06T22:00:00+03:00"),
    mk("stale", "2026-12-06T12:30:00+03:00"),
    mk("outside", "2026-12-10T20:00:00+03:00"),
    mk("other-comp", "2026-12-06T20:00:00+03:00", "1-lig")
  ];
  fs.writeFileSync(path.join(tmp, "data", "match-seo-pages.json"), JSON.stringify({ pages }));
  const write = (relative, phase) => { fs.mkdirSync(path.dirname(path.join(tmp, relative)), { recursive: true }); fs.writeFileSync(path.join(tmp, relative), `<main data-preview-phase="${phase}"></main>`); };
  for (const [slug, phase] of [["ok-early", "early"], ["ok-final", "final"], ["stale", "early"]]) {
    write(previewPathTr(slug), phase);
    write(previewPathEn(`${slug}-en`), phase);
  }
  const { matches, problems } = auditPreviews({ root: tmp, now });
  assert.deepEqual(matches.map((m) => m.key).sort(), ["missing", "ok-early", "ok-final", "stale"]);
  assert.deepEqual(problems.map((p) => `${p.key}:${p.status}`).sort(), ["missing:missing", "stale:stale-phase"]);
  const plan = planRun({ root: tmp, now, apply: true });
  assert.equal(plan.pending.length, 2);
  assert.ok(plan.pending.every((row) => row.hour === "2026-12-06T07"));
  const verify = verifyRun({ root: tmp, now, apply: true });
  assert.equal(verify.failures.length, 2);
  assert.equal(verify.pending.length, 0);
  assert.equal(verify.log.filter((row) => row.event === "failed").length, 2);
  // Düzeltildikten sonra "resolved" olayı yazılır.
  write(previewPathTr("missing"), "early");
  write(previewPathEn("missing-en"), "early");
  write(previewPathTr("stale"), "final");
  write(previewPathEn("stale-en"), "final");
  const fixed = verifyRun({ root: tmp, now, apply: true });
  assert.equal(fixed.failures.length, 0);
  assert.equal(fixed.log.filter((row) => row.event === "resolved").length, 2);
  assert.ok(fs.existsSync(path.join(tmp, "outputs", "match-preview-audit.log")));
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`✗ ${name}`);
    throw error;
  }
}

await checkAsync("canlı denetim: 404 ve eski aşama yakalanır; bir saat sonra hâlâ varsa 'üretilemedi'; sınırda donar", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "preview-live-"));
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
  const mk = (slug, kickoff) => ({ slug, enSlug: `${slug}-en`, identity: `${slug}|x|2026-12-06`, homeTeam: `H${slug}`, awayTeam: `A${slug}`, kickoff, competitionId: "serie-a", status: "SCHEDULED", score: { home: null, away: null } });
  fs.writeFileSync(path.join(tmp, "data", "match-seo-pages.json"), JSON.stringify({ pages: [mk("good", "2026-12-07T20:00:00+03:00"), mk("gone", "2026-12-06T22:00:00+03:00"), mk("old", "2026-12-06T12:30:00+03:00")] }));
  const pagesLive = {
    "/mac-onu-analiz/good": "early", "/en/match-preview/good-en": "early",
    "/mac-onu-analiz/old": "early", "/en/match-preview/old-en": "final"
  };
  const fetcher = async (url) => {
    const phase = pagesLive[new URL(url).pathname];
    return phase ? { ok: true, status: 200, text: async () => `<main data-preview-phase="${phase}">` } : { ok: false, status: 404, text: async () => "" };
  };
  let now = Date.parse("2026-12-06T10:00:00+03:00");
  const first = await liveRun({ root: tmp, now, fetcher, apply: true });
  assert.equal(first.changed, true);
  assert.deepEqual(first.pending.map((row) => `${row.key}:${row.reason}`).sort(), ["gone:missing", "old:stale-phase"]);
  assert.equal(first.failures.length, 0, "ilk saatte henüz üretilemedi sayılmaz (derleme tetiklenir)");
  // Aynı saat içinde yeniden koşu: anlamca aynı → commit yok.
  const same = await liveRun({ root: tmp, now: now + 60000, fetcher, apply: true });
  assert.equal(same.changed, false);
  // Bir saat sonra hâlâ sorunlu → üretilemedi.
  now += 3600000;
  const second = await liveRun({ root: tmp, now, fetcher, apply: true });
  assert.deepEqual(second.failures.map((row) => row.key).sort(), ["gone", "old"]);
  assert.equal(second.log.filter((row) => row.event === "failed").length, 2);
  // Dağıtım sürerken: üretilemedi sayacı artmaz, yeniden tetikleme yok.
  const pendingDeploy = await liveRun({ root: tmp, now: now + 3600000, fetcher, apply: true, deploymentPending: true });
  assert.ok(pendingDeploy.failures.every((row) => row.attempts === 1));
  // Sınıra kadar dene, sonra dondur (sonsuz derleme yok).
  for (let i = 0; i < MAX_RETRIES + 2; i += 1) { now += 3600000; await liveRun({ root: tmp, now, fetcher, apply: true }); }
  const frozen = await liveRun({ root: tmp, now: now + 3600000, fetcher, apply: true });
  assert.equal(frozen.changed, false, "sınırdan sonra dosya değişmez");
  assert.ok(frozen.failures.every((row) => row.attempts === MAX_RETRIES));
  assert.equal(frozen.pending.length, 0);
  // Düzelince "resolved".
  pagesLive["/mac-onu-analiz/gone"] = "early"; pagesLive["/en/match-preview/gone-en"] = "early";
  pagesLive["/mac-onu-analiz/old"] = "final";
  const fixed = await liveRun({ root: tmp, now: Date.parse("2026-12-06T10:30:00+03:00") + 3600000 * 8, fetcher, apply: true });
  assert.equal(fixed.failures.length, 0);
  assert.equal(fixed.log.filter((row) => row.event === "resolved").length, 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

check("kapsam boşluğu: kaynakta maçı olmayan yarışma uyarı olarak listelenir", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "preview-gap-"));
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "data", "match-seo-pages.json"), JSON.stringify({ pages: [{ slug: "a", enSlug: "a", homeTeam: "A", awayTeam: "B", kickoff: "2026-12-08T20:00:00+03:00", competitionId: "super-lig" }] }));
  const gaps = coverageGaps({ root: tmp, now: Date.parse("2026-12-06T10:00:00+03:00") }).map((row) => row.competitionId);
  assert.ok(!gaps.includes("super-lig"));
  assert.ok(gaps.includes("premier-league"));
  fs.rmSync(tmp, { recursive: true, force: true });
});

check("readPhaseFromHtml", () => {
  assert.equal(readPhaseFromHtml('<main data-preview-phase="final">'), "final");
  assert.equal(readPhaseFromHtml("<main>"), null);
});

/* ------------------------------------------------------------------ */
/* 3. ÜRETİLMİŞ AĞAÇ                                                    */
/* ------------------------------------------------------------------ */

const registry = JSON.parse(fs.readFileSync(path.join(root, "data", "match-seo-pages.json"), "utf8"));
const inScope = registry.pages.filter(isPreviewEntry);
const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const { isIndexableEntry } = require("../services/matchSeoPages.js");
const { providerNamePattern } = (() => { try { return require("../services/providerName.js"); } catch { return {}; } })();
const FORBIDDEN_SOURCE = /api-?football|api-sports|thesportsdb|sofascore|flashscore|transfermarkt|understat|\bTFF\b|Veri kaynağı|Data source|Kaynak:/i;

/*
 * Üretilmiş ağaç depoda tutulmaz: Vercel ve Interaction checks her koşuda
 * `npm run build` ile sıfırdan üretir. Ağaç yoksa (derlenmemiş checkout)
 * bu kontroller atlanır; CI derlemeden sonra REQUIRE_PREVIEW_TREE=1 ile
 * koşar ve ağaç yoksa test düşer.
 */
const treeBuilt = fs.existsSync(path.join(root, "data", "match-preview-index.json")) && fs.existsSync(path.join(root, "mac-onu-analiz"));
if (!treeBuilt && process.env.REQUIRE_PREVIEW_TREE) throw new Error("üretilmiş analiz ağacı yok: önce `npm run build`");
function treeCheck(name, fn) {
  if (treeBuilt) return check(name, fn);
  console.log(`- atlandı (ağaç üretilmemiş): ${name}`);
}

check("rewrite: uzantısız adresler dosyaya çözülür", () => {
  const has = (source, destination) => vercel.rewrites.some((row) => row.source === source && row.destination === destination);
  assert.ok(has("/mac-onu-analiz/:slug", "/mac-onu-analiz/:slug.html"));
  assert.ok(has("/en/match-preview/:slug", "/en/match-preview/:slug.html"));
});

treeCheck(`üretilmiş ağaç: kapsamdaki ${inScope.length} maçın HER BİRİNİN TR+EN analizi var ve maç sayfasıyla çift yönlü bağlı`, () => {
  assert.ok(inScope.length > 0, "sicilde kapsam maçı olmalı");
  const missing = [];
  for (const entry of inScope) {
    const trFile = path.join(root, previewPathTr(entry.slug));
    const enFile = path.join(root, previewPathEn(entry.enSlug));
    if (!fs.existsSync(trFile) || !fs.existsSync(enFile)) { missing.push(entry.slug); continue; }
    const tr = fs.readFileSync(trFile, "utf8");
    const en = fs.readFileSync(enFile, "utf8");
    assert.match(tr, /<title>[^<]+ maç önü analizi: saat kaçta, hangi kanalda\?( \([^)]+\))?<\/title>/, entry.slug);
    assert.match(en, /<title>[^<]+ preview: kick-off time, where to watch( \([^)]+\))?<\/title>/, entry.enSlug);
    assert.ok(tr.includes(`href="../mac/${entry.slug}"`), `TR analiz → maç sayfası: ${entry.slug}`);
    assert.ok(en.includes(`href="../../en/match/${entry.enSlug}"`), `EN analiz → maç sayfası: ${entry.enSlug}`);
    assert.ok(!FORBIDDEN_SOURCE.test(tr.replace(/<script[\s\S]*?<\/script>/g, "")), `TR analizde kaynak adı: ${entry.slug}`);
    assert.ok(!FORBIDDEN_SOURCE.test(en.replace(/<script[\s\S]*?<\/script>/g, "")), `EN analizde kaynak adı: ${entry.enSlug}`);
    assert.equal((tr.match(/<h1\b/g) || []).length, 1);
    const trMatch = path.join(root, "mac", `${entry.slug}.html`);
    if (fs.existsSync(trMatch)) assert.ok(fs.readFileSync(trMatch, "utf8").includes(`../mac-onu-analiz/${entry.slug}`), `maç sayfası → analiz: ${entry.slug}`);
    const enMatch = path.join(root, "en", "match", `${entry.enSlug}.html`);
    if (fs.existsSync(enMatch)) assert.ok(fs.readFileSync(enMatch, "utf8").includes(`../../en/match-preview/${entry.enSlug}`), `EN maç sayfası → analiz: ${entry.enSlug}`);
    if (isIndexableEntry(entry, Date.now())) {
      assert.ok(sitemap.includes(`<loc>https://www.futbolradar.com/mac-onu-analiz/${entry.slug}</loc>`), `sitemap TR: ${entry.slug}`);
      assert.ok(sitemap.includes(`<loc>https://www.futbolradar.com/en/match-preview/${entry.enSlug}</loc>`), `sitemap EN: ${entry.enSlug}`);
    }
  }
  assert.deepEqual(missing, [], `analizi olmayan maç: ${missing.slice(0, 10).join(", ")}`);
  void providerNamePattern;
});

treeCheck("istemci dizini: kapsam maçları p:, diğerleri m:", () => {
  const index = JSON.parse(fs.readFileSync(path.join(root, "data", "match-preview-index.json"), "utf8"));
  const sample = inScope.find((entry) => entry.identity);
  assert.equal(index[`id:${sample.identity}`], `p:${sample.slug}`);
  const other = registry.pages.find((entry) => !isPreviewEntry(entry) && entry.identity);
  if (other) assert.equal(index[`id:${other.identity}`], `m:${other.slug}`);
});

check("app.js: analiz kaydı yoksa 'bulunamadı' yerine kalıcı analiz bağlantısı", () => {
  const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
  assert.ok(!app.includes("Maç öncesi analiz bulunamadı"));
  assert.match(app, /renderMatchPreviewFallback\(target, fixtureId\)/);
  assert.match(app, /\/data\/match-preview-index\.json/);
});

check("Espanyol–Barcelona resmî saat: 2 Ocak 2027 23:00 TSİ, eski adres 301", () => {
  const { applyOfficialMatchFacts } = require("../services/officialMatchFacts.js");
  const calendar = JSON.parse(fs.readFileSync(path.join(root, "data", "fixture-calendar.json"), "utf8"));
  const row = calendar.matches.find((match) => match.homeTeam === "Espanyol" && match.awayTeam === "Barcelona" && String(match.kickoff || "").startsWith("2027-01-0"));
  assert.ok(row, "Espanyol–Barcelona takvim kaydı olmalı");
  applyOfficialMatchFacts([row]);
  assert.equal(row.kickoff, "2027-01-02T23:00:00+03:00");
  assert.equal(row.kickoffConfirmed, true);
  assert.equal(row.venue, "RCDE Stadium");
  assert.equal(row.referee, null);
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  const hit = (source, destination) => vercel.redirects.some((rule) => rule.source === source && rule.destination === destination && rule.permanent === true);
  assert.ok(hit("/mac/espanyol-barcelona-3-ocak-2027", "/mac/espanyol-barcelona-2-ocak-2027"));
  assert.ok(hit("/mac-onu-analiz/espanyol-barcelona-3-ocak-2027", "/mac-onu-analiz/espanyol-barcelona-2-ocak-2027"));
  const banner = JSON.parse(fs.readFileSync(path.join(root, "data", "home-match-banner.json"), "utf8"));
  assert.ok(banner.items.some((item) => item.url === "/mac/espanyol-barcelona-2-ocak-2027"));
  assert.ok(!banner.items.some((item) => String(item.url || "").includes("espanyol-barcelona-3-ocak-2027")));
});

console.log(`[match-previews] ${passed} kontrol geçti.`);
