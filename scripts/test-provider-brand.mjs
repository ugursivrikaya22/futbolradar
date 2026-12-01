#!/usr/bin/env node
/**
 * VERİ SAĞLAYICISININ TİCARİ ADI VE GÖRSEL SUNUCUSU OKUYUCUYA GİTMEZ.
 *
 * 1. Kurallar (services/providerBrand.js): künye satırları, bağlantılar,
 *    iyelik ekleri; betikler ve adresler aynen kalır; ikinci geçiş etkisiz.
 * 2. Takım arması adresi kendi alan adımızdaki yola çevrilir; yol
 *    vercel.json'da tanımlı, QA'da istisna, kimlik ayrıştırıcısıyla uyumlu.
 * 3. Derleme: temizleme adımı zincirden sonra, doğrulamadan önce koşar.
 * 4. Tarayıcıya giden betikler ve oyuncu sayfası üreticileri adı basmaz.
 *
 * Hiçbir denetim ağa çıkmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const {
  TEAM_LOGO_HOST_PREFIX, TEAM_LOGO_PATH, containsProviderBrand,
  scrubProviderBrandHtml, scrubProviderBrandText, teamLogoUrl
} = require("../services/providerBrand.js");

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${name}\n       ${error.message}`);
  }
}

console.log("provider-brand");

check("künye satırları: ad düşer, cümle doğal kalır (TR + EN)", () => {
  const cases = [
    ["tr", "Veri: API-Football · Özet, maç verisinden otomatik derlenir.", "Özet, maç verisinden otomatik derlenir."],
    ["tr", "Kaynak: api-football", ""],
    ["tr", "Veri kapsamı %80 · Kaynak: api-football · Güncelleme: 4 Eylül 2026", "Veri kapsamı %80 · Güncelleme: 4 Eylül 2026"],
    ["tr", "API-Football puan satırı, sezon 2026.", "Puan satırı, sezon 2026."],
    ["tr", "Bu kulüp için kayıtlı API-Football maçı yok.", "Bu kulüp için kayıtlı maç yok."],
    ["tr", "Kaynak: API-Football maç reytingleri ve doğrulanmış sezon istatistikleri.", "Kaynak: Maç reytingleri ve doğrulanmış sezon istatistikleri."],
    ["tr", "bozdu. API-Football’ın 7,4 puanı", "bozdu. Veri sağlayıcının 7,4 puanı"],
    ["tr", "istatistikler API-Football’dan alınır.", "istatistikler veri sağlayıcıdan alınır."],
    ["tr", "US Biskra 1-0 MB Rouisset — kaynak: API-Football", "US Biskra 1-0 MB Rouisset"],
    ["en", "Source: API-Football match ratings and verified season statistics.", "Source: Match ratings and verified season statistics."],
    ["en", "Source: api-football", ""],
    ["en", "No stored API-Football fixture for this club.", "No stored fixture for this club."],
    ["en", "reading. API-Football&#39;s xG measure", "reading. The data provider's xG measure"],
    ["en", "Season statistics sourced from API-Football.", "Season statistics from verified records."]
  ];
  for (const [locale, input, expected] of cases) {
    const output = scrubProviderBrandText(input, locale);
    assert.equal(output, expected, input);
    assert.ok(!containsProviderBrand(output), `ad kaldı: ${output}`);
  }
});

check("ad geçmeyen metin ve belge BAYT BAYT aynı döner", () => {
  const text = "Galatasaray 2-1 Fenerbahçe · 12 Eylül 2026  (çift boşluk korunur)";
  assert.equal(scrubProviderBrandText(text, "tr"), text);
  const html = '<html lang="tr"><body><p>Düz  metin · ayraç</p><img src="/x.png" alt="x"></body></html>';
  assert.equal(scrubProviderBrandHtml(html, { head: true, teamLogos: true }), html);
});

check("HTML: bağlantı etiketiyle düşer; betik, sınıf, data-* ve adresler aynen kalır", () => {
  const html = '<html lang="tr"><head><meta name="description" content="API-Football kaynaklı sezon istatistikleri."></head><body>' +
    '<p class="src" title="API-Football notu">Veri: <a href="https://www.api-football.com/documentation-v3" rel="nofollow">API-Football</a> · Kayıt: 1 Kas</p>' +
    '<div data-source="api-football-squad"><img src="https://media.api-sports.io/football/players/1.png" alt="oyuncu"></div>' +
    '<script>var source = "api-football";</script></body></html>';
  const body = scrubProviderBrandHtml(html);
  assert.ok(body.includes('<p class="src" title="Notu">Kayıt: 1 Kas</p>'), body);
  assert.ok(body.includes('data-source="api-football-squad"'), "data-* özniteliği iç kimliktir");
  assert.ok(body.includes('var source = "api-football";'), "betik içeriği değişmez");
  assert.ok(body.includes("https://media.api-sports.io/football/players/1.png"), "oyuncu fotoğrafı adresi bu geçişte değişmez");
  assert.ok(body.includes('content="API-Football kaynaklı'), "head istenmedikçe meta aynen kalır");
  const full = scrubProviderBrandHtml(html, { head: true });
  assert.ok(full.includes('content="Doğrulanmış sezon istatistikleri."'), "head: true meta açıklamasını da temizler");
  assert.equal(scrubProviderBrandHtml(full, { head: true }), full, "ikinci geçiş etkisiz");
});

check("JSON-LD: yalnızca dizge değerleri değişir, belge geçerli kalır", () => {
  const data = { "@type": "SportsTeam", name: "X", description: "API-Football kaynaklı sezon istatistikleri.", logo: `${TEAM_LOGO_HOST_PREFIX}611.png` };
  const html = `<html lang="tr"><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;
  const output = scrubProviderBrandHtml(html, { head: true, teamLogos: true });
  const parsed = JSON.parse(output.slice(output.indexOf(">", output.indexOf("<script")) + 1, output.indexOf("</script>")));
  assert.deepEqual(Object.keys(parsed), Object.keys(data), "anahtar kümesi aynı");
  assert.equal(parsed.description, "Doğrulanmış sezon istatistikleri.");
  assert.equal(parsed.logo, `https://www.futbolradar.com${TEAM_LOGO_PATH}611.png`, "şemada mutlak adres");
});

check("takım arması: kendi yolumuz; kimlik ayrıştırıcısı yeni yolu da okur", () => {
  assert.equal(teamLogoUrl(`${TEAM_LOGO_HOST_PREFIX}645.png`), `${TEAM_LOGO_PATH}645.png`);
  assert.equal(teamLogoUrl("https://media.api-sports.io/football/players/9.png"), "https://media.api-sports.io/football/players/9.png");
  assert.equal(teamLogoUrl(""), "");
  const html = `<img src="${TEAM_LOGO_HOST_PREFIX}645.png" alt=""><script type="application/json">{"logo":"https:\\/\\/media.api-sports.io\\/football\\/teams\\/3.png"}</script>`;
  const output = scrubProviderBrandHtml(html, { teamLogos: true });
  assert.ok(output.includes(`src="${TEAM_LOGO_PATH}645.png"`));
  assert.ok(!output.includes("media.api-sports.io"), output);
  // services/liveStandings.js → idFromLogo: /\/teams\/(\d+)\./
  assert.equal((/\/teams\/(\d+)\./.exec(`${TEAM_LOGO_PATH}645.png`) || [])[1], "645");
});

check("vercel.json: arma yolu görsel sunucusuna yönlenir ve önbelleklenir; QA istisnası var", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const source = `${TEAM_LOGO_PATH}:id(\\d+).png`;
  const rewrite = vercel.rewrites.find((item) => item.source === source);
  assert.ok(rewrite, "rewrite tanımlı değil");
  assert.equal(rewrite.destination, `${TEAM_LOGO_HOST_PREFIX}:id.png`);
  const headers = vercel.headers.find((item) => item.source === source);
  assert.ok(headers && headers.headers.some((item) => item.key === "Cache-Control" && /max-age=\d{5,}/.test(item.value)), "tarayıcı önbelleği");
  assert.ok(read("scripts/qa.mjs").includes("\\/logo\\/teams\\/"), "qa.mjs yerel hedef denetiminde istisna");
  // Önizleme sunucusu da yolu tanımalı: tanımazsa her arma 404 olur ve
  // tarayıcı kapıları (test-clickable-browser) konsol hatasıyla düşer.
  const preview = read("scripts/serve-static.mjs");
  assert.ok(preview.includes("\\/logo\\/teams\\/") && preview.includes("TEAM_LOGO_HOST_PREFIX"), "serve-static.mjs arma yolunu yönlendirmeli");
});

check("API yanıtı: arma adresleri çevrilir, başka hiçbir şey değişmez", () => {
  const { sendJson } = require("../api/_utils.js");
  const sent = {};
  const res = { setHeader() {}, getHeader() { return undefined; }, end(body) { sent.body = body; } };
  const payload = { ok: true, data: [{ team: "X", logo: `${TEAM_LOGO_HOST_PREFIX}7.png`, photo: "https://media.api-sports.io/football/players/7.png" }] };
  sendJson(res, 200, payload);
  const body = JSON.parse(sent.body);
  assert.equal(body.data[0].logo, `${TEAM_LOGO_PATH}7.png`);
  assert.equal(body.data[0].photo, payload.data[0].photo);
  assert.equal(payload.data[0].logo, `${TEAM_LOGO_HOST_PREFIX}7.png`, "girdi nesnesi değiştirilmez");
});

check("derleme: temizleme adımı zincirden sonra, doğrulamadan önce; saatlik hatta da var", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.postbuild, /postprocess\.mjs && node scripts\/apply-brand-copy\.mjs && node scripts\/scrub-provider-brand\.mjs && node scripts\/verify-production\.mjs/);
  assert.match(pkg.scripts.build, /build-player-season-basics\.mjs && node scripts\/generate-player-profile-pages\.mjs/);
  const hourly = read("scripts/run-scheduled-update.mjs");
  assert.ok(hourly.indexOf('"scrub-provider-brand.mjs"') > hourly.indexOf("for (const step of POSTPROCESS_CHAIN)"), "saatlik hat: zincirden sonra");
  const scrub = read("scripts/scrub-provider-brand.mjs");
  assert.ok(!/\bfetch\(|https?\.request|node:https/.test(scrub), "temizleme betiği ağa çıkmaz");
  assert.ok(!/\bfetch\(|https?\.request|node:https/.test(read("scripts/build-player-season-basics.mjs")), "dizin üreteci ağa çıkmaz");
  assert.ok(!/\bfetch\(|require\(["'][^"']*provider/i.test(read("services/playerSeasonBasics.js")), "servis sağlayıcı kodunu çağırmaz");
});

check("tarayıcıya giden betikler ve oyuncu üreticileri adı okuyucuya basmaz", () => {
  // Yorum satırları dışında, tırnak içinde okuyucuya gidebilecek ad.
  const visibleBrand = (source) => source.split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .filter((line) => /["'`][^"'`]*API-Football[^"'`]*["'`]/.test(line));
  for (const file of ["player-profile.js", "en-live-scores.js", "matchday-summary.js", "radar-pulse.js", "scripts/lib/trendPlayerCategoriesHtml.mjs"]) {
    assert.deepEqual(visibleBrand(read(file)), [], `${file}: görünür metinde sağlayıcı adı`);
  }
  for (const file of ["app.js", "site.js", "match-hub.js", "player-profile.js", "en-live-scores.js", "matchday-summary.js", "radar-pulse.js"]) {
    assert.equal(read(file), read(`public/${file}`), `public/${file} aynası eşit olmalı`);
  }
  for (const file of ["app.js", "site.js", "app-compare.js"]) {
    assert.ok(!read(file).includes('"https://media.api-sports.io/football/teams/"'), `${file}: arma adresi sağlayıcı sunucusundan kuruluyor`);
  }
  for (const file of ["scripts/generate-player-profile-pages.mjs", "scripts/generate-en-player-pages.mjs", "scripts/prerender-player-content.mjs"]) {
    assert.ok(read(file).includes("scrubProviderBrandHtml("), `${file}: sayfa metni temizlenmeden yazılıyor`);
  }
});

if (failures) {
  console.error(`\nprovider-brand: ${failures} denetim düştü.`);
  process.exit(1);
}
console.log("\nprovider-brand: tüm denetimler geçti.");
