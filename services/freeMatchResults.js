/**
 * ÜCRETSİZ SONUÇ KAYNAKLARI — oynanmış maçın skorunu ücretli sağlayıcıya
 * istek atmadan bulur.
 *
 * Maç sayfası (/mac/…, /en/match/…) sağlayıcı takvimi sustuğunda "saati
 * geçti, sonuç bekleniyor" hâlinde takılı kalıyordu. Bu modül iki tür
 * ücretsiz kaynağı tek bir satır listesine indirger:
 *
 *   1. DEPODA ZATEN DURAN doğrulanmış sonuçlar (ağ isteği yok):
 *      data/team-pages/*.json, data/match-hubs/*.json,
 *      data/match-hub-extras/*.json  → {date, home, away, score:"x-y"}
 *      data/turkiye-kupasi-tff.json  → TFF kupa fikstürü
 *   2. ZAMANLANMIŞ İŞİN YAZDIĞI defter: data/match-result-ledger.json
 *      (scripts/sync-free-match-results.mjs — yalnızca tff.org okur).
 *
 * EŞLEŞTİRME KURALI: iki takım da eşleşmeli. Tarihli satırda gün de aynı
 * olmalı (İstanbul günü). Tarihsiz lig satırı (TFF sezon listesi) yalnızca
 * aynı yarışmada kullanılır: çift devreli ligde ev–deplasman sırası sezonda
 * tek kez oynanır. Tek taraf eşleşirse skor YAZILMAZ — yanlış maça skor
 * basmak, skorsuz bırakmaktan kötüdür.
 */
const fs = require("node:fs");
const path = require("node:path");

const TR_MONTHS = {
  ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6,
  temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12
};

// Kulüp adındaki sponsor/hukuki ekler. Kelime olarak düşülür.
const GENERIC_TOKENS = new Set([
  "as", "a.s", "a.s.", "sk", "s.k", "s.k.", "fk", "f.k", "f.k.", "fc", "kulubu", "kulup",
  "futbol", "spor", "sportif", "faaliyetleri", "yatirimlari", "ve", "jk"
]);

function foldTurkish(value) {
  return String(value || "")
    .replace(/İ/g, "i").replace(/I/g, "ı")
    .toLowerCase()
    .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
    .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Kulüp adının ayırt edici kelimeleri. `mergeSpor`: tek başına duran "spor"
 * önceki kelimeye yapışır ("VAN SPOR" → "vanspor", "BANDIRMA SPOR" →
 * "bandirmaspor"); aksi hâlde "spor" düşer ("SEBAT SPOR KULÜBÜ" → "sebat").
 */
function clubTokens(name, mergeSpor = false) {
  const raw = foldTurkish(name)
    .replace(/[^a-z0-9. ]+/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/\.+$/, ""))
    .filter(Boolean);
  const out = [];
  for (const token of raw) {
    if (token === "spor" && mergeSpor && out.length) {
      out[out.length - 1] += "spor";
      continue;
    }
    if (GENERIC_TOKENS.has(token) || GENERIC_TOKENS.has(`${token}.`)) continue;
    out.push(token);
  }
  return out;
}

function clubCore(name) {
  return clubTokens(name).join("");
}

function tokensMatch(ta, tb) {
  const a = ta.join("");
  const b = tb.join("");
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length >= 5 && longer.includes(shorter)) return true;
  // "Sebat Gençlikspor" ↔ "SEBAT SPOR KULÜBÜ": ayırt edici ilk kelime aynı.
  return ta[0].length >= 5 && ta[0] === tb[0] && (ta.length === 1 || tb.length === 1);
}

/**
 * "Gaziantep FK" ↔ "GAZİANTEP FUTBOL KULÜBÜ A.Ş.", "Alanyaspor" ↔
 * "CORENDON ALANYASPOR", "Bandırmaspor" ↔ "BANDIRMA SPOR".
 */
function clubMatches(left, right) {
  return tokensMatch(clubTokens(left, true), clubTokens(right, true))
    || tokensMatch(clubTokens(left), clubTokens(right));
}

function parseScore(value) {
  if (value && typeof value === "object") {
    const home = Number(value.home);
    const away = Number(value.away);
    return value.home !== null && value.home !== undefined && value.away !== null && value.away !== undefined
      && Number.isInteger(home) && Number.isInteger(away) ? { home, away } : null;
  }
  const match = /^\s*(\d{1,2})\s*[-–:]\s*(\d{1,2})\s*$/.exec(String(value || ""));
  return match ? { home: Number(match[1]), away: Number(match[2]) } : null;
}

