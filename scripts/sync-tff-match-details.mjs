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
 * OYNANMAMIŞ ama yakın maçlar (bugün dahil 7 gün) aynı sayfadan yalnız stat
 * ve hakem alır. Bu kayıtlar `prematch` alanına yazılır; bitmiş maç
 * kaydına (skor denetimli `matches`) karışmaz. Fikstür dosyası her
 * senkronda yeniden kurulduğu için stat/hakem oraya elle konmaz.
 * Sayfada stat veya hakem yoksa alan yazılmaz; sayfa "Henüz açıklanmadı"
 * olarak kalır. Tarih, fikstürdeki başlama anıyla aynı değilse kayıt
 * YAZILMAZ.
 *
 * DENETİM: TFF sayfasındaki skor fikstürdeki skorla aynı değilse ya da gol
 * sayısı skorla tutmuyorsa kayıt YAZILMAZ (yarım/çelişkili veri yayımlanmaz).
 * Bir kez doğrulanmış bitmiş maç yeniden indirilmez (`--refresh` hariç).
 * Ön-maç kaydı her koşuda yenilenir; stat ve hakem değişmediyse dosyaya
 * yeniden yazılmaz.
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
const { parseMatchDetail, toMatchRecord, trTitleCase, venueNameFromTff } = require("../services/tffMatchDetail.js");
const { compareNames, sameTeam } = require("../services/playerNameMatching.js");

const root = process.cwd();
const OUT = path.join(root, "data", "tff-match-details.json");
const DELAY_MS = 600;
/** Bugün dahil, İstanbul takviminde bu kadar gün içindeki oynanmamış maçlar. */
export const PREMATCH_WINDOW_DAYS = 7;
const CLOSED_STATUSES = new Set(["FINISHED", "AWARDED", "CANCELLED", "POSTPONED", "ABANDONED"]);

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
  const venue = venueNameFromTff(detail.venueRaw);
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
      ...(venue ? { venue } : {}),
      events: record.events,
      lineups: record.lineups,
      sourceUrl: tff.matchDetailUrl(match.tffMatchId),
      source: "TFF",
      fetchedAt: new Date(now).toISOString()
    }
  };
}

function istanbulYmd(ms) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function addCalendarDays(ymd, days) {
  const [year, month, day] = ymd.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

/** Oynanmamış, TFF kimliği olan ve pencere içindeki maçlar. Bitmiş maç girmez. */
export function upcomingTffMatches(fixtures, now = Date.now(), windowDays = PREMATCH_WINDOW_DAYS) {
  const today = istanbulYmd(now);
  const last = addCalendarDays(today, windowDays);
  const rows = [];
  for (const round of (fixtures && fixtures.rounds) || []) {
    for (const match of round.matches || []) {
      if (!match || !match.tffMatchId || !match.kickoff) continue;
      if (CLOSED_STATUSES.has(String(match.status || "").toUpperCase())) continue;
      const kickoff = Date.parse(match.kickoff);
      if (!Number.isFinite(kickoff)) continue;
      const day = istanbulYmd(kickoff);
      if (day < today || day > last) continue;
      rows.push({ ...match, round: round.round });
    }
  }
  return rows.sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)));
}

