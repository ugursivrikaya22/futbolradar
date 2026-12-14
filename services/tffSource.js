/**
 * TFF (Türkiye Futbol Federasyonu) — ÜCRETSİZ RESMÎ KAYNAK OKUYUCUSU.
 *
 * Süper Lig fikstürü, maç sonuçları ve puan cetveli tff.org'un herkese açık
 * sayfalarından okunur. Anahtar yok, ücret yok, kota yok.
 *
 * KULLANIM KOŞULU (tff.org/Default.aspx?pageID=179, 30 Kasım 2026'da okundu):
 *   "Sitede yer alan bilgiler, kaynak gösterilmek suretiyle yayımlanabilir;
 *    ancak bu bilgiler ticari amaçlarla kullanılamaz."
 * Bu yüzden: (1) TFF'den gelen her kayıt `source: "TFF"` ve kaynak adresiyle
 * yazılır, sayfada "Kaynak: TFF" olarak gösterilir; (2) yalnızca BİLGİ alınır
 * — logo, fotoğraf, metin ve sayfa kodu kopyalanmaz (Kopya Hakları sayfası
 * bunları açıkça yasaklıyor); (3) istekler seyrek ve sıralıdır.
 *
 * Bu modül AĞ + AYRIŞTIRMA katmanıdır; dosyaya yazmaz. Ayrıştırıcılar saf
 * fonksiyondur ve ağsız test edilir (scripts/test-tff-source.mjs).
 * Beklenen yapı bulunamazsa boş/eksik sonuç döner; çağıran taraf eksik
 * veriyle YAZMAZ (bkz. services/superLigTffFixtures.js).
 */
const TFF_ORIGIN = "https://www.tff.org";
const SUPER_LIG_PAGE_ID = 198;
const USER_AGENT = "FutbolRadarBot/1.0 (+https://www.futbolradar.com/veri-notu.html)";
const REQUEST_TIMEOUT_MS = 25000;

/**
 * TFF kulüp kimliği → sitedeki kanonik takım adı (data/super-lig-fixtures.json
 * `teams[].name`). TFF adları sponsorla birlikte yazılıyor ("CORENDON
 * ALANYASPOR", "TÜMOSAN KONYASPOR") ve sezon içinde değişebiliyor; kimlik
 * değişmiyor. Listede olmayan bir kimlik görülürse eşleme TAHMİN EDİLMEZ:
 * çağıran taraf yazmayı reddeder.
 */
const SUPER_LIG_CLUBS_2026 = Object.freeze({
  "3604": "Galatasaray",
  "3592": "Fenerbahçe",
  "3590": "Beşiktaş",
  "3596": "Trabzonspor",
  "3597": "Samsunspor",
  "3665": "Başakşehir",
  "3600": "Konyaspor",
  "3688": "Göztepe",
  "51": "Alanyaspor",
  "3606": "Gençlerbirliği",
  "39": "Kasımpaşa",
  "3631": "Çaykur Rizespor",
  "4123": "Erzurumspor FK",
  "3672": "Gaziantep FK",
  "3678": "Amed Sportif Faaliyetler",
  "3610": "Eyüpspor",
  "3199": "Çorum FK",
  "132": "Kocaelispor"
});

function superLigPageUrl(week) {
  const base = `${TFF_ORIGIN}/default.aspx?pageID=${SUPER_LIG_PAGE_ID}`;
  return week ? `${base}&hafta=${Number(week)}` : base;
}

/** Süper Lig gol krallığı sayfası. */
const SUPER_LIG_TOP_SCORERS_PAGE_ID = 821;

function superLigTopScorersUrl() {
  return `${TFF_ORIGIN}/default.aspx?pageID=${SUPER_LIG_TOP_SCORERS_PAGE_ID}`;
}

