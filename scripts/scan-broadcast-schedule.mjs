#!/usr/bin/env node
/**
 * ÖNÜMÜZDEKİ 7 GÜNÜN MAÇLARI HANGİ KANALDA — RESMÎ YAYIN AKIŞI TARAMASI.
 *
 * Kanal bilgisi YALNIZCA yayıncıların kendi, herkese açık yayın akışı
 * sayfalarından okunur (services/broadcastFeeds.js):
 *
 *   beIN SPORTS 1-4 / HABER  → beinsports.com.tr/yayin-akisi
 *   TRT 1, TRT Spor, TRT Spor Yıldız, tabii Spor → trt1.com.tr, trtspor.com.tr
 *   S Sport, S Sport 2, S Sport Plus → ssportplus.com/yayin-akisi
 *
 * Ücretli veri sağlayıcısına istek ATILMAZ.
 *
 * TAHMİN ETMEZ, DOĞRULAR. Bir maç için kanal ancak akışta İKİ TAKIM ve
 * BAŞLAMA SAATİ (−20/+10 dk) birlikte tutan, tekrar olmayan bir kayıt
 * bulunduğunda yazılır. Tekrar yayınlar, maç önü programları ve özetler bu
 * kuralla elenir. Bulunamayan maç için kayıt yazılmaz; sayfada yayın kutusu
 * hiç çizilmez.
 *
 * DEĞİŞİKLİĞİ DÜZELTİR. Çıktı her koşuda yeniden yazılır; kanal ya da saat
 * değişirse yeni hâli yazılır ve günlüğe düşülür. Bir yayıncının akışı o
 * koşuda hiç alınamazsa, o yayıncıdan gelen önceki kayıtlar (bugün ve
 * sonrası) korunur — ağ hatası doğru bilgiyi silmez.
 *
 * SIKLIK (--cadence). Zamanlanmış iş saatte bir çağırır. Bugün maç varsa
 * her çağrıda, yoksa günde üç kez (09, 15, 21 TSİ) tarar.
 *
 * Kullanım:
 *   node scripts/scan-broadcast-schedule.mjs                 (kuru koşu)
 *   node scripts/scan-broadcast-schedule.mjs --apply         (7 gün)
 *   node scripts/scan-broadcast-schedule.mjs --apply --days=3
 *   node scripts/scan-broadcast-schedule.mjs --apply --cadence
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();

const { istanbulDay } = require("../services/matchStatus.js");
const { sameClub } = require("../services/superLigTeams.js");
const { competitionDisplayName } = require("../services/broadcastSchedule.js");
const feeds = require("../services/broadcastFeeds.js");

const OUTPUT = path.join(root, "data", "broadcast-schedule.json");
const apply = process.argv.includes("--apply");
const cadence = process.argv.includes("--cadence");
const daysArg = process.argv.find((arg) => arg.startsWith("--days="));
const DAY_COUNT = Math.max(1, Math.min(7, Number(daysArg ? daysArg.split("=")[1] : 7) || 7));
const FETCH_TIMEOUT_MS = 20000;
const PAUSE_MS = 250;
const CADENCE_HOURS = new Set([9, 15, 21]);

function log(line) {
  console.log(`[broadcast-scan] ${line}`);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function dayOffset(offset, now = Date.now()) {
  return istanbulDay(new Date(now + offset * 86400000).toISOString());
}

function istanbulHour(now = Date.now()) {
  return new Date(now + 3 * 3600000).getUTCHours();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Pencere içindeki maçlar: TFF Süper Lig fikstürü + fikstür takvimi + küratörlü maçlar. */
