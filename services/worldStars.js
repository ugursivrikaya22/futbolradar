"use strict";

/**
 * DÜNYA YILDIZLARI — ORTAK MODEL.
 *
 * Seçili 50 oyuncunun (config/world-stars.json) kalıcı analiz sayfaları,
 * merkez sayfa ve maç raporlarındaki otomatik bağlantılar bu modülden
 * beslenir. Her bölüm YALNIZCA depodaki gerçek veriden kurulur:
 *
 *   • Sezon istatistiği  → data/competition-leaders.json (lig gol/asist
 *     listeleri: maç, gol, asist, dakika, sıralama). Süper Lig'de gol ve gol
 *     sırası daha tazeyse data/league-leaders.json'dan alınır.
 *   • Son maçlar         → data/player-match-history.json
 *   • Sıradaki maç       → data/fixture-calendar.json + data/super-lig-fixtures.json,
 *     kanal services/broadcastSchedule.js (sitenin geri kalanıyla aynı kural).
 *   • Transfer radarı    → data/transfer-radar.json
 *
 * KURAL: veri yoksa bölüm modelde `null` olur ve sayfada çizilmez. Hiçbir
 * sayı, kulüp ya da kanal tahmin edilmez. Veri kaynağının adı modele
 * girmez (sayfada görünmez).
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CONFIG_PATH = path.join(ROOT, "config", "world-stars.json");
const ANALYSIS_PATH = path.join(ROOT, "data", "world-stars-analysis.json");

const SEASON_LABEL = "2026-27";
const TR_DIR = "dunya-yildizlari";
const EN_DIR = "en/world-stars";
const TR_HUB = "dunya-yildizlari.html";
const EN_HUB = "en/world-stars.html";
/** Analiz paragrafı haftada bir yenilenir; 8 günden eski kayıt bayat sayılır. */
const ANALYSIS_MAX_AGE_DAYS = 8;
/** "Bu hafta nerede oynuyor": en fazla bu kadar gün ilerideki maç gösterilir. */
const NEXT_MATCH_WINDOW_DAYS = 10;

const LEAGUES = Object.freeze({
  "premier-league": { providerId: "39", tr: "Premier Lig", trIn: "Premier Lig'de", en: "Premier League", order: 1 },
  "la-liga": { providerId: "140", tr: "La Liga", trIn: "La Liga'da", en: "La Liga", order: 2 },
  "serie-a": { providerId: "135", tr: "Serie A", trIn: "Serie A'da", en: "Serie A", order: 3 },
  bundesliga: { providerId: "78", tr: "Bundesliga", trIn: "Bundesliga'da", en: "Bundesliga", order: 4 },
  "ligue-1": { providerId: "61", tr: "Ligue 1", trIn: "Ligue 1'de", en: "Ligue 1", order: 5 },
  "super-lig": { providerId: "203", tr: "Süper Lig", trIn: "Süper Lig'de", en: "Süper Lig", order: 6 }
});

const POSITIONS = Object.freeze({
  FW: { tr: "Forvet", en: "Forward", order: 1 },
  MF: { tr: "Orta saha", en: "Midfielder", order: 2 },
  DF: { tr: "Defans", en: "Defender", order: 3 },
  GK: { tr: "Kaleci", en: "Goalkeeper", order: 4 }
});

/** Oyuncu-maç geçmişindeki tek harfli mevki → mevki grubu. */
const HISTORY_POSITION = Object.freeze({ F: "FW", M: "MF", D: "DF", G: "GK" });

