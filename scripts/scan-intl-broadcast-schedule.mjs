#!/usr/bin/env node
/**
 * ABD / İNGİLTERE MAÇ BAZINDA YAYIN TARAMASI.
 *
 * data/broadcast-intl-feeds.json içindeki RESMÎ yayın seçimi duyurularını
 * (lig ya da yayıncı) okur, önümüzdeki 8 günün kapsamdaki maçlarıyla
 * eşleştirir ve data/broadcast-match-intl.json'a yazar. Kayıt yoksa sayfa
 * lig düzeyi hak sahibini "Available on X (check local listings)" diye
 * gösterir.
 *
 * Ağ hatasında 0 ile çıkar ve önceki doğrulanmış kayıtları korur. Geçmişte
 * kalan (2 günden eski) kayıtlar budanır. Kanal tahmin edilmez: duyuruda
 * okunamayan maç kayda girmez.
 *
 *   node scripts/scan-intl-broadcast-schedule.mjs            # kuru koşu
 *   node scripts/scan-intl-broadcast-schedule.mjs --apply    # dosyaya yazar
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { parseBroadcastSelections } from "./lib/intlScheduleParser.mjs";
import { collectWatchMatches } from "./lib/whereToWatch.mjs";

const require = createRequire(import.meta.url);
const { istanbulDay } = require("../services/matchStatus.js");

const root = process.cwd();
const FEEDS = path.join(root, "data", "broadcast-intl-feeds.json");
const OUT = path.join(root, "data", "broadcast-match-intl.json");

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

/** Duyurudan gelen satırları maç listesine bağlar; eşleşmeyen satır atılır. */
export function mergeRecords({ previous = [], parsed = [], watchRows = [], now = new Date() }) {
  const cutoff = istanbulDay(new Date(now.getTime() - 2 * 86400000).toISOString());
  const records = previous.filter((record) => record && String(record.date) >= cutoff).map((record) => ({ ...record }));
  const { regionBroadcastMatches } = require("../services/intlBroadcast.js");
  let added = 0;
  for (const item of parsed) {
    const row = watchRows.find((candidate) => candidate.competitionId === item.competition && regionBroadcastMatches(candidate.match, { ...item, date: item.day }));
    if (!row) continue;
    const key = (record) => record.date === item.day && record.competition === item.competition && regionBroadcastMatches(row.match, record);
    let record = records.find(key);
    if (!record) {
      record = { date: item.day, homeTeam: row.match.homeTeam, awayTeam: row.match.awayTeam, competition: item.competition };
      records.push(record);
    }
    record[item.region] = { channels: item.channels, source: item.sourceName, sourceUrl: item.sourceUrl, verifiedAt: now.toISOString() };
    added += 1;
  }
  records.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.homeTeam).localeCompare(String(b.homeTeam)));
  return { records, added };
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { "user-agent": "FutbolRadar schedule check", accept: "text/html" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const now = new Date();
  const feeds = readJson(FEEDS, { feeds: [] }).feeds || [];
  const previous = readJson(OUT, { records: [] });
  const { rows } = collectWatchMatches({ root, now });
  const parsed = [];
  let failures = 0;
  for (const feed of feeds) {
    if (feed.format !== "broadcast-selections") continue;
    for (const url of feed.pages || []) {
      if (!/^https:\/\//.test(url)) continue;
      try {
        const html = await fetchText(url);
        for (const item of parseBroadcastSelections(html, { year: now.getUTCFullYear() })) {
          parsed.push({ ...item, region: feed.region, competition: feed.competition, sourceName: feed.sourceName, sourceUrl: url });
        }
      } catch (error) {
        failures += 1;
        console.warn(`[intl-broadcast] ${feed.id}: ${url} okunamadı (${error.message}); önceki kayıtlar korunuyor.`);
      }
    }
  }
  const { records, added } = mergeRecords({ previous: previous.records || [], parsed, watchRows: rows, now });
  console.log(`[intl-broadcast] ${parsed.length} satır okundu, ${added} maç eşleşti, ${records.length} kayıt, ${failures} kaynak okunamadı.`);
  if (!apply) return;
  const next = { ...previous, scannedAt: now.toISOString(), records };
  fs.writeFileSync(OUT, `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.warn(`[intl-broadcast] tarama tamamlanamadı: ${error.message}`);
    process.exit(0);
  });
}