/** "2026-10-21", "2026-10-21T22:00:00+03:00", "21.10.2026", "1 Aralık 2026 15:00" → "2026-10-21". */
function parseDay(value) {
  const text = String(value || "").trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  match = /^(\d{1,2})\s+([^\s\d]+)\s+(\d{4})/.exec(text);
  if (match) {
    const month = TR_MONTHS[foldTurkish(match[2])];
    if (month) return `${match[3]}-${String(month).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  }
  return null;
}

/** Başlama saatinin İstanbul günü (UTC+3, yaz saati yok). */
function istanbulDayOf(kickoff) {
  const ms = Date.parse(kickoff || "");
  if (!Number.isFinite(ms)) return parseDay(kickoff);
  return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * TFF Türkiye Kupası fikstür sayfası (pageID=598). Oynanmamış maçta skor
 * hücresi "-" gelir; o satır döndürülmez.
 */
function parseTffCupMatches(html) {
  const text = String(html || "");
  const out = [];
  const pattern = /kupaMaclari_(ctl\d+)_lblTarih"[^>]*>([^<]*)<[\s\S]*?_\1_lblTakim1"[^>]*>([^<]*)<[\s\S]*?_\1_lblSkor"([^>]*)>(?:\s*<b>)?([^<]*)<[\s\S]*?_\1_lblTakim2"[^>]*>([^<]*)</g;
  let row;
  while ((row = pattern.exec(text))) {
    const score = parseScore(row[5]);
    const day = parseDay(row[2]);
    if (!score || !day) continue;
    const matchId = /macId=(\d+)/i.exec(row[4]);
    out.push({
      date: day,
      home: decode(row[3]),
      away: decode(row[6]),
      score,
      tffMatchId: matchId ? matchId[1] : null
    });
  }
  return out;
}

function decode(value) {
  return String(value || "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Herhangi bir derinlikte {date, home, away, score} biçimli satırları toplar. */
function collectRowsFrom(value, source, rows) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectRowsFrom(item, source, rows);
    return;
  }
  const home = value.homeTeam || value.home;
  const away = value.awayTeam || value.away;
  if (typeof home === "string" && typeof away === "string") {
    const score = parseScore(value.score);
    const day = parseDay(value.date || value.kickoff || value.matchDate);
    const status = String(value.status || "").toUpperCase();
    const unfinished = status && !["FINISHED", "FT", "AET", "PEN", "AWARDED"].includes(status);
    if (score && day && !unfinished) rows.push({ date: day, home, away, score, source });
  }
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child && typeof child === "object") collectRowsFrom(child, source, rows);
  }
}

const LOCAL_DIRS = ["data/team-pages", "data/match-hubs", "data/match-hub-extras"];
const LEDGER_FILE = "data/match-result-ledger.json";

/** Depodaki tüm ücretsiz, doğrulanmış sonuç satırları. Ağ isteği yok. */
function collectFreeResultRows(root) {
  const rows = [];
  for (const dir of LOCAL_DIRS) {
    const full = path.join(root, dir);
    let files = [];
    try { files = fs.readdirSync(full).filter((file) => file.endsWith(".json")); } catch { files = []; }
    for (const file of files) collectRowsFrom(readJson(path.join(full, file), null), "local", rows);
  }
  const cup = readJson(path.join(root, "data", "turkiye-kupasi-tff.json"), null);
  if (cup && cup.rounds) collectRowsFrom(cup.rounds, "tff", rows);
  const ledger = readJson(path.join(root, LEDGER_FILE), null);
  for (const item of (ledger && Array.isArray(ledger.results) ? ledger.results : [])) {
    const score = parseScore(item.score);
    if (!score || !item.homeTeam || !item.awayTeam) continue;
    rows.push({
      date: parseDay(item.date || item.kickoff),
      home: item.tffHome || item.homeTeam,
      away: item.tffAway || item.awayTeam,
      score,
      source: item.source || "tff",
      slug: item.slug || null,
      competitionId: item.competitionId || null
    });
  }
  return rows;
}

/** Kayıt (sicil girdisi) için doğrulanmış sonuç satırı ya da null. */
function findFreeResult(entry, rows) {
  if (!entry || !entry.homeTeam || !entry.awayTeam) return null;
  const day = istanbulDayOf(entry.kickoff);
  for (const row of rows || []) {
    if (row.slug && row.slug === entry.slug) return row;
  }
  for (const row of rows || []) {
    const sameDay = row.date ? row.date === day : Boolean(row.competitionId && row.competitionId === entry.competitionId);
    if (!sameDay) continue;
    if (clubMatches(entry.homeTeam, row.home) && clubMatches(entry.awayTeam, row.away)) return row;
  }
  return null;
}

module.exports = {
  LEDGER_FILE,
  clubCore,
  clubMatches,
  collectFreeResultRows,
  findFreeResult,
  foldTurkish,
  istanbulDayOf,
  parseDay,
  parseScore,
  parseTffCupMatches
};
