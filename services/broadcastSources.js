/**
 * YAYIN KANALI KAYNAKLARI — SAF AYRIŞTIRICILAR, EŞLEŞTİRME VE KARAR.
 *
 * Bu dosya AĞA ÇIKMAZ ve DOSYA OKUMAZ: indirilmiş HTML'i satırlara çevirir,
 * bir maçla satırı eşleştirir ve birden çok kaynağın söylediğini tek bir
 * karara bağlar. Ağ/zamanlama `services/broadcastWatch.js`te; testler bu
 * dosyayı sabit HTML parçalarıyla çağırır.
 *
 * KAYNAKLAR (hepsi services/sourceLinks.js ALLOWED_SOURCE_HOSTS içinde):
 *   bein   — beIN SPORTS'un KENDİ kanal bazlı yayın akışı
 *            (beinsports.com.tr/yayin-akisi/<kanal>/<gün>); kanal adresten,
 *            gün sayfadaki `event_date` alanından okunur.
 *   ssport — S Sport'un KENDİ yayın akışı (ssportplus.com/yayin-akisi);
 *            her satırda tarih (takvim dosyası), saat, maç ve kanal logosu.
 *   trt1   — TRT 1'in KENDİ yayın akışı (trt1.com.tr/yayin-akisi), tekrar
 *            yayınları (`isRepeat`) atlanır.
 *   fotomac — Fotomaç'ın tarihli günlük "maç programı" haberi
 *            (fotomac.com.tr/haberler/YYYY/MM/DD/...-mac-programi...),
 *            haber site haritasından bulunur. Basın kaynağı = ikinci göz.
 *
 * KANAL UYDURULMAZ. Satır ancak (1) iki takım da eşleşiyor ve (2) satırın
 * saati maçın başlama saatiyle ±15 dk içinde ise maça bağlanır. Saat şartı
 * aynı gün akışta geçen TEKRAR yayınlarını (ör. 09:00 "Kocaelispor -
 * Fenerbahçe") eler. "(yayın akışında teyit bekleniyor)" gibi çekinceli
 * kanal adları hiç alınmaz.
 */

const DAY_SLUGS = Object.freeze(["pazar", "pazartesi", "sali", "carsamba", "persembe", "cuma", "cumartesi"]);
const TR_MONTHS = Object.freeze(["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"]);

/** beIN SPORTS kanal sayfaları: adres parçası → akıştaki kanal adı. */
const BEIN_CHANNELS = Object.freeze([
  Object.freeze({ slug: "beinsports", label: "beIN SPORTS 1" }),
  Object.freeze({ slug: "beinsports-2", label: "beIN SPORTS 2" }),
  Object.freeze({ slug: "beinsports-3", label: "beIN SPORTS 3" }),
  Object.freeze({ slug: "beinsports-4", label: "beIN SPORTS 4" }),
  Object.freeze({ slug: "bein-sports-haber", label: "beIN SPORTS HABER" })
]);

const SOURCES = Object.freeze({
  bein: Object.freeze({ key: "bein", name: "beIN SPORTS yayın akışı", official: true, host: "beinsports.com.tr" }),
  ssport: Object.freeze({ key: "ssport", name: "S Sport yayın akışı", official: true, host: "ssportplus.com" }),
  trt1: Object.freeze({ key: "trt1", name: "TRT 1 yayın akışı", official: true, host: "trt1.com.tr" }),
  fotomac: Object.freeze({ key: "fotomac", name: "Fotomaç günlük maç programı", official: false, host: "fotomac.com.tr" })
});

const TIME_TOLERANCE_MIN = 15;

