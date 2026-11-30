#!/usr/bin/env node
/**
 * Süper Lig fikstür ve sonuçlarının TFF'den alınması — AĞSIZ test.
 *
 * Sayfa örnekleri burada, TFF sayfasının işaretleme düzenini taklit eden
 * yapay HTML olarak üretilir. Skorlar yalnızca aritmetik örnektir; data/
 * altına yazılmaz ve gerçek maç sonucu olarak sunulmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tff = require("../services/tffSource.js");
const { buildFixtureUpdate, weeksToFetch, dateRangeFor, dateLabelFor, tableFromResults, LIVE_WINDOW_MS, VALID_FOR_MS } = require("../services/superLigTffFixtures.js");
const { synchronize, materiallyDifferent } = await import("./sync-super-lig-fixtures-tff.mjs");

const NOW = Date.parse("2026-09-01T09:00:00Z");
const clubIdByName = new Map(Object.entries(tff.SUPER_LIG_CLUBS_2026).map(([id, name]) => [name, id]));
let failed = 0;

async function check(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
}

/** Depodaki eşleşme listesi, skor ve saat bilgisi silinmiş hâlde (yalnızca eşleşmeler). */
function blankFixtures() {
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data", "super-lig-fixtures.json"), "utf8"));
  return {
    ...doc,
    rounds: doc.rounds.map((round) => ({
      round: round.round, label: round.label, dateRange: "Tarih ve saat atamaları bekleniyor", status: round.status,
      matches: round.matches.map((match) => ({ id: match.id, homeTeam: match.homeTeam, awayTeam: match.awayTeam, status: "SCHEDULED", fixtureStatus: "confirmed-pairing" }))
    }))
  };
}

/** 1. ve 2. hafta için örnek skor: sıra numarasından türetilir. */
function exampleScore(round, index) {
  return round <= 2 ? { home: (index + round) % 4, away: index % 3 } : null;
}

function seasonRows(fixtures, scoreOf = exampleScore) {
  let id = 500000;
  return fixtures.rounds.flatMap((round) => round.matches.map((match, index) => ({
    round: round.round, tffMatchId: String(id += 1),
    homeClubId: clubIdByName.get(match.homeTeam), awayClubId: clubIdByName.get(match.awayTeam),
    homeName: match.homeTeam.toLocaleUpperCase("tr"), awayName: match.awayTeam.toLocaleUpperCase("tr"),
    score: scoreOf(round.round, index)
  })));
}

function kickoffFor(round, index) {
  // 1. hafta 14-16 Ağustos, 2. hafta 21-23 Ağustos, 3. hafta 4-6 Eylül (ileride).
  const base = { 1: "2026-08-14", 2: "2026-08-21", 3: "2026-09-04" }[round];
  if (!base) return null;
  const day = new Date(`${base}T00:00:00+03:00`);
  day.setUTCDate(day.getUTCDate() + (index % 3));
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(day);
  return { date, time: index % 2 ? "21:30" : "19:00" };
}

function standingsFor(rows) {
  const table = tableFromResults(rows.filter((row) => row.score).map((row) => ({
    homeTeam: tff.SUPER_LIG_CLUBS_2026[row.homeClubId], awayTeam: tff.SUPER_LIG_CLUBS_2026[row.awayClubId], score: row.score
  })));
  return Object.entries(tff.SUPER_LIG_CLUBS_2026).map(([clubId, name], index) => {
    const row = table.get(name) || { played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 };
    return { rank: index + 1, clubId, name, ...row, goalDifference: row.goalsFor - row.goalsAgainst, points: row.won * 3 + row.drawn };
  });
}

function weekRowsFor(rows, rounds = [1, 2, 3]) {
  const perRound = new Map();
  return rows.filter((row) => rounds.includes(row.round)).map((row) => {
    const index = perRound.get(row.round) || 0;
    perRound.set(row.round, index + 1);
    const when = kickoffFor(row.round, index);
    return { tffMatchId: row.tffMatchId, homeClubId: row.homeClubId, awayClubId: row.awayClubId, date: when.date, time: when.time, kickoff: `${when.date}T${when.time}:00+03:00`, score: row.score };
  });
}

