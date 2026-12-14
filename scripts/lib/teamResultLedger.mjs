/**
 * TAKIM SONUÇ DEFTERİ — "son maç", "son 5 maç", form, ilgili analizler ve
 * SSS İÇİN TEK KAYNAK.
 *
 * Takım maçları sayfası eskiden her kutuyu ayrı kaynaktan kuruyordu: "son
 * maç" sağlayıcı takviminden, "ilgili analizler" maç raporu sicilinden, lig
 * formu TFF puan cetvelinden. Ücretli sağlayıcı kapanınca takvim donup kaldı
 * ve aynı sayfada üç farklı "son maç" göründü (Galatasaray 2-1 Samsunspor
 * kutusu, BGGGG formu derbiyi sayarken). Defter tüm bitmiş maç kaynaklarını
 * birleştirir; sayfadaki her bölüm bu defterden okur.
 *
 * KAYNAKLAR (skor önceliği yukarıdan aşağıya)
 *   1. data/super-lig-fixtures.json   TFF resmî sonuçları (Süper Lig)
 *   2. data/matches.json              elle doğrulanmış editoryal kayıtlar
 *   3. data/fixture-calendar.json     sağlayıcı takvimi (son kayıtlı hâl)
 *   4. data/historical-match-archive  kalıcı arşiv
 *   5. data/post-match-reports.json   maç sonu raporu sicili
 *   6. data/columns.json              maç sonu köşe yazıları (services/editorialResults.js)
 *
 * Aynı maç (aynı TSİ günü + aynı iki kulüp) tek satıra iner; bağlantılar
 * (rapor, köşe yazısı) birleşir. Hiçbir skor tahmin edilmez: farklı
 * kaynaklarda farklı skor varsa daha yüksek öncelikli kaynak kazanır.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { canonicalStatus, istanbulDay } = require("../../services/matchStatus.js");
const { sameClub } = require("../../services/superLigTeams.js");
const { columnResults } = require("../../services/editorialResults.js");

const PRIORITY = { tff: 6, editorial: 5, calendar: 4, archive: 3, report: 2, column: 1 };
const NON_SENIOR_RE = /\b(u1[5-9]|u2[0-3]|women|kad[ıi]n|w)\b/i;
const FRIENDLY_RE = /haz[ıi]rl[ıi]k|friendl/i;

function readJson(root, relative, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
  } catch {
    return fallback;
  }
}

function finalScore(score) {
  if (!score) return null;
  const home = Number(score.home);
  const away = Number(score.away);
  if (score.home === null || score.away === null || score.home === undefined || score.away === undefined) return null;
  return Number.isFinite(home) && Number.isFinite(away) ? { home, away } : null;
}

function fileExists(root, relative) {
  return Boolean(relative) && fs.existsSync(path.join(root, String(relative).replace(/^\//, "")));
}

/**
 * @param {string} root  depo kökü
 * @param {object} [overrides]  test için kaynak dizileri
 * @returns {Array} bitmiş maçlar, en yenisi önde
 */
