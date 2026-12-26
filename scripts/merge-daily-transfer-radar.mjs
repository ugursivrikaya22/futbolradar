#!/usr/bin/env node
/**
 * Günlük SEO dalındaki (seo/daily-YYYY-AA-GG) YENİ transfer radarı kayıtlarını
 * main'deki data/transfer-radar.json'a ekler. Site sahibinin onayı (26 Aralık
 * 2026): radar verisi testler geçince ayrıca sorulmadan yayına girer. Günlük
 * dalın geri kalanı (Tarihte Bugün, katsayılar…) bu işin kapsamında DEĞİL.
 *
 *  • Yalnızca main'de olmayan kimlikler eklenir; main'de elle düzeltilmiş
 *    kaydın üstüne yazılmaz. `retiredIds` listesindekiler geri gelmez.
 *  • Kaynağı beyaz listede olmayan, alanı eksik ya da tarihi hatalı kayıt atlanır.
 *  • Metninde resmî açıklamanın beklendiği yazan "reported" kayıt yayımlanmaz:
 *    tamamlanmış transfer gibi okunurdu. Uyarı basılır, elle ele alınır.
 *
 * Kullanım: node scripts/merge-daily-transfer-radar.mjs <gunluk-dal.json> [--apply]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { hostOf, isAllowedSourceHost } = require("../services/sourceLinks.js");
const TARGET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "transfer-radar.json");
const TEXT_FIELDS = ["headlineTr", "headlineEn", "textTr", "textEn", "sourceName", "sourceUrl"];
const DIRECTIONS = new Set(["in", "out", "stay"]);
const AWAITING = /resm[iî] (?:açıklama|imza)[^.]*(?:beklen|gelmedi|yapılmadı)|henüz resm[iî]|prensip(?:te)? anlaş/iu;

function rejectReason(item, { leagues, teams, today }) {
  if (!/^[a-z0-9-]{5,160}$/.test(String(item && item.id || ""))) return "kimlik biçimi";
  if (!leagues.has(item.league)) return `lig: ${item.league}`;
  if (!["claim", "reported"].includes(item.status)) return `durum: ${item.status}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || "")) || Number.isNaN(Date.parse(item.date)) || item.date > today) return `tarih: ${item.date}`;
  const missing = TEXT_FIELDS.find((field) => typeof item[field] !== "string" || !item[field].trim());
  if (missing) return `alan eksik: ${missing}`;
  if (!/^https:\/\//.test(item.sourceUrl) || !isAllowedSourceHost(hostOf(item.sourceUrl))) return `beyaz liste dışı kaynak: ${item.sourceUrl}`;
  if (item.moves !== undefined && !(Array.isArray(item.moves) && item.moves.every((m) => m && teams.has(m.team) && DIRECTIONS.has(m.direction) && String(m.player || "").trim()))) return "moves alanı";
  if (item.status === "reported" && AWAITING.test(item.textTr)) return "resmî açıklama bekleniyor ama kesin yazılmış";
  return null;
}

export function mergeRadar(current, daily, today) {
  const known = new Set([...current.items.map((item) => item.id), ...(current.retiredIds || [])]);
  const context = {
    leagues: new Set(current.leagues.map((league) => league.id)),
    teams: new Set((current.teams || []).map((team) => team.id)),
    today
  };
  const added = [];
  const skipped = [];
  for (const item of Array.isArray(daily && daily.items) ? daily.items : []) {
    if (!item || known.has(item.id)) continue;
    const reason = rejectReason(item, context);
    if (reason) skipped.push({ id: item.id, reason });
    else { added.push(item); known.add(item.id); }
  }
  if (!added.length) return { data: current, added, skipped };
  added.sort((left, right) => right.date.localeCompare(left.date));
  return { data: { ...current, dateModified: today, items: [...added, ...current.items] }, added, skipped };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const source = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!source) { console.error("Günlük dalın transfer-radar.json yolu gerekli."); process.exit(2); }
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
  const result = mergeRadar(JSON.parse(fs.readFileSync(TARGET, "utf8")), JSON.parse(fs.readFileSync(source, "utf8")), today);
  for (const row of result.skipped) console.log(`::warning title=Transfer Radarı kaydı atlandı::${row.id} — ${row.reason}`);
  console.log(`[transfer-radar] ${result.added.length} yeni kayıt, ${result.skipped.length} atlandı.`);
  if (process.argv.includes("--apply") && result.added.length) fs.writeFileSync(TARGET, `${JSON.stringify(result.data, null, 2)}\n`, "utf8");
}