/** TFF sayfasının işaretleme düzenini taklit eden yapay HTML. */
function pageHtml(rows, standings, weekRows) {
  const byRound = new Map();
  for (const row of rows) { if (!byRound.has(row.round)) byRound.set(row.round, []); byRound.get(row.round).push(row); }
  const cetvel = standings.map((row, index) => {
    const ctl = `ctl${String(index + 1).padStart(2, "0")}`;
    const span = (id, value) => `<td align="center"><span id="x_grvACetvel_${ctl}_${id}">${value}</span></td>`;
    return `<tr><td><b><a id="x_grvACetvel_${ctl}_lnkTakim" href="Default.aspx?pageId=28&amp;kulupID=${row.clubId}">${row.rank}.${row.name}</a></b></td>` +
      span("lblOyun", row.played) + span("Label4", row.won) + span("lblKazanma", row.drawn) + span("lblPuan", row.lost) +
      span("Label1", row.goalsFor) + span("Label2", row.goalsAgainst) + span("Label5", row.goalDifference) + span("Label3", row.points) + "</tr>";
  }).join("");
  const week = weekRows.map((row, index) => {
    const [y, m, d] = row.date.split("-");
    return `<tr class="haftaninMaclariTr"><td><span id="w${index}_lblTarih">${d}.${m}.${y}</span> <span id="w${index}_lblSaat">${row.time}</span></td>` +
      `<td class="haftaninMaclariEv"><a href="Default.aspx?pageId=28&kulupID=${row.homeClubId}"><span>EV</span></a></td>` +
      `<td align="center" class="haftaninMaclariSkor"><b><a href="Default.aspx?pageId=29&macId=${row.tffMatchId}"><span>${row.score ? row.score.home : ""}</span> - <span>${row.score ? row.score.away : ""}</span></a></td>` +
      `<td class="haftaninMaclariDeplasman"><a href="Default.aspx?pageId=28&kulupID=${row.awayClubId}"><span>DEP</span></a></td></tr>`;
  }).join("");
  const list = [...byRound.entries()].map(([round, matches]) =>
    `<td class="belirginYazi">${round}.Hafta</td> </tr><tr><td><table>` + matches.map((row) =>
      `<tr><td><a href="/Default.aspx?pageID=28&kulupId=${row.homeClubId}">${row.homeName}</a></td>` +
      `<td><a href="/Default.aspx?pageID=29&macId=${row.tffMatchId}">${row.score ? `${row.score.home} - ${row.score.away}` : " - "}</a></td>` +
      `<td><a href="/Default.aspx?pageID=28&kulupId=${row.awayClubId}">${row.awayName}</a></td></tr>`).join("") + "</table></td></tr><tr>").join("");
  return `<html><body><table id="x_dtlHaftaninMaclari">${week}</table><table>${cetvel}</table><table class="genelBorder fiksturListesiTable"><tr>${list}</tr></table></body></html>`;
}

const fixtures = blankFixtures();
const rows = seasonRows(fixtures);
const standings = standingsFor(rows);
const weekRows = weekRowsFor(rows);

await check("skor metni: oynanmış, oynanmamış ve bozuk hücre", () => {
  assert.deepEqual(tff.parseScoreText("2 - 1"), { home: 2, away: 1 });
  assert.equal(tff.parseScoreText(" - "), null);
  assert.equal(tff.parseScoreText("ERT"), null);
});

await check("ayrıştırıcılar: 306 maç, 18 satırlık cetvel, haftalık tarih/saat", () => {
  const html = pageHtml(rows, standings, weekRows.filter((row) => rows.find((item) => item.tffMatchId === row.tffMatchId).round === 1));
  const list = tff.parseSeasonFixtureList(html);
  assert.equal(list.length, 306);
  assert.equal(new Set(list.map((match) => match.round)).size, 34);
  assert.deepEqual(list[0], { ...rows[0], homeName: tff.cleanText(rows[0].homeName), awayName: tff.cleanText(rows[0].awayName) });
  const table = tff.parseStandings(html);
  assert.equal(table.length, 18);
  assert.deepEqual(table[3], standings[3]);
  const week = tff.parseWeekFixtures(html);
  assert.equal(week.length, 9);
  assert.equal(week[0].kickoff, "2026-08-14T19:00:00+03:00");
  assert.deepEqual(week[0].score, rows[0].score);
});

await check("saat 00:00 ya da boşsa başlama saati uydurulmaz", () => {
  const html = '<table id="x_dtlHaftaninMaclari"><tr class="haftaninMaclariTr"><td><span id="a_lblTarih">04.09.2026</span> <span id="a_lblSaat">00:00</span></td><td><a href="Default.aspx?pageId=28&kulupID=3604">x</a></td><td class="haftaninMaclariSkor"><a href="Default.aspx?pageId=29&macId=7"> - </a></td><td><a href="Default.aspx?pageId=28&kulupID=3592">y</a></td></tr></table>';
  const [row] = tff.parseWeekFixtures(html);
  assert.equal(row.date, "2026-09-04");
  assert.equal(row.kickoff, null);
});

