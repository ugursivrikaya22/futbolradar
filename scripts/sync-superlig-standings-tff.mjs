#!/usr/bin/env node
/**
 * SÜPER LİG PUAN DURUMU — TFF'DEN (ücretsiz resmî kaynak).
 *
 * API-Football istekleri 30 Kasım 2026'da durduruldu. Bu betik puan
 * durumunu Türkiye Futbol Federasyonu'nun herkese açık sayfasından alır:
 *   https://www.tff.org/default.aspx?pageID=198            (puan cetveli)
 *   https://www.tff.org/default.aspx?pageID=198&hafta=N    (N. hafta sonuçları)
 *
 * DOĞRULAMA: TFF cetveli tek başına kabul edilmez. 1..güncel hafta maç
 * sonuçları da çekilir, tablo bu sonuçlardan yeniden hesaplanır ve TFF
 * cetveliyle (O, G, B, M, A, Y, P) birebir karşılaştırılır. Tek bir takımda
 * bile fark varsa, takım eşleşmesi tutmazsa ya da 18 takım yoksa HİÇBİR
 * dosyaya yazılmaz.
 *
 * YAZILANLAR (--apply):
 *   data/teams.json (+ public kopyası): rank, O/G/B/M, A/Y/AV, puan, son 5
 *     maç formu (EN YENİ MAÇ BAŞTA — depodaki sağlayıcı formuyla aynı sıra).
 *   Ardından sync-superlig-standings-from-teams.mjs ve sync-momentum-data.mjs
 *   aynı veriden league-standings.json ve momentum'u yeniler.
 *
 * KULLANIM
 *   node scripts/sync-superlig-standings-tff.mjs            (kuru koşu: rapor)
 *   node scripts/sync-superlig-standings-tff.mjs --apply
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = process.cwd();
const BASE = "https://www.tff.org/default.aspx?pageID=198";
const TEAMS = path.join(root, "data", "teams.json");
const PUBLIC_TEAMS = path.join(root, "public", "data", "teams.json");

/** TFF kulüp kimliği → data/teams.json takım adı (2026/27 Süper Lig). */
export const TFF_CLUBS = Object.freeze({
  "3604": "Galatasaray",
  "3596": "Trabzonspor",
  "3590": "Beşiktaş",
  "3678": "Amed",
  "3592": "Fenerbahçe",
  "3665": "Başakşehir",
  "39": "Kasımpaşa",
  "132": "Kocaelispor",
  "3631": "Rizespor",
  "3688": "Göztepe",
  "3199": "Çorum FK",
  "3606": "Gençlerbirliği S.K.",
  "4123": "Erzurumspor FK",
  "51": "Alanyaspor",
  "3600": "Konyaspor",
  "3597": "Samsunspor",
  "3672": "Gaziantep FK",
  "3610": "Eyüpspor"
});

const decode = (text) => text
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">");

function section(html, startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  if (start < 0) return "";
  const end = endMarker ? html.indexOf(endMarker, start + startMarker.length) : -1;
  return html.slice(start, end > start ? end : undefined);
}

/** Puan cetveli: [{ rank, clubId, tffName, played, won, drawn, lost, goalsFor, goalsAgainst, points }] */
export function parseStandings(html) {
  const block = section(html, "Sezonu Puan Cetveli");
  const rows = [];
  for (let n = 1; n < 40; n += 1) {
    const p = `grvACetvel_ctl${String(n).padStart(2, "0")}_`;
    const link = block.match(new RegExp(`${p}lnkTakim"[^>]*kulupID=(\\d+)"[^>]*>([^<]*)</a>`));
    if (!link) continue;
    const value = (id) => {
      const m = block.match(new RegExp(`${p}${id}">\\s*(-?\\d+)\\s*<`));
      return m ? Number(m[1]) : null;
    };
    const label = decode(link[2]).trim();
    const rankMatch = label.match(/^(\d+)\.\s*(.*)$/);
    rows.push({
      rank: rankMatch ? Number(rankMatch[1]) : null,
      clubId: link[1],
      tffName: rankMatch ? rankMatch[2].trim() : label,
      played: value("lblOyun"),
      won: value("Label4"),
      drawn: value("lblKazanma"),
      lost: value("lblPuan"),
      goalsFor: value("Label1"),
      goalsAgainst: value("Label2"),
      goalDifference: value("Label5"),
      points: value("Label3")
    });
  }
  return rows;
}

