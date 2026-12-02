/**
 * Süper Lig puan durumunu depodaki TFF tablosundan (data/league-standings.json,
 * scripts/sync-superlig-standings-tff.mjs yazar) sunar: ücretli sağlayıcıya
 * istek atmaz. Yalnızca tablo TFF kaynaklıysa ve 18 satırsa döner; aksi hâlde
 * null döner ve çağıran eski sağlayıcı zincirine devam eder.
 */
const SUPER_LIG_KEYS = new Set(["super-lig", "süper lig", "super lig", "203"]);

function isSuperLig(league) {
  return SUPER_LIG_KEYS.has(String(league || "").trim().toLowerCase());
}

function tffSuperLigStandings(league, snapshot) {
  if (!isSuperLig(league)) return null;
  let doc = snapshot;
  if (!doc) {
    try { doc = require("../data/league-standings.json"); } catch { return null; }
  }
  const entry = doc && doc["super-lig"];
  if (!entry || entry.source !== "tff" || !Array.isArray(entry.table) || entry.table.length !== 18) return null;
  const data = entry.table
    .map((row) => ({ ...row, team: row.team || row.name, fetchedAt: row.fetchedAt || entry.updatedAt, season: row.season || entry.season }))
    .sort((a, b) => Number(a.rank) - Number(b.rank));
  return { data, updatedAt: entry.updatedAt, season: entry.season, sourceUrl: entry.sourceUrl || null };
}

module.exports = { isSuperLig, tffSuperLigStandings };
