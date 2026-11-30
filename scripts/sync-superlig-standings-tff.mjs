#!/usr/bin/env node
/**
 * SÜPER LİG PUAN DURUMU — TFF (ücretsiz, resmî kaynak).
 *
 * https://www.tff.org/default.aspx?pageID=198 sayfasındaki "Puan Cetveli"
 * tablosunu okur; API-Football dâhil HİÇBİR ücretli sağlayıcıya istek atmaz.
 *
 * Yazdıkları:
 *   - data/teams.json (+ public/data/teams.json): sıra, O/G/B/M/A/Y/AV/P,
 *     standingsSource = "tff", lastStandingsSyncedAt = çekim zamanı.
 *     Son 5 maç formu TFF tablosunda yok; bu yüzden O sayısı tam 1 artan
 *     takımlarda eski formun sonuna yeni sonuç eklenir (G/B/M farkından).
 *   - data/league-standings.json["super-lig"] (+ public kopyası): aynı
 *     tablo, sync-superlig-standings-from-teams.mjs ile aynı biçimde.
 *
 * Güvenlik: 18 satır, her satırda G+B+M=O, 3G+B=P, A-Y=AV, sıra 1..18 ve
 * puana göre azalan değilse HİÇBİR ŞEY yazılmaz (çıkış kodu 1).
 * Mevcut tablo TFF'den daha çok maç içeriyorsa (TFF geride kalmışsa) yine
 * yazılmaz. Değişiklik yoksa dosyalar yeniden yazılmaz.
 *
 * KULLANIM
 *   node scripts/sync-superlig-standings-tff.mjs            (yalnızca rapor)
 *   node scripts/sync-superlig-standings-tff.mjs --apply
 *   node scripts/sync-superlig-standings-tff.mjs --file=kaydedilmis.html
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSuperLigTable } from "./sync-superlig-standings-from-teams.mjs";

export const TFF_URL = "https://www.tff.org/default.aspx?pageID=198";
const root = process.cwd();
const TEAMS = path.join(root, "data", "teams.json");
const PUBLIC_TEAMS = path.join(root, "public", "data", "teams.json");
const OUT = path.join(root, "data", "league-standings.json");
const PUBLIC_OUT = path.join(root, "public", "data", "league-standings.json");

// TFF resmî unvanı (ASCII'ye indirilmiş) → data/teams.json kimliği.
const TEAM_KEYS = [
  ["galatasaray", "galatasaray"], ["fenerbahce", "fenerbahce"], ["besiktas", "besiktas"],
  ["trabzonspor", "trabzonspor"], ["samsunspor", "samsunspor"], ["basaksehir", "564"],
  ["konyaspor", "607"], ["goztepe", "994"], ["alanyaspor", "996"], ["genclerbirligi", "997"],
  ["kasimpasa", "1004"], ["rizespor", "1007"], ["erzurumspor", "1009"], ["gaziantep", "3573"],
  ["amed", "3579"], ["eyupspor", "3588"], ["corum", "6343"], ["kocaelispor", "7411"]
];

const ASCII = { "ı": "i", "İ": "i", "ş": "s", "Ş": "s", "ğ": "g", "Ğ": "g", "ü": "u", "Ü": "u", "ö": "o", "Ö": "o", "ç": "c", "Ç": "c" };
const fold = (s) => String(s).replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => ASCII[c]).toLowerCase();

function decodeEntities(s) {
  return s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** TFF HTML'inden (windows-1254) satırları çıkarır. */
export function parseTffStandings(html) {
  const start = html.indexOf('<table class="s-table">');
  if (start < 0) throw new Error("TFF sayfasında puan cetveli (s-table) bulunamadı");
  const block = html.slice(start, html.indexOf("</table>", start));
  const rows = [];
  for (const tr of block.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || []) {
    const cells = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/g) || [])
      .map((td) => decodeEntities(td.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
    const m = /^(\d+)\.\s*(.+)$/.exec(cells[0] || "");
    if (!m || cells.length < 9) continue;
    const [played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points] = cells.slice(1, 9).map(Number);
    rows.push({ rank: Number(m[1]), tffName: m[2], played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points });
  }
  return rows;
}

export function validateTffRows(rows) {
  const problems = [];
  if (rows.length !== 18) problems.push(`satır sayısı 18 değil: ${rows.length}`);
  rows.forEach((r, i) => {
    const label = `${r.rank}.${r.tffName}`;
    for (const [k, v] of Object.entries(r)) if (k !== "tffName" && !Number.isInteger(v)) problems.push(`${label}: ${k} sayı değil`);
    if (r.rank !== i + 1) problems.push(`${label}: sıra ${i + 1} olmalı`);
    if (r.won + r.drawn + r.lost !== r.played) problems.push(`${label}: G+B+M ≠ O`);
    if (r.won * 3 + r.drawn !== r.points) problems.push(`${label}: 3G+B ≠ P`);
    if (r.goalsFor - r.goalsAgainst !== r.goalDifference) problems.push(`${label}: A-Y ≠ AV`);
    if (i > 0 && r.points > rows[i - 1].points) problems.push(`${label}: puan sıralaması bozuk`);
  });
  const ids = new Set();
  for (const r of rows) {
    const key = fold(r.tffName);
    const hit = TEAM_KEYS.find(([k]) => key.includes(k));
    if (!hit) problems.push(`${r.tffName}: takım eşleşmedi`);
    else if (ids.has(hit[1])) problems.push(`${r.tffName}: çift eşleşme`);
    else { ids.add(hit[1]); r.teamId = hit[1]; }
  }
  return problems;
}