export function buildResultPool(root, overrides = {}) {
  const fixtures = overrides.fixtures || readJson(root, "data/super-lig-fixtures.json", { rounds: [] });
  const editorialRaw = overrides.editorial || readJson(root, "data/matches.json", []);
  const editorial = Array.isArray(editorialRaw) ? editorialRaw : editorialRaw.matches || [];
  const calendar = overrides.calendar || (readJson(root, "data/fixture-calendar.json", { matches: [] }).matches || []);
  const archive = overrides.archive || (readJson(root, "data/historical-match-archive.json", { records: [] }).records || []).map((record) => record && record.match).filter(Boolean);
  const reportStore = overrides.reports || readJson(root, "data/post-match-reports.json", { records: [] });
  const reports = Array.isArray(reportStore) ? reportStore : reportStore.records || reportStore.reports || [];
  const columnsStore = overrides.columns || readJson(root, "data/columns.json", { columns: [] });
  const columns = Array.isArray(columnsStore) ? columnsStore : columnsStore.columns || [];
  const registry = overrides.registry || (readJson(root, "data/match-seo-pages.json", { pages: [] }).pages || []);

  const tffRows = [];
  for (const round of fixtures.rounds || []) {
    for (const match of round.matches || []) {
      tffRows.push({ ...match, league: "Süper Lig", competitionId: "super-lig", round: round.round });
    }
  }

  // Köşe yazısı başlıkları bilinen fikstürlere bağlanır (sicil + takvim + TFF).
  const knownFixtures = [...registry, ...calendar, ...tffRows].filter((row) => row && row.homeTeam && row.awayTeam && row.kickoff);
  const columnRows = columnResults(columns, knownFixtures);

  const pool = [];
  const findSame = (match) => pool.find((row) => istanbulDay(row.kickoff) === istanbulDay(match.kickoff) &&
    sameClub(row.homeTeam, match.homeTeam) && sameClub(row.awayTeam, match.awayTeam));

  const add = (match, origin) => {
    if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff) return;
    if (NON_SENIOR_RE.test(`${match.homeTeam} ${match.awayTeam}`)) return;
    if (FRIENDLY_RE.test(String(match.league || match.competition || ""))) return;
    const status = canonicalStatus(match.status || match.providerStatus);
    const score = finalScore(match.score);
    if (!score || (status !== "FINISHED" && status !== "AWARDED" && origin !== "report" && origin !== "column")) return;
    const reportPath = origin === "report" && match.seo && match.seo.path && match.publishState !== "store-only" && fileExists(root, match.seo.path)
      ? String(match.seo.path).replace(/^\//, "")
      : null;
    const columnPath = origin === "column" && fileExists(root, match.columnPath) ? match.columnPath : null;
    const existing = findSame(match);
    if (existing) {
      if ((PRIORITY[origin] || 0) > (PRIORITY[existing.origin] || 0)) {
        existing.score = score;
        existing.origin = origin;
        existing.kickoff = match.kickoff;
      }
      if (!existing.league && (match.league || match.competition)) existing.league = match.league || match.competition;
      if (reportPath && !existing.reportPath) existing.reportPath = reportPath;
      if (columnPath && !existing.columnPaths.includes(columnPath)) existing.columnPaths.push(columnPath);
      return;
    }
    pool.push({
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      kickoff: match.kickoff,
      league: match.league || match.competition || "",
      competitionId: match.competitionId || null,
      providerIds: match.providerIds || null,
      status: "FINISHED",
      score,
      origin,
      reportPath,
      columnPaths: columnPath ? [columnPath] : []
    });
  };

  for (const row of tffRows) add(row, "tff");
  for (const row of editorial) add(row, "editorial");
  for (const row of calendar) add(row, "calendar");
  for (const row of archive) add(row, "archive");
  for (const row of reports) add(row, "report");
  for (const row of columnRows) add(row, "column");
  return pool.sort((left, right) => String(right.kickoff).localeCompare(String(left.kickoff)));
}

/** Takımın bitmiş maçları, en yenisi önde. */
export function teamResults(pool, teamName) {
  return pool.filter((row) => sameClub(row.homeTeam, teamName) || sameClub(row.awayTeam, teamName));
}

/** G/B/M — takım açısından. */
export function resultFor(row, teamName) {
  const home = sameClub(row.homeTeam, teamName);
  const goalsFor = home ? row.score.home : row.score.away;
  const goalsAgainst = home ? row.score.away : row.score.home;
  return goalsFor > goalsAgainst ? "G" : goalsFor < goalsAgainst ? "M" : "B";
}

/** Süper Lig maçı mı (form noktaları için). */
export function isLeagueRow(row) {
  return row.competitionId === "super-lig" || /süper lig|super lig/i.test(String(row.league || ""));
}
