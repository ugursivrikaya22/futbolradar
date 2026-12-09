/**
 * ZİRAAT TÜRKİYE KUPASI — TFF RESMÎ FİKSTÜR VE MAÇ DETAYI AYRIŞTIRICISI.
 *
 * Kaynak: tff.org "Türkiye Kupası Fikstürü" (pageID=598) ve her maçın TFF
 * detay sayfası (pageId=29&macId=…). Ücretsiz, anahtarsız; kullanım koşulu
 * için bkz. services/tffSource.js (kaynak gösterilir, yalnızca BİLGİ alınır).
 *
 * Bu modül SAF ayrıştırma + ad eşleme katmanıdır: ağ yok, dosya yazma yok.
 * Ağ ve yazma `scripts/sync-turkish-cup-tff.mjs` içinde; testler
 * `scripts/test-turkish-cup-tff.mjs`.
 *
 * Beklenen yapı bulunamazsa boş/eksik sonuç döner; çağıran taraf eksik
 * veriyle YAZMAZ.
 */
const { SUPER_LIG_CLUBS_2026, TFF_ORIGIN, cleanText, matchDetailUrl } = require("./tffSource.js");

const CUP_FIXTURE_PAGE_ID = 598;

function cupFixtureUrl() {
  return `${TFF_ORIGIN}/default.aspx?pageID=${CUP_FIXTURE_PAGE_ID}`;
}

/**
 * TFF kulüp kimliği → görünen ad. TFF tüzel kişi adını sponsorla yazıyor
 * ("TÜMOSAN KONYASPOR", "ERZİNCAN FUTBOL YATIRIMLARI A.Ş."); okuyucunun
 * aradığı ad bu değil. Süper Lig kulüpleri sitenin kanonik adını alır
 * (SUPER_LIG_CLUBS_2026). Listede olmayan kulüp için `genericClubName`
 * kullanılır (yalnızca eşleştirme ve arşiv tablosu için).
 */
const CUP_CLUB_NAMES = Object.freeze({
  ...SUPER_LIG_CLUBS_2026,
  "8486": "Gemlik Sümerbey",
  "31": "Şanlıurfaspor",
  "3661": "Ümraniyespor",
  "2861": "Manisa FK",
  "10300": "Sebat Gençlikspor",
  "130": "Bandırmaspor",
  "4355": "Ankaraspor",
  "135": "Balıkesirspor",
  "3617": "İstanbulspor",
  "2720": "Aliağa FAŞ",
  "1484": "Isparta 32 Spor",
  "10580": "Karabük İdman Yurdu",
  "9908": "Kahramanmaraş İstiklalspor",
  "6": "Keçiörengücü",
  "8758": "Mardin 1969 Spor",
  "2375": "1461 Trabzon FK",
  "3602": "Sarıyer",
  "44": "Silivrispor",
  "3601": "Bursaspor",
  "9498": "Adana 01 FK",
  "964": "Esenler Erokspor",
  "74": "Sivasspor",
  "82": "Muğlaspor",
  "34": "Batman Petrolspor",
  "4844": "Malatya Yeşilyurtspor",
  "2035": "24 Erzincanspor",
  "3623": "Pendikspor",
  "4152": "Eskişehir Anadolu",
  "4929": "Orduspor 1967",
  "3611": "Fatih Karagümrük",
  "52": "Antalyaspor",
  "8550": "Bursa Yıldırımspor",
  "4824": "Bodrum FK",
  "3": "Eskişehirspor",
  "3292": "Karacabey Belediyespor",
  "4167": "Serik Spor",
  "3598": "Karşıyaka",
  "3840": "Bitlis 1916",
  "8722": "Muşspor",
  "3595": "MKE Ankaragücü",
  "4398": "Erciyes 38",
  "72": "Kayserispor"
});

const LEGAL_SUFFIXES = [
  /\bA\.?\s?Ş\.?$/u,
  /\bFUTBOL SPOR KULÜBÜ$/u,
  /\bSPOR KULÜBÜ$/u,
  /\bFUTBOL KULÜBÜ$/u,
  /\bSPOR FAALİYETLERİ$/u,
  /\bFUTBOL YATIRIMLARI$/u,
  /\bFUTBOL$/u,
  /\bSK$/u
];

function trTitleCase(value) {
  return String(value || "")
    .toLocaleLowerCase("tr-TR")
    .split(/(\s+|-|\.)/)
    .map((part) => (part && /\S/.test(part) && !/^[-.]$/.test(part) ? part.charAt(0).toLocaleUpperCase("tr-TR") + part.slice(1) : part))
    .join("");
}

