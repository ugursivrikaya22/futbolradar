#!/usr/bin/env node
/**
 * Ücretsiz sonuç kaynakları: TFF maç sayfası ayrıştırıcısı, köşe yazısından
 * skor ve takım sonuç defteri.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildResultPool, teamResults, resultFor, isLeagueRow } from "./lib/teamResultLedger.mjs";
import { buildRecord, displayNameFactory } from "./sync-tff-match-details.mjs";

const require = createRequire(import.meta.url);
const { parseMatchDetail, trTitleCase, minuteLabel } = require("../services/tffMatchDetail.js");
const { columnResults } = require("../services/editorialResults.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

/* ---------------- TFF maç sayfası ---------------- */
const P = "ctl00_MPane_m_29_194_ctnr_m_29_194_";
const goal = (side, i, text) => `<a id="${P}grdTakim${side}_rptGoller_ctl0${i}_lblGol" href="Default.aspx?pageId=30&amp;kisiId=1">${text}</a>`;
const card = (side, i, icon, name, minute) => `<img id="${P}grdTakim${side}_rptKartlar_ctl0${i}_k" src="App_Themes/TFF_Default/Images/design/icon.${icon}.gif" alt="" />&nbsp;<a id="${P}grdTakim${side}_rptKartlar_ctl0${i}_lblKart" href="x">${name}</a> <span id="${P}grdTakim${side}_rptKartlar_ctl0${i}_d">${minute}</span>`;
const player = (side, rep, i, no, name) => `<span id="${P}grdTakim${side}_${rep}_ctl${String(i).padStart(2, "0")}_formaNo">${no}.</span> <a id="${P}grdTakim${side}_${rep}_ctl${String(i).padStart(2, "0")}_lnkOyuncu" href="x">${name}</a>`;
const sub = (side, kind, i, name, minute) => kind === "out"
  ? `<a id="${P}grdTakim${side}_rptCikanlar_ctl0${i}_lblCikan" href="x">${name}</a>&nbsp;<span id="${P}grdTakim${side}_rptCikanlar_ctl0${i}_oc">${minute}</span>`
  : `<a id="${P}grdTakim${side}_rptGirenler_ctl0${i}_lblGiren" href="x">${name}</a>&nbsp;<span id="${P}grdTakim${side}_rptGirenler_ctl0${i}_og">${minute}</span>`;
const eleven = (side) => Array.from({ length: 11 }, (_, index) => player(side, "rptKadrolar", index + 1, index + 1, `OYUNCU ${side}${index + 1}`)).join("");

const html = `<div id="${P}MacBilgiDisplay1_dtMacBilgisi_ip"></div>
<p class="MacDetaySayi"> <span id="${P}MacBilgiDisplay1_dtMacBilgisi_lblTakim1Skor">2</span> </p>
<p class="MacDetaySayi"> <span id="${P}MacBilgiDisplay1_dtMacBilgisi_Label12">1</span> </p>
<a id="${P}MacBilgiDisplay1_dtMacBilgisi_rpt_ctl00_lnkHakem" href="x">OĞUZHAN ÇAKIR(Hakem)</a>
<a id="${P}MacBilgiDisplay1_dtMacBilgisi_rpt_ctl04_lnkHakem" href="x">ALEJANDRO MUNIZ RUIZ(VAR)</a>
${goal(1, 1, "BARIŞ ALPER YILMAZ,17.dk (F)")}
${goal(2, 1, "DUSAN VLAHOVIC,31.dk (F)")}
${goal(2, 2, "ZAKARIA ARISS,90+2.dk (K)")}
${card(1, 1, "sarikart", "SALİH ÖZCAN", "41.dk")}
${card(2, 1, "kirmizikart", "ISMAIL JAKOBS", "88.dk")}
${eleven(1)}${eleven(2)}
${sub(1, "out", 1, "A OYUNCU", "67.dk")}${sub(1, "out", 2, "B OYUNCU", "46.dk")}
${sub(1, "in", 1, "C OYUNCU", "46.dk")}${sub(1, "in", 2, "D OYUNCU", "67.dk")}`;

