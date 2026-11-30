/**
 * data/momentum.json'u /api/momentum ile AYNI hesaptan yeniden yazar
 * (services/trendTeams.js → momentumService.computeLeagueMomentum).
 * İstemcinin API düşünce kullandığı yedek dosya böylece canlı hesapla
 * aynı sırayı ve sayıları taşır. Ağ erişimi gerekmez.
 * Gol sinyali / risk hücum-savunma skorundan türüyor ve o skorlar canlı
 * türetilmiyor; bu yüzden dosyaya yazılmaz.
 *
 * Aynı hesap data/teams.json'daki `momentum` ve `formScore` alanlarına da
 * yazılır. Bu alanlar eskiden yalnızca 5 takımda dolu sezon öncesi sabit
 * değerlerdi (Samsunspor 71, Trabzonspor 64 ...) ve İstatistik Merkezi'nin
 * "Momentum"/"Form puanı" panelleri, takım kartları ve takım detayı onları
 * doğrudan okuyordu: son maçlarını kaybeden takım üst sıralarda görünüyordu.
 * Artık her takım için değer oynanmış maç sonuçlarından hesaplanır; formu
 * olmayan takımda alan null olur ve arayüz "Veri bekleniyor" yazar.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { liveTeamMomentum } = require("../services/trendTeams.js");
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, "data", name), "utf8"));

const teamsDoc = read("teams.json");
const computed = liveTeamMomentum(teamsDoc, read("matches.json"));
const rows = computed.map((row) => ({
  rank: row.rank,
  team: row.team,
  momentum: row.momentum,
  formScore: row.formScore,
  formPoints: row.formPoints,
  goalDifference: row.goalDifference,
  form: row.form,
  trend: row.trend,
  source: "computed"
}));
const target = path.join(root, "data", "momentum.json");
const next = `${JSON.stringify(rows, null, 2)}\n`;
for (const file of [target, path.join(root, "public", "data", "momentum.json")]) {
  if (file !== target && !fs.existsSync(file)) continue;
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== next) fs.writeFileSync(file, next, "utf8");
}
console.log(`[momentum] ${rows.length} takım yazıldı.`);

// data/teams.json (+ public kopyası): momentum/formScore yalnızca hesaptan.
const byTeam = new Map(computed.map((row) => [row.team, row]));
const teamList = Array.isArray(teamsDoc) ? teamsDoc : (teamsDoc && teamsDoc.teams) || [];
const nextTeams = teamList.map((team) => {
  const row = byTeam.get(team.name);
  return { ...team, momentum: row ? row.momentum : null, formScore: row ? row.formScore : null };
});
const nextDoc = Array.isArray(teamsDoc) ? nextTeams : { ...teamsDoc, teams: nextTeams };
const teamsText = `${JSON.stringify(nextDoc, null, 2)}\n`;
for (const file of [path.join(root, "data", "teams.json"), path.join(root, "public", "data", "teams.json")]) {
  if (file.includes(`${path.sep}public${path.sep}`) && !fs.existsSync(file)) continue;
  if (fs.readFileSync(file, "utf8") !== teamsText) fs.writeFileSync(file, teamsText, "utf8");
}
const waiting = nextTeams.filter((team) => team.momentum === null).length;
console.log(`[momentum] teams.json: ${nextTeams.length - waiting} takımda hesaplandı, ${waiting} takımda veri bekleniyor.`);
