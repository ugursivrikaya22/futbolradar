#!/usr/bin/env node
/**
 * AVRUPA FİKSTÜRÜ — sözleşme denetimi (ağ yok).
 *
 *   • football-data satırı: kesin saat (+03:00), "SCHEDULED" → TBD, skor, durum.
 *   • openfootball satırı: her zaman TBD (saat basılmaz), gün doğru.
 *   • Takım adı tablodan; çözülemeyen lig kulübü YAZILMAZ.
 *   • Birleştirme: birincil kazanır, yedek yalnızca boşluğu doldurur, geçmişe
 *     yedek girmez, başka kaynakların satırlarına dokunulmaz.
 *   • Üretilen satırlar sicil uygunluğundan geçer (belirsiz lig adı kaynak
 *     koduyla doğrulanır); TBD satırı sayfa durumunda "tbd" olur.
 *   • Analiz sayfası saati kesin olmayan maçta saat basmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  createTeamResolver,
  fromFootballData,
  fromOpenfootball,
  localTimeToIstanbulIso,
  openfootballTimedRounds,
  leaguePairKey,
  mergeEuropeanCalendar,
  seasonOf,
  toIstanbulIso
} from "./lib/europeanFixtures.mjs";
import { fetchFootballData, fetchOpenfootball, shouldWriteCalendar } from "./sync-european-fixtures.mjs";
import { previewPageHtml, previewPhase, previewTitles } from "./lib/matchPreviewPage.mjs";

const require = createRequire(import.meta.url);
const { evaluateEligibility, pageStateOf, isIndexableEntry } = require("../services/matchSeoPages.js");
const root = process.cwd();
const table = JSON.parse(fs.readFileSync(path.join(root, "data", "european-team-names.json"), "utf8"));
const resolveTeam = createTeamResolver(table);
const fetchedAt = "2026-12-06T10:00:00.000Z";
const NOW = Date.parse(fetchedAt);

let passed = 0;
async function check(name, fn) {
  try { await fn(); passed += 1; } catch (error) { console.error(`✗ ${name}`); throw error; }
}

const fdMatch = (overrides = {}) => ({
  id: 555001, utcDate: "2026-12-12T17:30:00Z", status: "TIMED", matchday: 16, stage: "REGULAR_SEASON",
  homeTeam: { name: "Arsenal FC", shortName: "Arsenal" }, awayTeam: { name: "Chelsea FC", shortName: "Chelsea" },
  score: { fullTime: { home: null, away: null }, halfTime: { home: null, away: null } }, ...overrides
});

await check("saat ve sezon yardımcıları", () => {
  assert.equal(toIstanbulIso("2026-12-12T17:30:00Z"), "2026-12-12T20:30:00+03:00");
  assert.equal(toIstanbulIso("2026-12-12T22:00:00Z"), "2026-12-13T01:00:00+03:00");
  assert.equal(seasonOf("2026-12-12"), "2026-27");
  assert.equal(seasonOf("2027-03-01"), "2026-27");
  assert.equal(seasonOf("2027-08-15"), "2027-28");
  assert.equal(leaguePairKey("premier-league", "2026-27", "Arsenal", "Chelsea"), "premier-league:2026-27:arsenal|chelsea");
});

await check("takım adı: tablo, ek temizliği, bilinmeyen null", () => {
  assert.equal(resolveTeam("Arsenal FC", "premier-league"), "Arsenal");
  assert.equal(resolveTeam("Club Atlético de Madrid", "la-liga"), "Atletico Madrid");
  assert.equal(resolveTeam("FC Bayern München", "bundesliga"), "Bayern München");
  assert.equal(resolveTeam("Tottenham Hotspur", "premier-league"), "Tottenham", "yazım farkı (FC eksik) yine çözülür");
  assert.equal(resolveTeam("Arsenal", "premier-league"), "Arsenal");
  assert.equal(resolveTeam("Hapoel Uydurma FC", "premier-league"), null);
  // Her lig tablosunda en az 18 kulüp var.
  for (const [competitionId, rows] of Object.entries(table.leagues)) assert.ok(Object.keys(rows).length >= 18, competitionId);
});

await check("football-data: kesin saat, TBD, skor, lig eşleşmesi anahtarı", () => {
  const timed = fromFootballData(fdMatch(), "premier-league", { resolveTeam, fetchedAt }).row;
  assert.equal(timed.kickoff, "2026-12-12T20:30:00+03:00");
  assert.equal(timed.kickoffConfirmed, true);
  assert.equal(timed.status, "SCHEDULED");
  assert.equal(timed.homeTeam, "Arsenal");
  assert.equal(timed.providerIds.footballData, "555001");
  assert.equal(timed.providerIds.leaguePair, "premier-league:2026-27:arsenal|chelsea");
  assert.deepEqual(timed.sourceCompetition, { provider: "footballData", code: "PL" });

  const tbd = fromFootballData(fdMatch({ status: "SCHEDULED" }), "premier-league", { resolveTeam, fetchedAt }).row;
  assert.equal(tbd.providerStatus, "TBD");
  assert.equal(tbd.kickoffConfirmed, false);

  const done = fromFootballData(fdMatch({ status: "FINISHED", score: { fullTime: { home: 2, away: 1 }, halfTime: { home: 1, away: 0 } } }), "premier-league", { resolveTeam, fetchedAt }).row;
  assert.equal(done.status, "FINISHED");
  assert.deepEqual(done.score, { home: 2, away: 1, halftimeHome: 1, halftimeAway: 0 });

  const unknown = fromFootballData(fdMatch({ homeTeam: { name: "Uydurma United FC", shortName: "Uydurma" } }), "premier-league", { resolveTeam, fetchedAt });
  assert.equal(unknown.skipped, "unknown-team");

  const cl = fromFootballData(fdMatch({ homeTeam: { name: "FK Bodø/Glimt", shortName: "Bodø/Glimt" }, awayTeam: { name: "FC Internazionale Milano", shortName: "Inter" } }), "sampiyonlar-ligi", { resolveTeam, fetchedAt }).row;
  assert.equal(cl.homeTeam, "Bodø/Glimt", "kupada 5 lig dışı kulüp kısa adla girer");
  assert.equal(cl.awayTeam, "Inter", "kupada 5 lig kulübü kanonik adla girer");
  assert.equal(cl.providerIds.leaguePair, undefined, "kupada lig eşleşmesi anahtarı yok");
});

await check("openfootball: yalnızca programı açıklanmış haftanın saati basılır", () => {
  const week = (round, times) => times.map((time) => ({ round, date: "2026-12-26", time, team1: "Arsenal FC", team2: "Chelsea FC" }));
  const list = [...week("Matchday 17", ["12:30", "15:00", "17:30"]), ...week("Matchday 21", ["15:00", "15:00"]), ...week("Matchday 22", ["15:00", undefined, "17:30"])];
  assert.deepEqual([...openfootballTimedRounds(list, "premier-league")], ["Matchday 17"]);
  assert.equal(openfootballTimedRounds(list, "serie-a").size, 0, "saat dilimi tanımsız ligde saat basılmaz");
  const row = fromOpenfootball(list[2], "premier-league", { resolveTeam, fetchedAt, timed: true }).row;
  assert.equal(row.kickoff, "2026-12-26T20:30:00+03:00");
  assert.equal(row.providerStatus, "TIMED");
  assert.equal(row.kickoffConfirmed, true);
  assert.equal(row.venue, "Emirates Stadium");
  assert.equal(localTimeToIstanbulIso("2027-04-10", "15:00", "Europe/London"), "2027-04-10T17:00:00+03:00", "İngiltere yaz saati");
});

await check("takvime yazılan her kaynak yayın kapısından geçer", async () => {
  const { evaluateMatch } = (await import("../services/matchEligibility.js")).default;
  const row = fromOpenfootball({ date: "2026-12-26", team1: "Arsenal FC", team2: "Chelsea FC" }, "premier-league", { resolveTeam, fetchedAt }).row;
  const verdict = evaluateMatch(row);
  assert.equal(verdict.eligible, true, verdict.reason);
});

await check("openfootball: her satır TBD, gün doğru, biten maç skorlu", () => {
  const row = fromOpenfootball({ round: "Matchday 16", date: "2026-12-12", time: "15:00", team1: "Arsenal FC", team2: "Chelsea FC" }, "premier-league", { resolveTeam, fetchedAt }).row;
  assert.equal(row.kickoffConfirmed, false);
  assert.equal(row.providerStatus, "TBD");
  assert.equal(row.kickoff.slice(0, 10), "2026-12-12");
  assert.equal(row.round, 16);
  assert.equal(row.providerIds.leaguePair, "premier-league:2026-27:arsenal|chelsea");
  const done = fromOpenfootball({ round: "Matchday 1", date: "2026-08-22", team1: "Arsenal FC", team2: "Chelsea FC", score: { ft: [3, 0] } }, "premier-league", { resolveTeam, fetchedAt }).row;
  assert.equal(done.status, "FINISHED");
  assert.equal(done.score.home, 3);
});

await check("birleştirme: birincil kazanır, yedek boşluğu doldurur, diğer satırlara dokunulmaz", () => {
  const today = "2026-12-06";
  const other = { id: "galatasaray-fenerbahce-2026-12-07", source: "tff", competitionId: "super-lig", kickoff: "2026-12-07T20:00:00+03:00", homeTeam: "Galatasaray", awayTeam: "Fenerbahçe" };
  const oldProvider = { id: "lyon-monaco-2026-12-09", source: "api-football", competitionId: "ligue-1", kickoff: "2026-12-09T21:00:00+03:00", homeTeam: "Lyon", awayTeam: "Monaco" };
  const fd = fromFootballData(fdMatch(), "premier-league", { resolveTeam, fetchedAt }).row;
  const ofSame = fromOpenfootball({ date: "2026-12-13", team1: "Arsenal FC", team2: "Chelsea FC" }, "premier-league", { resolveTeam, fetchedAt }).row;
  const ofGap = fromOpenfootball({ date: "2026-12-13", team1: "Liverpool FC", team2: "Everton FC" }, "premier-league", { resolveTeam, fetchedAt }).row;
  const ofPast = fromOpenfootball({ date: "2026-12-05", team1: "Fulham FC", team2: "Brentford FC" }, "premier-league", { resolveTeam, fetchedAt }).row;
  const ofCoveredByOld = fromOpenfootball({ date: "2026-12-10", team1: "Olympique Lyonnais", team2: "AS Monaco FC" }, "ligue-1", { resolveTeam, fetchedAt }).row;
  const merged = mergeEuropeanCalendar([other, oldProvider], { fdRows: [fd], ofRows: [ofSame, ofGap, ofPast, ofCoveredByOld], fdOk: true, ofOk: true, fdCompetitions: ["premier-league"], today });
  const keys = merged.matches.map((row) => `${row.source}:${row.homeTeam}-${row.awayTeam}`);
  assert.ok(keys.includes("tff:Galatasaray-Fenerbahçe"));
  assert.ok(keys.includes("api-football:Lyon-Monaco"));
  assert.ok(keys.includes("football-data:Arsenal-Chelsea"));
  assert.ok(keys.includes("openfootball:Liverpool-Everton"));
  assert.ok(!keys.includes("openfootball:Arsenal-Chelsea"), "birincil varken yedek girmez (tarih farklı olsa da)");
  assert.ok(!keys.includes("openfootball:Fulham-Brentford"), "geçmiş güne yedek girmez");
  assert.ok(!keys.includes("openfootball:Lyon-Monaco"), "eski sağlayıcı satırı ±7 günde varsa yedek girmez");
  assert.equal(merged.primary, 1);
  assert.equal(merged.fallback, 1);
  assert.equal(new Set(merged.matches.map((row) => row.id)).size, merged.matches.length, "kimlikler eşsiz");

  // Birincil bu koşuda yanıt vermedi: önceki birincil satırı korunur.
  const kept = mergeEuropeanCalendar(merged.matches, { fdRows: [], ofRows: [ofGap], fdOk: false, ofOk: true, fdCompetitions: [], today });
  assert.ok(kept.matches.some((row) => row.source === "football-data" && row.homeTeam === "Arsenal"));
  // Birincil yanıt verdi ve maç artık yok: satır düşer.
  const dropped = mergeEuropeanCalendar(merged.matches, { fdRows: [], ofRows: [], fdOk: true, ofOk: false, fdCompetitions: ["premier-league"], today });
  assert.ok(!dropped.matches.some((row) => row.source === "football-data"));
  assert.ok(dropped.matches.some((row) => row.source === "openfootball"), "yedek yanıt vermediyse önceki yedek satırları korunur");
});

await check("sayfası yayımlanmış maç gün dönünce takvimden silinmez", () => {
  const timed = { ...fromOpenfootball({ date: "2026-12-05", team1: "Fulham FC", team2: "Brentford FC" }, "premier-league", { resolveTeam, fetchedAt }).row, kickoffConfirmed: true, kickoff: "2026-12-05T23:00:00+03:00" };
  const untimed = fromOpenfootball({ date: "2026-12-05", team1: "Liverpool FC", team2: "Everton FC" }, "premier-league", { resolveTeam, fetchedAt }).row;
  const result = fromOpenfootball({ date: "2026-12-05", team1: "Fulham FC", team2: "Brentford FC", score: { ft: [2, 1] } }, "premier-league", { resolveTeam, fetchedAt }).row;
  const run = (previous, ofRows, today = "2026-12-06") => mergeEuropeanCalendar(previous, { fdRows: [], ofRows, fdOk: false, ofOk: true, fdCompetitions: [], today }).matches;
  const next = run([timed, untimed], []);
  assert.deepEqual(next.map((row) => row.id), [timed.id], "saati kesin satır kalır, saatsiz satır düşer");
  assert.equal(run(next, [], "2027-03-01").length, 1, "aylar sonra da kalır");
  const scored = run(next, [result]);
  assert.equal(scored.length, 1, "aynı maç iki kez yazılmaz");
  assert.equal(scored[0].status, "FINISHED");
  assert.deepEqual([scored[0].score.home, scored[0].score.away], [2, 1]);
  assert.equal(scored[0].kickoff, timed.kickoff, "saat ve adres değişmez");
  assert.equal(run([{ ...timed, kickoff: "2026-12-09T23:00:00+03:00" }], []).length, 0, "ertelenen gelecek maç eskisi gibi düşer");
});

await check("üretilen satırlar sicile uygun; yedek satır 'tbd' ve dizine girmez", () => {
  const fd = fromFootballData(fdMatch(), "premier-league", { resolveTeam, fetchedAt }).row;
  const of = fromOpenfootball({ date: "2026-12-13", team1: "Real Madrid CF", team2: "FC Barcelona" }, "la-liga", { resolveTeam, fetchedAt }).row;
  for (const row of [fd, of]) assert.equal(evaluateEligibility(row).eligible, true, `${row.homeTeam} uygun olmalı`);
  assert.equal(evaluateEligibility({ ...fd, sourceCompetition: { provider: "footballData", code: "SA" } }).eligible, false, "yanlış kod reddedilir");
  const entry = (row) => ({ slug: "x", homeTeam: row.homeTeam, awayTeam: row.awayTeam, kickoff: row.kickoff, status: row.status, providerStatus: row.providerStatus, score: row.score });
  assert.equal(pageStateOf(entry(of), NOW), "tbd");
  assert.equal(isIndexableEntry(entry(of), NOW), false);
  assert.equal(pageStateOf(entry(fd), NOW), "pre");
});

await check("istek katmanı: yarışma başına tek istek, hata o yarışmayı kapsam dışı bırakır", async () => {
  const urls = [];
  const fetcher = async (url, headers) => {
    urls.push(url);
    assert.equal(headers["X-Auth-Token"], "k");
    if (url.includes("/FL1/")) throw new Error("HTTP 429");
    return { matches: url.includes("/PL/") ? [fdMatch()] : [fdMatch({ id: 1, homeTeam: { name: "Uydurma FC" } })] };
  };
  const result = await fetchFootballData({ apiKey: "k", season: 2026, resolveTeam, fetchedAt, fetcher, gapMs: 0 });
  // 5 lig; Şampiyonlar Ligi ücretli sağlayıcıdan gelir, buradan istenmez.
  assert.equal(urls.length, 5);
  assert.ok(!urls.some((url) => url.includes("/CL/")));
  assert.ok(urls.every((url) => url.endsWith("?season=2026")));
  assert.ok(!result.covered.includes("ligue-1"));
  assert.equal(result.covered.length, 4);
  assert.equal(result.rows.length, 1, "PL satırı; lig maçında bilinmeyen kulüp atlanır");
  assert.ok(result.skipped.length >= 3);

  const ofUrls = [];
  const of = await fetchOpenfootball({ seasonLabel: "2026-27", resolveTeam, fetchedAt, fetcher: async (url) => { ofUrls.push(url); return { matches: [{ date: "2026-12-13", team1: "Arsenal FC", team2: "Chelsea FC" }] }; } });
  assert.equal(ofUrls.length, 5);
  assert.ok(ofUrls[0].endsWith("/2026-27/en.1.json"));
  assert.equal(of.ok, true);
  const partial = await fetchOpenfootball({ seasonLabel: "2026-27", resolveTeam, fetchedAt, fetcher: async (url) => { if (url.includes("de.1")) throw new Error("HTTP 404"); return { matches: [] }; } });
  assert.equal(partial.ok, false);
});

await check("analiz sayfası: saati kesin olmayan maçta saat basılmaz, aşama 'early'", () => {
  const model = {
    slug: "real-madrid-barcelona-13-aralik-2026", enSlug: "real-madrid-barcelona-december-13-2026", competitionId: "la-liga", phase: "early",
    kickoff: "2026-12-13T12:00:00+03:00", kickoffIso: "2026-12-13", timeConfirmed: false,
    names: { tr: { home: "Real Madrid", away: "Barcelona" }, en: { home: "Real Madrid", away: "Barcelona" } },
    competitionName: { tr: "La Liga", en: "La Liga" }, roundLabel: { tr: "16. Hafta", en: "Matchday 16" }, venue: { tr: "", en: "" },
    channel: "", standings: null, forms: { home: [], away: [] }, h2h: [], absences: null, lineups: null,
    links: { matchTr: "../mac/real-madrid-barcelona-13-aralik-2026", matchEn: "../../en/match/real-madrid-barcelona-december-13-2026", matchCanonical: "https://www.futbolradar.com/mac/real-madrid-barcelona-13-aralik-2026", home: null, away: null, standings: null }
  };
  const layout = { siteHeader: () => "<header></header>", siteFooter: () => "<footer></footer>", robots: "noindex,follow" };
  assert.equal(previewPhase({ kickoff: model.kickoff }, "tbd", Date.parse("2026-12-13T10:00:00+03:00")), "early");
  const titles = previewTitles(model, "tr");
  assert.doesNotMatch(titles.description, /saat \d|12\.00|12:00/);
  for (const locale of ["tr", "en"]) {
    const { html } = previewPageHtml(model, locale, { layout });
    assert.doesNotMatch(html, /Maç saati \(TSİ\)|Kick-off \(Turkey time\)/);
    assert.doesNotMatch(html, /12[:.]00/);
    assert.doesNotMatch(html, /undefined|NaN/);
    assert.match(html, locale === "tr" ? /13 Aralık 2026/ : /13 December 2026/);
    assert.match(html, /"startDate":"2026-12-13"/);
  }
});

await check("damga no-op ve doğrulama aralığı", () => {
  const old = { matches: [{ id: "a", kickoff: "2026-12-12", fetchedAt: "2026-12-06T10:00:00.000Z" }], europeanSync: { at: "2026-12-06T10:00:00.000Z" } };
  const fresh = { ...old, matches: [{ ...old.matches[0], fetchedAt: "2026-12-06T12:00:00.000Z" }], europeanSync: { at: "2026-12-06T12:00:00.000Z" } };
  assert.equal(shouldWriteCalendar(old, fresh, "2026-12-06T12:00:00.000Z", true), false);
  assert.equal(shouldWriteCalendar(old, fresh, "2026-12-06T16:00:00.000Z", true), true);
  assert.equal(shouldWriteCalendar(old, fresh, "2026-12-06T16:00:00.000Z", false), false);
  assert.equal(shouldWriteCalendar(old, { ...fresh, matches: [{ ...fresh.matches[0], kickoff: "2026-12-13" }] }, "2026-12-06T12:00:00.000Z", true), true);
  assert.equal(shouldWriteCalendar({ ...old, europeanSync: { at: "invalid" } }, fresh, "2026-12-06T12:00:00.000Z", true), true);
  assert.equal(shouldWriteCalendar({ ...old, europeanSync: undefined }, fresh, "2026-12-06T12:00:00.000Z", false), true);
  assert.equal(old.matches[0].fetchedAt, "2026-12-06T10:00:00.000Z");
});

console.log(`[european-fixtures] ${passed} kontrol geçti.`);
