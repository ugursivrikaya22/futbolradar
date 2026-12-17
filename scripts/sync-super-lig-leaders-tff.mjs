#!/usr/bin/env node
/**
 * SÜPER LİG GOL KRALLIĞI — TFF'DEN (ücretsiz resmî kaynak).
 *
 * Ücretli sağlayıcıya HİÇBİR istek atmaz. tff.org gol krallığı sayfasını
 * (pageID=821) okur ve data/league-leaders.json içindeki `topScorers`
 * listesini yazar. Kurallar services/superLigTffLeaders.js başlığında.
 * Asist krallığı için kaynak yok: liste korunur, "güncellenmiyor" olarak
 * işaretlenir; asist tahmin edilmez.
 *
 * TFF'ye ulaşılamazsa ya da denetim geçmezse DOSYAYA DOKUNULMAZ (çıkış 0).
 * `freshness.validUntil` yenilenmediği için süre dolunca sayfalar
 * "güncelleniyor" notunu ve son güncelleme zamanını gösterir.
 *
 * KULLANIM
 *   node scripts/sync-super-lig-leaders-tff.mjs            (kuru koşu)
 *   node scripts/sync-super-lig-leaders-tff.mjs --apply
 *   --strict                denetim/ağ hatasında çıkış kodu 1
 *   --min-refresh-hours=N   içerik aynıysa ve son doğrulama N saatten yeniyse yazma
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const tff = require("../services/tffSource.js");
const { buildLeagueLeaders, leadersMateriallyDifferent } = require("../services/superLigTffLeaders.js");

const root = process.cwd();
const OUT = path.join(root, "data", "league-leaders.json");
const PUBLIC_OUT = path.join(root, "public", "data", "league-leaders.json");

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
}

export async function synchronize({ previous, players, fixtures, aliases = {}, fetchPage = tff.fetchTffPage, now = Date.now() }) {
  const rows = tff.parseTopScorers(await fetchPage(tff.superLigTopScorersUrl()));
  return buildLeagueLeaders({ rows, previous, players, fixtures, aliases, now });
}

async function main() {
  const apply = process.argv.includes("--apply");
  const strict = process.argv.includes("--strict");
  const previous = readJson(OUT, {});
  let result;
  try {
    result = await synchronize({
      previous,
      players: readJson(path.join(root, "data", "players.json"), []),
      fixtures: readJson(path.join(root, "data", "super-lig-fixtures.json"), null),
      aliases: readJson(path.join(root, "data", "tff-player-aliases.json"), { aliases: {} }).aliases || {}
    });
  } catch (error) {
    console.warn(`[tff-gol-kralligi] TFF okunamadı, dosyaya dokunulmadı: ${error.message}`);
    if (strict) process.exitCode = 1;
    return;
  }
  if (!result.ok) {
    console.warn(`[tff-gol-kralligi] denetim geçmedi, dosyaya dokunulmadı:\n  ${result.problems.join("\n  ")}`);
    if (strict) process.exitCode = 1;
    return;
  }

  const { summary } = result;
  console.log(`[tff-gol-kralligi] ${summary.rows} satır; siteye bağlanan ${summary.linked}, bağlantısız ${summary.unlinked}`);
  console.log(summary.consistency.checked
    ? `[tff-gol-kralligi] maç sonuçlarıyla tutarlı: ${summary.consistency.teams} takım; kendi kalesine gol payı ${summary.consistency.ownGoalsImplied}`
    : "[tff-gol-kralligi] maç sonuçlarıyla tutarlılık denetlenemedi (fikstür kaydı TFF'den taze değil)");
  for (const item of summary.differences) console.log(`[tff-gol-kralligi] FARK (TFF esas alındı): ${item.player} (${item.team}) TFF ${item.tff} ≠ önceki kayıt ${item.previous}`);
  for (const row of result.doc.topScorers.slice(0, 5)) console.log(`  ${row.rank}. ${row.name} (${row.team}) ${row.goals}`);

  const changed = leadersMateriallyDifferent(previous, result.doc);
  const minRefreshArg = process.argv.find((arg) => arg.startsWith("--min-refresh-hours="));
  const minRefreshMs = minRefreshArg ? Number(minRefreshArg.split("=")[1]) * 3600000 : 0;
  const lastVerified = Date.parse((previous.source === "tff" && previous.updatedAt) || "");
  if (apply && !changed && minRefreshMs > 0 && Number.isFinite(lastVerified) && Date.now() - lastVerified < minRefreshMs) {
    console.log("[tff-gol-kralligi] içerik aynı ve son doğrulama yeni; dosya yeniden yazılmadı.");
    return;
  }
  if (!apply) { console.log(`[tff-gol-kralligi] --apply verilmedi, dosya değiştirilmedi (içerik ${changed ? "değişecekti" : "aynı"}).`); return; }
  atomicWrite(OUT, result.doc);
  if (fs.existsSync(path.dirname(PUBLIC_OUT))) atomicWrite(PUBLIC_OUT, result.doc);
  console.log(`[tff-gol-kralligi] league-leaders.json yazıldı (${changed ? "içerik değişti" : "yalnızca doğrulama zamanı yenilendi"}).`);
  console.log(`FUTBOLRADAR_STEP_SUMMARY ${JSON.stringify({ source: "tff", checked: summary.rows, updated: changed ? 1 : 0, errors: [] })}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.warn(`[tff-gol-kralligi] beklenmeyen hata, dosyaya dokunulmadı: ${error.message}`);
    if (process.argv.includes("--strict")) process.exitCode = 1;
  });
}
