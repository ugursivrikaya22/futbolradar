/**
 * RESMÎ YAYIN AKIŞLARI — İNDİRME ADRESLERİ VE AYRIŞTIRICILAR.
 *
 * Kanal bilgisi yalnızca yayıncıların KENDİ yayın akışı sayfalarından okunur
 * (ücretsiz, herkese açık). Ücretli veri sağlayıcısına istek atılmaz.
 *
 *   beIN SPORTS  — beinsports.com.tr/yayin-akisi/{kanal}/{gün}
 *                  Sayfa içi yapılandırılmış veri (__NEXT_DATA__ →
 *                  listTvGuides): kanal numarası, tarih, saat, program adı.
 *                  İçinde bulunulan haftayı (Pzt–Paz) verir.
 *                  Kapsam: Süper Lig, 1. Lig, Premier League, Ligue 1,
 *                  Portekiz ligi vb.
 *   TRT          — trt1.com.tr/yayin-akisi, trtspor.com.tr/yayin-akisi/{kanal}
 *                  Sayfa içi EPG (7 gün): başlangıç anı (UTC), başlık,
 *                  tekrar bayrağı. Kapsam: UEFA kupaları (TRT 1 / tabii),
 *                  TRT Spor'un yayınladığı maçlar.
 *   S Sport      — ssportplus.com/yayin-akisi
 *                  Sunucuda çizilen 7 günlük liste: saat (TSİ), program adı,
 *                  kanal logoları (alt metni kanal adı). Kapsam: LaLiga,
 *                  Serie A, Bundesliga vb.
 *
 * Her ayrıştırıcı aynı biçimde kayıt döndürür:
 *   { feed, source, sourceUrl, channel, startMs, day, title, home, away, isRepeat }
 *
 * Bir kayıt bir maçla ancak İKİ TAKIM + BAŞLAMA SAATİ birlikte tuttuğunda
 * eşleşir (bkz. `findBroadcastEntries`): akışlardaki aynı adlı tekrar
 * yayınlar, maç önü programları ve özetler böylece elenir.
 */
const { normalizeChannelName } = require("./broadcastChannelNames.js");
const { sameClub } = require("./superLigTeams.js");

const TZ_OFFSET = "+03:00"; // Türkiye yaz/kış saati uygulamıyor (UTC+3 sabit).

const BEIN_BASE = "https://www.beinsports.com.tr/yayin-akisi";
const BEIN_DAY_TAGS = Object.freeze(["pazartesi", "sali", "carsamba", "persembe", "cuma", "cumartesi", "pazar"]);
/** beIN kanal sayfaları; sayfanın kendi `activeLeagues` listesi varsa o kullanılır. */
const BEIN_CHANNELS = Object.freeze([
  { rewriteId: "beinsports", channelId: 1 },
  { rewriteId: "beinsports-2", channelId: 2 },
  { rewriteId: "beinsports-3", channelId: 3 },
  { rewriteId: "beinsports-4", channelId: 4 },
  { rewriteId: "bein-sports-haber", channelId: 13 }
]);

const TRT_PAGES = Object.freeze([
  { url: "https://www.trt1.com.tr/yayin-akisi", source: "TRT 1 yayın akışı" },
  { url: "https://www.trtspor.com.tr/yayin-akisi/trt-spor", source: "TRT Spor yayın akışı" },
  { url: "https://www.trtspor.com.tr/yayin-akisi/trt-spor-yildiz", source: "TRT Spor yayın akışı" },
  { url: "https://www.trtspor.com.tr/yayin-akisi/tabii-spor", source: "TRT Spor yayın akışı" }
]);

const SSPORT_URL = "https://www.ssportplus.com/yayin-akisi/";

/** Sitede görünen kaynak adları (yayıncı kimliği → okunur ad). */
const FEED_SOURCES = Object.freeze({
  bein: "beIN SPORTS yayın akışı",
  trt: "TRT yayın akışı",
  ssport: "S Sport yayın akışı"
});

function decodeEntities(value) {
  return String(value || "")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&#8212;|&mdash;/g, "—")
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, "\"")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&nbsp;/g, " ");
}

