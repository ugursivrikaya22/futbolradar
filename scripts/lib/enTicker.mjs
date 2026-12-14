/**
 * İNGİLİZCE BANT BESLEMESİ — YAPILANDIRILMIŞ VERİDEN, ÇEVİRİDEN DEĞİL.
 *
 * Türkçe bant (scripts/lib/tickerFeed.mjs) doğrulanmış Türkçe editoryal
 * başlıklardan besleniyor. O başlıkları makine çevirisiyle İngilizceye
 * basmak yasak; ama İngilizce sayfada bandın HİÇ olmaması da tasarım
 * eşitliğini bozuyordu.
 *
 * Çözüm: bandın İngilizce sürümü, dilden bağımsız YAPISAL veriden üretilir —
 * kesinleşen transferler (oyuncu/kulüp/tür alanları yapılandırılmış),
 * tamamlanan Türk maç sonuçları (skor) ve sıradaki Süper Lig başlama saati.
 * Her öğe İngilizce ŞABLONDAN geçer; hiçbir Türkçe serbest metin çevrilmez,
 * hiçbir bilgi uydurulmaz. Türkçe banttaki resmî açıklama başlıkları burada
 * bilinçli olarak YOK: onlar çevrilmeden İngilizce sayfaya giremez.
 *
 * Editörün kaynak metinden ayrıca yazdığı İngilizce cümle ayrıdır: küratörlü
 * kayıt `en.text` taşıyorsa o cümle, aynı kaynak bağlantısıyla İngilizce
 * banda girer. Bu bir makine çevirisi değildir; alan yoksa kayıt atlanır.
 *
 * Görsel bileşen aynı: scripts/lib/layout.mjs#newsTicker, locale="en".
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { apiFootballScoreItems } from "./worldFootballTicker.mjs";

const require = createRequire(import.meta.url);
const { canonicalStatus, istanbulDay } = require("../../services/matchStatus.js");
const { formatTime, formatWeekday } = require("../../services/i18n.js");

const { publishableNews, newsHref } = require('../../services/newsFeed.js');
const { editorialStatusOf } = require('../../services/editorialStatus.js');
const { normalizeTickerItems } = require('../../services/newsTicker.js');
const { counterpartPath } = require('../../services/i18n.js');
const { hostOf } = require('../../services/sourceLinks.js');
const {
  STRIP_MAX_AGE_MS,
  applyStripRules,
  isWithinStripWindow,
  sourceNameForMatch
} = require('../../services/tickerFreshness.js');
const root = process.cwd();
const MAX_ITEMS = 8;

/** Küratörlü kategorinin İngilizce etiketi. Türkçe etiket İngilizce sayfaya geçmez. */
const EN_LABEL = Object.freeze({
  official: "Official",
  "post-match": "Result",
  fixture: "Fixture",
  "squad-update": "Squad",
  "manager-quote": "Manager",
  "player-quote": "Player",
  "club-agenda": "Club",
  "transfer-rumour": "Rumour"
});

/** Güven rozeti şablonda olduğu gibi basılır; İngilizce sayfada Türkçe rozet olmaz. */
const EN_CONFIDENCE_BADGE = Object.freeze({
  reported: "REPORTED",
  rumour: "RUMOUR",
  claim: "CLAIM"
});

/**
 * İNGİLİZCE ŞERİTTEKİ HER BAĞLANTI İNGİLİZCE SAYFAYA GİDER.
 *
 * Kaynak künyesi (sourceName) metinde kalır; ama öğenin kendisi Türkçe bir
 * sayfaya (Habertürk haberi, Türkçe köşe yazısı) bağlanmaz:
 *   • site içi adres → İngilizce karşılığı (services/i18n.js#counterpartPath);
 *   • İngilizce yayın yapan kaynak (BBC, Sky Sports, Premier League, UEFA…) →
 *     olduğu gibi;
 *   • başka her şey → kategorinin İngilizce merkez sayfası.
 */
