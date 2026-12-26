/**
 * KAYAN ŞERİTLERİN ORTAK TAZELİK KURALI (Manşetler / Son Dakika bandı ve
 * ana sayfa Transfer Radarı, TR ve EN).
 *
 * Belge: docs/ticker-freshness.md. Üç kural, hepsi saf fonksiyon:
 *
 *   1. 48 SAAT PENCERESİ — şeritte yalnızca son 48 saatte yayımlanmış haber
 *      durur (`STRIP_MAX_AGE_HOURS`). Kategori, "önemli" işareti ya da uzun
 *      `expiresAt` bu pencereyi UZATAMAZ; yalnızca kısaltabilir. Süresi geçen
 *      haber yalnızca şeritten düşer, haber sayfası ve arşiv kalır.
 *   2. OYNANMIŞ MAÇIN ÖN İZLEMESİ DÜŞER — "maça doğru", "hazırlıklar
 *      tamamlandı", "saat kaçta, hangi kanalda", maç programı duyurusu gibi
 *      öğeler fikstürdeki maçla eşleştirilir; maç bittiyse (ya da başlama
 *      saatinden bu yana `MATCH_DONE_AFTER_HOURS` geçtiyse) öğe düşer. Maçın
 *      skoru biliniyorsa yerine sonuç satırı konur (`resultForPreview`).
 *   3. DOLDURMA YOK — yeterli yeni haber yoksa şerit daha az öğe taşır;
 *      eski haber ya da yedek liste ile doldurulmaz.
 *
 * Maç eşleştirmesi yalnızca mevcut fikstür kayıtlarını kullanır
 * (data/matches.json, data/fixture-calendar.json); ağ isteği atmaz.
 */

const STRIP_MAX_AGE_HOURS = 48;
const STRIP_MAX_AGE_MS = STRIP_MAX_AGE_HOURS * 60 * 60 * 1000;

/** Biten maç durumu gelmese bile bu kadar saat sonra maç oynanmış sayılır. */
const MATCH_DONE_AFTER_HOURS = 3;

/** Önizleme en fazla bu kadar gün sonraki bir maçla eşleştirilir. */
const PREVIEW_LOOKAHEAD_DAYS = 10;

/** Saat dilimi / yayın gecikmesi için: maçtan biraz sonra yazılan önizleme. */
const PREVIEW_LOOKBACK_HOURS = 3;

const FINISHED_STATES = new Set(["FINISHED", "FT", "AET", "PEN", "FULL_TIME", "MATCH FINISHED", "AFTER_PENALTIES", "AFTER_EXTRA_TIME"]);

