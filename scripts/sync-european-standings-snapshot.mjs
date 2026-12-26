#!/usr/bin/env node
/**
 * AVRUPA PUAN DURUMU — SABİT KOPYA (arama motorlarının ilk okuduğu HTML).
 *
 * Sayfayı açan ziyaretçi tabloyu /api/standings'ten güncel görüyordu; sabit
 * HTML ise data/league-standings.json'dan üretiliyor ve 6 Kasım 2026'da
 * kalmıştı. Bu betik günde bir kez sitenin KENDİ canlı ucunu okur ve yalnızca
 * sayıları o dosyaya işler. Anahtar kullanmaz. (Uç, önbelleği boşsa kendi
 * veri kaynağına yarışma başına en fazla bir istek atar: günde en çok 8.)
 *
 * Bir yarışma ancak şu şartlarda yazılır: takım kimlikleri depodakiyle
 * birebir aynı, sezon aynı, tablo aritmetiği tutarlı (standingsIntegrity),
 * hiçbir takımın maç sayısı geriye gitmiyor, veri bayat işaretli değil.
 * Aksi hâlde o yarışmanın eski kaydı aynen kalır.
 *
 *   node scripts/sync-european-standings-snapshot.mjs           (rapor)
 *   node scripts/sync-european-standings-snapshot.mjs --apply
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { checkStandings } = require("../services/standingsIntegrity.js");

export const COMPETITIONS = Object.freeze([
  "premier-league", "la-liga", "serie-a", "bundesliga", "ligue-1",
  "sampiyonlar-ligi", "avrupa-ligi", "konferans-ligi"
]);
const ENDPOINT = "https://www.futbolradar.com/api/standings";
const NUMBERS = ["rank", "played", "won", "drawn", "lost", "goalsFor", "goalsAgainst", "goalDifference", "points"];

/** @returns {{entry?: object, reason?: string}} yeni kayıt ya da red nedeni */
export function buildSnapshot(previous, response) {
  const old = previous && Array.isArray(previous.table) ? previous.table : [];
  const rows = response && response.ok === true && Array.isArray(response.data) ? response.data : [];
  if (!old.length) return { reason: "depoda önceki tablo yok" };
  if (response && response.meta && response.meta.degraded) return { reason: "canlı uç yedek veri döndürdü" };
  if (rows.length !== old.length) return { reason: `takım sayısı ${rows.length}, beklenen ${old.length}` };
  const incoming = new Map(rows.map((row) => [String(row.id), row]));
  if (incoming.size !== old.length || old.some((row) => !incoming.has(String(row.id)))) return { reason: "takım kimlikleri tutmuyor" };
  if (rows.some((row) => String(row.season) !== String(previous.season))) return { reason: "sezon farklı" };
  if (rows.some((row) => NUMBERS.some((key) => !Number.isInteger(row[key])))) return { reason: "eksik sayı" };
  const violations = checkStandings(rows);
  if (violations.length) return { reason: violations[0] };
  const updatedAt = String(response.updatedAt || "");
  if (!(Date.parse(updatedAt) > Date.parse(previous.updatedAt || 0))) return { reason: "veri depodakinden yeni değil" };
  if (old.some((row) => incoming.get(String(row.id)).played < Number(row.played))) return { reason: "maç sayısı geriye gitmiş" };

  const table = old.map((row) => {
    const next = incoming.get(String(row.id));
    const numbers = Object.fromEntries(NUMBERS.map((key) => [key, next[key]]));
    const form = Array.isArray(next.form) && next.form.length ? next.form : row.form;
    return { ...row, ...numbers, average: next.goalDifference, form, fetchedAt: updatedAt, staleAfter: next.staleAfter || row.staleAfter };
  }).sort((a, b) => a.rank - b.rank);
  const same = old.every((row) => NUMBERS.every((key) => row[key] === incoming.get(String(row.id))[key]));
  // Tablo değişmediyse damga günde bir yenilenir; yoksa "güncelleniyor" uyarısı çıkar.
  const { source, sourceUrl, ...rest } = previous;
  return { entry: { ...rest, updatedAt, table }, same };
}

async function getJson(url) {
  const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const apply = process.argv.includes("--apply");
  const file = path.join(process.cwd(), "data", "league-standings.json");
  const store = JSON.parse(fs.readFileSync(file, "utf8"));
  let written = 0;
  for (const id of COMPETITIONS) {
    let result;
    try { result = buildSnapshot(store[id], await getJson(`${ENDPOINT}?league=${id}`)); } catch (error) { result = { reason: error.message }; }
    if (!result.entry) { console.log(`::warning title=Puan durumu::${id} yazılmadı: ${result.reason}`); continue; }
    store[id] = result.entry;
    written += 1;
    const top = result.entry.table[0];
    console.log(`  ✓ ${id}: ${result.entry.table.length} takım, lider ${top.name} ${top.points}p/${top.played}m${result.same ? " (değişiklik yok)" : ""}`);
  }
  if (!written) { console.error("Hiçbir tablo yenilenemedi; dosya korunuyor."); process.exitCode = 1; return; }
  if (!apply) { console.log("Kuru koşu — dosya yazılmadı."); return; }
  const body = `${JSON.stringify(store, null, 2)}\n`;
  fs.writeFileSync(file, body);
  fs.writeFileSync(path.join(process.cwd(), "public", "data", "league-standings.json"), body);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
