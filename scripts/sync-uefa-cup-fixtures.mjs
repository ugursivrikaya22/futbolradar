#!/usr/bin/env node
/**
 * ŞAMPİYONLAR LİGİ, AVRUPA LİGİ VE KONFERANS LİGİ FİKSTÜRÜ — ücretli
 * sağlayıcıdan (API-Football).
 *
 * AL ve KL'nin ücretsiz, kullanım koşulu açık bir kaynağı yok (football-data
 * ücretsiz planı ve openfootball kapsamıyor; yayıncı akışı tekrar yayınlarla
 * dolu). Site sahibi bu kupalar için depoda zaten bağlı olan ücretli
 * sağlayıcının kullanılmasını onayladı (Aralık 2026). ŞL de buradan gelir:
 * football-data anahtarı tanımlı değilken ŞL'nin hiç kaynağı kalmıyordu ve
 * iki kaynaktan çekmek aynı maçı iki kez yazardı.
 *
 * MALİYET: lig başına TEK sezon isteği (`/fixtures?league&season`), toplam 3
 * istek; `--min-refresh-hours` ile günde birkaç kez. Kapı `paidProvider`
 * (services/externalSources.js); kapalıysa ya da anahtar yoksa hiç istek
 * atılmaz ve takvim korunur.
 *
 * Satırlar data/fixture-calendar.json'a mevcut sağlayıcı biçimiyle yazılır
 * (mergeCalendarMatches): sağlayıcı lig kimliği (2 / 3 / 848) katalogla eşleşir,
 * saat belirsizse sağlayıcının kendi "TBD" durumu taşınır.
 *
 * KORUMA: bir ligin pencere içi satır sayısı öncekinin yarısının altına
 * düşerse (kısmi yanıt) o lig bu koşuda yazılmaz.
 *
 * KULLANIM
 *   node scripts/sync-uefa-cup-fixtures.mjs                 (kuru koşu)
 *   node scripts/sync-uefa-cup-fixtures.mjs --apply --min-refresh-hours=12
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { mergeCalendarMatches } from "./sync-live-fixtures.mjs";

const require = createRequire(import.meta.url);
const { findCompetition } = require("../services/competitionCatalog.js");

const root = process.cwd();
const CALENDAR = path.join(root, "data", "fixture-calendar.json");
const APPLY = process.argv.includes("--apply");
const MIN_REFRESH_HOURS = Number((process.argv.find((arg) => arg.startsWith("--min-refresh-hours=")) || "").split("=")[1]) || 0;
export const UEFA_CUPS = Object.freeze(["sampiyonlar-ligi", "avrupa-ligi", "konferans-ligi"]);
const PAST_DAYS = 3;
const FUTURE_DAYS = 36;
const DAY_MS = 86400000;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

export function windowOf(today) {
  const midnight = Date.parse(`${today}T00:00:00+03:00`);
  return { start: midnight - PAST_DAYS * DAY_MS, end: midnight + FUTURE_DAYS * DAY_MS };
}

/**
 * Saf birleştirme. `fetched`: { competitionId → normalize edilmiş sezon satırları }.
 * Dönen `matches` yeni takvim; `report` lig başına sayılar ve atlananlar.
 */
