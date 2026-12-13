#!/usr/bin/env node
/**
 * Beşiktaş-Galatasaray derbi anketi: sunucu kapısı, yüzdeler, tek oy, EN/TR
 * etiketleri, sayfa blokları ve zincir kaydı. Gerçek Supabase'e ÇIKMAZ:
 * oy deposu bellek içi sahtesiyle değiştirilir.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();

// ── Sahte oy deposu (require önbelleğine, rotadan ÖNCE) ──────────────
const votes = new Map(); // `${pollId}|${voterKey}` -> optionId
const storePath = require.resolve("../services/homePollVoteStore.js");
require.cache[storePath] = {
  id: storePath, filename: storePath, loaded: true,
  exports: {
    isConfigured: () => true,
    configurationHint: () => ({}),
    voterKeyFor: (voterId, ip) => `br:${voterId}`,
    findVote: async (pollId, key) => {
      const hit = votes.get(`${pollId}|${key}`);
      return { voted: Boolean(hit), optionId: hit || null };
    },
    recordVote: async (pollId, optionId, key) => {
      const k = `${pollId}|${key}`;
      if (votes.has(k)) return { counted: false };
      votes.set(k, optionId);
      return { counted: true };
    },
    readTally: async (pollId) => {
      const counts = {};
      for (const [k, option] of votes) if (k.startsWith(`${pollId}|`)) counts[option] = (counts[option] || 0) + 1;
      return counts;
    }
  }
};

const { handleMatchWinnerVote, DERBY_POLL, POLL, exactPercents } = require("../server/matchWinnerVoteRoute.js");

// ── Sabitler ─────────────────────────────────────────────────────────
assert.equal(DERBY_POLL.id, "bjk-gs-derby-2026-11-30");
assert.equal(Date.parse(DERBY_POLL.closesAt), Date.parse("2026-11-30T18:00:00Z"), "kapanış 30 Kasım 21:00 TSİ = 18:00 UTC");
assert.deepEqual(DERBY_POLL.options.map((o) => o.id), ["besiktas", "draw", "galatasaray"]);
assert.deepEqual(DERBY_POLL.options.map((o) => o.label), ["Beşiktaş", "Beraberlik", "Galatasaray"]);
assert.deepEqual(DERBY_POLL.options.map((o) => o.labelEn), ["Beşiktaş", "Draw", "Galatasaray"]);
assert.equal(DERBY_POLL.question, "Derbiyi kim kazanır?");
assert.equal(DERBY_POLL.questionEn, "Who wins the derby?");
assert.notEqual(DERBY_POLL.id, POLL.id, "oy havuzları ayrı");

// ── Yüzde yuvarlama: toplam her zaman 100 ────────────────────────────
for (const sample of [[1, 1, 1], [1, 0, 0], [2, 1, 0], [33, 33, 34], [5, 3, 2], [0, 0, 0], [1, 2, 4]]) {
  const sum = exactPercents(sample).reduce((a, b) => a + b, 0);
  assert.equal(sum, sample.some(Boolean) ? 100 : 0, `yüzde toplamı ${sample}`);
}
assert.deepEqual(exactPercents([1, 1, 1]), [34, 33, 33]);

// ── HTTP katmanı ─────────────────────────────────────────────────────
let fakeNow = Date.parse("2026-11-29T12:00:00Z");
const realNow = Date.now;
Date.now = () => fakeNow;

const server = http.createServer((req, res) => {
  Promise.resolve(handleMatchWinnerVote(req, res)).catch((error) => { res.statusCode = 500; res.end(String(error)); });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/api/match-winner-vote`;

async function call(query, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${base}${query}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    // Hız sınırı IP başına: her çağrı aynı yerel IP'den, limit ayrı test.
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, json, setCookie: response.headers.get("set-cookie") };
}

const voter = (n) => `fr_poll_voter=${String(n).padStart(32, "a")}`;
const Q = "?poll=bjk-gs-derby";

// Bilinmeyen anket → 400; parametresiz → eski anket (geri uyumlu).
assert.equal((await call("?poll=yok")).status, 400);
assert.equal((await call("")).json.data.poll.id, POLL.id);

// Açık: boş sonuç, tüm seçenekler %0, TR etiketleri.
let r = await call(Q, { cookie: voter(1) });
assert.equal(r.status, 200);
assert.equal(r.json.data.votingOpen, true);
assert.equal(r.json.data.alreadyVoted, false);
assert.equal(r.json.data.hasVotes, false);
assert.equal(r.json.data.poll.question, "Derbiyi kim kazanır?");
assert.deepEqual(r.json.data.results.map((x) => x.label), ["Beşiktaş", "Beraberlik", "Galatasaray"]);

// EN etiketleri.
r = await call(`${Q}&locale=en`, { cookie: voter(1) });
assert.equal(r.json.data.poll.question, "Who wins the derby?");
assert.deepEqual(r.json.data.results.map((x) => x.label), ["Beşiktaş", "Draw", "Galatasaray"]);

// Geçersiz seçenek → 400 ve oy yazılmaz.
r = await call(Q, { method: "POST", body: { optionId: "baska" }, cookie: voter(1) });
assert.equal(r.status, 400);
assert.equal(votes.size, 0);
// Eski anketin seçeneği bu ankette geçersiz.
r = await call(Q, { method: "POST", body: { optionId: "fenerbahce" }, cookie: voter(1) });
assert.equal(r.status, 400);

// Oy ver → sayılır, yüzde %100, ham sayı sızmaz.
r = await call(Q, { method: "POST", body: { optionId: "galatasaray" }, cookie: voter(1) });
assert.equal(r.status, 200);
assert.equal(r.json.data.counted, true);
assert.equal(r.json.data.alreadyVoted, true);
assert.equal(r.json.data.choice, "galatasaray");
assert.equal(r.json.data.results.find((x) => x.optionId === "galatasaray").percent, 100);
assert.equal(JSON.stringify(r.json).includes('"votes"'), false, "ham oy sayısı gönderilmez");
assert.equal(JSON.stringify(r.json).includes('"total"'), false, "toplam katılım gönderilmez");

// Aynı kişi ikinci kez (başka seçenekle) → sayılmaz, ilk seçim korunur.
r = await call(Q, { method: "POST", body: { optionId: "besiktas" }, cookie: voter(1) });
assert.equal(r.status, 200);
assert.equal(r.json.data.counted, false);
assert.equal(r.json.data.choice, "galatasaray");
assert.equal(votes.size, 1);

// Başka seçmenler: 1 BJK, 1 beraberlik → 1/3 her biri, toplam 100.
await call(Q, { method: "POST", body: { optionId: "besiktas" }, cookie: voter(2) });
await call(Q, { method: "POST", body: { optionId: "draw" }, cookie: voter(3) });
r = await call(Q, { cookie: voter(9) });
const pct = Object.fromEntries(r.json.data.results.map((x) => [x.optionId, x.percent]));
assert.equal(pct.besiktas + pct.draw + pct.galatasaray, 100);
assert.equal(r.json.data.alreadyVoted, false);

// Eski anketin havuzu etkilenmedi.
assert.equal((await call("")).json.data.hasVotes, false);

// ── KAPANIŞ: 30 Kasım 21:00 TSİ ──────────────────────────────────────
fakeNow = Date.parse("2026-11-30T17:59:59Z");
r = await call(Q, { method: "POST", body: { optionId: "draw" }, cookie: voter(4) });
assert.equal(r.status, 200, "kapanıştan 1 sn önce oy kabul");

fakeNow = Date.parse("2026-11-30T18:00:00Z");
const before = votes.size;
r = await call(Q, { method: "POST", body: { optionId: "draw" }, cookie: voter(5) });
assert.equal(r.status, 409, "kapanış anında oy reddedilir");
assert.equal(r.json.error && (r.json.error.code || r.json.code), "POLL_CLOSED");
assert.equal(votes.size, before, "kapanıştan sonra oy yazılmaz");

// Kapanıştan sonra okuma: sonuçlar yüzde olarak görünür, oy kapalı.
r = await call(Q, { cookie: voter(5) });
assert.equal(r.json.data.votingOpen, false);
assert.equal(r.json.data.hasVotes, true);
assert.equal(r.json.data.results.reduce((a, x) => a + x.percent, 0), 100);

// ── Sayfa blokları ───────────────────────────────────────────────────
const { derbyPollBlock } = await import("./lib/derbyPoll.mjs");
const tr = derbyPollBlock("tr");
const en = derbyPollBlock("en");
assert.match(tr, /Derbiyi kim kazanır\?/);
assert.match(tr, /Beraberlik/);
assert.match(en, /Who wins the derby\?/);
assert.match(en, />Draw</);
assert.match(en, /data-derby-locale="en"/);
assert.match(tr, /data-derby-closes="2026-11-30T21:00:00\+03:00"/);

// ── Paylaşım satırı ───────────────────────────────────────────────────
// Bağlantılar href'siz basılır (adresi site.js kurar; SEO parmak izindeki
// bağlantı sayısı değişmez) ve harici betik yüklenmez.
const { derbyShareUrl, DERBY_SHARE_PATH, DERBY_SHARE_CAMPAIGN } = await import("./lib/derbyPoll.mjs");
assert.equal(DERBY_SHARE_CAMPAIGN, "poll_bjk_gs_derby_2026_11_30", "kampanya anket kimliğinden türer");
for (const [block, locale, text, copyLabel, nativeLabel] of [
  [tr, "tr", "Derbiyi kim kazanır? Tahminini yap", "Linki kopyala", "Paylaş"],
  [en, "en", "Who wins the derby? Make your prediction", "Copy link", "Share"]
]) {
  assert.match(block, /data-derby-share /, `${locale}: paylaşım satırı var`);
  assert.ok(block.indexOf("data-derby-share ") > block.indexOf("data-derby-results"), `${locale}: satır anketin altında`);
  assert.ok(block.includes(`data-derby-share-text="${text}"`), `${locale}: paylaşım metni`);
  assert.ok(block.includes(`data-derby-share-url="${derbyShareUrl(locale)}"`), `${locale}: hedef adres`);
  assert.ok(block.includes('data-derby-share-anchor="derby-anket"'), `${locale}: çapa`);
  for (const net of ["x", "facebook", "whatsapp", "telegram"]) {
    assert.ok(block.includes(`data-derby-share-net="${net}"`), `${locale}: ${net} düğmesi`);
  }
  assert.ok(block.includes(`>${copyLabel}</button>`), `${locale}: kopyala düğmesi`);
  assert.ok(block.includes(`data-derby-share-native hidden>${nativeLabel}</button>`), `${locale}: yerel paylaş düğmesi gizli doğar`);
  assert.doesNotMatch(block, /<a\s[^>]*href=/, `${locale}: statik bağlantı yok (adresi site.js kurar)`);
  assert.doesNotMatch(block, /<script/i, `${locale}: harici betik yok`);
}
assert.match(derbyPollBlock("tr", { surface: "match" }), /data-derby-share-surface="match"/);
assert.match(tr, /data-derby-share-surface="home"/);

// Hedef sayfa gerçekten var, kanoniği paylaşılan adresle aynı ve bağlantı
// önizlemesi (WhatsApp / X kartı) için gereken etiketleri taşıyor.
for (const [locale, file] of [["tr", "mac/besiktas-galatasaray-30-kasim-2026.html"], ["en", "en/match/besiktas-galatasaray-november-30-2026.html"]]) {
  assert.equal(`/${file.replace(/\.html$/, "")}`, DERBY_SHARE_PATH[locale], `${locale}: paylaşım yolu maç sayfası`);
  const full = path.join(root, file);
  if (!fs.existsSync(full)) continue;
  const head = fs.readFileSync(full, "utf8").split("</head>")[0];
  assert.ok(head.includes(`<link rel="canonical" href="${derbyShareUrl(locale)}" />`), `${file}: kanonik paylaşılan adresle aynı`);
  assert.match(head, /<meta property="og:title" content="[^"]+"/, `${file}: og:title`);
  // /en sayfalarında varsayılan görsel İngilizce eşine döner (apply-en-og-image).
  const ogImage = locale === "en" ? "og-image-en.png" : "og-image.png";
  assert.ok(head.includes(`<meta property="og:image" content="https://www.futbolradar.com/assets/${ogImage}"`), `${file}: og:image mutlak PNG (${ogImage})`);
  assert.match(head, /<meta name="twitter:card" content="summary_large_image"/, `${file}: büyük X kartı`);
  assert.match(head, /<meta name="twitter:image" content="https:/, `${file}: twitter:image`);
  // WhatsApp/Facebook görseli ilk taramada ancak ölçüyü bilirse karta koyar.
  assert.match(head, /<meta property="og:image:width" content="1200" \/>/, `${file}: og:image:width`);
  assert.match(head, /<meta property="og:image:height" content="630" \/>/, `${file}: og:image:height`);
}

const siteJsShare = fs.readFileSync(path.join(root, "site.js"), "utf8");
assert.match(siteJsShare, /data-derby-share-net/);
assert.match(siteJsShare, /\(hover: none\) and \(pointer: coarse\)/, "yerel paylaş yalnızca dokunmatik telefonda");

const { derbyHomeBanner } = await import("./lib/derbyPoll.mjs");
for (const [locale, matchPath, columnPath] of [
  ["tr", "mac/besiktas-galatasaray-30-kasim-2026.html", "kose-yazilari/pazartesi-gecesi-dolmabahce-besiktas-galatasaray-28-kasim-2026.html"],
  ["en", "match/besiktas-galatasaray-november-30-2026.html", "columns/monday-night-at-dolmabahce-besiktas-galatasaray-28-november-2026.html"]
]) {
  const banner = derbyHomeBanner(locale);
  assert.match(banner, /data-derby-home/);
  assert.match(banner, /data-kickoff="2026-11-30T21:00:00\+03:00"/);
  assert.match(banner, /data-hide-at="2026-11-30T23:30:00\+03:00"/);
  assert.ok(banner.includes(`href="${matchPath}"`), `${locale}: maç sayfası`);
  assert.ok(banner.includes(`href="${columnPath}"`), `${locale}: köşe yazısı`);
  assert.match(banner, /data-derby-countdown/);
  // Ana sayfa alanı anketi paylaşım satırıyla birlikte taşır: tek satır, yüzey "home".
  assert.equal((banner.match(/data-derby-share /g) || []).length, 1, `${locale}: tek paylaşım satırı`);
  assert.match(banner, /data-derby-share-surface="home"/);
  assert.ok(banner.includes(`data-derby-share-url="${derbyShareUrl(locale)}"`), `${locale}: hedef adres`);
}


const surfaces = [
  ["index.html", "tr"],
  ["en/index.html", "en"],
  ["mac/besiktas-galatasaray-30-kasim-2026.html", "tr"],
  ["en/match/besiktas-galatasaray-november-30-2026.html", "en"]
];
for (const [file, locale] of surfaces) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) continue;
  const html = fs.readFileSync(full, "utf8");
  if (!html.includes("derby-poll:start")) continue; // blok derlemede basılır
  assert.equal((html.match(/<!-- derby-poll:start -->/g) || []).length, 1, `${file}: tek blok`);
  assert.ok(html.includes(`data-derby-locale="${locale}"`), `${file}: dil`);
  assert.ok(!html.includes('href="../bolralar') , `${file}: bolralar linki yok`);
}

// Zincir kaydı + istemci kancası.
const { POSTPROCESS_CHAIN } = await import("./lib/postprocessChain.mjs");
assert.ok(POSTPROCESS_CHAIN.some((step) => step.id === "derby-poll" && step.script === "inject-derby-poll.mjs"));
assert.ok(fs.existsSync(path.join(root, "scripts", "inject-derby-poll.mjs")));
const siteJs = fs.readFileSync(path.join(root, "site.js"), "utf8");
assert.match(siteJs, /data-derby-poll/);
assert.match(siteJs, /match-winner-vote\?poll=/);

// api/ altına yeni dosya yok: uç nokta mevcut rota içinde.
assert.match(fs.readFileSync(path.join(root, "api", "[...route].js"), "utf8"), /match-winner-vote/);

Date.now = realNow;
await new Promise((resolve) => server.close(resolve));
// Maç bitince geri sayım kartı sonuca döner; skor yalnızca doğrulanmış kayıttan.
{
  const { findDerbyResult, derbyHomeState, derbyHomeResultCard, DERBY_FIXTURE } = await import("./lib/derbyPoll.mjs");
  const finished = { providerId: "1584476", homeTeam: "Beşiktaş", awayTeam: "Galatasaray", status: "FINISHED", round: 13, score: { home: 1, away: 1 } };
  assert.deepEqual(findDerbyResult([finished]), { home: 1, away: 1, round: 13 });
  assert.equal(findDerbyResult([{ ...finished, status: "SCHEDULED" }]), null, "bitmemiş maç sonuç sayılmaz");
  assert.equal(findDerbyResult([{ ...finished, score: { home: null, away: null } }]), null, "skor uydurulmaz");
  assert.equal(findDerbyResult([{ ...finished, homeTeam: "Galatasaray", awayTeam: "Beşiktaş" }]), null, "takım sırası doğrulanır");
  const before = Date.parse(DERBY_FIXTURE.kickoff) - 60_000;
  const after = Date.parse(DERBY_FIXTURE.hideAt) + 60_000;
  assert.equal(derbyHomeState(before, null), "countdown");
  assert.equal(derbyHomeState(after, { home: 1, away: 1 }), "result");
  assert.equal(derbyHomeState(after, null), "none", "skor yoksa bayat geri sayım basılmaz");
  assert.equal(derbyHomeState(Date.parse(DERBY_FIXTURE.resultUntil) + 1, { home: 1, away: 1 }), "none");
  for (const locale of ["tr", "en"]) {
    const card = derbyHomeResultCard(locale, { home: 1, away: 1, round: 13 });
    assert.match(card, /data-derby-result/);
    assert.doesNotMatch(card, /data-derby-countdown|data-derby-home\b|Time to kick-off|Başlamaya kalan süre/);
    assert.match(card, /derby-home__score">1–1</);
    // Sonuç kartı anketi paylaşım satırıyla taşır: tek satır, yüzey "home".
    assert.equal((card.match(/data-derby-share /g) || []).length, 1, `${locale}: sonuç kartında tek paylaşım satırı`);
    assert.match(card, /data-derby-share-surface="home"/);
    assert.ok(card.includes(`data-derby-share-url="${derbyShareUrl(locale)}"`), `${locale}: sonuç kartı hedef adresi`);
  }
  // Ana sayfa yüzeylerinde başlama saati geçmişse geri sayım kalmamalı.
  for (const file of ["index.html", "en/index.html"]) {
    const html = fs.readFileSync(path.join(root, file), "utf8");
    if (Date.now() >= Date.parse(DERBY_FIXTURE.hideAt)) {
      assert.ok(!html.includes("data-derby-countdown"), `${file}: maç bittiği hâlde geri sayım kartı duruyor`);
    }
  }
}
console.log("derby home: geri sayım → sonuç kartı OK");

console.log("derby-poll: tüm kontroller geçti.");
process.exit(0);