/** İngilizce sayfada Türkçe yarışma adı görünmesin. */
const COMPETITION_EN = Object.freeze({
  "UEFA Uluslar Ligi": "UEFA Nations League",
  "Avrupa Ligi": "UEFA Europa League",
  "UEFA Avrupa Ligi": "UEFA Europa League",
  "Şampiyonlar Ligi": "UEFA Champions League",
  "UEFA Şampiyonlar Ligi": "UEFA Champions League",
  "Konferans Ligi": "UEFA Conference League",
  "UEFA Konferans Ligi": "UEFA Conference League",
  "Hazırlık Maçı": "Friendly",
  "Primera División": "La Liga",
  "Trendyol 1. Lig": "1. Lig"
});
const COMPETITION_TR = Object.freeze({
  "Premier League": "Premier Lig",
  "Primera División": "La Liga",
  "UEFA Champions League": "Şampiyonlar Ligi",
  "UEFA Europa League": "Avrupa Ligi",
  "UEFA Europa Conference League": "Konferans Ligi",
  "UEFA Nations League": "UEFA Uluslar Ligi",
  Friendlies: "Hazırlık maçı"
});

// ── yardımcılar ───────────────────────────────────────────────────────────
function readJson(rel, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  } catch {
    return fallback;
  }
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

const TR_FOLD = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", Ö: "o", Ş: "s", Ü: "u" };
function slugify(value) {
  return String(value || "")
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => TR_FOLD[ch] || ch)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function fold(value) {
  return slugify(value).replace(/-/g, " ");
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function istanbulDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

// ── yapılandırma ──────────────────────────────────────────────────────────
function loadConfig(file = CONFIG_PATH) {
  let config = { players: [] };
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    config = { players: [] };
  }
  const players = (Array.isArray(config.players) ? config.players : [])
    .filter((p) => p && p.id && p.name && p.league && LEAGUES[p.league]);
  return { ...config, players };
}

// ── sezon istatistiği ─────────────────────────────────────────────────────
function leaderSnapshot(leagueId, store) {
  const league = LEAGUES[leagueId];
  if (!league) return null;
  const cache = (store && store.cache) || {};
  const scorers = cache[`topscorers:${league.providerId}:2026`] || null;
  const assists = cache[`assists:${league.providerId}:2026`] || null;
  if (!scorers && !assists) return null;
  return {
    scorers: Array.isArray(scorers && scorers.rows) ? scorers.rows : [],
    assists: Array.isArray(assists && assists.rows) ? assists.rows : [],
    updatedAt: (scorers && scorers.updatedAt) || (assists && assists.updatedAt) || store.generatedAt || null
  };
}

/**
 * Bir oyuncunun lig sezon satırı. Oyuncu iki listede de olabilir; aynı
 * anlık görüntüden geldikleri için değerler aynıdır, sıra ayrı ayrı tutulur.
 */
function seasonStatsFor(star, sources) {
  const snap = leaderSnapshot(star.league, sources.leaders);
  if (!snap) return null;
  const id = String(star.providerId || "");
  if (!id) return null;
  const scorer = snap.scorers.find((r) => String(r.providerId) === id) || null;
  const assister = snap.assists.find((r) => String(r.providerId) === id) || null;
  const row = scorer || assister;
  if (!row) return null;
  const stats = {
    team: row.team || null,
    appearances: num(row.appearances),
    goals: num(row.goals),
    assists: num(row.assists),
    minutes: num(row.minutes),
    goalRank: scorer ? num(scorer.rank) : null,
    assistRank: assister ? num(assister.rank) : null,
    asOf: snap.updatedAt,
    official: null
  };
  // Süper Lig: gol krallığı listesi daha tazeyse güncel gol ve sıra AYRI
  // tutulur. Maç/dakika/asist ile aynı anlık görüntüden gelmediği için
  // kartlara ve 90 dakika oranlarına karıştırılmaz (oran yanlış çıkardı).
  if (star.league === "super-lig" && sources.superLigLeaders) {
    const ll = sources.superLigLeaders;
    const fresher = ll.updatedAt && (!snap.updatedAt || ll.updatedAt > snap.updatedAt);
    const tff = (ll.topScorers || []).find((r) => String(r.providerId) === id);
    if (fresher && tff && num(tff.goals) !== null && num(tff.rank) !== null) {
      stats.official = { goals: num(tff.goals), rank: num(tff.rank), asOf: ll.updatedAt };
    }
  }
  if (stats.appearances === null && stats.goals === null && stats.assists === null) return null;
  const mins = stats.minutes;
  stats.goalsPer90 = mins && mins >= 90 && stats.goals !== null ? round((stats.goals * 90) / mins) : null;
  stats.involvementPer90 = mins && mins >= 90 && stats.goals !== null && stats.assists !== null
    ? round(((stats.goals + stats.assists) * 90) / mins)
    : null;
  stats.minutesPerMatch = mins && stats.appearances ? Math.round(mins / stats.appearances) : null;
  return stats;
}