test("TFF: skor, gol, kart, değişiklik, ilk 11 ve hakem okunur", () => {
  const detail = parseMatchDetail(html);
  assert.deepEqual(detail.score, { home: 2, away: 1 });
  assert.equal(detail.home.goals.length, 1);
  assert.equal(detail.away.goals[1].type, "K");
  assert.equal(detail.away.cards[0].kind, "Red Card");
  assert.equal(detail.home.starters.length, 11);
  assert.deepEqual(detail.home.substitutions.map((row) => row.minute), ["67'", "46'"]);
  assert.equal(detail.referees.find((row) => row.role === "VAR").name, "ALEJANDRO MUNIZ RUIZ");
});

test("TFF: kendi kalesine gol skoru alan takıma yazılır; skor denetimi geçer", () => {
  const match = { id: "m1", homeTeam: "Galatasaray", awayTeam: "Beşiktaş", kickoff: "2026-11-30T21:00:00+03:00", tffMatchId: "1", score: { home: 2, away: 1 } };
  const { record, error } = buildRecord(match, html, (name) => trTitleCase(name));
  assert.equal(error, undefined);
  const goals = record.events.filter((event) => event.type === "Goal");
  assert.equal(goals.filter((event) => event.team.name === "Galatasaray").length, 2);
  assert.ok(goals.some((event) => event.detail === "Own Goal" && event.team.name === "Galatasaray"));
  assert.equal(record.referee, "Oğuzhan Çakır");
  assert.equal(record.lineups.length, 2);
});

test("TFF: sayfa skoru fikstürle çelişirse kayıt yazılmaz", () => {
  const match = { id: "m1", homeTeam: "A", awayTeam: "B", tffMatchId: "1", score: { home: 1, away: 1 } };
  assert.match(buildRecord(match, html, trTitleCase).error, /skor çelişkisi/);
  assert.match(buildRecord(match, "<html></html>", trTitleCase).error, /tanınmadı/);
});

test("TFF: ad yazımı ve dakika", () => {
  assert.equal(trTitleCase("BARIŞ ALPER YILMAZ"), "Barış Alper Yilmaz");
  assert.equal(trTitleCase("SALİH ÖZCAN"), "Salih Özcan");
  assert.equal(trTitleCase("WILFRIED SINGO"), "Wilfried Singo");
  assert.equal(minuteLabel("90+2.dk"), "90+2'");
  const display = displayNameFactory([{ name: "Barış Alper Yılmaz", team: "Galatasaray" }, { name: "D. Vlahović", team: "Beşiktaş" }]);
  assert.equal(display("BARIŞ ALPER YILMAZ", "Galatasaray"), "Barış Alper Yılmaz");
  assert.equal(display("DUSAN VLAHOVIC", "Beşiktaş"), "Dusan Vlahovic");
});

/* ---------------- Köşe yazısından skor ---------------- */
const fixtures = [
  { homeTeam: "Lille", awayTeam: "Galatasaray", kickoff: "2026-10-21T22:00:00+03:00", league: "Şampiyonlar Ligi" },
  { homeTeam: "Göztepe", awayTeam: "Trabzonspor", kickoff: "2026-11-30T19:00:00+03:00", league: "Süper Lig" },
  { homeTeam: "Beşiktaş", awayTeam: "Galatasaray", kickoff: "2026-11-30T21:00:00+03:00", league: "Süper Lig" },
  { homeTeam: "Beşiktaş U19", awayTeam: "Galatasaray U19", kickoff: "2026-11-30T14:00:00+03:00", league: "U19" }
];
const column = (slug, seoTitle, date, extra = {}) => ({ slug, seoTitle, title: seoTitle, date, status: "published", ...extra });

test("Köşe yazısı: 'Ev X-Y Deplasman' başlığı bilinen fikstüre bağlanır", () => {
  const rows = columnResults([column("a", "Lille 2-4 Galatasaray Maç Sonu Yorumu", "2026-10-21T23:30:00+03:00")], fixtures);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].homeTeam, rows[0].score.home, rows[0].score.away], ["Lille", 2, 4]);
  assert.equal(rows[0].columnPath, "kose-yazilari/a.html");
});

