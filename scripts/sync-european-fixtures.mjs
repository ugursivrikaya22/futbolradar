#!/usr/bin/env node
/**
 * AVRUPA FİKSTÜRÜ — Premier Lig, La Liga, Bundesliga, Serie A, Ligue 1 ve
 * Şampiyonlar Ligi maçlarını data/fixture-calendar.json takvimine yazar.
 *
 * Kurallar scripts/lib/europeanFixtures.mjs içinde (saf, test edilir):
 *   1. football-data.org (ücretsiz plan, birincil): yarışma başına TEK sezon
 *      isteği (6 istek, dakikada 10 sınırının altında). Kesin saat, durum, skor.
 *      Anahtar: FOOTBALL_DATA_API_KEY (ya da api/_utils.js'deki eş adlar).
 *      Anahtar yoksa ya da kaynak kapalıysa bu adım atlanır, yedek çalışır.
 *   2. openfootball/football.json (CC0, yedek): 5 lig, anahtarsız. Yalnızca
 *      birincilin vermediği gelecek maçlar; saat KESİNLEŞMEMİŞ (TBD) girer.
 *
 * Takım adları data/european-team-names.json ile sitenin kanonik adına
 * çevrilir; çözülemeyen lig kulübü YAZILMAZ ve raporlanır.
 *
 * Bir kaynak bu koşuda cevap vermezse önceki satırları korunur; iki kaynak
 * da susarsa dosyaya dokunulmaz. Diğer kaynakların (TFF, eski sağlayıcı)
 * satırlarına hiç dokunulmaz.
 *
 * KULLANIM
 *   node scripts/sync-european-fixtures.mjs            (kuru koşu, rapor)
 *   node scripts/sync-european-fixtures.mjs --apply
 *   --min-refresh-hours=N   son başarılı eşitlemeden N saat geçmediyse çık
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  EUROPEAN_COMPETITIONS,
  coverageSummary,
  createTeamResolver,
  fromFootballData,
  fromOpenfootball,
  openfootballTimedRounds,
  istanbulDayOf,
  mergeEuropeanCalendar,
  seasonOf
} from "./lib/europeanFixtures.mjs";

const require = createRequire(import.meta.url);
const { externalSourceEnabled } = require("../services/externalSources.js");
const { API_KEY_ENV_NAMES, firstPresentEnv } = require("../api/_utils.js");

const root = process.cwd();
const CALENDAR = path.join(root, "data", "fixture-calendar.json");
const TEAM_NAMES = path.join(root, "data", "european-team-names.json");
const APPLY = process.argv.includes("--apply");
const MIN_REFRESH_HOURS = Number((process.argv.find((arg) => arg.startsWith("--min-refresh-hours=")) || "").split("=")[1]) || 0;
const FD_ROOT = "https://api.football-data.org/v4";
const OF_ROOT = "https://raw.githubusercontent.com/openfootball/football.json/master";
// Ücretsiz plan dakikada 10 istek: 6 istek arası 7 sn ≈ 35 sn, sınırın altında.
const FD_GAP_MS = 7000;
const TIMEOUT_MS = 20000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

/** Birincil kaynak: yarışma başına bir sezon isteği. */
export async function fetchFootballData({ apiKey, season, resolveTeam, fetchedAt, fetcher = getJson, gapMs = FD_GAP_MS }) {
  const rows = [];
  const covered = [];
  const failures = [];
  const skipped = [];
  let first = true;
  for (const [competitionId, meta] of Object.entries(EUROPEAN_COMPETITIONS)) {
    if (meta.paidProvider) continue; // ücretli sağlayıcının ligi: çift satır olmasın
    if (!first && gapMs) await sleep(gapMs);
    first = false;
    try {
      const body = await fetcher(`${FD_ROOT}/competitions/${meta.footballData}/matches?season=${season}`, { "X-Auth-Token": apiKey });
      const matches = Array.isArray(body && body.matches) ? body.matches : null;
      if (!matches || !matches.length) throw new Error("boş yanıt");
      for (const match of matches) {
        const result = fromFootballData(match, competitionId, { resolveTeam, fetchedAt });
        if (result.row) rows.push(result.row);
        else if (result.skipped === "unknown-team") skipped.push(`${competitionId}: ${result.detail}`);
      }
      covered.push(competitionId);
    } catch (error) {
      failures.push(`${competitionId}: ${error.message}`);
    }
  }
  return { rows, covered, failures, skipped };
}

/** Yedek kaynak: 5 lig dosyası. */
export async function fetchOpenfootball({ seasonLabel, resolveTeam, fetchedAt, fetcher = getJson }) {
  const rows = [];
  const failures = [];
  const skipped = [];
  let answered = 0;
  for (const [competitionId, meta] of Object.entries(EUROPEAN_COMPETITIONS)) {
    if (!meta.openfootball) continue;
    try {
      const body = await fetcher(`${OF_ROOT}/${seasonLabel}/${meta.openfootball}.json`);
      const matches = Array.isArray(body && body.matches) ? body.matches : null;
      if (!matches || !matches.length) throw new Error("boş yanıt");
      answered += 1;
      const timedRounds = openfootballTimedRounds(matches, competitionId);
      for (const match of matches) {
        const result = fromOpenfootball(match, competitionId, { resolveTeam, fetchedAt, timed: timedRounds.has(match.round) });
        if (result.row) rows.push(result.row);
        else if (result.skipped === "unknown-team") skipped.push(`${competitionId}: ${result.detail}`);
      }
    } catch (error) {
      failures.push(`${competitionId}: ${error.message}`);
    }
  }
  // Kısmi yanıt: yalnızca TÜM dosyalar geldiyse yedeğin eski satırları yenilenir.
  return { rows, ok: answered > 0 && failures.length === 0, failures, skipped };
}

