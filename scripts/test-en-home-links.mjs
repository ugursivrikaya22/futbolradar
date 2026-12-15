#!/usr/bin/env node
/**
 * Bekçi: İngilizce ana sayfanın gövdesi Türkçe sayfalara bağlanmaz.
 * Türkçeye geçiş yalnızca dil düğmesinden (../index.html, etiket "TR").
 */
import assert from "node:assert/strict";
import fs from "node:fs";

const TR_TARGETS = [
  "momentum.html", "istatistik-merkezi.html", "gol-kralligi.html", "oyuncu-karsilastirmalari.html",
  "super-lig-fikstur.html", "kose-yazilari.html", "form-tablosu/super-lig",
  "galatasaray-puan-durumu", "fenerbahce-puan-durumu", "besiktas-puan-durumu", "trabzonspor-puan-durumu",
  "galatasaray-maclari.html", "fenerbahce-maclari.html", "besiktas-maclari.html", "trabzonspor-maclari.html"
];

// Üretici: ana sayfa bölümleri Türkçe hedef üretmez.
const generator = fs.readFileSync("scripts/generate-en-pages.mjs", "utf8");
for (const fn of ["quickNavSection", "bigClubsSection", "evergreenSection", "columnsSection"]) {
  const start = generator.indexOf(`function ${fn}(`);
  if (start < 0) continue;
  const body = generator.slice(start, generator.indexOf("\nfunction ", start + 10));
  for (const target of TR_TARGETS) {
    assert.ok(!body.includes(`../${target}`) && !body.includes(`\${BASE}${target}`), `${fn}: Türkçe hedef ${target}`);
  }
  assert.ok(!/tr: true/.test(body), `${fn}: (TR) etiketli kutu kaldı`);
}
assert.match(generator, /"\.\/columns\.html", "All columns"/, "Tüm köşe yazıları İngilizce arşive gider");

// Yayımlanan ana sayfa: her iç bağlantı /en/ altında (dil düğmesi hariç).
for (const file of ["en/index.html", "public/en/index.html"]) {
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, "utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  const leaks = [];
  for (const m of html.matchAll(/<a\b[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1];
    if (/^(?:https?:|mailto:|tel:)/i.test(href)) continue;
    const resolved = href.startsWith("../") ? `/${href.slice(3)}` : href.startsWith("/") ? href : `/en/${href.replace(/^\.\//, "")}`;
    if (resolved.startsWith("/en/") || resolved === "/en") continue;
    if (href === "../index.html" && m[2].replace(/<[^>]+>/g, "").trim() === "TR") continue;
    leaks.push(href);
  }
  assert.deepEqual(leaks, [], `${file}: İngilizce ana sayfa Türkçe sayfaya bağlanıyor`);
  for (const target of ["momentum.html", "stats-hub.html", "top-scorers.html", "player-comparisons.html", "fixtures.html", "columns.html", "super-lig-form-table.html", "galatasaray-standings.html", "team/trabzonspor.html"]) {
    assert.ok(fs.existsSync(`en/${target}`), `en/${target} yok`);
  }
}
console.log("en home links: İngilizce ana sayfa yalnızca İngilizce sayfalara bağlanıyor");