test("Köşe yazısı: skor adlardan sonra ve galibiyetse yön belirsiz → kullanılmaz", () => {
  const rows = columnResults([column("b", "Trabzonspor Göztepe maçı: Muçi attı (0-1)", "2026-11-30T23:00:00+03:00")], fixtures);
  assert.equal(rows.length, 0);
});

test("Köşe yazısı: U19 maçı aynı gün olsa da A takımı derbisine bağlanır", () => {
  const rows = columnResults([column("c", "Beşiktaş Galatasaray derbisi 1-1: Kimsenin kazanamadığı gece", "2026-11-30T23:55:00+03:00")], fixtures);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].homeTeam, "Beşiktaş");
});

test("Köşe yazısı: maç önü (skorsuz) ve yayımlanmamış yazı sonuç üretmez; açık `match` kaydı kullanılır", () => {
  assert.equal(columnResults([column("d", "Beşiktaş – Galatasaray maç önü", "2026-11-30T12:00:00+03:00")], fixtures).length, 0);
  assert.equal(columnResults([column("e", "Lille 2-4 Galatasaray", "2026-10-21T23:30:00+03:00", { status: "draft" })], fixtures).length, 0);
  const explicit = columnResults([column("f", "Bir Kafa, Bir Rekor", "2026-11-24T23:10:00+03:00", {
    match: { homeTeam: "Galatasaray", awayTeam: "Aston Villa", kickoff: "2026-11-24T20:45:00+03:00", league: "Şampiyonlar Ligi", score: { home: 1, away: 0 } }
  })], []);
  assert.equal(explicit.length, 1);
  assert.equal(explicit[0].score.home, 1);
});

/* ---------------- Takım sonuç defteri ---------------- */
test("Defter: TFF + editoryal + takvim + köşe yazısı tek listede, TFF skoru önde, gençler hariç", () => {
  const pool = buildResultPool(process.cwd(), {
    fixtures: { rounds: [{ round: 13, matches: [{ id: "t1", homeTeam: "Beşiktaş", awayTeam: "Galatasaray", kickoff: "2026-11-30T21:00:00+03:00", status: "FINISHED", score: { home: 1, away: 1 } }] }] },
    editorial: [{ homeTeam: "Galatasaray", awayTeam: "Samsunspor", kickoff: "2026-11-21T16:00:00+03:00", status: "FINISHED", score: { home: 2, away: 1 }, league: "Süper Lig" }],
    calendar: [
      { homeTeam: "Beşiktaş", awayTeam: "Galatasaray", kickoff: "2026-11-30T21:00:00+03:00", status: "SCHEDULED", score: { home: null, away: null } },
      { homeTeam: "Galatasaray U19", awayTeam: "Amedspor U19", kickoff: "2026-11-07T13:00:00+03:00", status: "FINISHED", score: { home: 3, away: 0 } }
    ],
    archive: [],
    reports: [],
    registry: [],
    columns: [column("g", "Bir Kafa", "2026-11-24T23:10:00+03:00", { match: { homeTeam: "Galatasaray", awayTeam: "Aston Villa", kickoff: "2026-11-24T20:45:00+03:00", league: "Şampiyonlar Ligi", score: { home: 1, away: 0 } } })]
  });
  const rows = teamResults(pool, "Galatasaray");
  assert.deepEqual(rows.map((row) => `${row.homeTeam}-${row.awayTeam}`), ["Beşiktaş-Galatasaray", "Galatasaray-Aston Villa", "Galatasaray-Samsunspor"]);
  assert.equal(rows[0].origin, "tff");
  assert.equal(resultFor(rows[0], "Galatasaray"), "B");
  assert.equal(resultFor(rows[1], "Galatasaray"), "G");
  assert.equal(isLeagueRow(rows[1]), false);
});

console.log(`\n${passed} test geçti.`);
