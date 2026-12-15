#!/usr/bin/env node
/**
 * OYUNCU SEZON TEMEL İSTATİSTİK DİZİNİ → data/player-season-basics.json
 *
 * Depodaki önbellekten (data/player-match-history.json + maç kayıtları)
 * oyuncu başına küçük bir kayıt üretir: bu sezon resmî maçta süre aldı mı,
 * aldıysa maç/dakika/gol/asist. Kurallar services/playerSeasonBasics.js'te.
 *
 * AĞA ÇIKMAZ. Hiçbir sağlayıcıya istek atmaz; yalnızca dosya okur.
 *
 * Neden ayrı bir dizin: aynı kayıt Türkçe sayfa, İngilizce sayfa, profil
 * kartı ve /api/player-detail tarafından okunuyor. Dördü de 8 MB'lık
 * önbelleği ayrı ayrı çözümlemek yerine bu küçük dosyayı okur — dört
 * yüzeyin dördü de aynı sayıyı basar.
 *
 * Çıktı belirlenimcidir (kimlikler sıralı, zaman damgası önbelleğinki):
 * girdi değişmedikçe dosya bayt bayt aynı kalır.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();

const { getPlayers } = require("../services/playerService.js");
const { annotateDuplicates } = require("../services/duplicatePlayerService.js");
const { createPlayerUrlResolver } = require("../services/playerUrl.js");
const { isActiveStatsPlayer } = require("../services/playerStatsEligibility.js");
const { sameClub } = require("../services/superLigTeams.js");
const { buildPlayerMatchLog, nameKey, namesMatch } = require("../services/playerMatchLogService.js");
const { SEASON_LABEL, SEASON_START, computeSeasonBasics } = require("../services/playerSeasonBasics.js");

function readJson(relativePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
  } catch (error) {
    console.warn(`[futbolradar:season-basics] ${relativePath} okunamadı (${error.code || error.message})`);
    return fallback;
  }
}

const players = annotateDuplicates(getPlayers(readJson("data/players.json", [])));
const playerUrls = createPlayerUrlResolver(readJson("data/player-url-slugs.json", { entries: [], aliases: [] }));
const history = readJson("data/player-match-history.json", { rows: [] });
const matchesFile = readJson("data/matches.json", []);
const matches = Array.isArray(matchesFile) ? matchesFile : (matchesFile.matches || []);
const archive = (readJson("data/historical-match-archive.json", { records: [] }).records || []);
// RESMÎ LİG FİKSTÜRÜ DE SAYILIR (data/super-lig-fixtures.json — TFF).
// Maç kayıtları ücretli sağlayıcı kapandığından beri yeni bitmiş maçları
// almıyor; yalnızca onlara bakılırsa "kulübün maçlarının kaçı kapsanıyor"
// oranı olduğundan yüksek çıkar ve bayat önbellekle "süre almadı" denir.
// Bitmiş lig maçları buradan da eklenir; kapsama oranı gerçeği yansıtır.
const officialFixtures = (readJson("data/super-lig-fixtures.json", { rounds: [] }).rounds || [])
  .flatMap((round) => (round && round.matches) || [])
  .filter((match) => match && match.status === "FINISHED" && match.kickoff)
  .map((match) => ({ id: match.id, homeTeam: match.homeTeam, awayTeam: match.awayTeam, kickoff: match.kickoff, league: "Süper Lig", status: "FINISHED", score: match.score || null }));
const fixtures = archive.map((record) => record && record.match).filter(Boolean).concat(matches, officialFixtures);

// Yalnızca SAYFA ÜRETEN (kanonik) kayıtlar: kopya kayıt kanoniğe yönlenir.
const pagePlayers = players.filter((player) => playerUrls.resolveId(player.id) === player.id);

const basics = computeSeasonBasics({
  players: pagePlayers,
  historyRows: history.rows || [],
  fixtures,
  sameClub,
  seasonStart: SEASON_START,
  isActivePlayer: (player) => isActiveStatsPlayer(player, { superLigOnly: false }),
  appearsInMatchLog: (player) => buildPlayerMatchLog(player, { matches, archive }).appearances
    .some((row) => String(row.kickoff || "").slice(0, 10) >= SEASON_START),
  // Aynı oyuncu önbellekte başka bir sağlayıcı kimliğiyle duruyor olabilir:
  // ad eşleşmesi "süre almadı" iddiasını düşürür (bilinmiyor → yazılmaz).
  nameMatches: (player, name) => {
    const key = nameKey(player.fullName && player.fullName.length > player.name.length ? player.fullName : player.name);
    return namesMatch(nameKey(name), key);
  }
});

const sorted = {};
for (const id of Object.keys(basics).sort()) sorted[id] = basics[id];

const output = {
  _comment: "ÜRETİLMİŞ DOSYA — scripts/build-player-season-basics.mjs. Elle düzenlemeyin. Kaynak: depodaki oyuncu–maç önbelleği; ağ isteği yok.",
  season: SEASON_LABEL,
  seasonStart: SEASON_START,
  sourceUpdatedAt: history.updatedAt || null,
  players: sorted
};

// Oyuncu başına TEK SATIR: dosya ve fark (diff) küçük kalır, sıra sabittir.
const { players: indexed, ...header } = output;
const json = `${JSON.stringify(header, null, 1).replace(/\n}$/, ",")}\n "players": {\n${
  Object.entries(indexed).map(([id, record]) => `  ${JSON.stringify(id)}: ${JSON.stringify(record)}`).join(",\n")
}\n }\n}\n`;
for (const target of [path.join(root, "data", "player-season-basics.json"), path.join(root, "public", "data", "player-season-basics.json")]) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, json, "utf8");
}

const counts = Object.values(sorted).reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] || 0) + 1 }), {});
console.log(`Player season basics: ${pagePlayers.length} sayfa kaydı → ${counts.played || 0} süre aldı, ` +
  `${counts["no-minutes"] || 0} süre almadı, ${pagePlayers.length - Object.keys(sorted).length} bilinmiyor (yazılmadı).`);
