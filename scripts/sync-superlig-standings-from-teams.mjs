#!/usr/bin/env node
/**
 * SÜPER LİG PUAN DURUMU — data/teams.json'DAN, AĞ İSTEĞİ OLMADAN.
 *
 * Puan sayfaları data/league-standings.json'u okur. O dosyayı yazan
 * sync-league-standings.mjs yalnızca günlük full koşuda API-Football'a
 * gidiyor; full koşu başarısız olunca tablo 6 Kasım'da (10. hafta) kaldı.
 * Aynı sırada data/teams.json, saatlik sync-standings.mjs ile güncel puan
 * durumunu taşıyordu (12-13 maç): site iki farklı tablo gösteriyordu.
 *
 * Bu betik HİÇBİR sağlayıcıya istek atmaz. Depoda zaten bulunan
 * data/teams.json satırlarından league-standings.json["super-lig"]
 * tablosunu yeniden kurar. Yalnızca teams.json daha yeniyse ve her satır
 * kendi içinde tutarlıysa (G+B+M = O, 3G+B = P, A-Y = AV) yazar; aksi
 * hâlde dosyaya dokunmaz.
 *
 * KULLANIM
 *   node scripts/sync-superlig-standings-from-teams.mjs          (yalnızca rapor)
 *   node scripts/sync-superlig-standings-from-teams.mjs --apply
 *   (--strict: tutarsız veride çıkış kodu 1)
 *
 * `npm run build` başında çalışır; puan sayfası üreticileri (postbuild)
 * böylece teams.json ile aynı tabloyu görür.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.cwd();
const apply = process.argv.includes("--apply");
const TEAMS = path.join(root, "data", "teams.json");
const OUT = path.join(root, "data", "league-standings.json");
const PUBLIC_OUT = path.join(root, "public", "data", "league-standings.json");
const LEAGUE_KEY = "super-lig";

const FORM = { G: "W", B: "D", M: "L", W: "W", D: "D", L: "L" };

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formLetter(item) {
  const raw = item && typeof item === "object" ? item.label || item.result : item;
  const key = String(raw || "").trim().toUpperCase();
  if (FORM[key]) return FORM[key];
  if (key === "WIN") return "W";
  if (key === "DRAW") return "D";
  if (key === "LOSS") return "L";
  return null;
}

export function buildSuperLigTable(teams, previous) {
  const list = (Array.isArray(teams) ? teams : (teams && teams.teams) || [])
    .filter((team) => team.league === "Süper Lig" && team.isCurrentSuperLigTeam !== false);
  const problems = [];
  const prevRows = new Map(((previous && previous.table) || []).map((row) => [String(row.providerId || row.id), row]));

  const rows = list.map((team) => {
    const v = {
      rank: num(team.rank), played: num(team.played), won: num(team.won), drawn: num(team.drawn), lost: num(team.lost),
      goalsFor: num(team.goalsFor), goalsAgainst: num(team.goalsAgainst), goalDifference: num(team.goalDifference), points: num(team.points)
    };
    for (const [key, value] of Object.entries(v)) if (value === null) problems.push(`${team.name}: ${key} yok`);
    if (v.won + v.drawn + v.lost !== v.played) problems.push(`${team.name}: G+B+M (${v.won + v.drawn + v.lost}) ≠ O (${v.played})`);
    if (v.won * 3 + v.drawn !== v.points) problems.push(`${team.name}: 3G+B (${v.won * 3 + v.drawn}) ≠ P (${v.points})`);
    if (v.goalsFor - v.goalsAgainst !== v.goalDifference) problems.push(`${team.name}: A-Y ≠ AV`);

    const providerId = team.providerId ? String(team.providerId) : null;
    const prev = (providerId && prevRows.get(providerId)) || {};
    const form = (Array.isArray(team.form) ? team.form : []).map(formLetter).filter(Boolean);
    const fetchedAt = team.lastStandingsSyncedAt || null;
    return {
      id: providerId || team.id,
      providerId,
      rank: v.rank,
      team: team.name,
      name: team.name,
      logo: prev.logo || (providerId ? `https://media.api-sports.io/football/teams/${providerId}.png` : null),
      league: "Süper Lig",
      played: v.played,
      won: v.won,
      drawn: v.drawn,
      lost: v.lost,
      goalsFor: v.goalsFor,
      goalsAgainst: v.goalsAgainst,
      goalDifference: v.goalDifference,
      points: v.points,
      average: v.goalDifference,
      momentum: null,
      formScore: null,
      form,
      source: team.standingsSource === "tff" ? "tff" : (prev.source || "api-football"),
      season: team.standingsSeason ? String(team.standingsSeason).slice(0, 4) : (prev.season || null),
      leagueId: prev.leagueId || "203",
      providerName: team.standingsSource === "tff" ? "TFF" : (prev.providerName || "api-football"),
      fetchedAt,
      staleAfter: fetchedAt ? new Date(Date.parse(fetchedAt) + 60 * 60 * 1000).toISOString() : null,
      dataStatus: team.standingsSource === "tff" ? "official" : "provider",
      needsReview: false,
      resource: "standings",
      derivedFrom: "data/teams.json"
    };
  }).sort((a, b) => a.rank - b.rank);

  const ranks = rows.map((row) => row.rank);
  if (new Set(ranks).size !== rows.length || Math.min(...ranks) !== 1 || Math.max(...ranks) !== rows.length) {
    problems.push(`sıra numaraları 1..${rows.length} değil: ${ranks.join(",")}`);
  }
  if (rows.length !== 18) problems.push(`takım sayısı 18 değil: ${rows.length}`);

  const updatedAt = rows.map((row) => row.fetchedAt).filter(Boolean).sort().at(-1) || null;
  return { problems, entry: { league: "Süper Lig", season: previous && previous.season || "2026", updatedAt, table: rows } };
}

function main() {
  const teams = JSON.parse(fs.readFileSync(TEAMS, "utf8"));
  const doc = JSON.parse(fs.readFileSync(OUT, "utf8"));
  const previous = doc[LEAGUE_KEY];
  const { problems, entry } = buildSuperLigTable(teams, previous);

  console.log(`[superlig-standings] mevcut tablo: ${previous && previous.updatedAt} → teams.json: ${entry.updatedAt}`);
  if (problems.length) {
    // Derlemeyi kırmaz: mevcut tablo olduğu gibi kalır, sorun günlüğe yazılır.
    console.warn(`[superlig-standings] tutarsız veri, dosyaya dokunulmadı:\n  ${problems.join("\n  ")}`);
    if (process.argv.includes("--strict")) process.exitCode = 1;
    return;
  }
  if (previous && previous.updatedAt && entry.updatedAt && Date.parse(entry.updatedAt) <= Date.parse(previous.updatedAt)) {
    console.log("[superlig-standings] teams.json daha yeni değil; değişiklik yok.");
    return;
  }
  for (const row of entry.table) {
    console.log(`  ${String(row.rank).padStart(2)} ${row.team.padEnd(22)} O${row.played} P${row.points} AV${row.goalDifference}`);
  }
  if (!apply) { console.log("[superlig-standings] --apply verilmedi, dosya değiştirilmedi."); return; }

  const text = `${JSON.stringify({ ...doc, [LEAGUE_KEY]: entry }, null, 2)}\n`;
  fs.writeFileSync(OUT, text, "utf8");
  if (fs.existsSync(PUBLIC_OUT)) fs.writeFileSync(PUBLIC_OUT, text, "utf8");
  console.log("[superlig-standings] league-standings.json güncellendi (ağ isteği yok).");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