await check("bitmiş maçlar skor ve kaynakla yazılır; tazelik 24 saat geçerli", () => {
  const result = buildFixtureUpdate({ fixtures, seasonList: rows, weekRows, standings, now: NOW });
  assert.equal(result.ok, true, result.problems.join("; "));
  const all = result.doc.rounds.flatMap((round) => round.matches);
  const finished = all.filter((match) => match.status === "FINISHED");
  assert.equal(finished.length, 18);
  assert.ok(finished.every((match) => match.resultSource === "TFF" && match.tffMatchId && match.sourceUrl.startsWith("https://www.tff.org/")));
  assert.deepEqual(result.doc.rounds[0].matches[0].score, rows[0].score);
  assert.equal(result.doc.rounds[2].matches[0].status, "SCHEDULED");
  assert.equal(result.doc.rounds[2].matches[0].kickoff, "2026-09-04T19:00:00+03:00");
  assert.equal(result.doc.rounds[2].matches[0].fixtureStatus, "confirmed-date");
  assert.equal(result.doc.rounds[3].matches[0].kickoff, undefined);
  assert.equal(result.doc.freshness.provider, "TFF");
  assert.equal(Date.parse(result.doc.freshness.validUntil) - Date.parse(result.doc.freshness.verifiedAt), VALID_FOR_MS);
  assert.equal(result.doc.rounds[0].dateRange, "14-16 Ağustos 2026");
  assert.equal(result.doc.resultsSummary.playedRounds, 2);
});

await check("canlı penceredeki maçın anlık skoru yazılmaz", () => {
  const liveNow = Date.parse(weekRows.find((row) => rows.find((item) => item.tffMatchId === row.tffMatchId).round === 3).kickoff) + LIVE_WINDOW_MS - 60000;
  const liveRows = rows.map((row, index) => (row.round === 3 && index % 9 === 0 ? { ...row, score: { home: 1, away: 0 } } : row));
  const result = buildFixtureUpdate({ fixtures, seasonList: liveRows, weekRows: weekRowsFor(liveRows), standings: standingsFor(liveRows), now: liveNow });
  assert.equal(result.ok, true, result.problems.join("; "));
  assert.equal(result.summary.liveWindow.length, 1);
  assert.equal(result.doc.rounds[2].matches[0].status, "SCHEDULED");
  assert.equal(result.doc.rounds[2].matches[0].score, undefined);
});

await check("başlama saati bilinmeyen skorlu maç yazılmaz", () => {
  const result = buildFixtureUpdate({ fixtures, seasonList: rows, weekRows: weekRowsFor(rows, [1]), standings, now: NOW });
  assert.equal(result.ok, true, result.problems.join("; "));
  assert.equal(result.summary.scoreWithoutKickoff.length, 9);
  assert.equal(result.doc.rounds[1].matches[0].status, "SCHEDULED");
});

await check("sonuçlar resmî cetvelle tutmuyorsa hiçbir şey yazılmaz", () => {
  const wrong = standings.map((row, index) => (index === 0 ? { ...row, goalsFor: row.goalsFor + 1 } : row));
  const result = buildFixtureUpdate({ fixtures, seasonList: rows, weekRows, standings: wrong, now: NOW });
  assert.equal(result.ok, false);
  assert.equal(result.doc, null);
  assert.match(result.problems[0], /puan cetveliyle tutmuyor/);
});