const ENGLISH_SOURCE_HOSTS = [
  "bbc.co.uk", "bbc.com", "skysports.com", "premierleague.com", "uefa.com",
  "fifa.com", "inside.fifa.com", "transfermarkt.co.uk", "theguardian.com",
  "espn.com", "espn.co.uk", "reuters.com", "apnews.com", "nytimes.com", "theathletic.com"
];
const EN_HUB_BY_CATEGORY = Object.freeze({
  "post-match": "en/results.html",
  fixture: "en/fixtures.html",
  "transfer-rumour": "en/transfer-radari.html",
  transfer: "en/transfer-radari.html"
});
const OWN_SITE = /^https?:\/\/(?:www\.)?futbolradar\.com\//i;

export function isEnglishSourceUrl(url) {
  const host = String(hostOf(url) || "").toLowerCase().replace(/^www\./, "");
  return ENGLISH_SOURCE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export function englishHref(href, category) {
  const value = String(href || "").trim();
  const hub = EN_HUB_BY_CATEGORY[category] || "en/news.html";
  if (!value) return hub;
  const internal = OWN_SITE.test(value) || (!/^[a-z]+:/i.test(value) && !value.startsWith("//"));
  if (internal) {
    const local = value.replace(OWN_SITE, "").replace(/^\.?\/+/, "").replace(/^(\.\.\/)+/, "");
    if (local === "en" || local.startsWith("en/")) return local;
    const [pathPart, hash = ""] = local.split("#");
    const candidates = [pathPart, /\.html$/.test(pathPart) ? pathPart : `${pathPart}.html`];
    for (const candidate of candidates) {
      const en = counterpartPath(candidate, "en");
      if (en) return hash ? `${en}#${hash}` : en;
    }
    return hub;
  }
  return isEnglishSourceUrl(value) ? value : hub;
}

/**
 * Küratörlü dosyada editörün yazdığı İngilizce cümleler.
 * Sıra Türkçe bantla aynıdır (`normalizeTickerItems`); `en.text` yoksa kayıt
 * atlanır, Türkçe başlık burada çevrilmez.
 */
function curatedEnglishItems() {
  const payload = readJson("news-ticker.json", { items: [] });
  const raw = Array.isArray(payload.items) ? payload.items : [];
  const englishById = new Map();
  for (const row of raw) {
    const enText = row && row.en && String(row.en.text || "").trim();
    if (row && row.id && enText) englishById.set(String(row.id), enText);
  }

  const { items } = normalizeTickerItems(payload, { now: new Date() });
  const out = [];
  for (const item of items) {
    if (String(item.id || "").startsWith("world-")) continue;
    const text = englishById.get(item.id);
    if (!text) continue;
    out.push({
      id: item.id,
      at: item.at,
      category: item.category,
      team: item.team,
      label: EN_LABEL[item.category] || "News",
      text,
      href: englishHref(item.href, item.category),
      sourceName: item.sourceName || "",
      publisher: item.sourceName || "",
      confidence: item.confidence || "",
      confidenceBadge: EN_CONFIDENCE_BADGE[item.confidence] || ""
    });
  }
  return out;
}

function worldEnglishItems() {
  const payload = readJson("news-ticker.json", { items: [] });
  const raw = (Array.isArray(payload.items) ? payload.items : [])
    .filter((row) => String(row && row.id || "").startsWith("world-") && row.en && String(row.en.text || "").trim());
  if (!raw.length) return [];
  const byId = new Map(raw.map((row) => [String(row.id), String(row.en.text).trim()]));
  const { items } = normalizeTickerItems({ items: raw }, { now: new Date(), limit: 8 });
  return items.map((item) => ({
    world: true,
    id: item.id,
    at: item.at,
    category: item.category,
    team: item.team,
    label: EN_LABEL[item.category] || "News",
    text: byId.get(item.id) || "",
    href: englishHref(item.href, item.category),
    sourceName: item.sourceName || "",
    publisher: item.sourceName || "",
    confidence: item.confidence || "",
    confidenceBadge: EN_CONFIDENCE_BADGE[item.confidence] || ""
  })).filter((item) => item.text);
}

/** Türkçe transfer türü → İngilizce karşılık. Bilinmeyen tür yazılmaz. */
const TRANSFER_TYPE_EN = Object.freeze({
  "serbest transfer": "Free transfer",
  "sozlesme sonu": "End of contract",
  "sözleşme sonu": "End of contract",
  "sozlesme feshi": "Contract termination",
  "sözleşme feshi": "Contract termination",
  "kiralik": "Loan",
  "kiralık": "Loan",
  "bonservisli transfer": "Permanent transfer",
  "bonservis": "Permanent transfer",
  "satin alma": "Permanent transfer",
  "satın alma": "Permanent transfer"
});

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  } catch {
    return fallback;
  }
}

