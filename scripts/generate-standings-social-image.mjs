#!/usr/bin/env node
/**
 * PUAN DURUMU PAYLAŞIM GÖRSELİ — futbolradar logolu, 1080×1350 PNG.
 *
 * X ve Instagram'da paylaşmak için Süper Lig (ya da başka bir lig) puan
 * durumunu tek görsel olarak üretir. Veri: data/league-standings.json
 * (Süper Lig'de TFF resmî tablosu).
 *
 * Kulüp armaları KULLANILMIYOR: tablo yalnızca metin. Görselde veri
 * sağlayıcısına ait hiçbir iz yok; kaynak satırı "TFF" der.
 *
 *   node scripts/generate-standings-social-image.mjs --week 15
 *   node scripts/generate-standings-social-image.mjs --league super-lig --week 15 --date 2026-12-14
 *
 * Çıktı: assets/social/<lig>-puan-durumu-<hafta>-hafta.png (+ .html kaynağı
 * yazılmaz). Tarayıcı ister (Playwright); derlemede çalışmaz.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();

function arg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : fallback;
}

const LEAGUE = arg("league", "super-lig");
const WEEK = arg("week", "");
const DATE = arg("date", new Date().toISOString().slice(0, 10));

const LEAGUE_NAMES = { "super-lig": "Süper Lig" };
const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

function trDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_TR[m - 1]} ${y}`;
}

function esc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function standingsRows(store, league) {
  const entry = store[league];
  if (!entry || !Array.isArray(entry.table) || !entry.table.length) throw new Error(`puan durumu yok: ${league}`);
  return entry.table
    .slice()
    .sort((a, b) => a.rank - b.rank)
    .map((row) => ({
      rank: row.rank,
      team: row.team || row.name,
      played: row.played,
      won: row.won ?? row.win,
      drawn: row.drawn ?? row.draw,
      lost: row.lost ?? row.lose,
      gd: row.goalDifference ?? (row.goalsFor - row.goalsAgainst),
      points: row.points,
      // Veride en yeni maç başta; görselde soldan sağa eskiden yeniye.
      form: Array.isArray(row.form) ? row.form.slice(0, 5).reverse() : []
    }));
}

const FORM_COLOR = { W: "#22c55e", D: "#94a3b8", L: "#ef4444" };
const FORM_LETTER = { W: "G", D: "B", L: "M" };

export function standingsHtml({ rows, leagueName, week, date, fontUrl }) {
  const maxPlayed = Math.max(...rows.map((row) => row.played));
  const body = rows.map((row) => `
      <tr class="${row.rank <= 3 ? "top" : ""}">
        <td class="rank">${row.rank}</td>
        <td class="team">${esc(row.team)}${row.played < maxPlayed ? '<span class="asterisk">*</span>' : ""}</td>
        <td>${row.played}</td>
        <td>${row.won ?? ""}</td>
        <td>${row.drawn ?? ""}</td>
        <td>${row.lost ?? ""}</td>
        <td>${row.gd > 0 ? "+" : ""}${row.gd}</td>
        <td class="pts">${row.points}</td>
        <td class="form">${row.form.map((f) => `<i style="background:${FORM_COLOR[f] || "#475569"}">${FORM_LETTER[f] || ""}</i>`).join("")}</td>
      </tr>`).join("");
  const pending = rows.filter((row) => row.played < maxPlayed).length;
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8" /><style>
  @font-face { font-family: "Inter"; src: url("${fontUrl}") format("woff2"); font-weight: 100 900; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1080px; height: 1350px; }
  body { font-family: Inter, Arial, sans-serif; color: #eef8f5; background: linear-gradient(160deg, #071017 0%, #081b20 55%, #041012 100%); position: relative; overflow: hidden; }
  body::before { content: ""; position: absolute; inset: 0; background-image: linear-gradient(rgba(128,255,155,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(128,255,155,.05) 1px, transparent 1px); background-size: 96px 84px; }
  .ring { position: absolute; border-radius: 50%; right: -150px; top: -150px; width: 460px; height: 460px; border: 3px solid rgba(128,255,155,.2); }
  .ring.two { width: 300px; height: 300px; right: -70px; top: -70px; border-color: rgba(77,229,255,.18); }
  .bar { position: absolute; left: 0; top: 0; bottom: 0; width: 12px; background: linear-gradient(#80ff9b, #4de5ff); }
  .wrap { position: relative; padding: 56px 64px 0 72px; }
  .brand { display: flex; align-items: center; gap: 16px; }
  .mark { width: 64px; height: 64px; border-radius: 16px; border: 3px solid #80ff9b; background: #10262b; color: #80ff9b; font-weight: 900; font-size: 26px; display: grid; place-items: center; }
  .brand b { font-size: 36px; font-weight: 900; letter-spacing: -.5px; }
  .kicker { margin-top: 34px; color: #80ff9b; font-weight: 800; font-size: 22px; letter-spacing: 4px; text-transform: uppercase; }
  h1 { margin-top: 8px; font-size: 64px; font-weight: 900; letter-spacing: -1.5px; line-height: 1.05; }
  table { width: 100%; margin-top: 28px; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th { text-align: center; font-size: 18px; font-weight: 800; color: #8fb3ad; letter-spacing: 1px; padding: 0 4px 10px; }
  th.team { text-align: left; }
  td { text-align: center; font-size: 25px; font-weight: 600; height: 49px; border-top: 1px solid rgba(255,255,255,.07); color: #c9dbd7; }
  td.rank { width: 52px; font-weight: 800; color: #8fb3ad; }
  td.team { text-align: left; font-weight: 700; color: #eef8f5; padding-left: 6px; white-space: nowrap; }
  td.pts { font-weight: 900; color: #fff; font-size: 27px; }
  tr.top td.rank { color: #80ff9b; }
  tr.top td.pts { color: #80ff9b; }
  .asterisk { color: #4de5ff; margin-left: 4px; }
  td.form { width: 190px; }
  td.form i { display: inline-grid; place-items: center; width: 28px; height: 28px; margin: 0 2px; border-radius: 7px; font-style: normal; font-size: 15px; font-weight: 800; color: #04120c; }
  .foot { position: absolute; left: 72px; right: 64px; bottom: 44px; display: flex; justify-content: space-between; align-items: flex-end; }
  .note { font-size: 19px; color: #8fb3ad; line-height: 1.45; font-weight: 600; }
  .site { font-size: 32px; font-weight: 900; color: #4de5ff; }
</style></head><body>
  <div class="ring"></div><div class="ring two"></div><div class="bar"></div>
  <div class="wrap">
    <div class="brand"><div class="mark">FR</div><b>FutbolRadar</b></div>
    <div class="kicker">${esc(leagueName)}${week ? ` · ${esc(week)}. Hafta` : ""}</div>
    <h1>Puan Durumu</h1>
    <table>
      <thead><tr><th>#</th><th class="team">TAKIM</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AV</th><th>P</th><th>FORM</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  </div>
  <div class="foot">
    <div class="note">${esc(trDate(date))} · Kaynak: TFF · Form: soldan sağa son 5 maç${pending ? `<br><span class="asterisk">*</span> ${pending === 1 ? "Bir maç" : `${pending} takım birer maç`} eksik` : ""}</div>
    <div class="site">futbolradar.com</div>
  </div>
</body></html>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const store = JSON.parse(fs.readFileSync(path.join(root, "data", "league-standings.json"), "utf8"));
  const rows = standingsRows(store, LEAGUE);
  const fontFile = fs.readdirSync(path.join(root, "fonts")).find((file) => file.endsWith(".woff2"));
  const fontUrl = `file://${path.join(root, "fonts", fontFile)}`;
  const html = standingsHtml({ rows, leagueName: LEAGUE_NAMES[LEAGUE] || LEAGUE, week: WEEK, date: DATE, fontUrl });

  let playwright;
  for (const name of ["playwright-core", "playwright"]) {
    try { playwright = require(name); break; } catch (error) { /* sıradaki */ }
  }
  if (!playwright) {
    console.error("generate-standings-social-image: playwright yok");
    process.exit(1);
  }
  const outDir = path.join(root, "assets", "social");
  fs.mkdirSync(outDir, { recursive: true });
  const htmlFile = path.join(outDir, `.${LEAGUE}-standings.html`);
  fs.writeFileSync(htmlFile, html);
  const browser = await playwright.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  await page.goto(`file://${htmlFile}`);
  await page.evaluate(() => document.fonts.ready);
  const out = path.join(outDir, `${LEAGUE}-puan-durumu${WEEK ? `-${WEEK}-hafta` : ""}.png`);
  await page.screenshot({ path: out, type: "png" });
  await browser.close();
  fs.unlinkSync(htmlFile);
  console.log(`generate-standings-social-image: ${path.relative(root, out)}`);
}
