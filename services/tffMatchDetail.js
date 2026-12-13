/**
 * TFF MAÇ DETAY SAYFASI — GOL, KART, OYUNCU DEĞİŞİKLİĞİ, İLK 11 VE HAKEM.
 *
 * Kaynak: tff.org maç sayfası (`Default.aspx?pageId=29&macId=<id>`). Ücretsiz,
 * herkese açık resmî kayıt; ücretli sağlayıcıya HİÇBİR istek atılmaz.
 * Sayfa windows-1254 kodludur (services/tffSource.js#fetchTffPage çözer).
 *
 * KURALLAR
 *   • Yalnızca sayfada YAZAN alan çıkarılır. Dakikası okunamayan olay atılır.
 *   • Stat adı da sayfadaki metindir (`venueNameFromTff`). İl eki (" - RİZE")
 *     düşer; tür sözcüğü sayfada yoksa "Stadyumu" eklenir, varsa ikinci kez
 *     yazılmaz. Boş veya yer tutucu stat null kalır.
 *   • Ad yazımı: sitede aynı takımda TEK ve açık eşleşen oyuncu kaydı varsa
 *     onun adı; yoksa TFF'deki ad Türkçe büyük/küçük harf kuralıyla yazılır.
 *   • Skor sayfadaki skorla fikstürdeki skor aynı değilse kayıt REDDEDİLİR
 *     (çağıran taraf: scripts/sync-tff-match-details.mjs).
 *   • Sayfada top kontrolü, şut gibi takım istatistiği yoktur; bu alanlar
 *     hiç yazılmaz, sıfırla doldurulmaz.
 */
const { cleanText } = require("./tffSource.js");

const ID_PREFIX = "ctl00_MPane_m_29_194_ctnr_m_29_194_";

/**
 * TFF adları BÜYÜK harfle yazar: "SALİH" (Türkçe İ) ile "ISMAIL" (yabancı I)
 * ayrılır ama Türkçe "I" (ı) ile yabancı "I" aynı görünür. Kelimede Türkçeye
 * özgü harf varsa "I" → "ı", yoksa "i" okunur (Barış, ama Ismail, Wilfried).
 */