await check("tanınmayan kulüp, eksik hafta ve tutmayan eşleşme yazmayı durdurur", () => {
  const unknown = rows.map((row, index) => (index === 0 ? { ...row, homeClubId: "999999" } : row));
  assert.equal(buildFixtureUpdate({ fixtures, seasonList: unknown, weekRows, standings, now: NOW }).ok, false);
  assert.equal(buildFixtureUpdate({ fixtures, seasonList: rows.filter((row) => row.round !== 34), weekRows, standings, now: NOW }).ok, false);
  const swapped = rows.map((row, index) => (index === 20 ? { ...row, homeClubId: row.awayClubId, awayClubId: row.homeClubId } : row));
  const result = buildFixtureUpdate({ fixtures, seasonList: swapped, weekRows, standings: standingsFor(swapped), now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.problems.join(" "), /dosyadaki eşleşmelerde yok/);
});

await check("ikinci kaynak farklıysa resmî kaynak (TFF) esas alınır ve fark raporlanır", () => {
  const first = fixtures.rounds[0].matches[0];
  const second = fixtures.rounds[0].matches[1];
  const secondSource = [
    { homeTeam: first.homeTeam, awayTeam: first.awayTeam, score: { home: rows[0].score.home + 1, away: rows[0].score.away }, source: "örnek ikinci kaynak" },
    { homeTeam: second.homeTeam, awayTeam: second.awayTeam, score: rows[1].score, source: "örnek ikinci kaynak" }
  ];
  const result = buildFixtureUpdate({ fixtures, seasonList: rows, weekRows, standings, secondSource, now: NOW });
  assert.equal(result.ok, true);
  assert.deepEqual(result.doc.rounds[0].matches[0].score, rows[0].score);
  assert.equal(result.doc.crossCheck.compared, 2);
  assert.equal(result.doc.crossCheck.agreed, 1);
  assert.equal(result.doc.crossCheck.mismatches.length, 1);
  assert.equal(result.doc.crossCheck.mismatches[0].used, "TFF");
});

await check("oynanmış maçta birkaç dakikalık fiilî başlama farkı yayımlanmış saati değiştirmez", () => {
  const first = buildFixtureUpdate({ fixtures, seasonList: rows, weekRows, standings, now: NOW }).doc;
  const drifted = weekRows.map((row, index) => (index === 0 ? { ...row, time: "19:03", kickoff: row.kickoff.replace("19:00", "19:03") } : row));
  const again = buildFixtureUpdate({ fixtures: first, seasonList: rows, weekRows: drifted, standings, now: NOW });
  assert.equal(again.doc.rounds[0].matches[0].kickoff, weekRows[0].kickoff);
  assert.equal(again.summary.kickoffChanges.length, 0);
  assert.equal(materiallyDifferent(first, again.doc), false);
});

await check("hangi haftalar istenir: skoru olup saati bilinmeyenler ve yakın haftalar", () => {
  const wanted = weeksToFetch({ fixtures, seasonList: rows, knownWeeks: [3], limit: 6 });
  assert.deepEqual(wanted.slice(0, 2), [1, 2]);
  assert.ok(!wanted.includes(3));
  assert.ok(wanted.length <= 6);
});

await check("tarih etiketleri", () => {
  assert.equal(dateLabelFor("2026-08-14T21:30:00+03:00"), "14 Ağustos 2026 Cuma 21:30");
  assert.equal(dateRangeFor(["2026-10-30T20:00:00+03:00", "2026-11-02T20:00:00+03:00"]), "30 Ekim - 2 Kasım 2026");
  assert.equal(dateRangeFor(["2026-09-20T20:00:00+03:00"]), "20 Eylül 2026");
});

await check("uçtan uca: sayfalar okunur, haftalık sayfalar seyrek istenir, TFF dışı adres istenmez", async () => {
  const requested = [];
  const fetchPage = async (url) => {
    requested.push(url);
    assert.ok(url.startsWith("https://www.tff.org/"));
    const week = /hafta=(\d+)/.exec(url);
    const shown = week ? Number(week[1]) : 3;
    return pageHtml(rows, standings, weekRows.filter((row) => rows.find((item) => item.tffMatchId === row.tffMatchId).round === shown));
  };
  const result = await synchronize({ fixtures, fetchPage, now: NOW, gapMs: 0, log: () => {} });
  assert.equal(result.ok, true, result.problems.join("; "));
  assert.equal(result.summary.finished, 18);
  assert.ok(requested.length <= 7);
  assert.equal(requested[0], tff.superLigPageUrl());
});

await check("TFF'ye ulaşılamazsa eşitleme hata verir ve belge üretilmez", async () => {
  await assert.rejects(synchronize({ fixtures, fetchPage: async () => { throw new Error("ağ yok"); }, gapMs: 0, log: () => {} }), /ağ yok/);
});

await check("fikstür ucu hiçbir dış sağlayıcıya gitmez; sayfa kaynağı ve son güncellemeyi gösterir", () => {
  const route = fs.readFileSync(path.join(root, "api", "[...route].js"), "utf8");
  const handler = route.slice(route.indexOf("async function handleSuperLigFixtures"), route.indexOf("function matchAnalysisResponse"));
  assert.ok(handler.length > 100);
  assert.doesNotMatch(handler, /resolveFromProviders|getSeasonFixtures|getProvider/);
  const prerender = fs.readFileSync(path.join(root, "scripts", "prerender-core-pages.mjs"), "utf8");
  const client = fs.readFileSync(path.join(root, "app.js"), "utf8");
  for (const text of [prerender, client]) {
    assert.match(text, /Fikstür ve sonuçlar güncelleniyor/);
    assert.match(text, /Son güncelleme: /);
    assert.match(text, /Türkiye Futbol Federasyonu \(TFF\)/);
  }
});

if (failed) { console.error(`\n${failed} test başarısız.`); process.exit(1); }
console.log("\nsuper-lig-fixtures-tff: tüm testler geçti.");
