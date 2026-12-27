#!/usr/bin/env node
/** Yılın 11'i 2026 sayfaları: veri, sayfa içeriği, saha kopyası, bağlantı kutusu. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { COPY, FILES, FORMATIONS, LINES, PITCH_FILE, browserPitchSource, injectLink, linkBlock, loadData, payload, renderPage } from "./generate-year-xi-pages.mjs";
import { teamOfWeekPitchSvg } from "./lib/teamOfWeekPitch.mjs";

const root = process.cwd();
const data = loadData(root);

// 1. Veri: her aday tam, her diziliş doldurulabilir.
assert.ok(data.players.length >= 40, "en az 40 aday");
for (const [name, rows] of Object.entries(FORMATIONS)) {
  const total = rows.reduce((sum, [, n]) => sum + n, 1);
  assert.equal(total, 11, `${name} 11 oyuncu olmalı`);
}
assert.ok(data.players.some((p) => p.group === "avrupa"), "Avrupa'daki Türkler var");
for (const line of LINES) assert.ok(data.players.some((p) => p.line === line), `${line} adayı var`);

// 2. Sayfalar: başlık, canonical, hreflang, aday listesi HTML'de.
for (const locale of ["tr", "en"]) {
  const html = renderPage(data, locale);
  const copy = COPY[locale];
  assert.ok(html.includes(`<title>${copy.title.replaceAll("'", "&#039;")}</title>`), `${locale} title`);
  assert.ok(html.includes(`<link rel="canonical" href="https://www.futbolradar.com/${FILES[locale]}" />`), `${locale} canonical`);
  assert.ok(html.includes('hreflang="tr-TR"') && html.includes('hreflang="en"') && html.includes('hreflang="x-default"'), `${locale} hreflang`);
  assert.equal((html.match(/<h1>/g) || []).length, 1, `${locale} tek H1`);
  for (const p of data.players) assert.ok(html.includes(p.name.replaceAll("'", "&#039;")), `${locale} adayı HTML'de: ${p.name}`);
  assert.ok(!/api-football|api-sports/i.test(html), `${locale} veri sağlayıcısı adı yok`);
  const embedded = JSON.parse(html.match(/<script type="application\/json" id="yxi-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(embedded, JSON.parse(JSON.stringify(payload(data, locale))), `${locale} gömülü veri`);
  assert.ok(embedded.t.shareText.includes("{names}"), `${locale} paylaşım şablonu`);
  if (fs.existsSync(path.join(root, FILES[locale]))) {
    assert.equal(fs.readFileSync(path.join(root, FILES[locale]), "utf8"), html, `${locale} depodaki sayfa güncel (generate-year-xi-pages.mjs)`);
  }
}

// 3. Saha görseli: özel başlık, 11 oyuncu; tarayıcı kopyası kaynakla aynı.
const sample = { formation: "4-3-3", title: { tr: ["Yılın 11'i"], en: ["Team of", "the Year"] }, label: { tr: "2026 · Benim seçimim", en: "2026 · My picks" },
  players: [["GK", 1], ["DF", 4], ["MF", 3], ["FW", 3]].flatMap(([line, n]) => data.players.filter((p) => p.line === line).slice(0, n).map((p) => ({ name: p.name, team: p.club, line }))) };
const svg = teamOfWeekPitchSvg(sample, "tr");
assert.ok(svg.includes("Yılın 11&#39;i") && !svg.includes("Haftanın"), "özel başlık görselde");
assert.ok(teamOfWeekPitchSvg(sample, "en").includes("the Year"), "EN başlık");
assert.ok(teamOfWeekPitchSvg({ ...sample, title: undefined }, "tr").includes("Haftan"), "başlıksız kayıt Haftanın 11'i kalır");
const pitchSrc = browserPitchSource(fs.readFileSync(path.join(root, "scripts/lib/teamOfWeekPitch.mjs"), "utf8"));
assert.ok(!/^export /m.test(pitchSrc) && pitchSrc.includes("window.FRPitch"), "tarayıcı kopyası");
assert.equal(fs.readFileSync(path.join(root, PITCH_FILE), "utf8"), pitchSrc, `${PITCH_FILE} güncel`);

// 4. Bağlantı kutusu idempotent.
const page = "<main><p>x</p></main>";
const once = injectLink(page, linkBlock());
assert.equal(injectLink(once, linkBlock()), once, "bağlantı kutusu tekrar eklenmez");
assert.ok(once.includes(`./${FILES.tr}`));

console.log(`Yılın 11'i testleri geçti (${data.players.length} aday).`);
