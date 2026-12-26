import assert from "node:assert/strict";
import fs from "node:fs";
import { readMatchEditorial, matchEditorialHtml } from "./lib/matchEditorial.mjs";
const root = process.cwd();
const slug = "galatasaray-amed-sportif-faaliyetler-7-kasim-2026";
const entry = { slug, providerIds: { apiFootball: "1584461" } };
const data = readMatchEditorial(root, entry);
assert.ok(data);
assert.throws(() => readMatchEditorial(root, { ...entry, providerIds: { apiFootball: "wrong" } }), /identity mismatch/);
assert.equal(readMatchEditorial(root, { slug: "does-not-exist" }), null);
const html = matchEditorialHtml(data);
assert.match(html, /5 galibiyet, 13 gol atıp 3 gol yeme/);
for (const term of ["19:00", "RAMS Park", "11. hafta", "Halil Umut Meler", "artroskopik", "Osimhen 9", "Orban 9", "40 maç", "5-1", "3 maç men"]) assert.ok(html.includes(term), term);
for (const link of html.matchAll(/<a href="https?:[^>]+>/g)) assert.match(link[0], /rel="nofollow noopener noreferrer"/);
const page = fs.readFileSync(`mac/${slug}.html`, "utf8");
assert.match(page, new RegExp(`<link rel="canonical" href="https://www.futbolradar.com/mac/${slug}"`));
assert.match(page, /"@type":"SportsEvent"/);
assert.match(page, /"@type":"BreadcrumbList"/);
assert.ok(page.includes(html));
// The lineup section's marker used to stand in for "a probable XI is on the
// page". After kickoff the generator deliberately keeps #muhtemel-11 as an
// empty deep-link target ("Never retain a prediction", lineupsSectionHtml;
// pinned by test-match-seo-pages.mjs), so the marker alone no longer means an
// XI. Before kickoff the section must still be absent; after it, the only
// thing allowed is that exact player-less placeholder.
const lineupMarkers = page.split("data-msp-lineups").length - 1;
const lineupPlaceholders = (page.match(/<section[^>]*\sdata-msp-lineups[^>]*><h2[^>]*>[^<]*<\/h2><p class="muted-copy">Bu maç için doğrulanmış ilk 11 verisi mevcut değil\.<\/p><\/section>/g) || []).length;
const pageState = (page.match(/<main[^>]*\sdata-msp-state="([a-z]+)"/) || [])[1];
assert.ok(pageState, "match page must declare its state");
if (["post", "pending", "interrupted"].includes(pageState)) {
  assert.equal(lineupMarkers, lineupPlaceholders, "do not republish the stale probable XI containing Osimhen");
} else {
  assert.equal(lineupMarkers, 0, "do not republish the stale probable XI containing Osimhen");
}
for (const marker of ["is-probable", "msp-lineup-list", "msp-pitch-player"]) assert.ok(!page.includes(marker), `do not republish the stale probable XI containing Osimhen (${marker})`);
assert.ok(!page.includes("12 puan / 5 maç"), "do not repeat stale form alongside sourced last five");
assert.match(page, /pwa\.js/);
// KEŞİF YÜZEYLERİ. Site haritaları maça HER ZAMAN bağlanır (kalıcı adres).
// Ana sayfa ve takım sayfaları ise güncel maçları taşır: son maçlar listesi
// kayar, 7 Kasım'da oynanan maç haftalar sonra bu listelerde kalmaz (ana
// sayfada bayat maç kartı zaten yasak: test-hero-freshness). Bu bağlantılar
// yalnızca maç günü penceresinde (başlamadan önce ve sonraki üç gün) aranır.
for (const file of ["sitemap.xml", "sitemaps/sitemap-matches.xml"]) assert.ok(fs.readFileSync(file, "utf8").includes(`mac/${slug}`), file);
{
  const kickoff = Date.parse((page.match(/"startDate":\s*"([^"]+)"/) || [])[1]);
  assert.ok(Number.isFinite(kickoff), "match page must carry a readable startDate");
  if (Date.now() - kickoff <= 3 * 86400000) {
    for (const file of ["index.html", "takimlar/galatasaray.html", "takimlar/amed.html"]) assert.ok(fs.readFileSync(file, "utf8").includes(`mac/${slug}`), file);
  }
}
assert.ok(!fs.existsSync("galatasaray-amedspor.html"), "keep one permanent match URL");
console.log("match-editorial: sources, identity, requested facts, form totals, SEO, discovery, PWA passed");