/** Sayfada etkin (seçili) hafta. */
export function parseActiveWeek(html) {
  const m = html.match(/class=haftaNoActive><a href=Default\.aspx\?pageID=198&hafta=(\d+)/);
  if (m) return Number(m[1]);
  return parseWeekResults(html).week;
}

/** Bir haftanın oynanmış maçları: [{ week, date, home, away, homeGoals, awayGoals }] */
export function parseWeekResults(html) {
  const block = section(html, "Sezonu Fikstürü", "Sezonu Puan Cetveli");
  const text = decode(block.replace(/<[^>]+>/g, " | ")).replace(/(\s*\|\s*)+/g, " | ");
  const weekMatch = text.match(/\| (\d+)\.Hafta \|/);
  const week = weekMatch ? Number(weekMatch[1]) : null;
  const results = [];
  const re = /(\d\d)\.(\d\d)\.(\d{4}) \| (\d\d:\d\d) \| ([^|]+?) \| (\d+) \| - \| (\d+) \| ([^|]+?) \|/g;
  let m;
  while ((m = re.exec(text))) {
    results.push({ week, date: `${m[3]}-${m[2]}-${m[1]}T${m[4]}:00+03:00`, home: m[5].trim(), away: m[8].trim(), homeGoals: Number(m[6]), awayGoals: Number(m[7]) });
  }
  // Skoru olmayan maçlar (henüz oynanmamış ya da TFF'nin o an skor göstermediği).
  const pending = [];
  const pendingRe = /(\d\d)\.(\d\d)\.(\d{4}) \| (\d\d:\d\d) \| ([^|]+?) \| - \| ([^|]+?) \|/g;
  while ((m = pendingRe.exec(text))) {
    pending.push({ week, date: `${m[3]}-${m[2]}-${m[1]}T${m[4]}:00+03:00`, home: m[5].trim(), away: m[6].trim() });
  }
  return { week, results, pending };
}

/**
 * CANLI MAÇ KORUMASI. TFF cetveli maç sürerken anlık skorla güncellenir;
 * haftalık sayfa da o an skoru gösterir. İkisi birbiriyle tutarlı olduğu
 * için doğrulama canlı skoru yakalayamaz. Başlama saatinden itibaren
 * LIVE_WINDOW_MS içindeki her maç (skorlu ya da skorsuz) "sürüyor olabilir"
 * sayılır ve o koşuda hiçbir şey yazılmaz.
 */
export const LIVE_WINDOW_MS = 150 * 60 * 1000;
export function liveMatches(fixtures, nowMs = Date.now()) {
  return fixtures.filter((f) => {
    const kickoff = Date.parse(f.date);
    return Number.isFinite(kickoff) && nowMs >= kickoff && nowMs - kickoff < LIVE_WINDOW_MS;
  });
}

/** Sonuçlardan tablo + form (en yeni maç başta). Anahtar: TFF takım adı. */
export function tableFromResults(results) {
  const table = new Map();
  const row = (name) => {
    if (!table.has(name)) table.set(name, { played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, history: [] });
    return table.get(name);
  };
  for (const match of [...results].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const [team, gf, ga] of [[match.home, match.homeGoals, match.awayGoals], [match.away, match.awayGoals, match.homeGoals]]) {
      const r = row(team);
      r.played += 1; r.goalsFor += gf; r.goalsAgainst += ga;
      const res = gf > ga ? "W" : gf === ga ? "D" : "L";
      if (res === "W") r.won += 1; else if (res === "D") r.drawn += 1; else r.lost += 1;
      r.history.push(res);
    }
  }
  for (const r of table.values()) {
    r.points = r.won * 3 + r.drawn;
    r.form = r.history.slice(-5).reverse();
  }
  return table;
}

/** TFF cetveli ile sonuçlardan hesaplanan tabloyu karşılaştırır; sorun listesi döner. */
export function verify(standings, computed) {
  const problems = [];
  if (standings.length !== 18) problems.push(`TFF cetvelinde 18 değil ${standings.length} takım var`);
  for (const row of standings) {
    if (!TFF_CLUBS[row.clubId]) problems.push(`eşleşmeyen TFF kulübü: ${row.clubId} ${row.tffName}`);
    const c = computed.get(row.tffName);
    if (!c) { problems.push(`${row.tffName}: haftalık sonuçlarda yok`); continue; }
    for (const key of ["played", "won", "drawn", "lost", "goalsFor", "goalsAgainst", "points"]) {
      if (row[key] !== c[key]) problems.push(`${row.tffName}: ${key} cetvelde ${row[key]}, sonuçlardan ${c[key]}`);
    }
    if (row.goalsFor - row.goalsAgainst !== row.goalDifference) problems.push(`${row.tffName}: A-Y ≠ AV`);
  }
  const ranks = standings.map((r) => r.rank).sort((a, b) => a - b);
  if (ranks.some((r, i) => r !== i + 1)) problems.push(`sıra numaraları 1..${standings.length} değil`);
  return problems;
}