function trTitleCase(value) {
  return String(value || "")
    .split(/(\s+|-|')/)
    .map((part) => {
      if (!part || /^[\s'-]+$/.test(part)) return part;
      const turkish = /[ÇĞİÖŞÜçğıöşü]/.test(part);
      const lower = turkish ? part.toLocaleLowerCase("tr-TR") : part.replace(/İ/g, "i").toLowerCase();
      return lower.charAt(0).toLocaleUpperCase(turkish ? "tr-TR" : "en-US") + lower.slice(1);
    })
    .join("")
    .trim();
}

/** "31.dk" / "90+2.dk" → "31'" / "90+2'". Okunamazsa null. */
function minuteLabel(value) {
  const match = String(value || "").match(/(\d{1,3})(?:\s*\+\s*(\d{1,2}))?\s*\.?\s*dk/i);
  if (!match) return null;
  return match[2] ? `${match[1]}+${match[2]}'` : `${match[1]}'`;
}

function minuteSortKey(label) {
  const match = String(label || "").match(/^(\d+)(?:\+(\d+))?/);
  return match ? Number(match[1]) + (match[2] ? Number(match[2]) / 100 : 0) : 999;
}

/** Bir takım bloğundaki (grdTakim1 / grdTakim2) belirli tekrarlayıcının satırları. */
function blockRows(html, side, repeater) {
  const prefix = `${ID_PREFIX}grdTakim${side}_${repeater}_ctl`;
  const rows = new Map();
  const re = new RegExp(`id="${prefix}(\\d+)_([A-Za-z]+)"[^>]*>([\\s\\S]*?)</(?:a|span)>`, "g");
  let match;
  while ((match = re.exec(html))) {
    const index = match[1];
    if (index === "00") continue; // başlık satırı
    const row = rows.get(index) || {};
    row[match[2]] = cleanText(match[3]);
    const idMatch = match[0].match(/kisiId=(\d+)/);
    if (idMatch) row.personId = idMatch[1];
    rows.set(index, row);
  }
  return [...rows.values()];
}

function cardKind(html, side, index) {
  const re = new RegExp(`id="${ID_PREFIX}grdTakim${side}_rptKartlar_ctl${index}_k"[^>]*src="([^"]+)"`);
  const match = html.match(re);
  const src = match ? match[1].toLowerCase() : "";
  if (src.includes("sarikirmizi") || src.includes("ikincisari")) return "Second Yellow card";
  if (src.includes("kirmizi")) return "Red Card";
  if (src.includes("sari")) return "Yellow Card";
  return null;
}

function cardRows(html, side) {
  const out = [];
  const re = new RegExp(`id="${ID_PREFIX}grdTakim${side}_rptKartlar_ctl(\\d+)_lblKart"[^>]*>([\\s\\S]*?)</a>\\s*<span id="${ID_PREFIX}grdTakim${side}_rptKartlar_ctl\\1_d">([\\s\\S]*?)</span>`, "g");
  let match;
  while ((match = re.exec(html))) {
    out.push({ index: match[1], name: cleanText(match[2]), minute: minuteLabel(match[3]), kind: cardKind(html, side, match[1]) });
  }
  return out;
}

function goalRows(html, side) {
  const out = [];
  const re = new RegExp(`id="${ID_PREFIX}grdTakim${side}_rptGoller_ctl\\d+_lblGol"[^>]*>([\\s\\S]*?)</a>`, "g");
  let match;
  while ((match = re.exec(html))) {
    const text = cleanText(match[1]);
    const parts = text.match(/^(.*?),\s*([\d+\s.]+dk)\s*(?:\(([A-ZÇĞİÖŞÜ])\))?/i);
    if (!parts) continue;
    out.push({ name: parts[1].trim(), minute: minuteLabel(parts[2]), type: (parts[3] || "F").toUpperCase() });
  }
  return out;
}

function lineupRows(html, side, repeater) {
  const out = [];
  const re = new RegExp(`id="${ID_PREFIX}grdTakim${side}_${repeater}_ctl(\\d+)_formaNo">([\\s\\S]*?)</span>\\s*<a id="${ID_PREFIX}grdTakim${side}_${repeater}_ctl\\1_lnkOyuncu"[^>]*>([\\s\\S]*?)</a>`, "g");
  let match;
  while ((match = re.exec(html))) {
    const number = Number(String(cleanText(match[2])).replace(/\D/g, ""));
    out.push({ name: cleanText(match[3]), number: Number.isFinite(number) && number > 0 ? number : null });
  }
  return out;
}

function substitutionRows(html, side) {
  const outs = [];
  const ins = [];
  const outRe = new RegExp(`id="${ID_PREFIX}grdTakim${side}_rptCikanlar_ctl(\\d+)_lblCikan"[^>]*>([\\s\\S]*?)</a>[\\s\\S]*?_ctl\\1_oc">([\\s\\S]*?)</span>`, "g");
  const inRe = new RegExp(`id="${ID_PREFIX}grdTakim${side}_rptGirenler_ctl(\\d+)_lblGiren"[^>]*>([\\s\\S]*?)</a>[\\s\\S]*?_ctl\\1_og">([\\s\\S]*?)</span>`, "g");
  let match;
  while ((match = outRe.exec(html))) outs.push({ name: cleanText(match[2]), minute: minuteLabel(match[3]) });
  while ((match = inRe.exec(html))) ins.push({ name: cleanText(match[2]), minute: minuteLabel(match[3]) });
  // TFF çıkan ve giren listelerini AYRI ve farklı sırayla yayımlar; kimin
  // kimin yerine girdiği yazmaz. Değişiklikler dakikaya göre gruplanır:
  // aynı dakikada giren ve çıkan sayısı tutuyorsa tek olay olarak basılır,
  // eşleme UYDURULMAZ. Tutmayan dakika atılır.
  const minutes = [...new Set([...outs, ...ins].map((row) => row.minute).filter(Boolean))];
  const groups = [];
  for (const minute of minutes) {
    const out = outs.filter((row) => row.minute === minute).map((row) => row.name);
    const incoming = ins.filter((row) => row.minute === minute).map((row) => row.name);
    if (out.length && out.length === incoming.length) groups.push({ minute, out, in: incoming });
  }
  return groups;
}

/** Skorlar `MacDetaySayi` paragraflarında, ev sahibi önce (deplasman id'si sabit değil). */
function scoreValues(html) {
  const values = [];
  const re = /class="MacDetaySayi">\s*<span[^>]*>([\s\S]*?)<\/span>/g;
  let match;
  while ((match = re.exec(html))) values.push(cleanText(match[1]));
  if (values.length !== 2 || !values.every((value) => /^\d+$/.test(value))) return { home: null, away: null };
  return { home: Number(values[0]), away: Number(values[1]) };
}

function infoText(html, suffix) {
  const re = new RegExp(`${ID_PREFIX}MacBilgiDisplay1_dtMacBilgisi_${suffix}"[^>]*>([\\s\\S]*?)<`);
  const match = String(html || "").match(re);
  return match ? cleanText(match[1]) : "";
}

/**
 * İki harfli sessiz kısaltma (FB) büyük kalır; "VE" gibi sözcükler kalmaz.
 * TFF "MAYIS"ı düz I ile yazar; bu Türkçe aydır, "Mayıs" okunur. Yabancı
 * sponsor adı (CHOBANI) bu listeye girmez, "ı"ya çevrilmez.
 */
const VENUE_DOTLESS_I = new Set(["MAYIS"]);

function titleVenueWord(word) {
  if (/^[BCDFGHJKLMNPQRSTVWXYZ]{2}$/.test(word)) return word;
  if (VENUE_DOTLESS_I.has(word)) {
    const lower = word.toLocaleLowerCase("tr-TR");
    return lower.charAt(0).toLocaleUpperCase("tr-TR") + lower.slice(1);
  }
  return trTitleCase(word);
}

const VENUE_PLACEHOLDER = /^(?:-|–|—|belirlenmedi|açıklanmadı|aciklanmadi|bilinmiyor|tbd|yok)$/iu;

/**
 * TFF maç sayfasındaki stat metni → görünen ad.
 * "GAZİANTEP STADYUMU - GAZİANTEP" → "Gaziantep Stadyumu".
 * "ÇAYKUR DİDİ - RİZE" → "Çaykur Didi Stadyumu" (tür sözcüğü sayfada yok).
 * "… SPOR KOMPLEKSİ" olduğu gibi kalır; "Stadyumu" ikinci kez eklenmez.
 * "SPOR VE SAĞLIKLI YAŞAM M." kısaltması atılır (kupa ayrıştırıcısıyla aynı).
 * Sayfada stat yoksa ya da yer tutucuysa null.
 */
function venueNameFromTff(raw) {
  const cleaned = cleanText(raw);
  if (!cleaned || VENUE_PLACEHOLDER.test(cleaned)) return null;
  const head = cleaned.split(/\s+-\s+/)[0].trim();
  if (!head || VENUE_PLACEHOLDER.test(head)) return null;
  let base = head.split(/(\s+)/).map((part) => (/^\s+$/.test(part) ? part : titleVenueWord(part))).join("");
  base = base.replace(/\bDr\.(?=\S)/u, "Dr. ").replace(/\s+Spor\s+Ve\s+Sağlıklı\s+Yaşam\s+M\.?$/u, "").trim();
  if (!base || VENUE_PLACEHOLDER.test(base)) return null;
  // Tür sözcüğü adın içindeyse (Spor Kompleksi, Stadyumu) ikinci kez eklenmez.
  if (/(?:Stadyumu|Stadyum|Stadı|Kompleksi|Arenası|Sahası)(?!\p{L})/u.test(base)) return base;
  return `${base} Stadyumu`;
}

function referees(html) {
  const out = [];
  const re = /_lnkHakem"[^>]*>([\s\S]*?)<\/a>/g;
  let match;
  while ((match = re.exec(html))) {
    const text = cleanText(match[1]);
    const parts = text.match(/^(.*?)\((.*?)\)\s*$/);
    if (parts) out.push({ name: parts[1].trim(), role: parts[2].trim() });
  }
  return out;
}

/**
 * Ham TFF maç sayfası → yapılandırılmış detay. Tanınmayan sayfada null.
 * Adlar burada HAM (TFF yazımı) döner; görüntü adı `displayName` ile kurulur.
 */
function parseMatchDetail(html) {
  const text = String(html || "");
  if (!text.includes(`${ID_PREFIX}MacBilgiDisplay1`)) return null;
  const sides = [1, 2].map((side) => ({
    goals: goalRows(text, side),
    cards: cardRows(text, side),
    starters: lineupRows(text, side, "rptKadrolar"),
    bench: lineupRows(text, side, "rptYedekler"),
    substitutions: substitutionRows(text, side)
  }));
  return {
    score: scoreValues(text),
    home: sides[0],
    away: sides[1],
    referees: referees(text),
    venueRaw: infoText(text, "lnkStad") || null,
    dateRaw: infoText(text, "lblTarih") || null
  };
}

/**
 * Detay → maç sayfalarının okuduğu olay biçimi
 * ({ time, team: { name }, type, detail, value }). Kendi kalesine gol karşı
 * oyuncunun takımı altında gelir; olay golün sayıldığı takıma yazılır.
 */
function toMatchRecord(detail, { homeTeam, awayTeam, displayName = trTitleCase }) {
  const events = [];
  const sideName = (side) => (side === "home" ? homeTeam : awayTeam);
  for (const side of ["home", "away"]) {
    const block = detail[side];
    for (const goal of block.goals) {
      if (!goal.minute) continue;
      const name = displayName(goal.name, sideName(side));
      const ownGoal = goal.type === "K";
      const kind = ownGoal ? "Own Goal" : goal.type === "P" ? "Penalty" : "Normal Goal";
      // TFF kendi kalesine golü OYUNCUNUN takımı altında listeler; skor
      // karşı takıma işlenir. Olay, golün sayıldığı takıma yazılır.
      const credited = ownGoal ? sideName(side === "home" ? "away" : "home") : sideName(side);
      events.push({ time: goal.minute, team: { name: credited }, type: "Goal", detail: kind, value: `${name} · ${kind}`, comments: "", source: "TFF" });
    }
    for (const card of block.cards) {
      if (!card.minute || !card.kind) continue;
      const name = displayName(card.name, sideName(side));
      events.push({ time: card.minute, team: { name: sideName(side) }, type: "Card", detail: card.kind, value: `${name} · ${card.kind}`, comments: "", source: "TFF" });
    }
    for (const sub of block.substitutions) {
      const incoming = sub.in.map((name) => displayName(name, sideName(side))).join(", ");
      const outgoing = sub.out.map((name) => displayName(name, sideName(side))).join(", ");
      events.push({ time: sub.minute, team: { name: sideName(side) }, type: "subst", detail: "Substitution", value: `${incoming} · Asist: ${outgoing} · Substitution`, comments: "", source: "TFF" });
    }
  }
  events.sort((left, right) => minuteSortKey(left.time) - minuteSortKey(right.time));
  const lineup = (side) => {
    const block = detail[side];
    if (block.starters.length < 11) return null;
    return {
      team: sideName(side),
      formation: null,
      players: block.starters.map((row) => displayName(row.name, sideName(side))),
      substitutes: block.bench.map((row) => displayName(row.name, sideName(side))),
      startingDetails: block.starters.map((row) => ({ name: displayName(row.name, sideName(side)), number: row.number, position: null })),
      substituteDetails: block.bench.map((row) => ({ name: displayName(row.name, sideName(side)), number: row.number, position: null }))
    };
  };
  const lineups = [lineup("home"), lineup("away")].filter(Boolean);
  const mainReferee = detail.referees.find((row) => /^hakem$/i.test(row.role));
  const varReferee = detail.referees.find((row) => /^var$/i.test(row.role));
  return {
    events,
    lineups: lineups.length === 2 ? lineups : [],
    referee: mainReferee ? trTitleCase(mainReferee.name) : null,
    varReferee: varReferee ? trTitleCase(varReferee.name) : null
  };
}

module.exports = { minuteLabel, parseMatchDetail, toMatchRecord, trTitleCase, venueNameFromTff };