function nextData(html) {
  const match = String(html || "").match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function istanbulDayOf(ms) {
  return new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
}

/**
 * Program adından iki takımı ayırır. "Galatasaray - Ç.Rizespor",
 * "İTALYA KUPASI  SON 16 TURU FUTBOL KARŞILAŞMASI  COMO - CREMONESE",
 * "Galatasaray - Aston Villa | UEFA Şampiyonlar Ligi" biçimlerini tanır.
 * Ayraç yoksa null.
 */
function splitTeams(title) {
  const segments = decodeEntities(title).split(/\s{2,}|\s\|\s|\|/).map((part) => part.trim()).filter(Boolean);
  for (const segment of segments) {
    const parts = segment.split(/\s+[-–—]\s+|\s*[–—]\s*/);
    if (parts.length !== 2) continue;
    const [home, away] = parts.map((part) => part.trim());
    if (home && away) return { home, away };
  }
  return null;
}

function entry(base) {
  const teams = splitTeams(base.title);
  return { ...base, day: istanbulDayOf(base.startMs), home: teams ? teams.home : "", away: teams ? teams.away : "" };
}

// ── beIN SPORTS ─────────────────────────────────────────────────────────

function beinUrl(rewriteId, dayTag) {
  return `${BEIN_BASE}/${rewriteId}/${dayTag}`;
}

/** beIN sayfasının kanal listesi (rewriteId + channelId). */
function beinChannelsFromPage(html) {
  const data = nextData(html);
  const list = data && data.props && data.props.pageProps && data.props.pageProps.activeLeagues;
  if (!Array.isArray(list) || !list.length) return [...BEIN_CHANNELS];
  return list
    .filter((item) => item && item.rewriteId && Number.isFinite(Number(item.channelId)))
    .map((item) => ({ rewriteId: String(item.rewriteId), channelId: Number(item.channelId) }));
}

function beinChannelName(channelId) {
  const id = Number(channelId);
  if (id >= 1 && id <= 9) return `beIN SPORTS ${id}`;
  if (id === 13) return "beIN SPORTS HABER";
  return "";
}

function parseBeinDate(eventDate, eventTime) {
  const date = String(eventDate || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const time = String(eventTime || "").trim().match(/^(\d{1,2}):(\d{2})/);
  if (!date || !time) return null;
  const iso = `${date[3]}-${date[1].padStart(2, "0")}-${date[2].padStart(2, "0")}T${time[1].padStart(2, "0")}:${time[2]}:00${TZ_OFFSET}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function parseBeinSchedule(html, sourceUrl) {
  const data = nextData(html);
  const guides = data && data.props && data.props.pageProps && data.props.pageProps.data && data.props.pageProps.data.listTvGuides;
  if (!Array.isArray(guides)) return [];
  const out = [];
  for (const item of guides) {
    if (!item || typeof item !== "object") continue;
    const channel = beinChannelName(item.channel_id);
    const startMs = parseBeinDate(item.event_date, item.event_time);
    if (!channel || startMs === null) continue;
    out.push(entry({
      feed: "bein",
      source: FEED_SOURCES.bein,
      sourceUrl,
      channel,
      startMs,
      title: String(item.name || ""),
      isRepeat: false
    }));
  }
  return out;
}

// ── TRT ─────────────────────────────────────────────────────────────────

function findEpg(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 40) return null;
  if (Array.isArray(node)) {
    if (node.length && node[0] && typeof node[0] === "object" && "date" in node[0] && Array.isArray(node[0].tvChannels)) return node;
    for (const child of node) {
      const found = findEpg(child, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const value of Object.values(node)) {
    const found = findEpg(value, depth + 1);
    if (found) return found;
  }
  return null;
}

const TRT_SLUGS = Object.freeze({
  trt1: "TRT 1",
  "trt-spor": "TRT Spor",
  "trt-spor-yildiz": "TRT Spor Yıldız",
  "tabii-spor": "tabii Spor"
});

function parseTrtSchedule(html, sourceUrl, source = FEED_SOURCES.trt) {
  const epg = findEpg(nextData(html));
  if (!epg) return [];
  const out = [];
  const seen = new Set();
  for (const day of epg) {
    for (const tv of day.tvChannels || []) {
      const channel = TRT_SLUGS[String(tv.slug || "")] || normalizeChannelName(tv.title || "");
      if (!channel) continue;
      const items = [
        ...(Array.isArray(tv.past) ? tv.past : []),
        ...(Array.isArray(tv.current) ? tv.current : tv.current && typeof tv.current === "object" ? [tv.current] : []),
        ...(Array.isArray(tv.upcoming) ? tv.upcoming : [])
      ];
      for (const item of items) {
        if (NON_FOOTBALL.test(String(item && item.title || ""))) continue;
        const startMs = Date.parse(item && item.starttime);
        if (!Number.isFinite(startMs)) continue;
        const key = `${channel}|${startMs}|${item.title}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(entry({
          feed: "trt",
          source,
          sourceUrl,
          channel,
          startMs,
          title: String(item.title || ""),
          isRepeat: item.isRepeat === true
        }));
      }
    }
  }
  return out;
}