export function mergeUefaCups(previousMatches, fetched, today) {
  const { start, end } = windowOf(today);
  const inWindow = (row) => {
    const ms = Date.parse(row && row.kickoff);
    return Number.isFinite(ms) && ms >= start && ms < end;
  };
  const report = {};
  let matches = Array.isArray(previousMatches) ? previousMatches : [];
  for (const competitionId of UEFA_CUPS) {
    const expected = String(findCompetition(competitionId).providers.apiFootball);
    const rows = fetched[competitionId];
    if (!Array.isArray(rows)) { report[competitionId] = { status: "not-fetched" }; continue; }
    // Yalnızca beklenen ligin satırları: yanlış lig kimliği sessizce girmez.
    const incoming = rows.filter((row) => String(row.providerLeagueId) === expected && inWindow(row));
    const previousCount = matches.filter((row) => String(row.providerLeagueId) === expected && inWindow(row)).length;
    if (previousCount >= 6 && incoming.length < previousCount * 0.5) {
      report[competitionId] = { status: "count-drop", incoming: incoming.length, previous: previousCount };
      continue;
    }
    const merged = mergeCalendarMatches(matches, incoming);
    // Bu ligin pencereden düşmüş eski satırları budanır (geçmiş arşivde/sicilde).
    matches = merged.matches.filter((row) => String(row.providerLeagueId) !== expected || !Number.isFinite(Date.parse(row.kickoff)) || Date.parse(row.kickoff) >= start);
    report[competitionId] = { status: "ok", incoming: incoming.length, added: merged.added, updated: merged.updated };
  }
  return { matches, report };
}

async function main() {
  const provider = require("../services/providers/apiFootballProvider.js");
  const now = new Date().toISOString();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const calendar = readJson(CALENDAR, { matches: [] });
  const sync = calendar.uefaCupSync || {};
  if (MIN_REFRESH_HOURS && sync.at && Date.parse(now) - Date.parse(sync.at) < MIN_REFRESH_HOURS * 3600000) {
    console.log(`[uefa-cups] son eşitleme ${sync.at}; ${MIN_REFRESH_HOURS} saat dolmadı, atlandı.`);
    return;
  }
  if (!provider.hasConfig()) {
    console.log("::warning title=Avrupa Ligi / Konferans Ligi::Ücretli sağlayıcı kapalı ya da APIFOOTBALL_API_KEY tanımlı değil; istek atılmadı, takvim korunuyor.");
    return;
  }
  const fetched = {};
  const failures = [];
  for (const competitionId of UEFA_CUPS) {
    const league = String(findCompetition(competitionId).providers.apiFootball);
    try {
      fetched[competitionId] = await provider.getSeasonFixtures({ league });
    } catch (error) {
      failures.push(`${competitionId}: ${error.code || ""} ${error.message}`.trim());
    }
  }
  for (const line of failures) console.log(`::warning title=Avrupa Ligi / Konferans Ligi::${line}`);
  if (!Object.keys(fetched).length) {
    console.error("[uefa-cups] sağlayıcı yanıt vermedi; takvim korunuyor.");
    process.exitCode = 1;
    return;
  }
  const { matches, report } = mergeUefaCups(calendar.matches || [], fetched, today);
  for (const [competitionId, row] of Object.entries(report)) {
    console.log(`[uefa-cups] ${competitionId}: ${JSON.stringify(row)}`);
    if (row.status === "count-drop") console.log(`::warning title=${competitionId}::pencere içi maç sayısı ${row.previous} → ${row.incoming}; kısmi yanıt sayıldı, yazılmadı.`);
  }
  if (!APPLY) { console.log("Kuru koşu — dosya yazılmadı."); return; }
  const changed = JSON.stringify(matches) !== JSON.stringify(calendar.matches || []);
  const output = { ...calendar, matches, uefaCupSync: { at: now, report } };
  // Yalnızca damga değiştiyse de yazılır (12 saatlik aralık için gerekli) ama
  // içerik aynıysa `at` dışında fark yoktur; commit betiği boş farkı işlemez.
  if (!changed && calendar.uefaCupSync) {
    output.uefaCupSync = { ...calendar.uefaCupSync, at: now };
  }
  fs.writeFileSync(CALENDAR, `${JSON.stringify(output, null, 2)}\n`);
  const mirror = path.join(root, "public", "data", "fixture-calendar.json");
  if (fs.existsSync(mirror)) fs.writeFileSync(mirror, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`[uefa-cups] ${changed ? "takvim güncellendi" : "maç değişikliği yok (yalnızca eşitleme damgası)"}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`[uefa-cups] ${error.stack || error.message}`);
    process.exitCode = 1;
  });
}
