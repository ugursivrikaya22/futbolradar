#!/usr/bin/env node
/**
 * YAYIN KANALI TARAMASI — ELLE / YEREL ÇALIŞTIRMA.
 *
 * Üretimde tarama Vercel cron'unda (`/api/broadcast-watch`, 10 dk'da bir)
 * koşar ve sonucu Supabase veri eserine yazar (bkz. server/broadcastWatchRoute.js).
 * Bu betik AYNI servisi (services/broadcastWatch.js) yerel veriyle çalıştırır:
 * teşhis, yerel deneme ve saatlik güncelleme hattı için.
 *
 * TAHMİN ETMEZ, DOĞRULAR: kanal ancak yayıncının kendi akışında ya da
 * tarihli basın programında maçın kendisi (iki takım + başlama saati)
 * bulunursa yazılır; iki ayrı kaynak aynı kanalı söylerse "doğrulanmış",
 * tek kaynak söylerse "doğrulanmamış" olarak işaretlenir.
 *
 * Kullanım:
 *   node scripts/scan-broadcast-schedule.mjs                 (kuru koşu: bugün, zaman aralıklarıyla)
 *   node scripts/scan-broadcast-schedule.mjs --full --days=2 (bugün+yarın, aralıklara bakmadan)
 *   node scripts/scan-broadcast-schedule.mjs --apply [--full] [--days=N]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { runBroadcastWatch } = require("../services/broadcastWatch.js");
const { manualRecords } = require("../services/broadcastSchedule.js");
const { istanbulDayOffset } = require("../services/broadcastSchedule.js");
const { createFetchText } = require("../services/broadcastFetch.js");

const OUTPUT = path.join(root, "data", "broadcast-schedule.json");
const LOG_OUTPUT = path.join(root, "data", "broadcast-watch-log.json");
const apply = process.argv.includes("--apply");
const full = process.argv.includes("--full");
const daysArg = process.argv.find((arg) => arg.startsWith("--days="));
const DAY_COUNT = Math.max(1, Math.min(7, Number(daysArg ? daysArg.split("=")[1] : 1) || 1));

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

function allMatches() {
  const calendar = readJson(path.join(root, "data", "fixture-calendar.json"), {});
  const fromCalendar = Array.isArray(calendar.matches) ? calendar.matches : (Array.isArray(calendar) ? calendar : []);
  const curated = readJson(path.join(root, "data", "matches.json"), []);
  const fromCurated = Array.isArray(curated) ? curated : (curated.matches || []);
  return [...fromCalendar, ...fromCurated];
}

const fetchText = createFetchText();

async function main() {
  const days = Array.from({ length: DAY_COUNT }, (_, i) => istanbulDayOffset(i));
  const result = await runBroadcastWatch({
    now: new Date(),
    matches: allMatches(),
    state: readJson(OUTPUT, {}),
    manualRecords: manualRecords(),
    log: readJson(LOG_OUTPUT, { entries: [] }).entries || [],
    fetchText,
    mode: full ? "full" : "auto",
    days
  });
  for (const entry of result.entries) {
    console.log(`[broadcast-scan] ${entry.date} ${entry.kickoff || ""} ${entry.match} · ${entry.source}: ${entry.result}${entry.channels && entry.channels.length ? ` (${entry.channels.join(", ")})` : ""}${entry.reason ? ` — ${entry.reason}` : ""}`);
  }
  console.log(`[broadcast-scan] özet: ${JSON.stringify(result.summary)}`);
  for (const alert of result.alerts) console.log(`[broadcast-scan] BİLDİRİM: ${alert.kickoff} ${alert.match} — kanal hâlâ yok`);
  if (!apply) { console.log("[broadcast-scan] kuru koşu — dosya yazılmadı (--apply ile yazar)."); return; }
  fs.writeFileSync(OUTPUT, `${JSON.stringify(result.state, null, 2)}\n`, "utf8");
  fs.writeFileSync(LOG_OUTPUT, `${JSON.stringify({ _comment: "Yayın izleyicisinin deneme kütüğü (son 3 gün). services/broadcastWatch.js yazar.", entries: result.log }, null, 2)}\n`, "utf8");
  console.log(`[broadcast-scan] yazıldı: ${path.relative(root, OUTPUT)}, ${path.relative(root, LOG_OUTPUT)}`);
}

main().catch((error) => {
  console.error(`[broadcast-scan] koşu düştü: ${(error && error.message) || error}`);
  // TARAMA DÜŞERSE SİTE DÜŞMEZ: çıktı dosyası olduğu gibi kalır.
  process.exitCode = 0;
});