/** TFF tüzel adından okunur ad: "SERİK SPOR FUTBOL A.Ş." → "Serik Spor". */
function genericClubName(tffName) {
  let name = String(tffName || "").replace(/\s+/g, " ").trim().toLocaleUpperCase("tr-TR");
  for (let pass = 0; pass < 3; pass += 1) {
    for (const suffix of LEGAL_SUFFIXES) name = name.replace(suffix, "").trim();
  }
  return trTitleCase(name).replace(/(?<!\p{L})(Fk|Sk|Bsk|Gsk|Fsk)(?!\p{L})/gu, (abbr) => abbr.toUpperCase());
}

function clubDisplayName(clubId, tffName) {
  return CUP_CLUB_NAMES[String(clubId || "")] || genericClubName(tffName);
}

/** "4.Tur" → 4. TFF tur başlığı "4.Tur Maçları". */
function roundNumberOf(heading) {
  const match = /(\d+)\s*\.\s*Tur/i.exec(String(heading || ""));
  return match ? Number(match[1]) : null;
}

const TR_MONTHS = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];

/** "1 Aralık 2026 13:00" → "2026-12-01T13:00:00+03:00" (Türkiye saati, sabit +03). */
function kickoffFromTffDate(text) {
  const match = /^(\d{1,2})\s+(\S+)\s+(\d{4})\s+(\d{1,2}):(\d{2})$/u.exec(String(text || "").trim());
  if (!match) return null;
  const month = TR_MONTHS.indexOf(match[2].toLocaleLowerCase("tr-TR")) + 1;
  if (!month) return null;
  const pad = (value) => String(value).padStart(2, "0");
  return `${match[3]}-${pad(month)}-${pad(match[1])}T${pad(match[4])}:${match[5]}:00+03:00`;
}

/**
 * TFF skor metni:
 *   "3-1"               normal süre
 *   "1-1 (Uzt. 1-3)"    normal süre 1-1, uzatmalar sonunda 1-3
 *   "0-0 (Pen. 3-1)"    beraberlik, seri penaltılar 3-1
 *   "-"                 oynanmadı
 */
function parseCupScore(text) {
  const value = cleanText(text);
  const base = /^(\d{1,2})\s*-\s*(\d{1,2})/.exec(value);
  if (!base) return null;
  const result = { home: Number(base[1]), away: Number(base[2]), extraTime: null, penalties: null };
  const extra = /Uzt\.?\s*(\d{1,2})\s*-\s*(\d{1,2})/i.exec(value);
  if (extra) result.extraTime = { home: Number(extra[1]), away: Number(extra[2]) };
  const pens = /Pen\.?\s*(\d{1,2})\s*-\s*(\d{1,2})/i.exec(value);
  if (pens) result.penalties = { home: Number(pens[1]), away: Number(pens[2]) };
  return result;
}

/** Tek maç eleme: tur atlayan taraf ("home" | "away") ya da belirsizse null. */
function cupWinner(score) {
  if (!score) return null;
  if (score.penalties) return score.penalties.home > score.penalties.away ? "home" : score.penalties.away > score.penalties.home ? "away" : null;
  const final = score.extraTime || score;
  if (final.home > final.away) return "home";
  if (final.away > final.home) return "away";
  return null;
}

/**
 * Fikstür sayfasındaki tüm turlar. Her satır: tarih, iki kulüp (kimlik +
 * TFF adı), skor metni, TFF maç kimliği.
 *
 * @returns {{round:number, matches:object[]}[]}
 */
