/**
 * YAYIN BİLGİSİ İZLEYİCİSİ — "Yayın bilgisi bekleniyor"u kapatan servis.
 *
 * NE YAPAR. O günün öncelikli maçlarını (services/broadcastSchedule.js#
 * selectBroadcastMatches, yayın sayfasıyla aynı liste) yayıncıların KENDİ
 * akışlarında ve tarihli basın programında arar (services/broadcastSources.js),
 * kaynakları birbirine karşı oylar ve sonucu `data/broadcast-schedule.json`
 * biçiminde döndürür. Ağ (`fetchText`) ve saat (`now`) dışarıdan verilir;
 * test sahte akışlarla, cron gerçek ağla çağırır.
 *
 * ZAMANLAMA (tek 10 dakikalık cron, karar burada):
 *   - 06:00 (Europe/Istanbul) sonrası günün İLK koşusu → o günün TÜM maçları
 *     taranır (doğrulanmışlar dahil; yayıncı değiştiyse düzelsin).
 *   - Kanalı eksik/tek kaynaklı maçlar maç saatine kadar 30 dk'da bir,
 *     maça 3 saatten az kaldıysa 10 dk'da bir yeniden aranır.
 *   - Başlamış maç aranmaz. Elle girilmiş kayıt (admin paneli ya da
 *     data/broadcast-verifications.json) olan maç HİÇ aranmaz ve otomatik
 *     sonuç onu asla ezmez.
 *
 * KAYIT. Her deneme (maç, kaynak, sonuç, saat) `log` dizisine yazılır;
 * maça 1 saat kala kanalı hâlâ olmayan maçlar `alerts` olarak döner
 * (bildirimi çağıran gönderir, bkz. services/broadcastAlerts.js).
 */
const {
  BEIN_CHANNELS,
  SOURCES,
  daySlug,
  decideBroadcast,
  findFotomacProgramUrl,
  kickoffClock,
  parseBeinChannelPage,
  parseFotomacProgram,
  parseSSportSchedule,
  parseTrt1Schedule,
  rowMatches
} = require("./broadcastSources.js");

const ISTANBUL = "Europe/Istanbul";
const DAILY_SCAN_HOUR = 6;
const NEAR_WINDOW_MIN = 180;
const NEAR_INTERVAL_MIN = 10;
const FAR_INTERVAL_MIN = 30;
const ALERT_WINDOW_MIN = 60;
// Cron birkaç saniye geç tetiklenebilir; 10 dk aralık 9 dk 30 sn'de dolmuş sayılır.
const JITTER_MS = 30 * 1000;
const LOG_KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const LOG_MAX = 3000;

const URLS = Object.freeze({
  bein: (channelSlug, day) => `https://www.beinsports.com.tr/yayin-akisi/${channelSlug}/${daySlug(day)}`,
  ssport: () => "https://www.ssportplus.com/yayin-akisi/",
  trt1: () => "https://www.trt1.com.tr/yayin-akisi",
  fotomacSitemap: () => "https://www.fotomac.com.tr/sitemap/news.xml"
});

/** Turnuva → hangi yayıncı akışına bakılır (hak haritası; services/broadcastRights.js). */
function sourceKeysFor(match, competitionId) {
  const { COMPETITION_RIGHTS } = require("./broadcastRights.js");
  const rights = COMPETITION_RIGHTS[String(competitionId || "")];
  // Yayıncının kendi akışı önce (kanal adının yazımı oradan alınır), basın en sonda.
  const keys = new Set();
  if (!rights || rights.includes("bein-sports")) keys.add("bein");
  if (!rights || rights.includes("s-sport")) keys.add("ssport");
  if (!rights || rights.includes("trt") || rights.includes("tabii")) keys.add("trt1");
  keys.add("fotomac");
  return keys;
}

