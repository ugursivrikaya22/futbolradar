#!/usr/bin/env node
/**
 * SÜPER LİG FİKSTÜRÜ VE MAÇ SONUÇLARI — TFF'DEN (ücretsiz resmî kaynak).
 *
 * Ücretli sağlayıcıya HİÇBİR istek atmaz. tff.org'un herkese açık Süper Lig
 * sayfasını (pageID=198) ve gerekirse birkaç haftalık görünümü okur;
 * data/super-lig-fixtures.json'a maç tarih/saatlerini ve BİTMİŞ maçların
 * skorlarını yazar. Kurallar services/superLigTffFixtures.js başlığında:
 * tahmin yok, canlı maç skoru yazılmaz, sonuçlar TFF puan cetveliyle
 * tutmuyorsa yazılmaz, ikinci kaynakla fark varsa TFF esas alınır.
 *
 * TFF'ye ulaşılamazsa ya da denetim geçmezse DOSYAYA DOKUNULMAZ ve çıkış
 * kodu 0'dır (derlemeyi kırmaz). Dosyanın `freshness.validUntil` alanı
 * yenilenmediği için süre dolunca sayfa "güncelleniyor" notunu ve son
 * güncelleme zamanını gösterir — eski veri taze gibi sunulmaz.
 *
 * KULLANIM
 *   node scripts/sync-super-lig-fixtures-tff.mjs            (kuru koşu, rapor)
 *   node scripts/sync-super-lig-fixtures-tff.mjs --apply
 *   --strict   denetim/ağ hatasında çıkış kodu 1 (CI iş akışı için)
 *   --min-refresh-hours=N   içerik değişmediyse ve son doğrulama N saatten
 *              yeniyse dosyayı yeniden yazma (zamanlanmış iş her koşuda
 *              yalnızca zaman damgası için commit atmasın).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const tff = require("../services/tffSource.js");
const { buildFixtureUpdate, weeksToFetch } = require("../services/superLigTffFixtures.js");

const root = process.cwd();
const FIXTURES = path.join(root, "data", "super-lig-fixtures.json");
const PUBLIC_FIXTURES = path.join(root, "public", "data", "super-lig-fixtures.json");
const REQUEST_GAP_MS = 1500;
const MAX_WEEK_PAGES = 6;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * İkinci kaynak: depoda TFF'den BAĞIMSIZ duran skor kayıtları.
 * (a) data/matches.json — elle, haber kaynaklarıyla doğrulanmış maçlar;
 * (b) data/fixture-calendar.json — önceki takvim kaydındaki bitmiş maçlar.
 * Ağ isteği yok; yalnızca karşılaştırma için okunur.
 */
export function readSecondSource(rootDir = root) {
  const rows = [];
  const matches = readJson(path.join(rootDir, "data", "matches.json"), []);
  for (const match of Array.isArray(matches) ? matches : (matches.matches || [])) {
    if (match && match.competitionId === "super-lig" && String(match.status).toUpperCase() === "FINISHED" && match.score) {
      rows.push({ homeTeam: match.homeTeam, awayTeam: match.awayTeam, score: match.score, source: "elle doğrulanmış maç kaydı" });
    }
  }
  const calendar = readJson(path.join(rootDir, "data", "fixture-calendar.json"), { matches: [] });
  for (const match of Array.isArray(calendar.matches) ? calendar.matches : []) {
    if (match && match.competitionId === "super-lig" && String(match.status).toUpperCase() === "FINISHED" && match.score) {
      rows.push({ homeTeam: match.homeTeam, awayTeam: match.awayTeam, score: match.score, source: "önceki takvim kaydı" });
    }
  }
  return rows;
}

/** Zaman damgaları dışında belge değişti mi? */
export function materiallyDifferent(previous, next) {
  const strip = (doc) => JSON.stringify({ ...doc, lastVerifiedAt: null, freshness: null, crossCheck: { ...(doc.crossCheck || {}), checkedAt: null } });
  return strip(previous) !== strip(next);
}