function fold(value) {
  return String(value || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parsedMs(value) {
  const ms = Date.parse(String(value || ""));
  return Number.isFinite(ms) ? ms : null;
}

function nowMsOf(options = {}) {
  if (options.now instanceof Date) return options.now.getTime();
  if (Number.isFinite(options.now)) return options.now;
  if (Number.isFinite(options.nowMs)) return options.nowMs;
  return Date.now();
}

/** Yayım zamanı son 48 saatte mi? Zamanı okunamayan ya da gelecekteki öğe değil. */
function isWithinStripWindow(at, options = {}) {
  const nowMs = nowMsOf(options);
  const ms = parsedMs(at);
  if (ms === null) return false;
  if (ms > nowMs + 60 * 60 * 1000) return false;
  return nowMs - ms <= STRIP_MAX_AGE_MS;
}

/** Öğenin şeritten düşeceği an: yayım + 48 saat ile kendi bitişinin erkeni. */
function stripExpiresAt(at, expiresAt) {
  const start = parsedMs(at);
  const own = parsedMs(expiresAt);
  const windowEnd = start === null ? null : start + STRIP_MAX_AGE_MS;
  const candidates = [windowEnd, own].filter((value) => value !== null);
  if (!candidates.length) return null;
  return new Date(Math.min(...candidates)).toISOString();
}

/**
 * ÖN İZLEME TANIMI. Katlanmış (küçük harf, aksansız) metinde aranır.
 * Sonuç cümlesi ("yendi", "kazandı", skor) önizleme değildir.
 */
const PREVIEW_PATTERNS = [
  /\bmaca dogru\b/,
  /\bmac oncesi\b/,
  /\bmac onu\b/,
  /\bon ?izleme/,
  /\bhazirlik(?:lar|lari|larimiz|larini|larina)\b/,
  /\bhazirliklar\w*/,
  /\bne zaman\b/,
  /\bsaat kacta\b/,
  /\bhangi kanalda\b/,
  /\bmuhtemel (?:11|on bir|ilk)/,
  /\bkamp kadrosu/,
  /\bmacin hakemi\b/,
  /\bhakemi belli oldu\b/,
  /\bpreview\b/,
  /\bteam news\b/,
  /\bhow to watch\b/,
  /\bkick-?off time\b/,
  /\bwill referee\b/,
  /\bpredicted line-?ups?\b/,
  /\bdonde ver\b/,
  /\bhorario\b/,
  /\bprobabili formazioni\b/,
  /\bpronostico\b/,
  /\bdove vedere\b/
];

const RESULT_PATTERN = /\b\d{1,2}\s*[-–]\s*\d{1,2}\b|\byendi\b|\bkazandi\b|\bmaglup\b|\bberabere\b|\byenildi\b|\bbeat\b|\bdrew\b|\blost to\b/;

/** Maç programı kategorileri (Manşetler: "fixture"; EN: "Kick-off"/"Fixture"). */
const PREVIEW_CATEGORIES = new Set(["fixture"]);

function isPreviewItem(item) {
  if (!item) return false;
  if (PREVIEW_CATEGORIES.has(String(item.category || "").toLowerCase())) return true;
  const text = fold(item.text);
  if (!text) return false;
  if (RESULT_PATTERN.test(text)) return false;
  return PREVIEW_PATTERNS.some((pattern) => pattern.test(text));
}

/** Takım adının metinde aranacak anahtarları: tam ad ve ayırt edici kelimeler. */
const GENERIC_TEAM_WORDS = new Set([
  "istanbul", "spor", "kulubu", "club", "football", "futbol", "united", "city",
  "athletic", "atletico", "real", "sporting", "olympique", "union", "royal",
  "borussia", "inter", "internazionale", "calcio", "town", "county", "rovers",
  "wanderers", "albion", "hotspur", "saint", "racing", "dinamo", "dynamo"
]);
const CLUB_SUFFIX = /\b(?:fk|sk|jk|fc|cf|ac|as|afc|bk|if|a\.s\.|a\.s|kulubu)\b/g;
const YOUTH = /\b(?:u\d{2}|reserves?|women|kadin|ii)\b/;

function teamKeys(name) {
  const full = fold(name).replace(/[^a-z0-9 ]+/g, " ").replace(CLUB_SUFFIX, " ").replace(/\s+/g, " ").trim();
  if (!full) return { full: "", words: [], youth: false };
  const words = full.split(" ").filter((word) => word.length >= 5 && !GENERIC_TEAM_WORDS.has(word) && !/^\d+$/.test(word));
  return { full, words, youth: YOUTH.test(full) };
}

function textMentionsTeam(text, name) {
  const keys = teamKeys(name);
  if (!keys.full) return false;
  const haystack = ` ${fold(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `;
  const youthInText = YOUTH.test(haystack);
  if (keys.youth !== youthInText) return false;
  if (haystack.includes(` ${keys.full} `)) return true;
  return keys.words.some((word) => haystack.includes(` ${word} `));
}

function sameTeam(left, right) {
  const a = teamKeys(left);
  const b = teamKeys(right);
  if (!a.full || !b.full || a.youth !== b.youth) return false;
  if (a.full === b.full) return true;
  return a.words.some((word) => b.words.includes(word));
}

function matchStatusOf(match) {
  return String((match && (match.status || match.providerStatus)) || "").toUpperCase().replace(/\s+/g, "_");
}

function hasScore(match) {
  const score = match && match.score;
  return Boolean(score)
    && score.home !== null && score.home !== undefined && score.home !== ""
    && score.away !== null && score.away !== undefined && score.away !== ""
    && Number.isFinite(Number(score.home)) && Number.isFinite(Number(score.away));
}

/** Maç oynandı mı? Bitmiş durum ya da başlama + MATCH_DONE_AFTER_HOURS geçmiş. */
function isMatchDone(match, options = {}) {
  if (!match) return false;
  const status = matchStatusOf(match);
  if (FINISHED_STATES.has(status) || FINISHED_STATES.has(status.replace(/_/g, " "))) return true;
  if (["POSTPONED", "CANCELLED", "CANCELED", "PST", "CANC", "ABANDONED"].includes(status)) return false;
  const kickoff = parsedMs(match.kickoff || match.date);
  if (kickoff === null) return false;
  return nowMsOf(options) >= kickoff + MATCH_DONE_AFTER_HOURS * 60 * 60 * 1000;
}

/**
 * Önizlemenin hangi maça ait olduğunu bulur. Metinde (ya da öğenin `team`
 * alanında) geçen takımların, öğenin yayımından sonraki İLK maçı. İki takım
 * birden tutan maç tek takım tutandan önce gelir.
 */
function findPreviewMatch(item, matches, options = {}) {
  const at = parsedMs(item && (item.at || item.timestamp || item.date || item.publishedAt));
  if (at === null) return null;
  const text = String(item.text || "");
  const declared = [item.team, ...(Array.isArray(item.teams) ? item.teams : [])].filter(Boolean);
  const from = at - PREVIEW_LOOKBACK_HOURS * 60 * 60 * 1000;
  const until = at + PREVIEW_LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000;

  let best = null;
  for (const match of Array.isArray(matches) ? matches : []) {
    if (!match || !match.homeTeam || !match.awayTeam) continue;
    const kickoff = parsedMs(match.kickoff || match.date);
    if (kickoff === null || kickoff < from || kickoff > until) continue;
    let hits = 0;
    let mentioned = 0;
    for (const side of [match.homeTeam, match.awayTeam]) {
      if (textMentionsTeam(text, side)) { hits += 1; mentioned += 1; } else if (declared.some((team) => sameTeam(team, side))) hits += 1;
    }
    // Metinde en az bir takım adı geçmeli ya da (metin takım adı taşımıyorsa)
    // öğenin kendi takımı maçın bir tarafı olmalı.
    if (!hits) continue;
    if (!mentioned && !declared.length) continue;
    const score = hits * 10 + mentioned;
    if (!best || score > best.score || (score === best.score && kickoff < best.kickoff)) {
      best = { match, score, kickoff };
    }
  }
  return best ? best.match : null;
}

/**
 * Önizleme kararı.
 * @returns {{preview: boolean, drop: boolean, reason?: string, match?: Object, expiresAt?: string}}
 */
function previewVerdict(item, matches, options = {}) {
  if (!isPreviewItem(item)) return { preview: false, drop: false };
  const match = findPreviewMatch(item, matches, options);
  if (!match) return { preview: true, drop: false };
  const kickoff = parsedMs(match.kickoff || match.date);
  const doneAt = kickoff === null ? null : new Date(kickoff + MATCH_DONE_AFTER_HOURS * 60 * 60 * 1000).toISOString();
  if (isMatchDone(match, options)) {
    return { preview: true, drop: true, reason: `maç oynandı (${match.homeTeam} - ${match.awayTeam})`, match };
  }
  return { preview: true, drop: false, match, expiresAt: doneAt };
}

/** Oynanmış maçın sonucunu öğe olarak verir; skor yoksa null (uydurma yok). */
function resultForPreview(match, options = {}) {
  if (!match || !hasScore(match)) return null;
  const status = matchStatusOf(match);
  if (!(FINISHED_STATES.has(status) || FINISHED_STATES.has(status.replace(/_/g, " ")))) return null;
  return {
    id: `score-${match.id || `${match.homeTeam}-${match.awayTeam}`}`,
    matchId: match.id || null,
    home: match.homeTeam,
    away: match.awayTeam,
    homeScore: Number(match.score.home),
    awayScore: Number(match.score.away),
    kickoff: match.kickoff || match.date || null,
    sourceName: sourceNameForMatch(match)
  };
}

/** Maç kaydının kaynak adı (künye). Bilinmiyorsa boş: kaynak uydurulmaz. */
function sourceNameForMatch(match) {
  const raw = String((match && (match.providerName || match.source || match.provider)) || "").toLowerCase();
  if (!raw) return "";
  if (raw.includes("api-football") || raw.includes("api-sports")) return "Lisanslı veri sağlayıcı";
  if (raw.includes("football-data")) return "football-data.org";
  if (raw.includes("tff")) return "TFF";
  if (raw.includes("official_club") || raw.includes("club")) return "Kulüp resmî sitesi";
  if (raw.includes("uefa")) return "UEFA";
  if (raw.includes("manual_verified")) return "FutbolRadar maç kaydı";
  return String(match.providerName || match.source || "");
}

/**
 * Bir listeyi şerit kuralına göre süzer.
 * `atOf(item)` yayım zamanını verir. Önizlemeler `matches` ile denetlenir.
 * @returns {{items: Array, dropped: Array<{item, reason}>, results: Array}}
 */
function applyStripRules(items, options = {}) {
  const atOf = typeof options.atOf === "function" ? options.atOf : (item) => item && (item.at || item.timestamp || item.date || item.publishedAt);
  const matches = Array.isArray(options.matches) ? options.matches : [];
  const kept = [];
  const dropped = [];
  const results = [];
  const resultIds = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    const at = atOf(item);
    if (!isWithinStripWindow(at, options)) {
      dropped.push({ item, reason: "48 saat penceresi dışında" });
      continue;
    }
    const verdict = previewVerdict({ ...item, at }, matches, options);
    if (verdict.drop) {
      dropped.push({ item, reason: verdict.reason });
      const result = resultForPreview(verdict.match, options);
      if (result && !resultIds.has(result.id)) {
        resultIds.add(result.id);
        results.push(result);
      }
      continue;
    }
    kept.push(verdict.expiresAt ? { item, previewExpiresAt: verdict.expiresAt } : { item });
  }
  return {
    items: kept.map((row) => row.item),
    previewExpiry: new Map(kept.filter((row) => row.previewExpiresAt).map((row) => [row.item, row.previewExpiresAt])),
    dropped,
    results
  };
}

module.exports = {
  MATCH_DONE_AFTER_HOURS,
  STRIP_MAX_AGE_HOURS,
  STRIP_MAX_AGE_MS,
  applyStripRules,
  findPreviewMatch,
  fold,
  isMatchDone,
  isPreviewItem,
  isWithinStripWindow,
  previewVerdict,
  resultForPreview,
  sourceNameForMatch,
  stripExpiresAt,
  textMentionsTeam
};

/** Önizleme denetimi için fikstür kayıtları (yalnızca yerel veri, ağ yok). */
function readFixtures(rootDir = process.cwd()) {
  const fs = require("node:fs");
  const path = require("node:path");
  const read = (file) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(rootDir, "data", file), "utf8"));
    } catch {
      return null;
    }
  };
  const list = (payload) => (Array.isArray(payload) ? payload : (payload && Array.isArray(payload.matches) ? payload.matches : []));
  return [...list(read("matches.json")), ...list(read("fixture-calendar.json"))];
}

module.exports.readFixtures = readFixtures;
