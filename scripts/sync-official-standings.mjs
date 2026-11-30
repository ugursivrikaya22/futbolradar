#!/usr/bin/env node
/**
 * PUAN DURUMU — RESMÎ VE ÜCRETSİZ KAYNAKTAN (TFF PUAN CETVELİ).
 *
 * NEDEN. Puan tablolarını yazan eski senkron ücretli bir veri servisine
 * bağlıydı; o servisin günlük koşusu 6 Kasım'dan sonra tamamlanamadı ve
 * istekler 30 Kasım'da tamamen durduruldu. data/league-standings.json'daki
 * tablolar 6 Kasım'da (Süper Lig'de 10. hafta) kaldı; maç sayfaları bu
 * dosyayı okuduğu için Beşiktaş–Galatasaray sayfası iki takımı 10 maçta
 * gösteriyordu.
 *
 * NE YAPAR. data/official-standings-sources.json'daki her lig için TFF'nin
 * herkese açık puan cetveli sayfasını indirir (ücretsiz, anahtarsız),
 * services/officialStandings.js ile ayrıştırıp denetler ve:
 *   - data/league-standings.json[<lig>] kaydını yazar (TEK KAYNAK);
 *   - Süper Lig için data/teams.json'daki puan alanlarını AYNI okumadan,
 *     aynı zaman damgasıyla yansıtır (ana sayfa ve puan sayfası üreticileri
 *     teams.json'u okuyor; iki dosya artık ayrı ayrı yaşlanamaz);
 *   - public/data/ altındaki kopyalar varsa onları da aynı içerikle yazar.
 *
 * Ücretli hiçbir servise istek ATMAZ. İndirme ya da denetim başarısız
 * olursa o ligin mevcut kaydına dokunulmaz ve çıkış kodu 0 kalır (derleme
 * kırılmaz); sayfalar 48 saat kuralıyla eski tabloyu zaten göstermez.
 *
 * KULLANIM
 *   node scripts/sync-official-standings.mjs                 (rapor, yazmaz)
 *   node scripts/sync-official-standings.mjs --apply
 *   --league=super-lig            yalnızca bir lig
 *   --from-dir=<klasör>           ağ yerine <klasör>/<lig>.html (test/çevrimdışı)
 *   --skip-unchanged-hours=N      tablo değişmediyse ve son okuma N saatten
 *                                 yeniyse dosyaya dokunma (zamanlanmış iş
 *                                 akışının gereksiz commit atmaması için)
 *   --strict                      herhangi bir lig başarısızsa çıkış kodu 1
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { buildOfficialEntry, parseTffStandings, sameTable } = require("../services/officialStandings.js");

const root = process.cwd();
const STANDINGS = path.join("data", "league-standings.json");
const TEAMS = path.join("data", "teams.json");
const SOURCES = path.join("data", "official-standings-sources.json");
const FETCH_TIMEOUT_MS = 30_000;
const USER_AGENT = "Mozilla/5.0 (compatible; FutbolRadar standings bot)";

function arg(name) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

function readJson(relative, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8")); } catch { return fallback; }
}

function writeJson(relative, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  fs.writeFileSync(path.join(root, relative), text, "utf8");
  const mirror = path.join(root, "public", relative);
  if (fs.existsSync(mirror)) fs.writeFileSync(mirror, text, "utf8");
}

/** TFF sayfaları windows-1254 (Türkçe) kodlamalı; meta etiketine güvenilmez. */
function decode(buffer) {
  const bytes = Buffer.from(buffer);
  const utf8 = bytes.toString("utf8");
  if (!utf8.includes("�")) return utf8;
  return new TextDecoder("windows-1254").decode(bytes);
}

async function download(url) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": USER_AGENT, accept: "text/html" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return decode(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
  throw lastError;
}

/**
 * teams.json'daki Süper Lig puan alanlarını resmî tablodan yansıtır.
 * Eşleşme takım kimliğiyle (providerId) yapılır; teams.json'da olmayan
 * takım eklenmez (o dosyanın takım kapsamı ayrı bir karardır).
 */