export async function synchronize({ fixtures, fetchPage = tff.fetchTffPage, now = Date.now(), secondSource = [], gapMs = REQUEST_GAP_MS, log = console.log }) {
  const mainHtml = await fetchPage(tff.superLigPageUrl());
  const seasonList = tff.parseSeasonFixtureList(mainHtml);
  const standings = tff.parseStandings(mainHtml);
  const roundOf = new Map(seasonList.map((match) => [String(match.tffMatchId), match.round]));
  const weekRows = tff.parseWeekFixtures(mainHtml);
  const knownWeeks = [...new Set(weekRows.map((row) => roundOf.get(String(row.tffMatchId))).filter(Boolean))];

  const wanted = weeksToFetch({ fixtures, seasonList, knownWeeks, limit: MAX_WEEK_PAGES });
  for (const week of wanted) {
    await sleep(gapMs);
    try {
      const rows = tff.parseWeekFixtures(await fetchPage(tff.superLigPageUrl(week)));
      // Sayfa istenen haftayı göstermiyorsa (parametre yok sayıldıysa) kullanılmaz.
      const valid = rows.filter((row) => roundOf.get(String(row.tffMatchId)) === week);
      weekRows.push(...valid);
      log(`[tff-fikstur] ${week}. hafta: ${valid.length} maç satırı`);
    } catch (error) {
      log(`[tff-fikstur] ${week}. hafta okunamadı: ${error.message}`);
    }
  }
  return buildFixtureUpdate({ fixtures, seasonList, weekRows, standings, secondSource, now });
}

async function main() {
  const apply = process.argv.includes("--apply");
  const strict = process.argv.includes("--strict");
  const fixtures = readJson(FIXTURES, null);
  let result;
  try {
    result = await synchronize({ fixtures, secondSource: readSecondSource() });
  } catch (error) {
    console.warn(`[tff-fikstur] TFF okunamadı, dosyaya dokunulmadı: ${error.message}`);
    if (strict) process.exitCode = 1;
    return;
  }

  const { summary } = result;
  if (!result.ok) {
    console.warn(`[tff-fikstur] denetim geçmedi, dosyaya dokunulmadı:\n  ${result.problems.join("\n  ")}`);
    if (strict) process.exitCode = 1;
    return;
  }
  console.log(`[tff-fikstur] TFF maç: ${summary.tffMatches}, bitmiş: ${summary.finished}, yeni/değişen sonuç: ${summary.resultsWritten}, yeni/değişen tarih: ${summary.datesWritten}`);
  if (summary.liveWindow.length) console.log(`[tff-fikstur] canlı pencerede, yazılmadı: ${summary.liveWindow.join("; ")}`);
  if (summary.scoreWithoutKickoff.length) console.log(`[tff-fikstur] başlama saati bilinmediği için yazılmadı: ${summary.scoreWithoutKickoff.join("; ")}`);
  for (const change of summary.kickoffChanges) console.log(`[tff-fikstur] saat değişti (TFF esas): ${change.round}. hafta ${change.match} ${change.from} → ${change.to}`);
  for (const change of summary.resultsCorrected) console.log(`[tff-fikstur] skor düzeltildi (TFF esas): ${change.round}. hafta ${change.match} ${change.from} → ${change.to}`);
  const cross = summary.crossCheck;
  console.log(`[tff-fikstur] cetvel denetimi: ${summary.standingsCheck.comparedTeams} takım tuttu; ikinci kaynak: ${cross.compared} maç karşılaştırıldı, ${cross.agreed} aynı, ${cross.mismatches.length} farklı, ${cross.notCovered} maç ikinci kaynakta yok`);
  for (const item of cross.mismatches) console.log(`[tff-fikstur] FARK (TFF esas alındı): ${item.round}. hafta ${item.match} TFF ${item.tff} ≠ ${item.otherSource} ${item.other}`);

  const changed = materiallyDifferent(fixtures, result.doc);
  const minRefreshArg = process.argv.find((arg) => arg.startsWith("--min-refresh-hours="));
  const minRefreshMs = minRefreshArg ? Number(minRefreshArg.split("=")[1]) * 3600000 : 0;
  const lastVerified = Date.parse((fixtures && fixtures.lastVerifiedAt) || "");
  if (apply && !changed && minRefreshMs > 0 && Number.isFinite(lastVerified) && Date.now() - lastVerified < minRefreshMs) {
    console.log("[tff-fikstur] içerik aynı ve son doğrulama yeni; dosya yeniden yazılmadı.");
    return;
  }
  if (!apply) { console.log(`[tff-fikstur] --apply verilmedi, dosya değiştirilmedi (içerik ${changed ? "değişecekti" : "aynı"}).`); return; }
  atomicWrite(FIXTURES, result.doc);
  if (fs.existsSync(path.dirname(PUBLIC_FIXTURES))) atomicWrite(PUBLIC_FIXTURES, result.doc);
  console.log(`[tff-fikstur] super-lig-fixtures.json yazıldı (${changed ? "içerik değişti" : "yalnızca doğrulama zamanı yenilendi"}).`);
  console.log(`FUTBOLRADAR_STEP_SUMMARY ${JSON.stringify({ source: "tff", checked: summary.tffMatches, updated: summary.resultsWritten + summary.datesWritten, errors: [] })}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.warn(`[tff-fikstur] beklenmeyen hata, dosyaya dokunulmadı: ${error.message}`);
    if (process.argv.includes("--strict")) process.exitCode = 1;
  });
}
