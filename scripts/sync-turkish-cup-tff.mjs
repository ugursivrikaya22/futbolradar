#!/usr/bin/env node
/**
 * ZİRAAT TÜRKİYE KUPASI — TFF RESMÎ VERİ EŞİTLEMESİ.
 *
 * Okur (yalnızca tff.org, ücretsiz, anahtarsız):
 *   1. Kupa fikstürü (pageID=598): bütün turların tarih/saat, eşleşme, skor,
 *      TFF maç kimliği.
 *   2. Güncel turun her maçının TFF detay sayfası: stat, hakemler, goller,
 *      kartlar. Bitmiş ve detayı alınmış maç yeniden istenmez.
 *   3. Süper Lig, 1. Lig, 2. Lig (Kırmızı/Beyaz) puan cetvelleri — kupa maç
 *      sayfasındaki "lig durumu" satırı için, kulüp kimliğiyle.
 *
 * Yazar: data/turkiye-kupasi-tff.json. TR fikstür sayfasının kullandığı
 * `rounds` biçimi (tarih/ev/skor/deplasman Türkçe metin) KORUNUR; yeni
 * yapısal alanlar `tffRounds`, `details`, `leagueTables` altına eklenir.
 *
 * Ücretli sağlayıcıya HİÇBİR istek atılmaz.
 *
 * Kullanım:
 *   node scripts/sync-turkish-cup-tff.mjs            # kuru koşu (özet basar)
 *   node scripts/sync-turkish-cup-tff.mjs --apply    # dosyaya yazar
 *   … --refresh-details                               # bitmiş maç detaylarını da yeniden oku
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { cupMateriallyDifferent } from "./lib/stableSyncCompare.mjs";

const require = createRequire(import.meta.url);
const { fetchTffPage, parseStandings, superLigPageUrl, TFF_ORIGIN } = require("../services/tffSource.js");
const {
  clubDisplayName,
  cupFixtureUrl,
  matchDetailUrl,
  parseCupFixturePage,
  parseCupMatchDetail,
  parseCupScore
} = require("../services/turkishCupTff.js");

const root = process.cwd();
const FILE = path.join(root, "data", "turkiye-kupasi-tff.json");
const APPLY = process.argv.includes("--apply");
const DELAY_MS = 600;
// Ayrıştırıcı değişince bitmiş maçların detayını da yeniden okur.
const REFRESH_DETAILS = process.argv.includes("--refresh-details");

const LEAGUE_PAGES = [
  { key: "super-lig", name: "Süper Lig", url: superLigPageUrl() },
  { key: "1-lig", name: "1. Lig", url: `${TFF_ORIGIN}/default.aspx?pageID=142` },
  { key: "2-lig-kirmizi", name: "2. Lig Kırmızı Grup", url: `${TFF_ORIGIN}/default.aspx?pageID=976&grupID=3541` },
  { key: "2-lig-beyaz", name: "2. Lig Beyaz Grup", url: `${TFF_ORIGIN}/default.aspx?pageID=976&grupID=3542` }
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TR_ROUND_KEY = (round) => `${round}. eleme turu`;

function readCurrent() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

async function main() {
  const current = readCurrent();
  // TFF zaman zaman fikstürsüz bir sayfa döndürüyor: yapı tutmazsa birkaç kez daha dene.
  const valid = (list) => list.length && !list.some((round) => round.matches.some((match) => !match.kickoff));
  let rounds = [];
  for (let attempt = 0; attempt < 6 && !valid(rounds); attempt += 1) {
    if (attempt) await sleep(3000);
    try {
      const html = await fetchTffPage(cupFixtureUrl());
      rounds = parseCupFixturePage(html);
      if (!valid(rounds)) console.warn(`[cup-tff] deneme ${attempt + 1}: ${html.length} bayt, ${rounds.length} tur — yeniden denenecek`);
    } catch (error) {
      console.warn(`[cup-tff] fikstür alınamadı (deneme ${attempt + 1}): ${error.message}`);
      rounds = [];
    }
  }
  if (!valid(rounds)) {
    throw new Error("TFF kupa fikstürü beklenen yapıda değil; yazılmadı.");
  }
  const currentRound = Math.max(...rounds.map((round) => round.round));

  const details = { ...(current.details || {}) };
  let fetched = 0;
  for (const round of rounds) {
    if (round.round !== currentRound) continue;
    for (const match of round.matches) {
      const previous = details[match.tffMatchId];
      // Bitmiş maçın detayı bir kez, skorla birlikte alındıysa yeniden istenmez.
      if (!REFRESH_DETAILS && previous && previous.final && match.scoreText) continue;
      try {
        const html = await fetchTffPage(matchDetailUrl(match.tffMatchId));
        const parsed = parseCupMatchDetail(html);
        if (parsed) {
          details[match.tffMatchId] = { ...parsed, final: Boolean(match.scoreText), fetchedAt: new Date().toISOString() };
          fetched += 1;
        }
      } catch (error) {
        console.warn(`[cup-tff] detay alınamadı ${match.tffMatchId}: ${error.message}`);
      }
      await sleep(DELAY_MS);
    }
  }

  const leagueTables = { ...(current.leagueTables || {}) };
  for (const league of LEAGUE_PAGES) {
    try {
      const rows = parseStandings(await fetchTffPage(league.url));
      if (rows.length >= 12) {
        leagueTables[league.key] = {
          name: league.name,
          sourceUrl: league.url,
          retrievedAt: new Date().toISOString(),
          rows: rows.map((row) => ({ ...row, name: clubDisplayName(row.clubId, row.name), tffName: row.name }))
        };
      }
    } catch (error) {
      console.warn(`[cup-tff] ${league.name} cetveli alınamadı: ${error.message}`);
    }
    await sleep(DELAY_MS);
  }

  const tffRounds = rounds.map((round) => ({
    round: round.round,
    key: TR_ROUND_KEY(round.round),
    matches: round.matches.map((match) => {
      const score = match.scoreText ? parseCupScore(match.scoreText) : null;
      return {
        tffMatchId: match.tffMatchId,
        kickoff: match.kickoff,
        home: { clubId: match.home.clubId, name: clubDisplayName(match.home.clubId, match.home.tffName), tffName: match.home.tffName },
        away: { clubId: match.away.clubId, name: clubDisplayName(match.away.clubId, match.away.tffName), tffName: match.away.tffName },
        scoreText: match.scoreText,
        score,
        sourceUrl: matchDetailUrl(match.tffMatchId)
      };
    })
  }));

  // TR fikstür sayfasının okuduğu eski biçim: tur adı → [{date, home, score, away}].
  const legacyRounds = {};
  for (const round of rounds.slice().sort((a, b) => b.round - a.round)) {
    legacyRounds[TR_ROUND_KEY(round.round)] = round.matches.map((match) => ({
      date: match.dateText,
      home: match.home.tffName,
      score: match.scoreText,
      away: match.away.tffName
    }));
  }

  const next = {
    ...current,
    retrievedAt: new Date().toISOString().slice(0, 10),
    retrievedAtIso: new Date().toISOString(),
    currentRound,
    rounds: legacyRounds,
    tffRounds,
    details,
    leagueTables
  };

  const playedCurrent = tffRounds.find((round) => round.round === currentRound).matches.filter((match) => match.score).length;
  console.log(`[cup-tff] ${rounds.map((round) => `${round.round}. tur ${round.matches.length}`).join(", ")}; güncel tur ${currentRound} (${playedCurrent} oynandı); ${fetched} detay alındı; ${Object.keys(leagueTables).length} cetvel.`);
  if (!APPLY) return;
  if (!cupMateriallyDifferent(current, next)) {
    console.log("[cup-tff] içerik aynı; zaman damgası için dosya yazılmadı.");
    return;
  }
  fs.writeFileSync(FILE, `${JSON.stringify(next, null, 1)}\n`, "utf8");
  console.log(`[cup-tff] yazıldı: ${path.relative(root, FILE)}`);
}

main().catch((error) => {
  console.error(`[cup-tff] HATA: ${error.message}`);
  process.exit(1);
});
