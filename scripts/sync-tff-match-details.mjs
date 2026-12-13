#!/usr/bin/env node
/**
 * SÜPER LİG MAÇ DETAYLARI — TFF MAÇ SAYFASINDAN (ücretsiz resmî kaynak).
 *
 * Ücretli sağlayıcıya HİÇBİR istek atmaz. `data/super-lig-fixtures.json`
 * içinde BİTMİŞ ve TFF maç kimliği (`tffMatchId`) taşıyan her maç için
 * tff.org maç sayfasını okur; gol, kart, oyuncu değişikliği, ilk 11 ve hakem
 * bilgisini `data/tff-match-details.json` dosyasına yazar. Maç sayfaları
 * (scripts/generate-match-seo-pages.mjs) ve takım sayfaları bu dosyayı okur.
 *
 * DENETİM: TFF sayfasındaki skor fikstürdeki skorla aynı değilse ya da gol
 * sayısı skorla tutmuyorsa kayıt YAZILMAZ (yarım/çelişkili veri yayımlanmaz).
 * Bir kez doğrulanmış kayıt yeniden indirilmez (`--refresh` hariç).
 *
 * KULLANIM
 *   node scripts/sync-tff-match-details.mjs              (kuru koşu)
 *   node scripts/sync-tff-match-details.mjs --apply
 *   --max=N        bir koşuda en çok N sayfa (varsayılan 40; TFF'yi yormamak için)
 *   --refresh      kayıtlı maçları da yeniden indir
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const tff = require("../services/tffSource.js");
const { parseMatchDetail, toMatchRecord, trTitleCase } = require("../services/tffMatchDetail.js");
const { compareNames, sameTeam } = require("../services/playerNameMatching.js");

const root = process.cwd();
const OUT = path.join(root, "data", "tff-match-details.json");
const DELAY_MS = 600;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

function atomicWrite(file, value) {
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
}

/** Sitedeki oyuncu kaydıyla aynı takımda TEK ve en güçlü eşleşme; yoksa TFF adı. */
export function displayNameFactory(players) {
  const pool = (Array.isArray(players) ? players : players && players.players) || [];
  const memo = new Map();
  return (rawName, team) => {
    const key = `${rawName}|${team}`;
    if (memo.has(key)) return memo.get(key);
    const fallback = trTitleCase(rawName);
    const candidates = [];
    for (const player of pool) {
      if (!player || !player.name || !sameTeam(player.currentTeam || player.team, team)) continue;
      // Kısaltılmış kayıt adı ("D. Vlahović") görüntü adı olarak seçilmez.
      if (/^\p{L}\.\s/u.test(player.name)) continue;
      const verdict = compareNames(fallback, player.name);
      if (verdict) candidates.push({ name: player.name, strength: verdict.strength });
    }
    let result = fallback;
    if (candidates.length) {
      const top = Math.max(...candidates.map((row) => row.strength));
      const best = [...new Set(candidates.filter((row) => row.strength === top).map((row) => row.name))];
      if (best.length === 1) result = best[0];
    }
    memo.set(key, result);
    return result;
  };
}

export function finishedTffMatches(fixtures) {
  const rows = [];
  for (const round of (fixtures && fixtures.rounds) || []) {
    for (const match of round.matches || []) {
      if (String(match.status).toUpperCase() !== "FINISHED" || !match.tffMatchId || !match.score) continue;
      if (!Number.isFinite(Number(match.score.home)) || !Number.isFinite(Number(match.score.away))) continue;
      rows.push({ ...match, round: round.round });
    }
  }
  return rows.sort((left, right) => String(right.kickoff || "").localeCompare(String(left.kickoff || "")));
}

/** Tek maç: sayfa → doğrulanmış kayıt ya da { error }. */
export function buildRecord(match, html, displayName, now = Date.now()) {
  const detail = parseMatchDetail(html);
  if (!detail) return { error: "sayfa tanınmadı" };
  if (detail.score.home !== Number(match.score.home) || detail.score.away !== Number(match.score.away)) {
    return { error: `skor çelişkisi: TFF sayfası ${detail.score.home}-${detail.score.away}, fikstür ${match.score.home}-${match.score.away}` };
  }
  const record = toMatchRecord(detail, { homeTeam: match.homeTeam, awayTeam: match.awayTeam, displayName });
  const goals = (team) => record.events.filter((event) => event.type === "Goal" && event.team.name === team).length;
  // TFF golü skora işlendiği takıma yazar (kendi kalesine gol dahil).
  if (goals(match.homeTeam) !== Number(match.score.home) || goals(match.awayTeam) !== Number(match.score.away)) {
    return { error: "gol listesi skorla tutmuyor" };
  }
  return {
    record: {
      id: match.id,
      tffMatchId: String(match.tffMatchId),
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      kickoff: match.kickoff,
      round: match.round,
      score: { home: Number(match.score.home), away: Number(match.score.away) },
      referee: record.referee,
      varReferee: record.varReferee,
      events: record.events,
      lineups: record.lineups,
      sourceUrl: tff.matchDetailUrl(match.tffMatchId),
      source: "TFF",
      fetchedAt: new Date(now).toISOString()
    }
  };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const refresh = args.includes("--refresh");
  const max = Number((args.find((arg) => arg.startsWith("--max=")) || "--max=40").slice(6)) || 40;
  const fixtures = readJson(path.join(root, "data", "super-lig-fixtures.json"), null);
  const players = readJson(path.join(root, "data", "players.json"), []);
  const store = readJson(OUT, { version: 1, source: "TFF", matches: {} });
  store.matches = store.matches || {};
  const displayName = displayNameFactory(players);

  const targets = finishedTffMatches(fixtures).filter((match) => {
    const existing = store.matches[match.id];
    if (!existing || refresh) return true;
    // Skor sonradan düzeltildiyse (TFF tescil) kayıt yenilenir.
    return existing.score.home !== Number(match.score.home) || existing.score.away !== Number(match.score.away);
  }).slice(0, max);

  let written = 0;
  let failed = 0;
  for (const match of targets) {
    try {
      const html = await tff.fetchTffPage(tff.matchDetailUrl(match.tffMatchId));
      const { record, error } = buildRecord(match, html, displayName);
      if (error) {
        failed += 1;
        console.log(`[tff-match-details] ${match.id}: YAZILMADI — ${error}`);
      } else {
        store.matches[match.id] = record;
        written += 1;
        console.log(`[tff-match-details] ${match.id}: ${record.events.length} olay, ${record.lineups.length ? "ilk 11 var" : "ilk 11 yok"}`);
      }
    } catch (error) {
      failed += 1;
      console.log(`[tff-match-details] ${match.id}: TFF'ye ulaşılamadı (${error.message})`);
    }
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  }

  console.log(`[tff-match-details] hedef ${targets.length}, yazılan ${written}, yazılamayan ${failed}; kayıtlı toplam ${Object.keys(store.matches).length}.`);
  if (apply && written) {
    store.version = 1;
    store.source = "TFF";
    store.updatedAt = new Date().toISOString();
    const ordered = Object.fromEntries(Object.entries(store.matches).sort((left, right) => String(right[1].kickoff).localeCompare(String(left[1].kickoff))));
    store.matches = ordered;
    atomicWrite(OUT, store);
  } else if (!apply) {
    console.log("[tff-match-details] kuru koşu: dosyaya yazılmadı (--apply ile yazar).");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