function windowMatches(days) {
  const daySet = new Set(days);
  const rows = [];
  const tff = readJson(path.join(root, "data", "super-lig-fixtures.json"), {});
  for (const round of Array.isArray(tff.rounds) ? tff.rounds : []) {
    for (const match of Array.isArray(round.matches) ? round.matches : []) {
      rows.push({ ...match, competitionId: match.competitionId || "super-lig", league: match.league || "Süper Lig" });
    }
  }
  const calendar = readJson(path.join(root, "data", "fixture-calendar.json"), {});
  rows.push(...(Array.isArray(calendar.matches) ? calendar.matches : []));
  const curated = readJson(path.join(root, "data", "matches.json"), []);
  rows.push(...(Array.isArray(curated) ? curated : (curated.matches || [])));

  const picked = [];
  for (const match of rows) {
    if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff) continue;
    if (!Number.isFinite(Date.parse(match.kickoff))) continue;
    const day = istanbulDay(match.kickoff);
    if (!daySet.has(day)) continue;
    const duplicate = picked.find((other) => other.day === day && sameClub(other.match.homeTeam, match.homeTeam) && sameClub(other.match.awayTeam, match.awayTeam));
    if (duplicate) continue;
    picked.push({ day, match });
  }
  return picked.sort((a, b) => Date.parse(a.match.kickoff) - Date.parse(b.match.kickoff));
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; FutbolRadarBot/1.0; +https://www.futbolradar.com/veri-notu.html)",
        "accept-language": "tr-TR,tr;q=0.9"
      }
    });
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}`, body: "" };
    return { ok: true, reason: "", body: await response.text() };
  } catch (error) {
    return { ok: false, reason: (error && error.name === "AbortError") ? "zaman aşımı" : String((error && error.message) || error), body: "" };
  } finally {
    clearTimeout(timer);
  }
}

const WEEKDAY_TAGS = ["pazar", "pazartesi", "sali", "carsamba", "persembe", "cuma", "cumartesi"];

/**
 * Sayfayı indirip ayrıştırır. Yayıncı sayfaları ara sıra BOŞ liste dönüyor
 * (aynı adres bir koşuda dolu, bir sonrakinde boş); boş gelen sayfa iki kez
 * daha denenir. Yine boşsa adres `failedUrls`e yazılır ve o sayfadan gelen
 * önceki doğrulamalar korunur.
 */
async function fetchParsed(url, parse, label, failedUrls) {
  let reason = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await sleep(1500 * attempt);
    const result = await fetchText(url);
    if (!result.ok) {
      reason = result.reason;
      continue;
    }
    const parsed = parse(result.body);
    if (parsed.length) return { parsed, body: result.body };
    reason = "boş liste";
  }
  failedUrls.add(url);
  log(`${label}: alınamadı — ${reason}`);
  return { parsed: [], body: "" };
}

/** Tüm akışları indirir; her yayıncı için alınan kayıtlar ve başarı durumu. */
async function collectEntries(days) {
  const status = { bein: { ok: 0, failed: 0 }, trt: { ok: 0, failed: 0 }, ssport: { ok: 0, failed: 0 } };
  const failedUrls = new Set();
  const entries = [];
  const count = (key, parsed) => {
    if (parsed.length) status[key].ok += 1;
    else status[key].failed += 1;
    entries.push(...parsed);
  };

  // beIN: kanal × gün sayfaları (sayfalar içinde bulunulan haftayı verir;
  // sayfası henüz yayımlanmamış gün boş döner).
  const tags = [...new Set(days.map((day) => WEEKDAY_TAGS[new Date(`${day}T12:00:00+03:00`).getUTCDay()]))];
  const firstUrl = feeds.beinUrl("beinsports", tags[0]);
  const first = await fetchParsed(firstUrl, (body) => feeds.parseBeinSchedule(body, firstUrl), `beIN beinsports/${tags[0]}`, failedUrls);
  count("bein", first.parsed);
  const channels = first.body ? feeds.beinChannelsFromPage(first.body) : [...feeds.BEIN_CHANNELS];
  for (const channel of channels) {
    for (const tag of tags) {
      const url = feeds.beinUrl(channel.rewriteId, tag);
      if (url === firstUrl) continue;
      await sleep(PAUSE_MS);
      const { parsed } = await fetchParsed(url, (body) => feeds.parseBeinSchedule(body, url), `beIN ${channel.rewriteId}/${tag}`, failedUrls);
      count("bein", parsed);
    }
  }

  for (const page of feeds.TRT_PAGES) {
    await sleep(PAUSE_MS);
    const { parsed } = await fetchParsed(page.url, (body) => feeds.parseTrtSchedule(body, page.url, page.source), `TRT ${page.url}`, failedUrls);
    count("trt", parsed);
  }

  const { parsed } = await fetchParsed(feeds.SSPORT_URL, (body) => feeds.parseSsportSchedule(body, feeds.SSPORT_URL), "S Sport", failedUrls);
  count("ssport", parsed);

  for (const [key, value] of Object.entries(status)) {
    log(`${key}: ${value.ok} sayfa okundu, ${value.failed} sayfa boş/alınamadı`);
  }
  log(`${entries.length} akış kaydı toplandı.`);
  return { entries, failedUrls };
}

function recordFor(day, match, hits, now) {
  const channels = hits.map((hit) => hit.channel);
  const sources = [];
  for (const hit of hits) {
    if (!sources.some((source) => source.url === hit.sourceUrl)) sources.push({ name: hit.source, url: hit.sourceUrl, feed: hit.feed });
  }
  return {
    date: day,
    homeTeam: String(match.homeTeam || ""),
    awayTeam: String(match.awayTeam || ""),
    providerId: String(match.providerId || match.id || ""),
    kickoff: String(match.kickoff || ""),
    competition: competitionDisplayName(match),
    turkey: channels[0],
    additionalChannels: channels.slice(1),
    source: sources[0].name,
    sourceUrl: sources[0].url,
    sources,
    verifiedAt: now
  };
}

async function main() {
  const now = Date.now();
  const days = Array.from({ length: DAY_COUNT }, (_, index) => dayOffset(index, now));
  const targets = windowMatches(days);
  const today = days[0];
  const matchToday = targets.some((target) => target.day === today);
  log(`${days[0]} … ${days[days.length - 1]} → ${targets.length} maç (bugün ${matchToday ? "maç var" : "maç yok"}).`);

  if (cadence && !matchToday && !CADENCE_HOURS.has(istanbulHour(now))) {
    log(`maç günü değil ve saat ${istanbulHour(now)}:00 TSİ tarama saatlerinden değil (09/15/21) — atlandı.`);
    return;
  }

  const { entries, failedUrls } = await collectEntries(days);
  const verifiedAt = new Date(now).toISOString();
  const records = [];
  const missing = [];
  for (const { day, match } of targets) {
    const hits = feeds.findBroadcastEntries(match, entries);
    if (hits.length) records.push(recordFor(day, match, hits, verifiedAt));
    else missing.push(`${day} ${match.homeTeam} - ${match.awayTeam}`);
  }

  // Bu koşuda okunamayan (ya da boş dönen) sayfadan gelmiş önceki
  // doğrulamalar korunur: geçici bir ağ/sunucu sorunu doğru bilgiyi silmez.
  // Sayfa okunduysa ve maç artık orada değilse kayıt düşer (kanal değişti).
  const previous = readJson(OUTPUT, { records: [] });
  for (const old of previous.records || []) {
    if (String(old.date) < today) continue;
    const urls = (Array.isArray(old.sources) ? old.sources : []).map((source) => source.url).filter(Boolean);
    if (!urls.length || !urls.every((url) => failedUrls.has(url))) continue;
    if (records.some((row) => row.date === old.date && sameClub(row.homeTeam, old.homeTeam) && sameClub(row.awayTeam, old.awayTeam))) continue;
    if (!targets.some((target) => target.day === old.date && sameClub(target.match.homeTeam, old.homeTeam) && sameClub(target.match.awayTeam, old.awayTeam))) continue;
    records.push(old);
    const index = missing.indexOf(`${old.date} ${old.homeTeam} - ${old.awayTeam}`);
    if (index >= 0) missing.splice(index, 1);
    log(`KORUNDU (sayfa okunamadı) ${old.date} ${old.homeTeam} - ${old.awayTeam}: ${old.turkey}`);
  }
  records.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));

  for (const row of records) log(`DOĞRULANDI ${row.date} ${row.homeTeam} - ${row.awayTeam}: ${[row.turkey, ...(row.additionalChannels || [])].join(" / ")} (${row.source})`);
  for (const line of missing) log(`BULUNAMADI ${line}`);
  log(`${records.length} maçın kanalı doğrulandı, ${missing.length} maç akışlarda bulunamadı.`);

  const before = new Map((previous.records || []).map((row) => [`${row.date}|${row.homeTeam}|${row.awayTeam}`, row]));
  for (const row of records) {
    const old = before.get(`${row.date}|${row.homeTeam}|${row.awayTeam}`);
    if (old && old.turkey !== row.turkey) log(`DEĞİŞTİ ${row.date} ${row.homeTeam} - ${row.awayTeam}: "${old.turkey}" → "${row.turkey}"`);
  }

  if (!apply) {
    log("kuru koşu — dosya yazılmadı (--apply ile yazar).");
    return;
  }

  // İçerik değişmediyse dosyaya dokunulmaz (gereksiz commit/dağıtım olmasın).
  const strip = (rows) => JSON.stringify((rows || []).map(({ verifiedAt: _v, ...rest }) => rest));
  if (strip(previous.records) === strip(records) && JSON.stringify(previous.days) === JSON.stringify(days)) {
    log("değişiklik yok — dosya yazılmadı.");
    return;
  }

  const payload = {
    _comment: "OTOMATİK YAYIN TARAMASI ÇIKTISI — elle düzenlenmez. scripts/scan-broadcast-schedule.mjs yayıncıların resmî yayın akışlarından (beIN SPORTS, TRT, S Sport) yeniden yazar. Elle doğrulanmış kayıtlar data/broadcast-verifications.json ve data/broadcast-match-overrides.json içindedir ve buradaki kayıtları EZER.",
    scannedAt: new Date(now).toISOString(),
    days,
    records
  };
  fs.writeFileSync(OUTPUT, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  log(`yazıldı: ${path.relative(root, OUTPUT)}`);
}

main().catch((error) => {
  console.error(`[broadcast-scan] koşu düştü: ${(error && error.message) || error}`);
  // TARAMA DÜŞERSE SİTE DÜŞMEZ: çıktı dosyası olduğu gibi kalır.
  process.exitCode = 0;
});