// ── S Sport ─────────────────────────────────────────────────────────────

function stripTags(value) {
  return decodeEntities(String(value || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

const SSPORT_OWN_CHANNELS = new Set(["S Sport", "S Sport 2", "S Sport Plus"]);

/** Futbol dışı yayınlar (aynı kulüp adları basketbolda da geçiyor). */
const NON_FOOTBALL = /basketbol|basketball|euroleague|eurocup|\bnba\b|\bbsl\b|\bacb\b|voleybol|volleyball|hentbol|handball|tenis|tennis|futsal|plaj futbolu|e-?spor/i;

function parseSsportSchedule(html, sourceUrl = SSPORT_URL) {
  const text = String(html || "");
  const start = text.indexOf("program-lists");
  if (start < 0) return [];
  const body = text.slice(start);
  const out = [];
  // Gün blokları: <li data-date="YYYY-MM-DD"> … sonraki gün bloğuna kadar.
  const dayPattern = /<li data-date="(\d{4}-\d{2}-\d{2})"/g;
  const marks = [];
  let mark;
  while ((mark = dayPattern.exec(body))) marks.push({ day: mark[1], index: mark.index });
  for (let i = 0; i < marks.length; i += 1) {
    const chunk = body.slice(marks[i].index, i + 1 < marks.length ? marks[i + 1].index : body.length);
    const itemPattern = /streaming-time[^>]*>\s*(\d{1,2}):(\d{2})\s*<[\s\S]*?streaming-name[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=streaming-time|$)/g;
    let item;
    while ((item = itemPattern.exec(chunk))) {
      const startMs = Date.parse(`${marks[i].day}T${item[1].padStart(2, "0")}:${item[2]}:00${TZ_OFFSET}`);
      if (!Number.isFinite(startMs)) continue;
      const explanation = stripTags((item[4].match(/streaming-explanation[^>]*>([\s\S]*?)<\/div>/) || ["", ""])[1]);
      if (NON_FOOTBALL.test(`${explanation} ${stripTags(item[3])}`)) continue;
      const channelsBlock = (item[4].match(/streaming-channels[\s\S]*?<\/div>/) || [""])[0];
      // Sayfa başka yayıncıların logolarını da gösteriyor; bu kaynaktan
      // yalnızca S Sport'un KENDİ kanalları alınır.
      const channels = [...channelsBlock.matchAll(/alt="([^"]+)"/g)]
        .map((m) => normalizeChannelName(decodeEntities(m[1])))
        .filter((name) => SSPORT_OWN_CHANNELS.has(name));
      for (const channel of channels) {
        out.push(entry({
          feed: "ssport",
          source: FEED_SOURCES.ssport,
          sourceUrl,
          channel,
          startMs,
          title: stripTags(item[3]),
          isRepeat: false
        }));
      }
    }
  }
  return out;
}

// ── EŞLEŞTİRME ──────────────────────────────────────────────────────────

function fold(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Akışların kısaltmaları → tam ad (katlanmış biçimde). */
const FEED_ALIASES = Object.freeze({
  "man utd": "manchester united",
  "man united": "manchester united",
  "man city": "manchester city",
  "nott m forest": "nottingham forest",
  "nottm forest": "nottingham forest",
  "c palace": "crystal palace",
  spurs: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  psg: "paris saint germain",
  "b dortmund": "borussia dortmund",
  bvb: "borussia dortmund",
  "b munchen": "bayern munchen",
  "a madrid": "atletico madrid",
  "atl madrid": "atletico madrid",
  "r madrid": "real madrid",
  "fb": "fenerbahce",
  "gs": "galatasaray",
  "bjk": "besiktas",
  "ts": "trabzonspor"
});

/** Tek başına takımı ayırt etmeyen sözcükler. */
const GENERIC_TOKENS = new Set([
  "spor", "sport", "sports", "club", "kulubu",
  "olympique", "borussia", "fc", "fk", "sk", "as", "ac", "cf", "sc", "afc", "cfc", "belediye",
  "belediyespor", "the", "de", "del", "la", "le", "calcio", "hotspur", "wanderers", "rovers", "albion",
  "county", "athletico", "internazionale", "stade", "racing", "union", "dinamo", "dynamo"
]);

/** "Ç.Rizespor", "A. Keçiörengücü", "T.Konyaspor" → baştaki kısaltmayı atar. */
function stripInitials(name) {
  return String(name || "").replace(/^(?:[A-Za-zÇĞİÖŞÜçğıöşü]{1,2}\.\s*)+/, "").trim();
}

function tokens(value) {
  return fold(value).split(" ").filter((token) => token.length >= 4 && !GENERIC_TOKENS.has(token));
}

/** Akıştaki takım adı (kısaltmalı olabilir) sitedeki takım adıyla aynı kulüp mü? */
function feedTeamMatches(siteName, feedName) {
  const site = String(siteName || "").trim();
  const raw = String(feedName || "").trim();
  if (!site || !raw) return false;
  const folded = fold(raw);
  const aliased = FEED_ALIASES[folded] || FEED_ALIASES[fold(stripInitials(raw))];
  const candidates = [raw, stripInitials(raw), aliased].filter(Boolean);
  for (const candidate of candidates) {
    if (fold(candidate) === fold(site)) return true;
    try {
      if (sameClub(site, candidate)) return true;
    } catch {
      // sameClub beklenmedik girdide düşmesin; token kuralı devam eder.
    }
  }
  // Kısaltma tablosunda olan ad yalnızca tam adıyla karşılaştırılır.
  if (aliased) return false;
  // Akıştaki adın AYIRT EDİCİ SÖZCÜKLERİNİN HEPSİ sitedeki adda geçmeli
  // ("Amed SF" → amed ⊂ "Amed Sportif Faaliyetler"). Biri bile eksikse
  // eşleşme yok: "Manchester City" ≠ "Manchester United".
  const siteTokens = new Set(tokens(site));
  const feedTokens = tokens(stripInitials(raw));
  return feedTokens.length > 0 && feedTokens.every((token) => siteTokens.has(token));
}

/** Akış kaydı maçın CANLI yayını sayılır mı? Başlangıç: maç saatinden 20 dk önce – 10 dk sonra. */
const WINDOW_BEFORE_MS = 20 * 60000;
const WINDOW_AFTER_MS = 10 * 60000;

/**
 * Maçın canlı yayınlandığı kanallar (standart adlarla) ve kaynakları.
 * Tekrar yayınlar, saati tutmayan kayıtlar ve takımları tutmayan kayıtlar
 * elenir. Eşleşme yoksa boş dizi.
 */
function findBroadcastEntries(match, entries) {
  const kickoff = Date.parse(match && match.kickoff);
  if (!Number.isFinite(kickoff)) return [];
  const hits = [];
  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || item.isRepeat || !item.home || !item.away) continue;
    if (item.startMs < kickoff - WINDOW_BEFORE_MS || item.startMs > kickoff + WINDOW_AFTER_MS) continue;
    if (!feedTeamMatches(match.homeTeam, item.home) || !feedTeamMatches(match.awayTeam, item.away)) continue;
    hits.push(item);
  }
  // Aynı kanalın birden çok kaydı (ör. maç önü + maç) tek kanal sayılır;
  // başlama saatine en yakın kayıt tutulur.
  const byChannel = new Map();
  for (const item of hits) {
    const channel = normalizeChannelName(item.channel);
    const previous = byChannel.get(channel);
    if (!previous || Math.abs(item.startMs - kickoff) < Math.abs(previous.startMs - kickoff)) byChannel.set(channel, { ...item, channel });
  }
  const feedOrder = ["bein", "trt", "ssport"];
  return [...byChannel.values()].sort((a, b) => (feedOrder.indexOf(a.feed) - feedOrder.indexOf(b.feed)) || a.channel.localeCompare(b.channel, "tr"));
}

module.exports = {
  BEIN_BASE,
  BEIN_CHANNELS,
  BEIN_DAY_TAGS,
  FEED_SOURCES,
  SSPORT_URL,
  TRT_PAGES,
  beinChannelsFromPage,
  beinUrl,
  feedTeamMatches,
  findBroadcastEntries,
  parseBeinSchedule,
  parseSsportSchedule,
  parseTrtSchedule,
  splitTeams
};