function parseCupFixturePage(html) {
  const text = String(html || "");
  const headingRe = /(\d+)\s*\.\s*Tur\s+Maçları/giu;
  const headings = [];
  let heading;
  while ((heading = headingRe.exec(text))) headings.push({ round: Number(heading[1]), index: heading.index });
  const rounds = [];
  headings.forEach((item, position) => {
    const end = position + 1 < headings.length ? headings[position + 1].index : text.length;
    const segment = text.slice(item.index, end);
    // Satır satır: her satır bir "lblTarih" ile başlar. Uzatma/penaltı bilgisi
    // skor bağlantısının DIŞINDA, aynı satırdaki iki ayrı <span>'de durur:
    //   lblSkor90SonrasiBilgi "(Uzt." | "(Pen."   ve   lblSkor90Sonrasi "1-3)"
    const chunks = segment.split(/(?=<span[^>]*_lblTarih")/);
    const matches = [];
    for (const chunk of chunks) {
      const row = /lblTarih">([^<]*)<\/span>[\s\S]*?lblTakim1"\s+href="[^"]*kulupID=(\d+)"[^>]*>([^<]*)<\/a>[\s\S]*?lblSkor"\s+href="[^"]*macId=(\d+)"[^>]*>([^<]*)<\/a>[\s\S]*?lblTakim2"\s+href="[^"]*kulupID=(\d+)"[^>]*>([^<]*)<\/a>/iu.exec(chunk);
      if (!row) continue;
      const extraLabel = /lblSkor90SonrasiBilgi"[^>]*>([^<]*)</.exec(chunk);
      const extraScore = /lblSkor90Sonrasi"[^>]*>([^<]*)</.exec(chunk);
      const dateText = cleanText(row[1]);
      const base = cleanText(row[5]);
      const extra = extraLabel && extraScore ? ` ${cleanText(extraLabel[1])} ${cleanText(extraScore[1])}`.replace(/\s+/g, " ") : "";
      const scoreText = base && base !== "-" ? `${base}${extra}` : null;
      matches.push({
        tffMatchId: row[4],
        dateText,
        kickoff: kickoffFromTffDate(dateText),
        home: { clubId: row[2], tffName: cleanText(row[3]) },
        away: { clubId: row[6], tffName: cleanText(row[7]) },
        scoreText
      });
    }
    if (matches.length) rounds.push({ round: item.round, matches });
  });
  return rounds;
}

/**
 * Penaltılı maçta TFF listesi yalnızca 90 dakika skorunu verir; uzatma
 * sonrası skor maç kâğıdındaki gollerden (seri penaltılar hariç) sayılır.
 * Sayım 90 dakika skoruyla çelişirse ya da beraberlik çıkmazsa null döner.
 */
function afterExtraTimeFromGoals(score, goals) {
  if (!score || !score.penalties || score.extraTime || !Array.isArray(goals)) return null;
  const counted = { home: 0, away: 0 };
  for (const goal of goals) if (goal && goal.type !== "S" && counted[goal.side] !== undefined) counted[goal.side] += 1;
  if (counted.home !== counted.away) return null;
  if (counted.home < score.home || counted.away < score.away) return null;
  return counted;
}

const REFEREE_ROLES = {
  "hakem": "referee",
  "1. yardımcı hakem": "assistant1",
  "2. yardımcı hakem": "assistant2",
  "dördüncü hakem": "fourth",
  "var": "var",
  "avar": "avar"
};

/**
 * TFF kişi adlarını BÜYÜK harfle yazıyor. Türkçe küçültme "I"yı "ı" yapar;
 * yabancı adda ("SIAKA BAKAYOKO") bu yanlış. Adda Türkçeye özgü harf
 * (Ç Ğ İ Ö Ş Ü) varsa Türkçe kural, yoksa İngilizce kural uygulanır.
 */
const TURKISH_DOTLESS_WORDS = new Set(["YILMAZ", "AYDIN", "KARGIN", "YILDIZ", "YILDIRIM", "AKIN", "SARI", "ARIKAN", "KIRAN", "ALTIN", "BALCI", "YALIN", "KIRCA", "TANRIKULU", "KAYA", "AKINCI", "ALIM", "KILIC", "ARSLAN", "TIRPAN", "SAKIN", "ASLANTAŞ", "ATICI", "YAZICI", "KIZIL", "KAZICI", "ÇALIŞKAN"]);

function personName(value) {
  const text = cleanText(value);
  const words = text.split(/\s+/);
  if (/[ÇĞİÖŞÜ]/u.test(text) || words.some((word) => TURKISH_DOTLESS_WORDS.has(word))) return trTitleCase(text);
  return text.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (all, sep, letter) => `${sep}${letter.toUpperCase()}`);
}

/**
 * Maç detay sayfası: stat, tarih, hakemler, goller, kartlar. Kadro ve
 * değişiklikler bilerek alınmıyor (sayfada gösterilmiyor).
 */
