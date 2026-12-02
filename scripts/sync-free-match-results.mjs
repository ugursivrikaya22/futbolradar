#!/usr/bin/env node
/**
 * OYNANMIŞ MAÇLARIN SONUÇ TARAMASI — yalnızca ücretsiz resmî kaynak (TFF).
 *
 * Maç sayfası sicilinde (data/match-seo-pages.json) başlama saati geçmiş
 * ama hâlâ skorsuz duran maçları bulur ve tff.org'un herkese açık
 * sayfalarından sonucunu arar:
 *
 *   Süper Lig        pageID=198  (sezon fikstür listesi, ev–deplasman çifti)
 *   1. Lig           pageID=142  (aynı modül)
 *   Türkiye Kupası   pageID=598  (tarihli kupa maçları)
 *
 * Bulunan skorlar data/match-result-ledger.json defterine yazılır; maç
 * sayfası üreticisi (generate-match-seo-pages.mjs) her derlemede bu defteri
 * okur ve sayfayı "sonuç sayfası"na çevirir. Defter kalıcıdır: bir kez
 * doğrulanan skor sonraki koşularda silinmez.
 *
 * YENİDEN TARAMA: her koşu, son LOOKBACK_DAYS gün içindeki TÜM skorsuz
 * maçları yeniden dener — yalnızca dünkü maçları değil. Böylece kaynağın
 * geç güncellediği ya da bir koşunun kaçırdığı maç da sonradan düzelir.
 *
 * Ücretli sağlayıcıya HİÇBİR istek atmaz; API anahtarı kullanmaz.
 *
 * KULLANIM
 *   node scripts/sync-free-match-results.mjs            (kuru koşu)
 *   node scripts/sync-free-match-results.mjs --apply
 *   --lookback-days=N   (varsayılan 120)
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const tff = require("../services/tffSource.js");
const free = require("../services/freeMatchResults.js");
const { pageStateOf } = require("../services/matchSeoPages.js");

const root = process.cwd();
const APPLY = process.argv.includes("--apply");
const LOOKBACK_DAYS = Number((process.argv.find((arg) => arg.startsWith("--lookback-days=")) || "").split("=")[1]) || 120;
const REGISTRY = path.join(root, "data", "match-seo-pages.json");
const LEDGER = path.join(root, free.LEDGER_FILE);
const CALENDAR = path.join(root, "data", "fixture-calendar.json");
const REQUEST_GAP_MS = 1500;
const TFF_PAGES = {
  "super-lig": { url: "https://www.tff.org/default.aspx?pageID=198", kind: "season" },
  "1-lig": { url: "https://www.tff.org/default.aspx?pageID=142", kind: "season" },
  "turkiye-kupasi": { url: "https://www.tff.org/default.aspx?pageID=598", kind: "cup" }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

/** Skoru bulunması gereken maçlar: saati geçmiş, skorsuz, pencere içinde. */
export function unresolvedEntries(pages, nowMs, lookbackDays = LOOKBACK_DAYS) {
  const floor = nowMs - lookbackDays * 86400000;
  return (pages || []).filter((entry) => {
    const kickoff = Date.parse(entry.kickoff || "");
    if (!Number.isFinite(kickoff) || kickoff < floor) return false;
    return pageStateOf(entry, nowMs) === "pending";
  });
}

/**
 * Aranacak maçlar: sicil + sağlayıcı takvimi. Depodaki sicil bir günlük
 * gecikmeyle işlenebiliyor; takvimdeki dünkü kupa maçı da kaçmasın.
 * Aynı maç iki kaynakta varsa sicil kaydı kalır.
 */
export function candidateEntries(pages, calendarMatches) {
  const list = [...(pages || [])];
  const seen = new Set(list.map(ledgerKey));
  for (const match of calendarMatches || []) {
    if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff || !match.competitionId) continue;
    const entry = {
      slug: null,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      kickoff: match.kickoff,
      competitionId: match.competitionId,
      status: match.status,
      providerStatus: match.providerStatus,
      score: match.score || null
    };
    const key = ledgerKey(entry);
    if (seen.has(key)) continue;
    if (list.some((page) => page.competitionId === entry.competitionId && free.istanbulDayOf(page.kickoff) === free.istanbulDayOf(entry.kickoff)
      && free.clubMatches(page.homeTeam, entry.homeTeam) && free.clubMatches(page.awayTeam, entry.awayTeam))) continue;
    seen.add(key);
    list.push(entry);
  }
  return list;
}

export function ledgerKey(entry) {
  return entry.slug || `${entry.competitionId}:${free.clubCore(entry.homeTeam)}|${free.clubCore(entry.awayTeam)}|${free.istanbulDayOf(entry.kickoff)}`;
}