const FORM = { win: { label: "G", result: "win" }, draw: { label: "B", result: "draw" }, loss: { label: "M", result: "loss" } };

/** TFF satırlarını data/teams.json'a işler; { teams, changed } döner. */
export function applyTffToTeams(teams, rows, nowIso) {
  const byId = new Map(rows.map((r) => [r.teamId, r]));
  let changed = 0;
  const next = teams.map((team) => {
    const row = team.league === "Süper Lig" ? byId.get(String(team.id)) : null;
    if (!row) return team;
    const fields = {
      rank: row.rank, played: row.played, won: row.won, drawn: row.drawn, lost: row.lost,
      goalsFor: row.goalsFor, goalsAgainst: row.goalsAgainst, goalDifference: row.goalDifference,
      points: row.points, average: row.goalDifference, standingsStatus: "live", standingsSource: "tff"
    };
    const delta = { won: row.won - team.won, drawn: row.drawn - team.drawn, lost: row.lost - team.lost };
    if (row.played - team.played === 1 && delta.won + delta.drawn + delta.lost === 1 && Array.isArray(team.form)) {
      const result = delta.won ? "win" : delta.drawn ? "draw" : "loss";
      fields.form = [...team.form, FORM[result]].slice(-5);
    }
    const dirty = Object.entries(fields).some(([k, v]) => JSON.stringify(team[k]) !== JSON.stringify(v));
    if (!dirty) return team;
    changed += 1;
    return { ...team, ...fields, lastStandingsSyncedAt: nowIso };
  });
  return { teams: next, changed };
}

async function fetchTffHtml(file) {
  if (file) return new TextDecoder("windows-1254").decode(fs.readFileSync(file));
  const res = await fetch(TFF_URL, { headers: { "user-agent": "FutbolRadar standings sync (+https://futbolradar.com)" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`TFF HTTP ${res.status}`);
  return new TextDecoder("windows-1254").decode(Buffer.from(await res.arrayBuffer()));
}

const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
};

async function main() {
  const apply = process.argv.includes("--apply");
  const file = (process.argv.find((a) => a.startsWith("--file=")) || "").slice(7) || null;
  const rows = parseTffStandings(await fetchTffHtml(file));
  const problems = validateTffRows(rows);
  if (problems.length) {
    console.error(`[tff-standings] tutarsız TFF verisi, dosyalara dokunulmadı:\n  ${problems.join("\n  ")}`);
    process.exitCode = 1;
    return;
  }

  const teams = JSON.parse(fs.readFileSync(TEAMS, "utf8"));
  const currentPlayed = teams.filter((t) => t.league === "Süper Lig").reduce((s, t) => s + Number(t.played || 0), 0);
  const tffPlayed = rows.reduce((s, r) => s + r.played, 0);
  if (tffPlayed < currentPlayed) {
    console.log(`[tff-standings] TFF (${tffPlayed} maç) mevcut tablodan (${currentPlayed}) geride; dokunulmadı.`);
    return;
  }

  const nowIso = new Date().toISOString();
  const { teams: merged, changed } = applyTffToTeams(teams, rows, nowIso);
  for (const r of rows) console.log(`  ${String(r.rank).padStart(2)} ${r.tffName.padEnd(32)} O${r.played} P${r.points} AV${r.goalDifference}`);
  console.log(`[tff-standings] ${changed} takım satırı değişti (${tffPlayed / 2} maç oynandı).`);
  if (!changed) return;
  if (!apply) { console.log("[tff-standings] --apply verilmedi, dosya değiştirilmedi."); return; }

  writeJson(TEAMS, merged);
  if (fs.existsSync(PUBLIC_TEAMS)) writeJson(PUBLIC_TEAMS, merged);

  const doc = JSON.parse(fs.readFileSync(OUT, "utf8"));
  const { problems: tableProblems, entry } = buildSuperLigTable(merged, doc["super-lig"]);
  if (tableProblems.length) throw new Error(`league-standings tablosu kurulamadı: ${tableProblems.join(" | ")}`);
  entry.updatedAt = nowIso;
  entry.source = "tff";
  entry.sourceUrl = TFF_URL;
  for (const row of entry.table) {
    row.source = "tff";
    row.providerName = "tff";
    row.sourceUrl = TFF_URL;
    row.fetchedAt = nowIso;
    row.staleAfter = new Date(Date.parse(nowIso) + 60 * 60 * 1000).toISOString();
    row.derivedFrom = "tff.org";
  }
  doc["super-lig"] = entry;
  writeJson(OUT, doc);
  if (fs.existsSync(PUBLIC_OUT)) writeJson(PUBLIC_OUT, doc);
  console.log("[tff-standings] teams.json ve league-standings.json güncellendi (ücretli API isteği yok).");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`[tff-standings] ${e.message}`); process.exitCode = 1; });
}