function text(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function istanbulParts(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: ISTANBUL, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

function istanbulClock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = istanbulParts(d);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** Maçın kalıcı anahtarı: sağlayıcı numarası varsa o, yoksa gün|ev|deplasman. */
function matchKey(match, day) {
  const id = text(match.providerId || (match.providerIds && match.providerIds.apiFootball) || "");
  return id ? `${day}#${id}` : `${day}|${text(match.homeTeam)}|${text(match.awayTeam)}`;
}

function sameEntry(entry, match, day) {
  if (!entry || entry.date !== day) return false;
  const id = text(match.providerId || (match.providerIds && match.providerIds.apiFootball) || "");
  if (id && text(entry.providerId) === id) return true;
  return text(entry.homeTeam) === text(match.homeTeam) && text(entry.awayTeam) === text(match.awayTeam);
}

/**
 * Bu maç bu koşuda aranmalı mı?
 * @returns {{due:boolean, reason:string}}
 */
function dueDecision({ match, check, record, nowMs, dailyScan }) {
  const kickoff = Date.parse(text(match.kickoff));
  if (!Number.isFinite(kickoff)) return { due: false, reason: "saat-yok" };
  if (kickoff <= nowMs) return { due: false, reason: "başladı" };
  if (dailyScan) return { due: true, reason: "06:00 günlük tarama" };
  if (record && record.state === "verified") return { due: false, reason: "doğrulandı" };
  const minutesLeft = (kickoff - nowMs) / 60000;
  const interval = minutesLeft <= NEAR_WINDOW_MIN ? NEAR_INTERVAL_MIN : FAR_INTERVAL_MIN;
  const last = check && Date.parse(check.lastCheckedAt);
  if (!Number.isFinite(last)) return { due: true, reason: "ilk deneme" };
  return nowMs - last >= interval * 60000 - JITTER_MS
    ? { due: true, reason: `${interval} dk aralık` }
    : { due: false, reason: `${interval} dk dolmadı` };
}

/** Kaynak sayfalarını bu koşu içinde bir kez indirir. */
function makeLoader(fetchText) {
  const cache = new Map();
  return (url) => {
    if (!cache.has(url)) cache.set(url, Promise.resolve().then(() => fetchText(url)).catch((error) => ({ ok: false, reason: String((error && error.message) || error), body: "" })));
    return cache.get(url);
  };
}

/** Bugünden itibaren aynı Pzt–Paz haftasında mı? beIN akışı yalnızca o haftanın günlerini gösterir. */
function inCurrentWeek(day, today) {
  const toDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const t = toDate(today);
  const weekday = (new Date(t).getUTCDay() + 6) % 7; // Pzt=0
  const monday = t - weekday * 86400000;
  const target = toDate(day);
  return target >= monday && target < monday + 7 * 86400000;
}

/** Bir gün için kaynak satırlarını getirir: { key → {ok, url, rows, reason} }. */
async function loadSourceRows(day, today, wanted, load) {
  const out = {};
  const jobs = [];
  if (wanted.has("bein")) {
    if (!inCurrentWeek(day, today)) {
      out.bein = { ok: false, url: URLS.bein("beinsports", day), rows: [], reason: "beIN akışı bu haftanın dışında" };
    } else {
      jobs.push(Promise.all(BEIN_CHANNELS.map(async (channel) => {
        const url = URLS.bein(channel.slug, day);
        const res = await load(url);
        return { url, res, rows: res.ok ? parseBeinChannelPage(res.body, channel.label) : [] };
      })).then((pages) => {
        const okPages = pages.filter((p) => p.res.ok);
        out.bein = {
          ok: okPages.length > 0,
          url: URLS.bein("beinsports", day),
          pages: pages.map((p) => ({ url: p.url, ok: p.res.ok, reason: p.res.reason || "" })),
          rows: pages.flatMap((p) => p.rows.map((row) => ({ ...row, url: p.url }))),
          reason: okPages.length ? "" : (pages[0] && pages[0].res.reason) || "alınamadı"
        };
      }));
    }
  }
  if (wanted.has("ssport")) {
    const url = URLS.ssport();
    jobs.push(load(url).then((res) => { out.ssport = { ok: res.ok, url, rows: res.ok ? parseSSportSchedule(res.body) : [], reason: res.reason || "" }; }));
  }
  if (wanted.has("trt1")) {
    const url = URLS.trt1();
    jobs.push(load(url).then((res) => { out.trt1 = { ok: res.ok, url, rows: res.ok ? parseTrt1Schedule(res.body) : [], reason: res.reason || "" }; }));
  }
  if (wanted.has("fotomac")) {
    jobs.push(load(URLS.fotomacSitemap()).then(async (map) => {
      const url = map.ok ? findFotomacProgramUrl(map.body, day) : "";
      if (!url) { out.fotomac = { ok: false, url: URLS.fotomacSitemap(), rows: [], reason: map.ok ? "günün maç programı haberi henüz yok" : (map.reason || "site haritası alınamadı") }; return; }
      const res = await load(url);
      out.fotomac = { ok: res.ok, url, rows: res.ok ? parseFotomacProgram(res.body, day) : [], reason: res.reason || "" };
    }));
  }
  await Promise.all(jobs);
  return out;
}

function recordFor(match, day, decision, nowIso, competitionName) {
  const channels = decision.channels;
  return {
    date: day,
    homeTeam: text(match.homeTeam),
    awayTeam: text(match.awayTeam),
    providerId: text(match.providerId || match.id || ""),
    kickoff: text(match.kickoff),
    competition: competitionName || "",
    turkey: channels[0],
    ...(channels.length > 1 ? { additionalChannels: channels.slice(1) } : {}),
    state: decision.state === "verified" ? "verified" : "unverified",
    ...(decision.conflict ? { conflict: true } : {}),
    sources: decision.sources.map((s) => ({ source: s.source, name: (SOURCES[s.source] || {}).name || s.source, url: s.url, channels: s.channels })),
    sourceUrl: (decision.sources.find((s) => (SOURCES[s.source] || {}).official) || decision.sources[0] || {}).url || "",
    verifiedAt: nowIso
  };
}

function sameChannels(a, b) {
  if (!a || !b) return !a && !b;
  const list = (r) => [r.turkey, ...(r.additionalChannels || [])].join("|");
  return list(a) === list(b) && a.state === b.state;
}

/**
 * Tek koşu.
 *
 * @param {object} o
 * @param {Date}   [o.now]
 * @param {object[]} o.matches        fikstür (data/fixture-calendar.json + data/matches.json)
 * @param {object} [o.state]          önceki data/broadcast-schedule.json
 * @param {object[]} [o.manualRecords] elle girilmiş kayıtlar (admin + verifications)
 * @param {object[]} [o.log]          önceki deneme kütüğü
 * @param {(url:string)=>Promise<{ok:boolean,body:string,reason?:string}>} o.fetchText
 * @param {"auto"|"full"} [o.mode]    full: zaman aralıklarına bakmadan tüm maçları tara (CLI)
 * @param {string[]} [o.days]         yalnızca full modda; varsayılan bugün
 */
async function runBroadcastWatch({ now = new Date(), matches = [], state = {}, manualRecords = [], log = [], fetchText, mode = "auto", days } = {}) {
  const {
    competitionDisplayName,
    isManualMatch,
    selectBroadcastMatches
  } = require("./broadcastSchedule.js");
  const { resolveCompetitionId } = require("./competitionCatalog.js");

  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const local = istanbulParts(now);
  const today = local.day;
  const scanDays = mode === "full" && Array.isArray(days) && days.length ? days : [today];
  const previous = state && typeof state === "object" ? state : {};
  const prevRecords = Array.isArray(previous.records) ? previous.records : [];
  const prevChecks = Array.isArray(previous.checks) ? previous.checks : [];
  const dailyScan = mode === "full" || (local.hour >= DAILY_SCAN_HOUR && previous.dailyScanDay !== today);

  const entries = [];
  const logEntry = (entry) => entries.push({ at: nowIso, ...entry });

  // 1) Hedefler ve aranma kararı.
  const targets = [];
  for (const day of scanDays) {
    for (const match of selectBroadcastMatches(matches, { day })) {
      const label = `${text(match.homeTeam)} - ${text(match.awayTeam)}`;
      if (isManualMatch(match, manualRecords)) { targets.push({ day, match, label, manual: true }); continue; }
      const record = prevRecords.find((r) => sameEntry(r, match, day));
      const check = prevChecks.find((c) => sameEntry(c, match, day));
      const decision = mode === "full" ? { due: Date.parse(text(match.kickoff)) > nowMs || day !== today, reason: "elle tam tarama" } : dueDecision({ match, check, record, nowMs, dailyScan });
      targets.push({ day, match, label, record, check, ...decision });
    }
  }

  // 2) Kaynakları yalnızca aranacak maç varsa, gün başına bir kez indir.
  const load = makeLoader(fetchText);
  const rowsByDay = new Map();
  for (const day of scanDays) {
    const due = targets.filter((t) => t.day === day && t.due && !t.manual);
    if (!due.length) continue;
    const wanted = new Set();
    for (const t of due) for (const key of sourceKeysFor(t.match, resolveCompetitionId(t.match))) wanted.add(key);
    rowsByDay.set(day, await loadSourceRows(day, today, wanted, load));
  }

  // 3) Maç başına karar.
  const records = prevRecords.filter((r) => r && r.date >= today && !targets.some((t) => t.day === r.date && t.manual && sameEntry(r, t.match, t.day)));
  const checks = prevChecks.filter((c) => c && c.date >= today);
  let changed = false;
  const summary = { today, mode, dailyScan, targets: targets.length, checked: 0, verified: 0, unverified: 0, conflict: 0, pending: 0, manual: 0, skipped: 0 };

  for (const t of targets) {
    if (t.manual) { summary.manual += 1; continue; }
    if (!t.due) { summary.skipped += 1; continue; }
    summary.checked += 1;
    const sources = rowsByDay.get(t.day) || {};
    const wanted = sourceKeysFor(t.match, resolveCompetitionId(t.match));
    const findings = [];
    const probe = { ...t.match, __day: t.day };
    for (const key of wanted) {
      const src = sources[key];
      if (!src) continue;
      if (!src.ok) { logEntry({ date: t.day, match: t.label, kickoff: kickoffClock(t.match), source: key, url: src.url, result: "kaynak-alınamadı", reason: src.reason }); continue; }
      const hits = src.rows.filter((row) => rowMatches(probe, row));
      if (!hits.length) { logEntry({ date: t.day, match: t.label, kickoff: kickoffClock(t.match), source: key, url: src.url, result: "listelenmiyor" }); continue; }
      const channels = [...new Set(hits.flatMap((h) => h.channels))];
      const url = (hits[0] && hits[0].url) || src.url;
      findings.push({ source: key, url, channels });
      logEntry({ date: t.day, match: t.label, kickoff: kickoffClock(t.match), source: key, url, result: "bulundu", channels });
    }
    const decision = decideBroadcast(findings);
    logEntry({ date: t.day, match: t.label, kickoff: kickoffClock(t.match), source: "karar", result: decision.state, channels: decision.channels, reason: t.reason });

    const index = records.findIndex((r) => sameEntry(r, t.match, t.day));
    if (decision.channels.length) {
      const next = recordFor(t.match, t.day, decision, nowIso, competitionDisplayName(t.match));
      if (index >= 0) {
        if (!sameChannels(records[index], next)) changed = true;
        else next.verifiedAt = records[index].verifiedAt || nowIso;
        records[index] = next;
      } else {
        records.push(next);
        changed = true;
      }
      summary[decision.state === "verified" ? "verified" : decision.conflict ? "conflict" : "unverified"] += 1;
    } else {
      // Kaynak bu koşuda maçı listelemiyorsa ESKİ doğrulanmış kayıt korunur
      // (akış sayfası geçici olarak boş dönebilir); yalnızca kaynakların
      // açıkça ÇELİŞTİĞİ durumda eski kayıt düşer.
      if (index >= 0 && decision.conflict) { records.splice(index, 1); changed = true; }
      summary[decision.conflict ? "conflict" : "pending"] += 1;
    }

    const ci = checks.findIndex((c) => sameEntry(c, t.match, t.day));
    const prev = ci >= 0 ? checks[ci] : {};
    const nextCheck = {
      date: t.day,
      homeTeam: text(t.match.homeTeam),
      awayTeam: text(t.match.awayTeam),
      providerId: text(t.match.providerId || t.match.id || ""),
      kickoff: text(t.match.kickoff),
      lastCheckedAt: nowIso,
      attempts: Number(prev.attempts || 0) + 1,
      result: decision.state,
      ...(prev.alertedAt ? { alertedAt: prev.alertedAt } : {})
    };
    if (ci >= 0) checks[ci] = nextCheck; else checks.push(nextCheck);
  }

  // 4) Bildirim: maça ≤1 saat kala hâlâ gösterilecek kanal yok.
  const alerts = [];
  for (const t of targets) {
    if (t.manual || t.day !== today) continue;
    const kickoff = Date.parse(text(t.match.kickoff));
    const minutesLeft = (kickoff - nowMs) / 60000;
    if (!(minutesLeft > 0 && minutesLeft <= ALERT_WINDOW_MIN)) continue;
    const record = records.find((r) => sameEntry(r, t.match, t.day));
    if (record && text(record.turkey)) continue;
    const ci = checks.findIndex((c) => sameEntry(c, t.match, t.day));
    if (ci >= 0 && checks[ci].alertedAt) continue;
    const alert = { date: t.day, match: t.label, kickoff: kickoffClock(t.match), competition: competitionDisplayName(t.match), lastCheckedAt: ci >= 0 ? checks[ci].lastCheckedAt : "" };
    alerts.push(alert);
    if (ci >= 0) checks[ci] = { ...checks[ci], alertedAt: nowIso };
    else checks.push({ date: t.day, homeTeam: text(t.match.homeTeam), awayTeam: text(t.match.awayTeam), providerId: text(t.match.providerId || t.match.id || ""), kickoff: text(t.match.kickoff), alertedAt: nowIso, attempts: 0, result: "pending" });
    logEntry({ date: t.day, match: t.label, kickoff: alert.kickoff, source: "bildirim", result: "maça-1-saat-kala-kanal-yok" });
  }

  const nextState = {
    _comment: "OTOMATİK YAYIN TARAMASI ÇIKTISI — elle düzenlenmez. services/broadcastWatch.js (cron: /api/broadcast-watch, CLI: scripts/scan-broadcast-schedule.mjs) yazar. Elle girilen kanallar data/broadcast-overrides.json (admin paneli) ve data/broadcast-verifications.json içindedir ve buradaki kayıtları EZER (bkz. services/broadcastSchedule.js#verifiedBroadcast).",
    scannedAt: nowIso,
    days: [...new Set([...scanDays, ...records.map((r) => r.date)])].sort(),
    dailyScanDay: dailyScan ? today : (previous.dailyScanDay || ""),
    records: records.sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff))),
    checks: checks.sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)))
  };

  const keepFrom = nowMs - LOG_KEEP_MS;
  const nextLog = [...(Array.isArray(log) ? log : []), ...entries].filter((e) => Date.parse(e.at) >= keepFrom).slice(-LOG_MAX);
  return { state: nextState, log: nextLog, entries, alerts, changed, summary };
}

module.exports = {
  ALERT_WINDOW_MIN,
  DAILY_SCAN_HOUR,
  FAR_INTERVAL_MIN,
  NEAR_INTERVAL_MIN,
  NEAR_WINDOW_MIN,
  URLS,
  dueDecision,
  inCurrentWeek,
  istanbulClock,
  istanbulParts,
  matchKey,
  runBroadcastWatch,
  sourceKeysFor
};