// ── son maçlar ────────────────────────────────────────────────────────────
function historyIndex(history) {
  const index = new Map();
  for (const row of (history && history.rows) || []) {
    const id = String(row.providerPlayerId || "");
    if (!id) continue;
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(row);
  }
  return index;
}

function recentMatchesFor(star, sources, limit = 5) {
  const rows = sources.historyIndex.get(String(star.providerId || "")) || [];
  const seen = new Set();
  const out = [];
  for (const row of [...rows].sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
    if (!row.matchId || seen.has(row.matchId) || !row.date || !row.opponent) continue;
    seen.add(row.matchId);
    out.push({
      matchId: row.matchId,
      date: String(row.date).slice(0, 10),
      team: row.team || null,
      opponent: row.opponent,
      home: row.home === true,
      competition: row.competition || null,
      started: row.started === true,
      minutes: num(row.minutes),
      goals: num(row.goals),
      assists: num(row.assists),
      shots: num(row.shots),
      shotsOnTarget: num(row.shotsOnTarget),
      keyPasses: num(row.keyPasses),
      passAccuracy: num(row.passAccuracy),
      rating: num(row.rating),
      position: row.position || null,
      reportTr: exists(`mac-raporu/${row.matchId}.html`) ? `mac-raporu/${row.matchId}.html` : null,
      reportEn: exists(`en/match-report/${row.matchId}.html`) ? `en/match-report/${row.matchId}.html` : null
    });
    if (out.length >= limit) break;
  }
  return out;
}

function competitionName(name, locale) {
  const raw = String(name || "");
  if (locale === "en") return COMPETITION_EN[raw] || raw;
  return COMPETITION_TR[raw] || raw;
}

// ── sıradaki maç ──────────────────────────────────────────────────────────
function fixtureCandidates(sources) {
  const list = [];
  for (const m of (sources.calendar && sources.calendar.matches) || []) list.push(m);
  for (const round of (sources.superLigFixtures && sources.superLigFixtures.rounds) || []) {
    for (const m of round.matches || []) {
      list.push({ ...m, league: "Süper Lig", competitionId: "super-lig" });
    }
  }
  return list;
}

const DONE_STATUSES = new Set(["FINISHED", "FT", "AET", "PEN", "POSTPONED", "PST", "CANCELLED", "CANC", "ABANDONED", "LIVE", "1H", "2H", "HT"]);