function matchDetailUrl(matchId) {
  return `${TFF_ORIGIN}/Default.aspx?pageId=29&macId=${encodeURIComponent(String(matchId))}`;
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function cleanText(value) {
  return decodeEntities(String(value || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function intOrNull(value) {
  const text = String(value ?? "").trim();
  return /^-?\d+$/.test(text) ? Number(text) : null;
}

/** "2 - 1" → {home:2, away:1}; " - " (oynanmamış) → null. */
function parseScoreText(value) {
  const match = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(cleanText(value));
  return match ? { home: Number(match[1]), away: Number(match[2]) } : null;
}

/**
 * Sezonun tam eşleşme listesi ("Fikstür Listesi" modülü): 34 hafta × 9 maç,
 * oynananların skoru, hepsinin TFF maç kimliği. Bu listede tarih/saat YOK;
 * onlar haftalık görünümden gelir (parseWeekFixtures).
 *
 * @returns {{round:number, homeClubId:string, awayClubId:string, homeName:string,
 *   awayName:string, tffMatchId:string, score:{home:number,away:number}|null}[]}
 */
function parseSeasonFixtureList(html) {
  const text = String(html || "");
  const start = text.indexOf("fiksturListesiTable");
  if (start === -1) return [];
  const block = text.slice(start);
  const matches = [];
  const weekPattern = /(\d{1,2})\.Hafta\s*<\/td>/g;
  const marks = [];
  let mark;
  while ((mark = weekPattern.exec(block))) marks.push({ round: Number(mark[1]), index: mark.index, end: weekPattern.lastIndex });

  marks.forEach((current, position) => {
    const segment = block.slice(current.end, position + 1 < marks.length ? marks[position + 1].index : block.length);
    const rowPattern = /kulupId=(\d+)"?\s*>([^<]*)<\/a>[\s\S]*?macId=(\d+)"?\s*>([^<]*)<\/a>[\s\S]*?kulupId=(\d+)"?\s*>([^<]*)<\/a>/gi;
    let row;
    while ((row = rowPattern.exec(segment))) {
      matches.push({
        round: current.round,
        homeClubId: row[1],
        homeName: cleanText(row[2]),
        tffMatchId: row[3],
        score: parseScoreText(row[4]),
        awayClubId: row[5],
        awayName: cleanText(row[6])
      });
    }
  });
  return matches;
}

/**
 * Haftalık görünüm ("... Sezonu Fikstürü" modülü): o haftanın maçları,
 * tarih ve saatleriyle. Saat TSİ'dir. TFF saati açıklamadığında alan boş ya
 * da "00:00" gelir; ikisi de "saat belli değil" sayılır, saat UYDURULMAZ.
 *
 * @returns {{tffMatchId:string, homeClubId:string, awayClubId:string, date:string|null,
 *   time:string|null, kickoff:string|null, score:{home:number,away:number}|null}[]}
 */
function parseWeekFixtures(html) {
  const text = String(html || "");
  const start = text.indexOf("dtlHaftaninMaclari");
  if (start === -1) return [];
  const rows = text.slice(start).split(/class="haftaninMaclariTr"/).slice(1);
  const out = [];
  for (const row of rows) {
    const end = row.indexOf("</tr>");
    const cell = end === -1 ? row : row.slice(0, end);
    const date = /lblTarih"[^>]*>\s*(\d{2})\.(\d{2})\.(\d{4})\s*</.exec(cell);
    const time = /lblSaat"[^>]*>\s*(\d{1,2}):(\d{2})\s*</.exec(cell);
    const clubs = [...cell.matchAll(/kulupID=(\d+)/gi)].map((item) => item[1]);
    const matchId = /macId=(\d+)/i.exec(cell);
    if (!matchId || clubs.length < 2) continue;
    const scoreCell = /haftaninMaclariSkor"[^>]*>([\s\S]*?)<\/td>/.exec(cell);
    const isoDate = date ? `${date[3]}-${date[2]}-${date[1]}` : null;
    const hasTime = Boolean(time) && !(Number(time[1]) === 0 && Number(time[2]) === 0);
    const isoTime = hasTime ? `${String(time[1]).padStart(2, "0")}:${time[2]}` : null;
    out.push({
      tffMatchId: matchId[1],
      homeClubId: clubs[0],
      awayClubId: clubs[1],
      date: isoDate,
      time: isoTime,
      kickoff: isoDate && isoTime ? `${isoDate}T${isoTime}:00+03:00` : null,
      score: scoreCell ? parseScoreText(scoreCell[1]) : null
    });
  }
  return out;
}

/**
 * Resmî puan cetveli (genel tablo). Sütun kimlikleri TFF sayfasındaki
 * denetim adlarıdır: O, G, B, M, A, Y, AV, P.
 */
function parseStandings(html) {
  const text = String(html || "");
  const rows = [];
  const pattern = /grvACetvel_ctl(\d+)_lnkTakim"\s+href="[^"]*kulupID=(\d+)"[^>]*>\s*(\d+)\.([^<]*)<\/a>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = pattern.exec(text))) {
    const cells = match[5];
    const cell = (id) => {
      const found = new RegExp(`grvACetvel_ctl${match[1]}_${id}"[^>]*>\\s*(-?\\d+)\\s*<`).exec(cells);
      return found ? Number(found[1]) : null;
    };
    rows.push({
      rank: Number(match[3]),
      clubId: match[2],
      name: cleanText(match[4]),
      played: cell("lblOyun"),
      won: cell("Label4"),
      drawn: cell("lblKazanma"),
      lost: cell("lblPuan"),
      goalsFor: cell("Label1"),
      goalsAgainst: cell("Label2"),
      goalDifference: cell("Label5"),
      points: cell("Label3")
    });
  }
  return rows;
}

/**
 * Gol krallığı listesi: oyuncunun TFF kişi kimliği, TFF'deki tam adı, kulübü
 * ve gol sayısı. TFF yalnızca GOL yayımlar; asist, maç ve dakika bu sayfada
 * yoktur (ve uydurulmaz).
 */
function parseTopScorers(html) {
  const rows = [];
  const pattern = /rptGolKralligi_ctl(\d+)_lblOyuncu"\s+href="[^"]*kisiID=(\d+)"[^>]*>([^<]*)<\/a>[\s\S]*?rptGolKralligi_ctl\1_lblKulup"\s+href="[^"]*kulupID=(\d+)"[^>]*>([^<]*)<\/a>[\s\S]*?rptGolKralligi_ctl\1_lblGolSayisi"[^>]*>\s*(\d+)\s*</gi;
  let match;
  while ((match = pattern.exec(String(html || "")))) {
    rows.push({ tffPlayerId: match[2], name: cleanText(match[3]), clubId: match[4], clubName: cleanText(match[5]), goals: Number(match[6]) });
  }
  return rows;
}

/**
 * Tek sayfa indirir. TFF sayfaları windows-1254 kodludur. Hata durumunda
 * FIRLATIR; çağıran taraf yakalar ve mevcut veriyi olduğu gibi bırakır.
 */
async function fetchTffPage(url, options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch;
  if (!String(url).startsWith(`${TFF_ORIGIN}/`)) throw new Error(`TFF dışı adres reddedildi: ${url}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html" },
      signal: controller.signal,
      redirect: "follow"
    });
    if (!response.ok) throw new Error(`TFF ${response.status} döndürdü: ${url}`);
    const buffer = await response.arrayBuffer();
    return new TextDecoder("windows-1254").decode(buffer);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  SUPER_LIG_CLUBS_2026,
  SUPER_LIG_PAGE_ID,
  TFF_ORIGIN,
  USER_AGENT,
  cleanText,
  fetchTffPage,
  matchDetailUrl,
  parseScoreText,
  parseSeasonFixtureList,
  parseStandings,
  parseTopScorers,
  parseWeekFixtures,
  superLigPageUrl,
  superLigTopScorersUrl
};