export function transferTypeEn(value) {
  return TRANSFER_TYPE_EN[String(value || "").trim().toLowerCase()] || null;
}

/** Kulüp adları aynen kalır; kulüp olmayan kadro durumu çevrilir. */
export function transferTeamEn(value) {
  const team = String(value || "").trim();
  return team.toLocaleLowerCase("tr-TR") === "serbest oyuncu" ? "Free agent" : team;
}

function todayIstanbul() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
}

export function buildEnTickerItems() {
  const items = curatedEnglishItems();
  items.push(...publishableNews(readJson('news.json', []), { locale: 'en' })
    .filter(row => row.includeInTicker !== false && row.ticker && Date.now() - Date.parse(row.publishedAt) < STRIP_MAX_AGE_MS && Date.parse(row.publishedAt) <= Date.now())
    .slice(0, 3).map(row => ({ id: row.id, at: row.publishedAt, label: editorialStatusOf(row).isBreaking ? 'Breaking' : 'News', text: englishNewsText(row), href: newsHref(row, '', 'en'), sourceName: row.sourceName || '' })).filter(row => row.text));
  const today = todayIstanbul();

  // 1) Kesinleşen transferler — yalnızca status=confirmed ve alanları tam olanlar.
  const transfersDoc = readJson("transfers.json", {});
  const transfers = Array.isArray(transfersDoc) ? transfersDoc : (transfersDoc.transfers || []);
  const confirmed = transfers
    .filter((row) => String(row.status || "").toLowerCase() === "confirmed")
    .filter((row) => isWithinStripWindow(row.date))
    .filter((row) => row.playerName && row.toTeam)
    .sort((left, right) => String(right.date || "").localeCompare(String(left.date || "")))
    .slice(0, 4);
  for (const row of confirmed) {
    const type = transferTypeEn(row.type);
    items.push({
      id: `transfer-${row.playerName}`,
      at: row.date,
      label: "Transfer",
      text: `${row.playerName} joins ${transferTeamEn(row.toTeam)}${type ? ` (${type})` : ""}`,
      href: "en/transfer-radari.html",
      sourceName: row.sourceName || hostOf(row.sourceUrl) || ""
    });
  }

  // 2) Tamamlanan Türk maçları (bugün/dün) — skor sağlayıcı verisi.
  const teams = readJson("teams.json", []);
  const turkish = new Set(teams.map((team) => String(team.name || "").toLowerCase()));
  const calendar = readJson("fixture-calendar.json", { matches: [] });
  const finished = (calendar.matches || [])
    .filter((match) => canonicalStatus(match.status) === "FINISHED")
    .filter((match) => isWithinStripWindow(match.kickoff))
    .filter((match) => match.score && match.score.home !== null && match.score.away !== null)
    .filter((match) => turkish.has(String(match.homeTeam || "").toLowerCase()) || turkish.has(String(match.awayTeam || "").toLowerCase()))
    .sort((left, right) => String(right.kickoff || "").localeCompare(String(left.kickoff || "")))
    .slice(0, 3);
  for (const match of finished) {
    items.push({
      id: `score-${match.id}`,
      at: match.kickoff,
      label: "Full Time",
      text: `${match.homeTeam} ${match.score.home}–${match.score.away} ${match.awayTeam}`,
      href: "en/results.html",
      sourceName: sourceNameForMatch(match)
    });
  }

  // 3) Sıradaki Süper Lig / Türk takımı başlama saati.
  const upcoming = (calendar.matches || [])
    .filter((match) => canonicalStatus(match.status) === "SCHEDULED")
    .filter((match) => istanbulDay(match.kickoff) >= today)
    .filter((match) => Date.parse(match.kickoff) > Date.now())
    .filter((match) => turkish.has(String(match.homeTeam || "").toLowerCase()) || turkish.has(String(match.awayTeam || "").toLowerCase()))
    .sort((left, right) => String(left.kickoff || "").localeCompare(String(right.kickoff || "")))
    .slice(0, 3);
  for (const match of upcoming) {
    const day = istanbulDay(match.kickoff) === today ? "today" : formatWeekday(match.kickoff, "en");
    items.push({
      id: `kickoff-${match.id}`,
      at: new Date().toISOString(),
      category: "fixture",
      sourceName: sourceNameForMatch(match),
      label: "Kick-off",
      text: `${match.homeTeam} vs ${match.awayTeam} — ${day} ${formatTime(match.kickoff, "en")}`,
      href: "en/todays-matches.html"
    });
  }

  // ŞERİT KURALI (services/tickerFreshness.js): son 48 saat, oynanmış maçın
  // ön izlemesi düşer ve skoru biliniyorsa yerine "Full Time" satırı girer.
  const fixtures = [...asList(readJson("matches.json", []), "matches"), ...(calendar.matches || [])];
  const stripOptions = { matches: fixtures, atOf: (item) => item.at };
  const world = applyStripRules(worldEnglishItems(), stripOptions);
  const scores = apiFootballScoreItems(calendar.matches || [], { nowMs: Date.now(), locale: "en" });
  const main = applyStripRules(items, stripOptions);
  const replacements = [...main.results, ...world.results].map((result) => ({
    id: result.id,
    at: result.kickoff,
    label: "Full Time",
    text: `${result.home} ${result.homeScore}–${result.awayScore} ${result.away}`,
    href: "en/results.html",
    sourceName: result.sourceName || ""
  }));
  const kept = main.items;
  const combined = world.items.length || scores.length
    ? [...replacements, ...kept.slice(0, 4), ...scores.slice(0, 2), ...world.items.slice(0, 2), ...kept.slice(4)]
    : [...replacements, ...kept];
  const seen = new Set();
  return combined
    .filter((item) => item && item.text && isEnglishHref(item.href))
    .filter((item) => {
      const key = item.id || item.text;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_ITEMS);
}

function asList(payload, key) {
  if (Array.isArray(payload)) return payload;
  return payload && Array.isArray(payload[key]) ? payload[key] : [];
}

/** İngilizce şeritte bağlantı ya site içi İngilizce sayfa ya da İngilizce kaynak olmalı. */
export function isEnglishHref(href) {
  const value = String(href || "").replace(/^(\.\.\/|\.\/)+/, "");
  if (!value) return false;
  if (/^https?:/i.test(value)) return isEnglishSourceUrl(value);
  return value === "en" || value.startsWith("en/");
}

/**
 * news.json kaydının İngilizce şerit cümlesi. `publishableNews(..., {locale:"en"})`
 * kaydı İngilizce alanlarla birleştirip döndürür; ama `ticker.text` yalnızca
 * `en.ticker` varsa İngilizcedir (yoksa Türkçe kalır). Bu yüzden şeritte
 * İngilizce başlık (`title`) kullanılır; Türkçe bant cümlesi geçmez.
 */
function englishNewsText(row) {
  return String((row && row.title) || "").trim();
}