function parseCupMatchDetail(html) {
  const text = String(html || "");
  if (!/MacBilgiDisplay1_dtMacBilgisi/.test(text)) return null;
  const pick = (re) => {
    const match = re.exec(text);
    return match ? cleanText(match[1]) : "";
  };
  const venueRaw = pick(/dtMacBilgisi_lnkStad"[^>]*>([^<]*)</);
  const dateRaw = pick(/dtMacBilgisi_lblTarih"[^>]*>([^<]*)</);
  const officials = {};
  const refRe = /dtMacBilgisi_rpt_ctl\d+_lnkHakem"[^>]*>([^<]*)</g;
  let ref;
  while ((ref = refRe.exec(text))) {
    const raw = cleanText(ref[1]);
    const match = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(raw);
    if (!match) continue;
    const role = REFEREE_ROLES[match[2].toLocaleLowerCase("tr-TR").trim()];
    if (role && !officials[role]) officials[role] = personName(match[1]);
  }
  const goals = [];
  const cards = [];
  for (const [team, side] of [["grdTakim1", "home"], ["grdTakim2", "away"]]) {
    const goalRe = new RegExp(`${team}_rptGoller_ctl\\d+_lblGol"[^>]*>([^<]*)<`, "g");
    let goal;
    while ((goal = goalRe.exec(text))) {
      const match = /^(.*?),\s*(\d{1,3})\.?\s*dk\s*\(([A-Z])\)/u.exec(cleanText(goal[1]));
      if (!match) continue;
      goals.push({ side, player: personName(match[1]), minute: Number(match[2]), type: match[3] });
    }
    const cardRe = new RegExp(`${team}_rptKartlar_ctl(\\d+)_k"\\s+src="([^"]*)"[\\s\\S]*?${team}_rptKartlar_ctl\\1_lblKart"[^>]*>([^<]*)<[\\s\\S]*?${team}_rptKartlar_ctl\\1_d"[^>]*>([^<]*)<`, "g");
    let card;
    while ((card = cardRe.exec(text))) {
      const icon = card[2].toLowerCase();
      const kind = /kirmizi/.test(icon) && /sari/.test(icon) ? "second-yellow" : /kirmizi/.test(icon) ? "red" : /sari/.test(icon) ? "yellow" : null;
      const minute = /(\d{1,3})/.exec(cleanText(card[4]));
      if (!kind) continue;
      cards.push({ side, player: personName(card[3]), minute: minute ? Number(minute[1]) : null, card: kind });
    }
  }
  const sortByMinute = (a, b) => (a.minute ?? 999) - (b.minute ?? 999);
  return {
    venueRaw: venueRaw || null,
    venue: venueRaw ? venueLabelFromTff(venueRaw) : null,
    dateRaw: dateRaw || null,
    officials,
    goals: goals.sort(sortByMinute),
    cards: cards.sort(sortByMinute)
  };
}

/**
 * "GEMLİK ATATÜRK - BURSA - GEMLİK" → stat adı iki dilde + il.
 *   nameTr: "Gemlik Atatürk Stadyumu"   (Türkçe sayfa ve sicil)
 *   nameEn: "Gemlik Atatürk Stadium"    (İngilizce sayfa)
 * Stat adı özel addır, çevrilmez. Yalnızca tür sözcükleri ("Stadyumu",
 * "Futbol Sahası") ve adın içindeki genel sözcükler ("İlçe", "Şehir",
 * "Üniversitesi") İngilizce sunumda karşılığıyla yazılır.
 */
const EN_GENERIC_WORDS = [
  [/(?<!\p{L})İlçe(?!\p{L})/gu, "District"],
  [/(?<!\p{L})Şehir(?!\p{L})/gu, "City"],
  [/(?<!\p{L})Merkez(?!\p{L})/gu, "Central"],
  [/(?<!\p{L})Üniversitesi(?!\p{L})/gu, "University"]
];

function venueLabelFromTff(raw) {
  const parts = String(raw || "").split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return null;
  let base = trTitleCase(parts[0])
    .replace(/\bDr\.(?=\S)/u, "Dr. ")
    .replace(/\s+Spor\s+Ve\s+Sağlıklı\s+Yaşam\s+M\.?$/u, "")
    .trim();
  let kindTr = "Stadyumu";
  let kindEn = "Stadium";
  if (/\s+Futbol\s+Sahası$/u.test(base)) {
    base = base.replace(/\s+Futbol\s+Sahası$/u, "");
    kindTr = "Futbol Sahası";
    kindEn = "Football Ground";
  }
  base = base.replace(/\s+(Stadyumu|Stadı|Stadi|Stadyum)$/u, "").trim();
  let baseEn = base;
  for (const [pattern, replacement] of EN_GENERIC_WORDS) baseEn = baseEn.replace(pattern, replacement);
  const city = parts[1] ? trTitleCase(parts[1]) : null;
  return { name: `${baseEn} ${kindEn}`, nameTr: `${base} ${kindTr}`, city };
}

module.exports = {
  CUP_CLUB_NAMES,
  CUP_FIXTURE_PAGE_ID,
  afterExtraTimeFromGoals,
  clubDisplayName,
  cupFixtureUrl,
  cupWinner,
  genericClubName,
  kickoffFromTffDate,
  matchDetailUrl,
  parseCupFixturePage,
  parseCupMatchDetail,
  parseCupScore,
  roundNumberOf,
  trTitleCase,
  venueLabelFromTff
};
