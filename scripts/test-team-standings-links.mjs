#!/usr/bin/env node
/**
 * Bekçi: takım puan durumu sayfasında tek "İlgili sayfalar" bölümü, tekrar
 * eden hedef yok, iç bağlantılar hedefin kanonik yolunda (.html'li/.html'siz
 * karışık yazım yok). Bkz. scripts/consolidate-team-standings-links.mjs.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { consolidate, canonicalHref } from "./consolidate-team-standings-links.mjs";

// Kanonik biçim hedef sayfanın kendi <link rel="canonical"> değerinden gelir.
assert.equal(canonicalHref("trabzonspor-puan-durumu.html", "./trabzonspor-maclari"), "/trabzonspor-maclari.html");
assert.equal(canonicalHref("trabzonspor-puan-durumu.html", "/istatistik-merkezi"), "/istatistik-merkezi.html");
assert.equal(canonicalHref("trabzonspor-puan-durumu.html", "./galatasaray-puan-durumu.html"), "/galatasaray-puan-durumu");
assert.equal(canonicalHref("trabzonspor-puan-durumu.html", "https://example.com/x"), "https://example.com/x");

const page = (body) => `<html><head><link rel="canonical" href="https://www.futbolradar.com/trabzonspor-puan-durumu"></head><body><main>${body}</main></body></html>`;
const grid = `<section class="trend-section">
    <div class="section-head"><div class="section-title"><span class="section-kicker">İç bağlantılar</span><h2>İlgili ekranlar</h2><p>x</p></div></div>
    <div class="trend-link-grid"><a href="./trabzonspor-maclari.html"><span>Fikstür</span><strong>Trabzonspor maçları</strong></a><a href="./gol-kralligi.html"><span>Gol</span><strong>Gol</strong></a></div>
  </section>`;
const cluster = `<!-- team-cluster:start -->\n<nav class="team-cluster-links" aria-label="İlgili sayfalar"><h2>İlgili sayfalar</h2><ul><li><a href="./trabzonspor-maclari.html">Maçlar</a></li><li><a href="./istatistik-merkezi.html">İstatistik</a></li></ul></nav>\n<!-- team-cluster:end -->`;
const related = `<!-- related-pages:start -->\n<section class="related-pages container" data-related-pages aria-label="İlgili sayfalar"><h2 class="related-pages__title">İlgili sayfalar</h2><ul class="related-pages__list"><li><a href="/trabzonspor-maclari">Trabzonspor maçları</a></li><li><a href="/istatistik-merkezi">İstatistik merkezi</a></li><li><a href="/gol-kralligi">Gol</a></li><li><a href="/arsiv">Arşiv</a></li></ul></section>\n<!-- related-pages:end -->`;
const out = consolidate(page(grid + cluster + related), "trabzonspor-puan-durumu.html");
assert.equal((out.match(/İlgili sayfalar/g) || []).length, 1, "tek İlgili sayfalar bölümü");
assert.ok(!out.includes("İlgili ekranlar"));
const hrefs = [...out.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((h) => !h.startsWith("https://"));
assert.deepEqual(hrefs, ["/trabzonspor-maclari.html", "/gol-kralligi.html", "/istatistik-merkezi.html", "/arsiv.html"], "tekrar yok, kanonik biçim");
assert.equal(consolidate(out, "trabzonspor-puan-durumu.html"), out, "idempotent");

// Yayımlanan 18 takım sayfası (birleştirme derlemede koşar; işlenmiş dosyalar denetlenir).
for (const name of fs.readdirSync(".").filter((f) => /-puan-durumu\.html$/.test(f))) {
  const html = fs.readFileSync(name, "utf8");
  if (!html.includes('id="team-standings-page"') || !html.includes("data-related-links")) continue;
  assert.equal((html.match(/>İlgili sayfalar</g) || []).length, 1, `${name}: tek İlgili sayfalar`);
  const section = html.slice(html.indexOf("data-related-links"), html.indexOf("</section>", html.indexOf("data-related-links")));
  const keys = [...section.matchAll(/href="([^"#?]+)/g)].map((m) => m[1].replace(/\.html$/, ""));
  assert.equal(new Set(keys).size, keys.length, `${name}: tekrar eden bağlantı`);
}
console.log("team standings links: tek bölüm, tekrar yok, kanonik iç bağlantılar");