function text(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/* ------------------------------------------------------------------ */
/* Gün / saat yardımcıları                                              */
/* ------------------------------------------------------------------ */

/** "YYYY-MM-DD" → beIN gün adresi ("cumartesi"). */
function daySlug(isoDay) {
  const [y, m, d] = String(isoDay).split("-").map(Number);
  if (!y || !m || !d) return "";
  return DAY_SLUGS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Maçın İstanbul saatine göre "HH:MM"i. */
function kickoffClock(match) {
  const explicit = text(match && match.time);
  if (/^\d{1,2}[:.]\d{2}$/.test(explicit)) return explicit.replace(".", ":").padStart(5, "0");
  const parsed = new Date(text(match && match.kickoff));
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(parsed);
}

function clockMinutes(clock) {
  const m = String(clock || "").match(/^(\d{1,2})[:.](\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function sameClock(left, right, tolerance = TIME_TOLERANCE_MIN) {
  const a = clockMinutes(left);
  const b = clockMinutes(right);
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= tolerance;
}

/* ------------------------------------------------------------------ */
/* Takım adı eşleştirme                                                 */
/* ------------------------------------------------------------------ */

const NAME_ALIASES = Object.freeze({
  "man utd": "manchester united",
  "man united": "manchester united",
  "man city": "manchester city",
  "nott m forest": "nottingham forest",
  "nottm forest": "nottingham forest",
  "psg": "paris saint germain",
  "spurs": "tottenham",
  "wolves": "wolverhampton",
  "munih": "munchen",
  "bayern munih": "bayern munchen"
});

const STOP_TOKENS = new Set(["fk", "sk", "fc", "cf", "ac", "sc", "as", "afc", "sf", "kulubu", "spor kulubu", "futbol", "club", "the", "de", "ve"]);

/** Birden çok kulübün paylaştığı sözcükler — tek başına eşleşme sayılmaz (Manchester United ≠ Manchester City). */
const SHARED_CLUB_WORDS = new Set(["manchester", "real", "athletic", "atletico", "sporting", "inter", "dynamo", "dinamo", "olympique", "hapoel", "maccabi", "union", "borussia", "racing", "deportivo", "united", "city", "rangers", "celtic", "partizan", "crvena"]);

function foldName(name) {
  return decodeEntities(name)
    .replace(/İ/g, "i").replace(/I/g, "ı")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function nameTokens(name) {
  let folded = foldName(name);
  if (NAME_ALIASES[folded]) folded = NAME_ALIASES[folded];
  return folded.split(" ").map((t) => NAME_ALIASES[t] || t).filter((t) => t.length >= 3 && !STOP_TOKENS.has(t));
}

function tokenEq(a, b) {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.startsWith(s);
}

/**
 * İki takım adı aynı kulübü mü anlatıyor?
 *
 * Akışlar adı kısaltır ya da sponsorla uzatır ("Amed SF", "C. Alanyaspor",
 * "Ekenler Beton Sivasspor"). Kural: kısa adın anlamlı sözcüklerinin
 * hepsi uzun adda geçiyorsa, ya da iki ad ≥5 harfli ayırt edici bir sözcük
 * paylaşıyorsa aynı kulüp. Bu tek başına gevşek görünebilir; ama satır
 * ancak İKİ takım da eşleşir VE saat tutarsa maça bağlanır.
 */
function sameTeam(left, right) {
  const a = nameTokens(left);
  const b = nameTokens(right);
  if (!a.length || !b.length) return false;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (shorter.every((t) => longer.some((u) => tokenEq(t, u)))) return true;
  return a.some((t) => t.length >= 5 && !SHARED_CLUB_WORDS.has(t) && b.some((u) => tokenEq(t, u)));
}

/** "Ev - Deplasman | Turnuva" başlığını iki takıma böler. */
function splitFixtureTitle(title) {
  const clean = decodeEntities(title).split("|")[0].replace(/\s+/g, " ").trim();
  const parts = clean.split(/\s+[-–—]\s+/);
  if (parts.length !== 2) return null;
  const [home, away] = parts.map((p) => p.trim());
  if (!home || !away) return null;
  return { home, away };
}

function rowMatches(match, row) {
  if (!row || !match) return false;
  if (row.date && match.__day && row.date !== match.__day) return false;
  if (!sameClock(row.time, kickoffClock(match))) return false;
  return sameTeam(match.homeTeam, row.home) && sameTeam(match.awayTeam, row.away);
}

/* ------------------------------------------------------------------ */
/* Kanal adları                                                         */
/* ------------------------------------------------------------------ */

/** Karşılaştırma anahtarı: "beIN SPORTS 1" ≡ "Bein Sports 1". */
function channelKey(label) {
  return foldName(label).replace(/\s+/g, "");
}

/** Basın satırındaki kanal adını akışın yazımına yaklaştırır; bilinmeyeni olduğu gibi bırakır. */
function canonicalChannel(label) {
  const raw = decodeEntities(label).replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const key = channelKey(raw);
  let m = key.match(/^beinsports(\d|haber|max\d)?$/);
  if (m) return m[1] ? `beIN SPORTS ${m[1].toUpperCase().replace(/^MAX(\d)$/, "MAX $1")}` : "beIN SPORTS";
  if (key === "trt1") return "TRT 1";
  if (key === "trtspor") return "TRT Spor";
  if (key === "trtsporyildiz") return "TRT Spor Yıldız";
  m = key.match(/^ssport(plus|2)?$/);
  if (m) return m[1] === "plus" ? "S Sport Plus" : m[1] === "2" ? "S Sport 2" : "S Sport";
  if (key === "tv8") return "TV8";
  if (key === "tv85") return "TV8,5";
  if (key === "exxen" || key === "exxenspor") return "Exxen";
  if (key === "tabii" || key === "tabiispor") return "Tabii";
  return raw;
}

/** "beIN SPORTS 1, TRT Spor (teyit bekleniyor)" → çekincesiz kanallar. */
function splitChannels(value) {
  return decodeEntities(value)
    .split(/\s*(?:,|\/|\bve\b)\s*/)
    .map((part) => part.trim())
    .filter((part) => part && !/teyit|bekleniyor|belli değil|açıklanmadı|\?/i.test(part))
    .map((part) => canonicalChannel(part.replace(/\(.*?\)/g, "").trim()))
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Ayrıştırıcılar                                                       */
/* ------------------------------------------------------------------ */

function nextData(html) {
  const m = String(html || "").match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

function walk(node, visit, depth = 0) {
  if (!node || depth > 40) return;
  if (Array.isArray(node)) { for (const item of node) walk(item, visit, depth + 1); return; }
  if (typeof node === "object") {
    visit(node);
    for (const value of Object.values(node)) walk(value, visit, depth + 1);
  }
}

/**
 * beIN SPORTS kanal sayfası → [{date, time, home, away, channels}].
 * Gün sayfanın `event_date` alanından ("11/28/2026 12:00:00 AM") okunur;
 * akış başka bir haftanın gününü gösteriyorsa satırlar o tarihle döner ve
 * eşleştirme tarih farkından reddeder.
 */
function parseBeinChannelPage(html, channelLabel) {
  const data = nextData(html);
  const rows = [];
  walk(data, (node) => {
    if (!Array.isArray(node.listTvGuides)) return;
    for (const item of node.listTvGuides) {
      const fixture = splitFixtureTitle(item && item.name);
      if (!fixture) continue;
      const dm = text(item.event_date).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      const date = dm ? `${dm[3]}-${dm[1].padStart(2, "0")}-${dm[2].padStart(2, "0")}` : "";
      const time = text(item.event_time).slice(0, 5);
      rows.push({ date, time, ...fixture, channels: [channelLabel] });
    }
  });
  return rows;
}

/** S Sport yayın akışı → [{date, time, home, away, channels}]. */
function parseSSportSchedule(html) {
  const rows = [];
  const items = String(html || "").split(/<li[\s>]/).slice(1);
  for (const item of items) {
    const title = (item.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [])[1];
    const fixture = splitFixtureTitle(String(title || "").replace(/<[^>]+>/g, " "));
    if (!fixture) continue;
    let date = "";
    let time = text((item.match(/streaming-time[^>]*>\s*(\d{1,2}:\d{2})\s*</) || [])[1]);
    const ics = item.match(/base64,([A-Za-z0-9+/=]+)/);
    if (ics) {
      try {
        const body = Buffer.from(ics[1], "base64").toString("utf8");
        const start = body.match(/DTSTART[^:]*:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/);
        if (start) { date = `${start[1]}-${start[2]}-${start[3]}`; time = `${start[4]}:${start[5]}`; }
      } catch { /* takvim dosyası okunamazsa satır yalnız saatle kalır */ }
    }
    const channels = [...item.matchAll(/<img[^>]*\balt="([^"]+)"/g)].map((m) => canonicalChannel(m[1])).filter((c) => /S Sport/i.test(c));
    if (!channels.length || !date) continue;
    rows.push({ date, time, ...fixture, channels: [...new Set(channels)] });
  }
  return rows;
}

/**
 * TRT 1 yayın akışı → [{date, time, home, away, channels}].
 * `starttime` İstanbul duvar saatini "Z" ekiyle taşıyor (ör. 20:00 dizisi
 * "20:00:00.000Z"); bu yüzden saat dönüştürülmeden okunur.
 */
function parseTrt1Schedule(html) {
  const rows = [];
  walk(nextData(html), (node) => {
    if (!Array.isArray(node.tvChannels)) return;
    for (const channel of node.tvChannels) {
      const label = canonicalChannel(text(channel && channel.title)) || "TRT 1";
      const programs = [];
      for (const key of ["past", "upcoming", "future", "next"]) if (Array.isArray(channel[key])) programs.push(...channel[key]);
      if (channel.current && typeof channel.current === "object") programs.push(channel.current);
      for (const program of programs) {
        if (!program || program.isRepeat) continue;
        const fixture = splitFixtureTitle(program.title);
        const m = text(program.starttime).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
        if (!fixture || !m) continue;
        rows.push({ date: m[1], time: m[2], ...fixture, channels: [label] });
      }
    }
  });
  return rows;
}

/** Fotomaç haber site haritasında o günün "maç programı" haberinin adresi. */
function findFotomacProgramUrl(sitemapXml, isoDay) {
  const [y, m, d] = String(isoDay).split("-");
  if (!y || !m || !d) return "";
  const month = TR_MONTHS[Number(m) - 1];
  const pattern = new RegExp(`https://www\\.fotomac\\.com\\.tr/haberler/${y}/${m}/${d}/${Number(d)}-${month}-${y}-mac-programi[a-z0-9-]*`);
  const hit = String(sitemapXml || "").match(pattern);
  return hit ? hit[0] : "";
}

/**
 * Fotomaç günlük program → [{date, time, home, away, channels}].
 * Biçim: "<p>16.00 Samsunspor - Gençlerbirliği &mdash; beIN SPORTS 1</p>".
 */
function parseFotomacProgram(html, isoDay) {
  const rows = [];
  const seen = new Set();
  const body = String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ");
  for (const m of body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
    const line = decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const row = line.match(/^(\d{1,2})[.:](\d{2})\s+(.+?)\s+[—–]\s+(.+)$/);
    if (!row) continue;
    const fixture = splitFixtureTitle(row[3]);
    const channels = splitChannels(row[4]);
    if (!fixture || !channels.length) continue;
    const key = `${row[1]}:${row[2]}|${fixture.home}|${fixture.away}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ date: isoDay, time: `${row[1].padStart(2, "0")}:${row[2]}`, ...fixture, channels });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Karar                                                                */
/* ------------------------------------------------------------------ */

/**
 * Bir maç için kaynakların söylediklerini tek karara bağlar.
 *
 * @param {Array<{source:string, url:string, channels:string[]}>} findings
 * @returns {{state:"verified"|"unverified"|"conflict"|"pending", channels:string[], sources:object[], conflict:boolean}}
 *
 *   verified   — en az İKİ AYRI kaynak aynı kanalı söylüyor → doğrudan yayımlanır.
 *                Yalnızca ortak kanallar yazılır.
 *   unverified — tek kaynak → gösterilir, "doğrulanmamış" etiketiyle.
 *   conflict   — iki+ kaynak var ama ortak kanal yok. Yayıncının KENDİ
 *                akışı tek başına bir kanal söylüyorsa o kanal
 *                "doğrulanmamış" olarak gösterilir (yayıncı kendi
 *                yayınını basından iyi bilir); aksi hâlde hiçbir kanal
 *                yazılmaz ve maç "bekleniyor"da kalır.
 *   pending    — hiçbir kaynak maçı listelemedi.
 */
function decideBroadcast(findings) {
  const list = (Array.isArray(findings) ? findings : []).filter((f) => f && Array.isArray(f.channels) && f.channels.length && f.source);
  if (!list.length) return { state: "pending", channels: [], sources: [], conflict: false };

  const bySource = new Map();
  for (const finding of list) {
    const entry = bySource.get(finding.source) || { source: finding.source, url: finding.url, channels: [] };
    for (const channel of finding.channels) if (!entry.channels.includes(channel)) entry.channels.push(channel);
    bySource.set(finding.source, entry);
  }
  const sources = [...bySource.values()];
  const votes = new Map();
  for (const entry of sources) {
    for (const channel of entry.channels) {
      const key = channelKey(channel);
      const vote = votes.get(key) || { label: channel, sources: new Set(), official: false };
      vote.sources.add(entry.source);
      if (SOURCES[entry.source] && SOURCES[entry.source].official) { vote.label = channel; vote.official = true; }
      votes.set(key, vote);
    }
  }
  const agreed = [...votes.values()].filter((vote) => vote.sources.size >= 2);
  if (agreed.length) {
    const agreeing = new Set(agreed.flatMap((vote) => [...vote.sources]));
    return {
      state: "verified",
      channels: agreed.map((vote) => vote.label),
      sources: sources.filter((entry) => agreeing.has(entry.source)),
      conflict: false
    };
  }
  if (sources.length === 1) return { state: "unverified", channels: sources[0].channels.slice(), sources, conflict: false };

  const officials = sources.filter((entry) => SOURCES[entry.source] && SOURCES[entry.source].official);
  if (officials.length === 1) return { state: "conflict", channels: officials[0].channels.slice(), sources, conflict: true };
  return { state: "conflict", channels: [], sources, conflict: true };
}

module.exports = {
  BEIN_CHANNELS,
  SOURCES,
  TIME_TOLERANCE_MIN,
  canonicalChannel,
  channelKey,
  daySlug,
  decideBroadcast,
  findFotomacProgramUrl,
  kickoffClock,
  parseBeinChannelPage,
  parseFotomacProgram,
  parseSSportSchedule,
  parseTrt1Schedule,
  rowMatches,
  sameClock,
  sameTeam,
  splitChannels,
  splitFixtureTitle
};