async function main() {
  const now = new Date();
  const fetchedAt = now.toISOString();
  const today = istanbulDayOf(fetchedAt);
  const calendar = readJson(CALENDAR, { matches: [] });
  const previous = Array.isArray(calendar.matches) ? calendar.matches : [];
  const sync = calendar.europeanSync || {};
  if (MIN_REFRESH_HOURS && sync.at && Date.parse(fetchedAt) - Date.parse(sync.at) < MIN_REFRESH_HOURS * 3600000) {
    console.log(`[european-fixtures] son eşitleme ${sync.at}; ${MIN_REFRESH_HOURS} saat dolmadı, atlandı.`);
    return;
  }
  const resolveTeam = createTeamResolver(readJson(TEAM_NAMES, { leagues: {} }));
  const seasonLabel = seasonOf(today);
  const seasonYear = Number(seasonLabel.slice(0, 4));

  const apiKey = firstPresentEnv(API_KEY_ENV_NAMES);
  let fd = { rows: [], covered: [], failures: [], skipped: [] };
  if (!externalSourceEnabled("footballDataFixtures")) console.log("[european-fixtures] birincil kaynak kapalı (operations-policy).");
  else if (!apiKey) console.log("::warning title=Avrupa fikstürü::FOOTBALL_DATA_API_KEY tanımlı değil; yalnızca yedek kaynak (saatsiz) kullanılıyor.");
  else fd = await fetchFootballData({ apiKey, season: seasonYear, resolveTeam, fetchedAt });

  let of = { rows: [], ok: false, failures: [], skipped: [] };
  if (externalSourceEnabled("openfootballFixtures")) of = await fetchOpenfootball({ seasonLabel, resolveTeam, fetchedAt });

  for (const line of fd.failures) console.log(`::warning title=Avrupa fikstürü (birincil)::${line}`);
  for (const line of of.failures) console.log(`::warning title=Avrupa fikstürü (yedek)::${line}`);
  const unknown = [...new Set([...fd.skipped, ...of.skipped])];
  for (const line of unknown.slice(0, 20)) console.log(`::warning title=Eşlenemeyen kulüp adı::${line} (data/european-team-names.json)`);

  if (!fd.covered.length && !of.ok) {
    console.error("[european-fixtures] iki kaynak da yanıt vermedi; takvim korunuyor.");
    process.exitCode = fd.failures.length || of.failures.length ? 1 : 0;
    return;
  }

  const merged = mergeEuropeanCalendar(previous, {
    fdRows: fd.rows, ofRows: of.rows, fdOk: fd.covered.length > 0, ofOk: of.ok, fdCompetitions: fd.covered, today
  });
  const coverage = coverageSummary(merged.matches, today);
  const output = {
    ...calendar,
    matches: merged.matches,
    europeanSync: {
      at: fetchedAt,
      primaryCompetitions: fd.covered,
      primaryRows: merged.primary,
      fallbackRows: merged.fallback,
      unknownTeams: unknown.length,
      coverage
    }
  };
  console.log(`[european-fixtures] birincil: ${merged.primary} maç (${fd.covered.join(", ") || "yok"}); yedek (saatsiz): ${merged.fallback} maç; eşlenemeyen: ${unknown.length}.`);
  for (const [competitionId, row] of Object.entries(coverage)) console.log(`  ${competitionId}: ${row.rows} maç, ${row.timed} saati kesin, ${row.fallback} yedekten`);
  if (!APPLY) { console.log("Kuru koşu — dosya yazılmadı."); return; }
  // Yalnızca damga değişirse başarılı kaynakla en fazla 6 saatte bir yazılır.
  if (!shouldWriteCalendar(calendar, output, fetchedAt, fd.covered.length > 0 || of.ok)) { console.log("[european-fixtures] değişiklik yok."); return; }
  fs.writeFileSync(CALENDAR, `${JSON.stringify(output, null, 2)}\n`);
  const mirror = path.join(root, "public", "data", "fixture-calendar.json");
  if (fs.existsSync(mirror)) fs.writeFileSync(mirror, `${JSON.stringify(output, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`[european-fixtures] ${error.stack || error.message}`);
    process.exitCode = 1;
  });
}


export function shouldWriteCalendar(calendar, output, now, hasSuccess) {
  const comparable = (value) => JSON.stringify({ ...value, europeanSync: undefined, matches: Array.isArray(value.matches) ? value.matches.map((row) => { if (!row || typeof row !== "object") return row; const copy = { ...row }; delete copy.fetchedAt; return copy; }) : value.matches });
  if (!calendar.europeanSync || comparable(calendar) !== comparable(output)) return true;
  if (!hasSuccess) return false;
  const age = Date.parse(now) - Date.parse(calendar.europeanSync.at);
  return !Number.isFinite(age) || age < 0 || age >= 6 * 60 * 60 * 1000;
}