/** "13.12.2026 - 19:00" fikstürdeki başlama anıyla aynı mı? */
export function tffDateMatchesKickoff(kickoff, dateRaw) {
  const match = String(dateRaw || "").match(/(\d{1,2})\.(\d{1,2})\.(\d{4})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!match) return false;
  const iso = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}T${match[4].padStart(2, "0")}:${match[5]}:00+03:00`;
  const left = Date.parse(String(kickoff || ""));
  const right = Date.parse(iso);
  return Number.isFinite(left) && left === right;
}

/**
 * Sayfa üreticisinin okuduğu öncelik: fikstür alanı, sonra bitmiş TFF
 * kaydı, sonra ön-maç kaydı. Hiçbiri yoksa null (sayfa "Henüz açıklanmadı").
 */
export function fixtureFactsFromTff(match, tffDetail, prematch) {
  const pick = (key) => (match && match[key]) || (tffDetail && tffDetail[key]) || (prematch && prematch[key]) || null;
  return { venue: pick("venue"), referee: pick("referee"), varReferee: pick("varReferee") };
}

function officialName(detail, role) {
  const row = (detail.referees || []).find((item) => String(item.role || "").toLocaleLowerCase("tr-TR") === role);
  return row && row.name ? trTitleCase(row.name) : null;
}

/**
 * Oynanmamış maç: sayfa → { record } | { empty } | { error }.
 * Skor denetimi yok (maç oynanmadı). Tarih tutmuyorsa ya da sayfa
 * tanınmıyorsa yazılmaz. Stat ve hakem sayfada yoksa empty.
 */
export function buildPrematchRecord(match, html, now = Date.now()) {
  const detail = parseMatchDetail(html);
  if (!detail) return { error: "sayfa tanınmadı" };
  if (!tffDateMatchesKickoff(match.kickoff, detail.dateRaw)) {
    return { error: `tarih çelişkisi: TFF sayfası "${detail.dateRaw || ""}", fikstür ${match.kickoff}` };
  }
  const venue = venueNameFromTff(detail.venueRaw);
  const referee = officialName(detail, "hakem");
  const varReferee = officialName(detail, "var");
  if (!venue && !referee && !varReferee) return { empty: true };
  const record = {
    id: match.id,
    tffMatchId: String(match.tffMatchId),
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    kickoff: match.kickoff,
    round: match.round,
    sourceUrl: tff.matchDetailUrl(match.tffMatchId),
    source: "TFF",
    fetchedAt: new Date(now).toISOString()
  };
  if (venue) record.venue = venue;
  if (referee) record.referee = referee;
  if (varReferee) record.varReferee = varReferee;
  return { record };
}

function samePrematchFacts(previous, next) {
  if (!previous || !next) return false;
  return previous.venue === next.venue && previous.referee === next.referee && previous.varReferee === next.varReferee && String(previous.tffMatchId) === String(next.tffMatchId);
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
  store.prematch = store.prematch || {};

  const prematchTargets = upcomingTffMatches(fixtures);
  let prematchWritten = 0;
  let prematchFailed = 0;
  let prematchUnchanged = 0;
  for (const match of prematchTargets) {
    try {
      const html = await tff.fetchTffPage(tff.matchDetailUrl(match.tffMatchId));
      const { record, error, empty } = buildPrematchRecord(match, html);
      if (error) {
        prematchFailed += 1;
        console.log(`[tff-match-details] ön-maç ${match.id}: YAZILMADI — ${error}`);
      } else if (empty) {
        if (store.prematch[match.id]) {
          delete store.prematch[match.id];
          prematchWritten += 1;
          console.log(`[tff-match-details] ön-maç ${match.id}: TFF stat ve hakem yazmıyor, eski kayıt silindi`);
        } else {
          console.log(`[tff-match-details] ön-maç ${match.id}: TFF stat ve hakem yazmıyor`);
        }
      } else if (samePrematchFacts(store.prematch[match.id], record)) {
        prematchUnchanged += 1;
        console.log(`[tff-match-details] ön-maç ${match.id}: değişmedi (${record.venue || "stat yok"} / ${record.referee || "hakem yok"})`);
      } else {
        store.prematch[match.id] = record;
        prematchWritten += 1;
        console.log(`[tff-match-details] ön-maç ${match.id}: ${record.venue || "stat yok"} / ${record.referee || "hakem yok"}`);
      }
    } catch (error) {
      prematchFailed += 1;
      console.log(`[tff-match-details] ön-maç ${match.id}: TFF'ye ulaşılamadı (${error.message})`);
    }
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  }
  console.log(`[tff-match-details] ön-maç hedef ${prematchTargets.length}, yazılan ${prematchWritten}, değişmeyen ${prematchUnchanged}, yazılamayan ${prematchFailed}.`);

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
  if (apply && (written || prematchWritten)) {
    store.version = 1;
    store.source = "TFF";
    store.updatedAt = new Date().toISOString();
    const ordered = Object.fromEntries(Object.entries(store.matches).sort((left, right) => String(right[1].kickoff).localeCompare(String(left[1].kickoff))));
    store.matches = ordered;
    const orderedPrematch = Object.fromEntries(Object.entries(store.prematch).sort((left, right) => String(left[1].kickoff).localeCompare(String(right[1].kickoff))));
    if (Object.keys(orderedPrematch).length) store.prematch = orderedPrematch;
    else delete store.prematch;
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