/** TFF satırlarını defter satırlarına çevirir (tarihli kupa / tarihsiz lig). */
export function rowsFromPage(competitionId, kind, html) {
  if (kind === "cup") {
    return free.parseTffCupMatches(html).map((row) => ({ ...row, competitionId }));
  }
  return tff.parseSeasonFixtureList(html)
    .filter((row) => row.score)
    .map((row) => ({ date: null, home: row.homeName, away: row.awayName, score: row.score, tffMatchId: row.tffMatchId, competitionId }));
}

export function resolveAgainst(entries, rows, verifiedAt) {
  const results = [];
  for (const entry of entries) {
    const hit = free.findFreeResult(entry, rows.filter((row) => row.competitionId === entry.competitionId));
    if (!hit) continue;
    results.push({
      slug: entry.slug || null,
      key: ledgerKey(entry),
      identity: entry.identity || null,
      competitionId: entry.competitionId,
      homeTeam: entry.homeTeam,
      awayTeam: entry.awayTeam,
      tffHome: hit.home,
      tffAway: hit.away,
      date: free.istanbulDayOf(entry.kickoff),
      score: { home: hit.score.home, away: hit.score.away },
      source: "tff",
      sourceUrl: hit.tffMatchId ? tff.matchDetailUrl(hit.tffMatchId) : null,
      verifiedAt
    });
  }
  return results;
}

export function mergeLedger(ledger, additions) {
  const keyOf = (item) => item.key || item.slug;
  const bySlug = new Map((ledger.results || []).map((item) => [keyOf(item), item]));
  let added = 0;
  for (const item of additions) {
    const previous = bySlug.get(keyOf(item));
    if (previous && previous.score && previous.score.home === item.score.home && previous.score.away === item.score.away) continue;
    bySlug.set(keyOf(item), item);
    added += 1;
  }
  const results = [...bySlug.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(keyOf(a)).localeCompare(String(keyOf(b))));
  return { added, ledger: { version: 1, source: "TFF (tff.org, kaynak gösterilerek)", updatedAt: ledger.updatedAt || null, results } };
}

async function main() {
  const registry = readJson(REGISTRY, { pages: [] });
  const calendar = readJson(CALENDAR, { matches: [] });
  const now = Date.now();
  const pending = unresolvedEntries(candidateEntries(registry.pages, calendar.matches), now);
  // Depoda zaten duran ücretsiz sonuçla çözülenler ağ isteği gerektirmez.
  const localRows = free.collectFreeResultRows(root);
  const open = pending.filter((entry) => !free.findFreeResult(entry, localRows));
  const byCompetition = new Map();
  for (const entry of open) {
    if (!TFF_PAGES[entry.competitionId]) continue;
    if (!byCompetition.has(entry.competitionId)) byCompetition.set(entry.competitionId, []);
    byCompetition.get(entry.competitionId).push(entry);
  }
  console.log(`[free-results] skorsuz maç: ${pending.length} (yerel veriyle çözülen ${pending.length - open.length}); TFF'de aranacak: ${[...byCompetition.values()].reduce((sum, list) => sum + list.length, 0)}`);

  const verifiedAt = new Date(now).toISOString();
  const additions = [];
  let first = true;
  for (const [competitionId, entries] of byCompetition) {
    const page = TFF_PAGES[competitionId];
    if (!first) await sleep(REQUEST_GAP_MS);
    first = false;
    try {
      const html = await tff.fetchTffPage(page.url);
      const rows = rowsFromPage(competitionId, page.kind, html);
      const found = resolveAgainst(entries, rows, verifiedAt);
      console.log(`[free-results] ${competitionId}: ${rows.length} TFF sonucu, ${found.length}/${entries.length} maç eşleşti`);
      additions.push(...found);
    } catch (error) {
      console.warn(`[free-results] ${competitionId}: TFF okunamadı (${error.message}); defter korunuyor`);
    }
  }

  const current = readJson(LEDGER, { results: [] });
  const { added, ledger } = mergeLedger(current, additions);
  console.log(`[free-results] deftere yeni/değişen sonuç: ${added}`);
  if (!APPLY || !added) return;
  ledger.updatedAt = verifiedAt;
  fs.writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  console.log(`[free-results] yazıldı: ${path.relative(root, LEDGER)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    // Kaynak hatası derlemeyi/işi kırmaz: sayfa "sonuç bilgisi yok" kutusunu gösterir.
    console.warn(`[free-results] atlandı: ${error.message}`);
  });
}