const FORM_ENTRY = { W: { label: "G", result: "win" }, D: { label: "B", result: "draw" }, L: { label: "M", result: "loss" } };

export function applyToTeams(teams, standings, computed, nowIso) {
  const byName = new Map(standings.map((row) => [TFF_CLUBS[row.clubId], row]));
  let updated = 0;
  const next = teams.map((team) => {
    const row = byName.get(team.name);
    if (!row) return team;
    updated += 1;
    const c = computed.get(row.tffName);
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
      points: row.points,
      average: row.goalDifference,
      form: c.form.map((r) => ({ ...FORM_ENTRY[r] })),
      standingsStatus: row.played > 0 ? "live" : team.standingsStatus,
      standingsSource: "tff",
      lastStandingsSyncedAt: nowIso
    };
  });
  return { teams: next, updated };
}

async function fetchPage(url) {
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (FutbolRadar puan durumu)" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return new TextDecoder("windows-1254").decode(Buffer.from(await response.arrayBuffer()));
}

async function main() {
  const apply = process.argv.includes("--apply");
  const main = await fetchPage(BASE);
  const standings = parseStandings(main);
  const activeWeek = parseActiveWeek(main);
  if (!activeWeek) throw new Error("TFF sayfasında etkin hafta bulunamadı");
  console.log(`[tff] puan cetveli: ${standings.length} takım, etkin hafta ${activeWeek}`);

  const results = [];
  const pending = [];
  for (let week = 1; week <= activeWeek; week += 1) {
    const page = await fetchPage(`${BASE}&hafta=${week}`);
    const parsed = parseWeekResults(page);
    if (parsed.week !== week) throw new Error(`${week}. hafta sayfası ${parsed.week}. haftayı gösteriyor`);
    results.push(...parsed.results);
    pending.push(...parsed.pending);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.log(`[tff] ${activeWeek} haftada ${results.length} oynanmış maç`);

  const live = liveMatches([...results, ...pending]);
  if (live.length) {
    console.log(`[tff] sürüyor olabilecek maç var, bu koşuda yazılmadı (canlı skor kesin sonuç sayılmaz):`);
    for (const f of live) console.log(`  ${f.date} ${f.home} – ${f.away}`);
    console.log(`[tff] maçtan ${LIVE_WINDOW_MS / 60000} dk sonra yeniden çalıştırın.`);
    return;
  }

  const computed = tableFromResults(results);
  const problems = verify(standings, computed);
  if (problems.length) {
    console.error(`[tff] doğrulama başarısız, hiçbir dosyaya yazılmadı:\n  ${problems.join("\n  ")}`);
    process.exitCode = 1;
    return;
  }
  console.log("[tff] doğrulama: cetvel ile maç sonuçları 18 takımda birebir aynı.");
  for (const row of standings) {
    const c = computed.get(row.tffName);
    console.log(`  ${String(row.rank).padStart(2)} ${TFF_CLUBS[row.clubId].padEnd(20)} O${row.played} P${row.points} AV${row.goalDifference} son5(yeni→eski)=${c.form.join("")}`);
  }
  if (!apply) { console.log("[tff] --apply verilmedi, dosya değiştirilmedi."); return; }

  const teams = JSON.parse(fs.readFileSync(TEAMS, "utf8"));
  const { teams: next, updated } = applyToTeams(teams, standings, computed, new Date().toISOString());
  if (updated !== 18) throw new Error(`teams.json'da 18 değil ${updated} takım eşleşti; yazılmadı`);
  const text = `${JSON.stringify(next, null, 2)}\n`;
  fs.writeFileSync(TEAMS, text, "utf8");
  if (fs.existsSync(PUBLIC_TEAMS)) fs.writeFileSync(PUBLIC_TEAMS, text, "utf8");
  console.log("[tff] data/teams.json güncellendi.");
  for (const script of ["sync-superlig-standings-from-teams.mjs", "sync-momentum-data.mjs"]) {
    execFileSync(process.execPath, [path.join(root, "scripts", script), ...(script.includes("from-teams") ? ["--apply"] : [])], { stdio: "inherit" });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`[tff] hata: ${error.message}`); process.exitCode = 1; });
}