export function mirrorIntoTeams(teams, entry) {
  const byId = new Map(entry.table.map((row) => [String(row.providerId), row]));
  let touched = 0;
  const next = teams.map((team) => {
    const row = byId.get(String(team.providerId || ""));
    if (!row || team.isCurrentSuperLigTeam === false) return team;
    touched += 1;
    return {
      ...team,
      rank: row.rank,
      played: row.played,
      won: row.won,
      drawn: row.drawn,
      lost: row.lost,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      goalDifference: row.goalDifference,
      average: row.goalDifference,
      points: row.points,
      standingsSource: entry.source,
      lastStandingsSyncedAt: entry.updatedAt
    };
  });
  return { teams: next, touched };
}

export async function syncOfficialStandings({ apply = false, only = null, fromDir = null, skipUnchangedHours = null, now = () => new Date(), log = console.log } = {}) {
  const sources = readJson(SOURCES, { leagues: {} });
  const store = readJson(STANDINGS, {});
  const results = [];
  let changed = false;

  for (const [id, config] of Object.entries(sources.leagues || {})) {
    if (only && id !== only) continue;
    const previous = store[id] || null;
    let html;
    try {
      html = fromDir ? fs.readFileSync(path.join(fromDir, `${id}.html`), "utf8") : await download(config.url);
    } catch (error) {
      log(`[official-standings] ${id}: indirilemedi (${error && error.message}); mevcut kayıt korunuyor (${previous && previous.updatedAt}).`);
      results.push({ id, status: "fetch-failed" });
      continue;
    }
    const fetchedAt = now().toISOString();
    const { problems, entry } = buildOfficialEntry(parseTffStandings(html), config, previous, fetchedAt);
    if (problems.length) {
      log(`[official-standings] ${id}: denetimden geçmedi, yazılmadı:\n  ${problems.join("\n  ")}`);
      results.push({ id, status: "invalid", problems });
      continue;
    }
    const unchanged = sameTable(previous, entry);
    const previousAt = Date.parse((previous && previous.updatedAt) || "");
    if (unchanged && skipUnchangedHours !== null && Number.isFinite(previousAt) && now().getTime() - previousAt < skipUnchangedHours * 3600_000) {
      log(`[official-standings] ${id}: tablo değişmedi, son okuma ${previous.updatedAt}; dokunulmadı.`);
      results.push({ id, status: "unchanged" });
      continue;
    }
    store[id] = entry;
    changed = true;
    const leader = entry.table[0];
    log(`[official-standings] ${id}: ${entry.table.length} takım, lider ${leader.team} (${leader.played} maç, ${leader.points} P)${unchanged ? ", tablo aynı (damga yenilendi)" : ""}.`);
    results.push({ id, status: unchanged ? "refreshed" : "updated", entry });
  }

  if (!changed) return { results, written: false };
  if (!apply) {
    log("[official-standings] --apply verilmedi; dosyalar yazılmadı.");
    return { results, written: false };
  }
  writeJson(STANDINGS, store);
  const superLig = results.find((result) => result.id === "super-lig" && result.entry);
  if (superLig) {
    const teams = readJson(TEAMS, null);
    if (Array.isArray(teams)) {
      const mirrored = mirrorIntoTeams(teams, superLig.entry);
      writeJson(TEAMS, mirrored.teams);
      log(`[official-standings] teams.json: ${mirrored.touched} takımın puan alanları aynı tablodan yazıldı.`);
    }
  }
  log("[official-standings] league-standings.json yazıldı.");
  return { results, written: true };
}

async function main() {
  const skip = arg("skip-unchanged-hours");
  const { results } = await syncOfficialStandings({
    apply: process.argv.includes("--apply"),
    only: arg("league"),
    fromDir: arg("from-dir"),
    skipUnchangedHours: skip === null ? null : Number(skip)
  });
  const failed = results.filter((result) => result.status === "fetch-failed" || result.status === "invalid");
  if (failed.length && process.argv.includes("--strict")) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.warn(`[official-standings] beklenmeyen hata, mevcut tablolar korunuyor: ${error && error.message}`);
    if (process.argv.includes("--strict")) process.exitCode = 1;
  });
}