function nextMatchFor(team, sources, now) {
  if (!team) return null;
  const { sameClub } = sources.helpers;
  const nowMs = now.getTime();
  const limit = nowMs + NEXT_MATCH_WINDOW_DAYS * 86400000;
  const seen = new Set();
  const matches = fixtureCandidates(sources)
    .filter((m) => m && m.kickoff && m.homeTeam && m.awayTeam)
    .filter((m) => !DONE_STATUSES.has(String(m.status || "").toUpperCase()))
    // Saati kesinleşmemiş (yalnızca eşleşmesi belli) maç gösterilmez.
    .filter((m) => !m.fixtureStatus || m.fixtureStatus === "confirmed-date")
    // Yedek kaynağın yer tutucu saati (kickoffConfirmed:false) gerçek saat değildir.
    .filter((m) => m.kickoffConfirmed !== false && String(m.providerStatus || "").toUpperCase() !== "TBD")
    .filter((m) => {
      const t = new Date(m.kickoff).getTime();
      return Number.isFinite(t) && t > nowMs && t <= limit;
    })
    .filter((m) => sameClub(m.homeTeam, team) || sameClub(m.awayTeam, team))
    // Altyapı/kadın takımları ("Manchester City U21") ana takım sayılmaz.
    .filter((m) => !/\b(U\d{2}|II|B|W|Women)\b/.test(`${m.homeTeam} ${m.awayTeam}`.replace(team, "")))
    .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)))
    .filter((m) => {
      const key = `${istanbulDay(m.kickoff)}|${fold(m.homeTeam)}|${fold(m.awayTeam)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const m = matches[0];
  if (!m) return null;
  let channel = null;
  try {
    const applied = sources.helpers.applyVerifiedBroadcast(m);
    channel = sources.helpers.broadcastChannel(applied) || null;
  } catch {
    channel = null;
  }
  const isHome = sameClub(m.homeTeam, team);
  return {
    id: m.id || null,
    kickoff: m.kickoff,
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    opponent: isHome ? m.awayTeam : m.homeTeam,
    home: isHome,
    competition: m.league || null,
    venue: m.venue || null,
    channel
  };
}

// ── bağlantılar ───────────────────────────────────────────────────────────
function teamLinks(team, helpers) {
  if (!team) return { tr: null, en: null };
  const slug = helpers.teamSlug(team);
  if (!slug) return { tr: null, en: null };
  const tr = exists(`takimlar/${slug}.html`) ? `takimlar/${slug}.html` : null;
  const en = exists(`en/team/${slug}.html`) ? `en/team/${slug}.html` : exists(`en/club/${slug}.html`) ? `en/club/${slug}.html` : null;
  return { tr, en };
}

function profileLinks(star, sources) {
  const id = String(star.providerId || "");
  const record = (sources.players || []).find((p) => String(p.providerId || "") === id);
  if (!record || !sources.helpers.playerUrls) return { tr: null, en: null };
  const urls = sources.helpers.playerUrls;
  let tr = null;
  let en = null;
  try {
    const href = urls.playerCanonicalHref(record.id, "");
    const file = href && !/\.html$/.test(href) ? `${href}.html` : href;
    if (file && exists(file)) tr = file;
  } catch { tr = null; }
  try {
    const file = urls.enPlayerPagePath(record.id);
    if (file && exists(file)) en = file;
  } catch { en = null; }
  return { tr, en };
}

function transferItemsFor(star, radar) {
  const full = fold(star.name);
  const surname = fold(star.name.split(" ").slice(-1)[0]);
  const needles = [full, ...(star.aliases || []).map(fold)].filter((n) => n.length >= 5);
  return ((radar && radar.items) || []).filter((item) => {
    const hay = fold(`${item.headlineTr || ""} ${item.textTr || ""} ${item.headlineEn || ""} ${item.textEn || ""}`);
    if (needles.some((n) => hay.includes(n))) return true;
    // Soyadı tek başına yalnızca uzun ve ayırt ediciyse (ör. "Greenwood").
    return surname.length >= 7 && new RegExp(`\\b${surname}\\b`).test(hay);
  }).map((item) => ({
    id: item.id,
    league: item.league,
    date: item.date,
    headlineTr: item.headlineTr,
    headlineEn: item.headlineEn,
    status: item.status
  }));
}

// ── karşılaştırma ─────────────────────────────────────────────────────────
function pickComparison(model, all) {
  if (!model.stats) return null;
  const pool = all.filter((o) => o.id !== model.id && o.position === model.position && o.stats && o.stats.minutes);
  if (!pool.length) return null;
  // Aynı mevkide, gol katkısı en yakın yıldız; eşitlikte oynama süresi
  // en yakın olan. Kıyas anlamlı ve adil olsun.
  const ga = (st) => (st.goals || 0) + (st.assists || 0);
  const ref = ga(model.stats);
  const refMin = model.stats.minutes || 0;
  pool.sort((a, b) => {
    const da = Math.abs(ga(a.stats) - ref);
    const db = Math.abs(ga(b.stats) - ref);
    if (da !== db) return da - db;
    const ma = Math.abs((a.stats.minutes || 0) - refMin);
    const mb = Math.abs((b.stats.minutes || 0) - refMin);
    if (ma !== mb) return ma - mb;
    return a.id.localeCompare(b.id);
  });
  const o = pool[0];
  return { id: o.id, name: o.name, team: o.team, league: o.league, position: o.position, stats: o.stats };
}

// ── analiz paragrafı (yalnız veri) ────────────────────────────────────────
function fmtNum(value, locale) {
  return new Intl.NumberFormat(locale === "en" ? "en-GB" : "tr-TR", { maximumFractionDigits: 2 }).format(value);
}

function averages(rows) {
  const pick = (key) => rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined);
  const avg = (arr) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
  const ratings = pick("rating");
  const shots = pick("shots");
  const acc = pick("passAccuracy");
  return {
    n: rows.length,
    rating: ratings.length >= 3 ? round(avg(ratings), 1) : null,
    shots: shots.length >= 3 ? round(avg(shots), 1) : null,
    passAccuracy: acc.length >= 3 ? Math.round(avg(acc)) : null,
    goals: rows.reduce((s, r) => s + (r.goals || 0), 0),
    assists: rows.reduce((s, r) => s + (r.assists || 0), 0),
    starts: rows.filter((r) => r.started).length
  };
}

/**
 * Oyun stili/rol paragrafı. Her cümle bir sayıya dayanır; sayısı olmayan
 * cümle kurulmaz. Yeterli veri yoksa `null` döner ve bölüm gizlenir.
 */
function composeAnalysis(model, locale) {
  const s = model.stats;
  if (!s || s.goals === null || !s.appearances) return null;
  const en = locale === "en";
  const L = (LEAGUES[model.league] || {})[en ? "en" : "tr"];
  const LIn = (LEAGUES[model.league] || {}).trIn || L;
  const off = s.official;
  const team = s.team || model.team;
  const pos = model.position;
  const sentences = [];
  const g = s.goals;
  const a = s.assists || 0;

  if (en) {
    const roleWord = { FW: "a forward", MF: "a midfielder", DF: "a defender", GK: "a goalkeeper" }[pos] || "a player";
    sentences.push(`${model.name} plays as ${roleWord} for ${team} and has ${g} goal${g === 1 ? "" : "s"} and ${a} assist${a === 1 ? "" : "s"} in ${s.appearances} ${L} matches this season.`);
    if (off && off.rank <= 10) sentences.push(`The latest ${L} scoring chart has them ${ordinal(off.rank)} with ${off.goals} goals.`);
    else if (!off && s.goalRank && s.goalRank <= 10) sentences.push(`That puts them ${ordinal(s.goalRank)} in the ${L} scoring chart.`);
    if (s.assistRank && s.assistRank <= 10) sentences.push(`They are ${ordinal(s.assistRank)} for assists in the league.`);
    if (s.goalsPer90 !== null && g > 0) sentences.push(`The output works out at ${fmtNum(s.goalsPer90, "en")} goals per 90 minutes${s.involvementPer90 !== null ? ` and ${fmtNum(s.involvementPer90, "en")} goal involvements per 90` : ""}.`);
    if (a > g && a >= 3) sentences.push(`More assists than goals: the numbers point to a creator's role as much as a finisher's.`);
    else if (g >= 3 && a === 0) sentences.push(`All of their goal involvements so far are goals rather than assists, which fits a pure finishing role.`);
    if (s.minutesPerMatch !== null) sentences.push(`Average time on the pitch: ${s.minutesPerMatch} minutes per appearance.`);
  } else {
    const roleWord = { FW: "forvet", MF: "orta saha", DF: "defans oyuncusu", GK: "kaleci" }[pos] || "oyuncu";
    sentences.push(`${model.name}, ${team} formasıyla ${roleWord} olarak bu sezon ${LIn} ${s.appearances} maçta ${g} gol, ${a} asist üretti.`);
    if (off && off.rank <= 10) sentences.push(`Güncel ${L} gol krallığında ${off.goals} golle ${off.rank}. sırada.`);
    else if (!off && s.goalRank && s.goalRank <= 10) sentences.push(`Bu rakamla ${L} gol krallığında ${s.goalRank}. sırada.`);
    if (s.assistRank && s.assistRank <= 10) sentences.push(`Asist sıralamasında ${s.assistRank}. sırada yer alıyor.`);
    if (s.goalsPer90 !== null && g > 0) sentences.push(`90 dakika başına ${fmtNum(s.goalsPer90, "tr")} gol${s.involvementPer90 !== null ? `, ${fmtNum(s.involvementPer90, "tr")} gol katkısı` : ""} düşüyor.`);
    if (a > g && a >= 3) sentences.push("Asist sayısının golden fazla olması, bitiricilik kadar oyun kurma rolünü de gösteriyor.");
    else if (g >= 3 && a === 0) sentences.push("Gol katkısının tamamı kendi golleri; rakamlar saf bitirici rolüne işaret ediyor.");
    if (s.minutesPerMatch !== null) sentences.push(`Maç başına ortalama ${s.minutesPerMatch} dakika sahada kalıyor.`);
  }

  const recent = averages(model.recent || []);
  if (recent.n >= 3) {
    if (en) {
      const bits = [];
      if (recent.shots !== null) bits.push(`${fmtNum(recent.shots, "en")} shots per match`);
      if (recent.passAccuracy !== null) bits.push(`${recent.passAccuracy}% pass accuracy`);
      if (recent.rating !== null) bits.push(`an average match rating of ${fmtNum(recent.rating, "en")}`);
      if (bits.length) sentences.push(`Across the last ${recent.n} recorded matches: ${bits.join(", ")}.`);
    } else {
      const bits = [];
      if (recent.shots !== null) bits.push(`maç başına ${fmtNum(recent.shots, "tr")} şut`);
      if (recent.passAccuracy !== null) bits.push(`%${recent.passAccuracy} pas isabeti`);
      if (recent.rating !== null) bits.push(`${fmtNum(recent.rating, "tr")} ortalama maç puanı`);
      if (bits.length) sentences.push(`Kayıtlı son ${recent.n} maçında ${bits.join(", ")} var.`);
    }
  }
  return sentences.join(" ");
}

function ordinal(n) {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
  return `${n}${suffix}`;
}

function loadAnalysisState(file = ANALYSIS_PATH) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Haftalık dondurulmuş paragraf; yoksa ya da bayatsa o anki veriden kurulur. */
function analysisFor(model, state, now) {
  const fresh = state && state.generatedAt
    && now.getTime() - new Date(state.generatedAt).getTime() <= ANALYSIS_MAX_AGE_DAYS * 86400000;
  const entry = fresh && state.players ? state.players[model.id] : null;
  if (entry && (entry.tr || entry.en)) {
    return { tr: entry.tr || null, en: entry.en || null, generatedAt: state.generatedAt };
  }
  const tr = composeAnalysis(model, "tr");
  const en = composeAnalysis(model, "en");
  return tr || en ? { tr, en, generatedAt: now.toISOString() } : null;
}

// ── kaynaklar ─────────────────────────────────────────────────────────────
function loadSources(overrides = {}) {
  const { sameClub, slug: teamSlug } = require("./superLigTeams.js");
  const { applyVerifiedBroadcast, broadcastChannel } = require("./broadcastSchedule.js");
  let playerUrls = null;
  try {
    const { createPlayerUrlResolver } = require("./playerUrl");
    playerUrls = createPlayerUrlResolver(readJson("data/player-url-slugs.json", { entries: [], aliases: [] }));
  } catch {
    playerUrls = null;
  }
  const history = overrides.history || readJson("data/player-match-history.json", { rows: [] });
  return {
    leaders: overrides.leaders || readJson("data/competition-leaders.json", { cache: {} }),
    superLigLeaders: overrides.superLigLeaders || readJson("data/league-leaders.json", null),
    history,
    historyIndex: historyIndex(history),
    calendar: overrides.calendar || readJson("data/fixture-calendar.json", { matches: [] }),
    superLigFixtures: overrides.superLigFixtures || readJson("data/super-lig-fixtures.json", { rounds: [] }),
    radar: overrides.radar || readJson("data/transfer-radar.json", { items: [] }),
    players: overrides.players || readJson("data/players.json", []),
    marketValues: overrides.marketValues || readJson("data/player-market-values.json", { players: [] }),
    helpers: { sameClub, teamSlug, applyVerifiedBroadcast, broadcastChannel, playerUrls, ...(overrides.helpers || {}) }
  };
}

/**
 * PİYASA DEĞERİ — data/player-market-values.json'dan, yalnızca tarihli ve
 * izinli kaynaklı satır. Yoksa null: sayfa bölümü çizilmez, tahmin yok.
 */
function marketValueFor(star, sources) {
  const { isAllowedSourceUrl } = require("./sourceLinks.js");
  const rows = (sources.marketValues && Array.isArray(sources.marketValues.players)) ? sources.marketValues.players : [];
  const row = rows.find((r) => r && r.id === star.id);
  if (!row || !(Number(row.valueEur) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.asOf || ""))) return null;
  if (!row.source || !isAllowedSourceUrl(row.source.url)) return null;
  return {
    valueEur: Number(row.valueEur),
    asOf: row.asOf,
    source: { name: row.source.name, url: row.source.url },
    confirmed: Boolean(row.secondarySource)
  };
}

/**
 * Tüm yıldız modellerini kurar. `now` sabitlenebilir (testler).
 */
function buildWorldStars({ config = loadConfig(), sources = loadSources(), analysisState = loadAnalysisState(), now = new Date() } = {}) {
  const models = config.players.map((star) => {
    const stats = seasonStatsFor(star, sources);
    const recent = recentMatchesFor(star, sources);
    const team = (stats && stats.team) || (recent[0] && recent[0].team && recent[0].competition && !/Uluslar|Nations|Friendl|Hazırlık/i.test(recent[0].competition) ? recent[0].team : null) || star.team || null;
    const model = {
      id: star.id,
      name: star.name,
      shortName: star.shortName || null,
      aliases: Array.isArray(star.aliases) ? star.aliases : [],
      providerId: String(star.providerId || ""),
      league: star.league,
      position: POSITIONS[star.position] ? star.position : null,
      nationality: star.nationality || null,
      team,
      stats,
      recent,
      next: nextMatchFor(team, sources, now),
      teamLinks: teamLinks(team, sources.helpers),
      profile: profileLinks(star, sources),
      transfers: transferItemsFor(star, sources.radar),
      marketValue: marketValueFor(star, sources),
      trPath: `${TR_DIR}/${star.id}.html`,
      enPath: `${EN_DIR}/${star.id}.html`
    };
    return model;
  });
  for (const model of models) {
    model.compare = pickComparison(model, models);
    model.analysis = analysisFor(model, analysisState, now);
  }
  return models;
}

module.exports = {
  marketValueFor,
  ANALYSIS_MAX_AGE_DAYS,
  ANALYSIS_PATH,
  CONFIG_PATH,
  EN_DIR,
  EN_HUB,
  HISTORY_POSITION,
  LEAGUES,
  NEXT_MATCH_WINDOW_DAYS,
  POSITIONS,
  SEASON_LABEL,
  TR_DIR,
  TR_HUB,
  averages,
  buildWorldStars,
  competitionName,
  composeAnalysis,
  fold,
  historyIndex,
  loadAnalysisState,
  loadConfig,
  loadSources,
  nextMatchFor,
  pickComparison,
  recentMatchesFor,
  seasonStatsFor,
  slugify,
  transferItemsFor
};
