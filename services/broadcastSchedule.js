/**
 * "BUGÜNKÜ MAÇLAR HANGİ KANALDA" SAYFASININ SEÇİM KURALI.
 *
 * Sayfa kasıtlı olarak DAR kapsamlı: Süper Lig, dört büyük kulüp (hangi
 * turnuvada oynarlarsa oynasınlar) ve büyük Avrupa yarışmaları/ligleri.
 * Kural burada tek yerde — sayfa üreticisi yalnızca çağırır, kendi süzgeç
 * mantığını taşımaz.
 *
 * YAYIN KANALI: maç bazında özel kayıt varsa o, yoksa lig yayıncı tablosu
 * (services/broadcastTable.js). Tabloda olmayan ligde kanal boş döner ve
 * sayfa yayın kutusunu hiç çizmez — tahmini kanal ya da "bekleniyor"
 * yazısı yoktur.
 */
const { resolveCompetitionId, findCompetition } = require("./competitionCatalog.js");
const { sameClub, fixtureTeamNames } = require("./superLigTeams.js");
const { istanbulDay, kickoffMs, canonicalStatus, PLAYED_STATES } = require("./matchStatus.js");
const broadcastVerifications = require("../data/broadcast-verifications.json");
const broadcastScan = require("../data/broadcast-schedule.json");
const matchOverrides = require("../data/broadcast-match-overrides.json");
const { leagueBroadcastChannels, leagueBroadcastSource } = require("./broadcastTable.js");
const { normalizeChannelList } = require("./broadcastChannelNames.js");

/**
 * MAÇ BAZINDA ÖZEL KANAL — data/broadcast-match-overrides.json.
 * Lig tablosunun ve diğer bütün kaynakların önüne geçer (ör. Türk takımının
 * Avrupa maçı TRT 1'de). Kayıt, elle doğrulama kaydıyla aynı biçime çevrilir
 * ki zincirin geri kalanı değişmesin.
 */
function overrideRecords() {
  const rows = matchOverrides && Array.isArray(matchOverrides.records) ? matchOverrides.records : [];
  return rows.map((row) => {
    const channels = (Array.isArray(row.channels) ? row.channels : [row.channels || row.turkey]).map(text).filter(Boolean);
    return { ...row, turkey: channels[0] || "", additionalChannels: channels.slice(1), sources: row.source ? [{ name: text(row.source), url: text(row.sourceUrl) }] : [] };
  }).filter((row) => row.turkey);
}

function manualRecord(match) {
  return overrideRecords().find((record) => matchesRecord(match, record))
    || broadcastVerifications.find((record) => matchesRecord(match, record) && text(record.turkey))
    || null;
}

/**
 * İKİ KAYNAK, TEK SIRALAMA: ELLE DOĞRULAMA HER ZAMAN ÖNCE.
 *
 * `data/broadcast-verifications.json` bir insanın yayıncının akışını açıp
 * gözüyle doğruladığı kayıttır; `data/broadcast-schedule.json` ise günlük
 * taramanın çıktısıdır ve her koşuda sıfırdan yazılır. Tarama bir maçı
 * yanlış eşleştirirse (aynı isimli iki kulüp, akışta geçen bir tekrar
 * yayını) elle girilen kayıt onu ezer — düzeltmenin otomasyona yenilmesi,
 * düzeltmeyi anlamsız kılardı.
 */
function scanRecords() {
  const rows = broadcastScan && Array.isArray(broadcastScan.records) ? broadcastScan.records : [];
  return rows;
}

function matchesRecord(match, record) {
  if (!record || istanbulDay(match.kickoff) !== record.date) return false;
  const ids = [match.id, match.fixtureId, match.providerId, match.providerIds && match.providerIds.apiFootball].map(String);
  if (record.providerId && ids.includes(String(record.providerId))) return true;
  return sameClub(match.homeTeam, record.homeTeam) && sameClub(match.awayTeam, record.awayTeam);
}

function verifiedBroadcast(match) {
  if (!match) return null;
  const manual = manualRecord(match);
  if (manual) return manual;
  return scanRecords().find((record) => matchesRecord(match, record) && text(record.turkey)) || null;
}

/**
 * EK KANALLAR — aynı yayının başka bir beslemesi (ör. "beIN SPORTS 1 4K").
 *
 * Elle doğrulama kaydı `turkey` alanında ANA kanalı taşır; aynı maçın
 * yayıncının kendi akışında ayrıca listelenen beslemeleri isteğe bağlı
 * `additionalChannels` dizisine yazılır. Ana kanal tek başına kalır ki
 * eşleştirme, tarayıcı ve eski kayıtlar değişmesin; görünen ad ise ikisini
 * birlikte söyler. Boş, tekrarlanan ya da ana kanalla aynı ad atlanır.
 */
function recordChannels(record) {
  if (!record) return [];
  const channels = [];
  const push = (value) => {
    for (const name of normalizeChannelList(text(value))) {
      if (name && !channels.includes(name)) channels.push(name);
    }
  };
  push(record.turkey);
  if (!channels.length) return [];
  for (const extra of Array.isArray(record.additionalChannels) ? record.additionalChannels : []) push(extra);
  return channels;
}

/** Kanal listesinin tek satırlık görünen adı — taramanın birleştirme biçimiyle aynı (" / "). */
function channelLabel(channels) {
  return (Array.isArray(channels) ? channels : []).filter(Boolean).join(" / ");
}

/**
 * TARAMANIN KENDİ ÇIKTISINI GÖRMEDEN OKUDUĞU KANAL.
 *
 * `verifiedBroadcast` günlük tarama dosyasını da okur; bu, sayfalar için
 * doğru ama TARAYICI için felakettir. Tarayıcı `broadcastChannel` çağırıp
 * kendi bir önceki koşusunun kaydını "sağlayıcıdan gelen kanal" sanıyordu:
 *
 *   1. Kayıt kaynağını kaybediyordu — ikinci koşuda `sourceUrl` boş
 *      yazılıyor, doğrulanamayan bir kanal adı yayımlanıyordu.
 *   2. Kayıt ÖLÜMSÜZLEŞİYORDU — yayıncı maçı akıştan kaldırsa bile
 *      tarayıcı kendi eski kaydını yeniden onaylıyor, "yayıncı değişirse
 *      eskisini düzelt" kuralı hiç çalışmıyordu.
 *
 * Bu yüzden tarayıcı yalnızca İKİ birincil kaynağı görür: elle doğrulama
 * ve maç kaydının kendi `broadcast` alanı (sağlayıcı verisi). Kendi
 * çıktısını asla girdi saymaz.
 */
function primaryBroadcast(match) {
  if (!match) return null;
  const manual = manualRecord(match);
  if (manual && text(manual.turkey)) {
    return { channel: channelLabel(recordChannels(manual)), sourceUrl: text(manual.sourceUrl) };
  }
  const broadcast = match.broadcast;
  const channel = typeof broadcast === "string"
    ? text(broadcast)
    : (broadcast && typeof broadcast === "object" ? (text(broadcast.turkey) || text(broadcast.tr)) : "");
  if (!channel) return null;
  return { channel, sourceUrl: text(match.broadcastSourceUrl) };
}

/**
 * ELLE DOĞRULANMIŞ HAKEM — yalnızca `broadcast-verifications.json`dan.
 *
 * Hakem, maçtan birkaç gün önce turnuvayı yöneten federasyon tarafından
 * açıklanır; sağlayıcı kaydı (`match.referee`) o sırada çoğu kez boştur ve
 * maç oynanana kadar da öyle kalır. Kaynağı açıp gözüyle doğrulayan bir
 * insanın girdiği atama, bu boşluğu dolduran TEK yoldur — günlük tarama
 * dosyasında hakem alanı yoktur, bu yüzden buraya yalnızca elle doğrulama
 * kaydı girebilir.
 *
 * Sağlayıcı bir hakem adı gönderdiyse o kazanır: elle girilen kayıt maç
 * öncesi bir duyuruyu yansıtır, sağlayıcının maç anındaki kaydı ise sahada
 * kimin düdük çaldığını. Son dakika değişikliğinde doğrusu ikincisidir.
 */
function verifiedReferee(match) {
  if (!match) return null;
  const manual = broadcastVerifications.find((record) => matchesRecord(match, record));
  if (!manual || !text(manual.referee)) return null;
  return { referee: text(manual.referee), sourceUrl: text(manual.refereeSourceUrl) || text(manual.sourceUrl) };
}

function applyVerifiedBroadcast(match) {
  if (!match || typeof match !== "object") return match;
  const record = verifiedBroadcast(match);
  const referee = verifiedReferee(match);
  let next = match;
  const baseBroadcast = typeof next.broadcast === "object" && next.broadcast ? next.broadcast : {};
  if (record) {
    // Kaynak adresi bilerek taşınmaz: yayın bilgisinin kaynağı sitede görünmez.
    next = { ...next, broadcast: { ...baseBroadcast, turkey: channelLabel(recordChannels(record)) || record.turkey } };
  } else if (ownBroadcastChannel(next)) {
    // Kayıttaki ad standart yazıma çevrilir ("beIN Sports 1" → "beIN SPORTS 1").
    next = { ...next, broadcast: { ...baseBroadcast, turkey: ownBroadcastChannel(next) } };
  } else {
    const league = leagueBroadcastChannels(next);
    if (league.length) next = { ...next, broadcast: { ...baseBroadcast, turkey: channelLabel(league) } };
  }
  if (referee && !text(next.referee)) {
    next = { ...next, referee: referee.referee, refereeSourceUrl: referee.sourceUrl };
  }
  return next;
}

/**
 * Öncelikli turnuva kimlikleri — data/competitions.json'daki `id` alanı.
 *
 * SIRA ANLAMLIDIR. Dizideki konum hem sayfadaki blok sırasını hem de yer
 * darsa hangi maçın kesileceğini belirler (bkz. `priorityRank`). Türkiye
 * ligleri en üstte; ardından Türk kulüplerinin oynadığı Avrupa kupaları,
 * sonra büyük Avrupa ligleri.
 */
const PRIORITY_COMPETITION_IDS = Object.freeze([
  "super-lig",
  "1-lig",
  "sampiyonlar-ligi",
  "avrupa-ligi",
  "konferans-ligi",
  "premier-league",
  "la-liga",
  "serie-a",
  "bundesliga",
  "ligue-1"
]);

/** Turnuvadan bağımsız her zaman gösterilecek dört büyük kulüp. */
const PRIORITY_CLUBS = Object.freeze(["Galatasaray", "Fenerbahçe", "Beşiktaş", "Trabzonspor"]);

/**
 * AVRUPA'DAKİ TÜM TÜRK TAKIMLARI — dört büyükle sınırlı değil.
 *
 * Kural "dört büyük + öncelikli turnuva" olarak yazıldığında Samsunspor'un
 * Konferans Ligi ön elemesi ya da Başakşehir'in Avrupa Ligi maçı sayfaya
 * hiç girmiyordu: kulüp dört büyükten değil, turnuva da o gün öncelikli
 * listede olsa bile maç Türk okuyucu için asıl merak edilen maçtı. Türk
 * kulübü sahadaysa maç her turnuvada öncelikli sayılır.
 *
 * Liste Süper Lig ve 1. Lig fikstür adlarından türetilir (tek kaynak:
 * services/superLigTeams.js), böylece kadro değiştikçe elle bakım
 * gerekmez. Avrupa'da oynayan bir kulüp o sezon hangi ligdeyse listede
 * zaten vardır.
 */
function turkishClubNames() {
  const names = new Set();
  for (const name of fixtureTeamNames()) {
    const value = text(name);
    if (value) names.add(value);
  }
  return names;
}

function involvesTurkishClub(match) {
  if (!match || typeof match !== "object") return false;
  const names = turkishClubNames();
  for (const name of names) {
    if (sameClub(name, match.homeTeam) || sameClub(name, match.awayTeam)) return true;
  }
  return false;
}

function text(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  return "";
}

function involvesPriorityClub(match) {
  return PRIORITY_CLUBS.some((club) => sameClub(club, match.homeTeam) || sameClub(club, match.awayTeam));
}

/**
 * `resolveCompetitionId` bazen sağlayıcı numarasıyla ÇELİŞEN, önceden
 * senkronda yazılmış bir `competitionId`ye güvenir (bkz. Uganda'nın
 * "Premier League"i — kayıtta `competitionId: "premier-league"` duruyor
 * ama `providerLeagueId: "585"`, İngiltere'nin 39 değil). Kayıt gerçek bir
 * sağlayıcı lig numarası taşıyorsa o numara katalogdaki BEKLENEN numarayla
 * eşleşmek ZORUNDA; eşleşmiyorsa çözülmüş kimlik reddedilir. Numara yoksa
 * (elle girilmiş kayıt) çözülen kimliğe güvenilir.
 */
function isPriorityCompetition(match) {
  const id = resolveCompetitionId(match);
  if (!id || !PRIORITY_COMPETITION_IDS.includes(id)) return false;

  const providerLeagueId = match && match.providerLeagueId;
  if (providerLeagueId === undefined || providerLeagueId === null || providerLeagueId === "") return true;

  const competition = findCompetition(id);
  const expected = competition && competition.providers && competition.providers.apiFootball;
  if (expected === undefined || expected === null) return true;

  return String(providerLeagueId) === String(expected);
}

/** Sayfanın gösterme kuralı: öncelikli turnuva, Türk kulübü ya da dört büyük. */
function isPriorityMatch(match) {
  if (!match || typeof match !== "object") return false;
  return isPriorityCompetition(match) || involvesPriorityClub(match) || involvesTurkishClub(match);
}

/**
 * Maçın öncelik basamağı — küçük sayı önce gelir.
 *
 * Dört büyük ve Avrupa'daki Türk takımları, hangi turnuvada oynarlarsa
 * oynasınlar Türkiye ligleriyle Avrupa kupaları ARASINA yerleşir: bir
 * Türk kulübünün Konferans Ligi maçı, okuyucu için Bundesliga'nın
 * herhangi bir maçından önce gelir.
 */
function priorityRank(match) {
  const id = isPriorityCompetition(match) ? resolveCompetitionId(match) : "";
  const competitionRank = id ? PRIORITY_COMPETITION_IDS.indexOf(id) : -1;

  // Türk ligleri (super-lig, 1-lig) kendi sıralarında kalır.
  if (competitionRank === 0 || competitionRank === 1) return competitionRank;

  // Türk kulübü sahadaysa Avrupa kupalarının hemen önüne alınır.
  if (involvesPriorityClub(match) || involvesTurkishClub(match)) return 2;

  return competitionRank >= 0 ? competitionRank + 3 : PRIORITY_COMPETITION_IDS.length + 3;
}

/**
 * Belirli bir günün öncelikli maçları.
 *
 * `day` (YYYY-MM-DD) verilmezse Europe/Istanbul takvim günü kullanılır —
 * sitenin geri kalanıyla aynı gün sınırı (services/matchStatus.js#istanbulDay).
 * `today` eski çağrı adıdır ve `day` ile eşdeğerdir.
 *
 * Sıralama önce SAATE göredir: "hangi maç kaçta" sorusunun cevabı
 * kronolojik bir listede okunur. Öncelik basamağı yalnızca aynı saatte
 * başlayan maçları ayırır — 20.00'de dört maç varsa Süper Lig maçı
 * Bundesliga maçından önce yazılır.
 */
function selectBroadcastMatches(matches, options = {}) {
  const day = text(options.day) || text(options.today) || istanbulDay(new Date().toISOString());
  return (Array.isArray(matches) ? matches : [])
    .filter((match) => match && typeof match === "object" && istanbulDay(match.kickoff) === day)
    .filter(isPriorityMatch)
    .sort((left, right) => {
      const byKickoff = (kickoffMs(left) ?? 0) - (kickoffMs(right) ?? 0);
      if (byKickoff !== 0) return byKickoff;
      return priorityRank(left) - priorityRank(right);
    });
}

/** Europe/Istanbul takviminde bugünden `offset` gün sonrası (YYYY-MM-DD). */
function istanbulDayOffset(offsetDays, now = new Date()) {
  const base = new Date(now.getTime() + Number(offsetDays || 0) * 86400000);
  return istanbulDay(base.toISOString());
}

/**
 * KARTTA GÖRÜNECEK YAYIN SATIRI.
 *
 * Kanal biliniyorsa (maç bazında özel kayıt ya da lig yayıncı tablosu)
 * `{ state: "verified", channel, text }` döner. Bilinmiyorsa `null` döner ve
 * çağıran yayın kutusunu HİÇ çizmez: "bekleniyor" gibi bir yer tutucu ya da
 * tahmini kanal yazılmaz. Kaynak adresi dönmez — sitede gösterilmez.
 */
function isEnglishLocale(locale) {
  return String(locale || "").toLowerCase().startsWith("en");
}

function broadcastLabel(match, locale) {
  const en = isEnglishLocale(locale);
  const channel = broadcastChannel(match, locale);
  if (!channel) return null;
  return { state: "verified", channel, text: `${en ? "TV" : "Yayın"}: ${channel}` };
}

/**
 * Yayın kanalı — öncelik sırası:
 *   1. maç bazında özel kayıt (overrides → elle doğrulama → günlük tarama),
 *   2. maç kaydının kendi Türkiye kanalı (`broadcast.turkey`),
 *   3. lig yayıncı tablosu (services/broadcastTable.js).
 * Hiçbiri yoksa boş dize — kanal tahmin edilmez.
 */
function broadcastChannel(match, locale) {
  if (isEnglishLocale(locale)) {
    const { regionBroadcast } = require("./intlBroadcast.js");
    const row = regionBroadcast(match, "us");
    return row ? channelLabel(row.channels) : "";
  }
  const verified = verifiedBroadcast(match);
  if (verified) return channelLabel(recordChannels(verified)) || verified.turkey;
  return ownBroadcastChannel(match) || channelLabel(leagueBroadcastChannels(match));
}

/** Maç kaydının kendi Türkiye kanalı (lig tablosu hariç); yoksa boş dize. */
function ownBroadcastChannel(match) {
  const broadcast = match && match.broadcast;
  let raw = "";
  if (typeof broadcast === "string") raw = text(broadcast);
  else if (broadcast && typeof broadcast === "object") raw = text(broadcast.turkey) || text(broadcast.tr) || "";
  return channelLabel(normalizeChannelList(raw));
}

/**
 * KANALIN KAYNAĞI — sitede "Kaynak: …" satırı olarak görünür.
 *
 *   maç bazında özel kayıt / elle doğrulama → kaydın `source` adı (yoksa null)
 *   resmî yayın akışı taraması             → "beIN SPORTS yayın akışı" vb.
 *   lig yayın hakkı tablosu                → "beIN SPORTS resmî yayın hakları duyurusu"
 *
 * Ücretli veri sağlayıcısının adı hiçbir zaman kaynak olarak dönmez.
 * Kanal yoksa null.
 */
function broadcastSource(match, locale) {
  if (isEnglishLocale(locale)) {
    const { regionBroadcast, watchCompetitionId } = require("./intlBroadcast.js");
    const { liveRegionEntry } = require("./broadcastTable.js");
    const row = regionBroadcast(match, "us");
    if (!row || row.state !== "league") return null;
    const live = liveRegionEntry(watchCompetitionId(match), "us");
    const source = live && live.sources[0];
    if (!source || !String(source.name || "").trim()) return null;
    return { name: String(source.name).trim(), url: /^https:\/\//.test(String(source.url || "")) ? String(source.url) : "" };
  }
  if (!match || !broadcastChannel(match)) return null;
  const verified = verifiedBroadcast(match);
  if (verified) {
    const sources = Array.isArray(verified.sources) && verified.sources.length
      ? verified.sources
      : (text(verified.source) ? [{ name: text(verified.source), url: text(verified.sourceUrl) }] : []);
    const names = [];
    for (const source of sources) {
      const name = text(source && source.name);
      if (name && !names.includes(name)) names.push(name);
    }
    if (!names.length) return null;
    const firstUrl = text(sources[0] && sources[0].url);
    return { name: names.join(", "), url: /^https:\/\//.test(firstUrl) ? firstUrl : "" };
  }
  // Lig yayın hakkı satırı (ör. "beIN SPORTS") üretim sırasında
  // applyVerifiedBroadcast ile kayda yazılmış olabilir; o hâlde kayıttaki
  // kanal lig satırıyla aynıdır ve kaynağı da lig satırının kaynağıdır.
  const own = ownBroadcastChannel(match);
  const league = channelLabel(leagueBroadcastChannels(match));
  if (own && own !== league) return null;
  return leagueBroadcastSource(match);
}

/**
 * KARTA YAYIN SATIRI GİRECEK Mİ?
 *
 * Oynanmış maçta girmez. "Dün akşamki maç beIN Sports 1'deydi" bilgisi
 * doğru ama işe yaramaz; ana sayfada yer kaplar ve okuyucuya hâlâ
 * izlenebilecekmiş izlenimi verir. Kullanıcı isteği de açık: geçmiş
 * maçların kanal bilgisi ana sayfada tutulmaz.
 *
 * Oynanmakta olan maçta GİRER: "şu an hangi kanalda" tam da o anda
 * sorulan sorudur.
 *
 * Yayın satırının anlamlı olduğu her yerde tek çağrı bu olmalı — kural iki
 * dilde ve dört yüzeyde ayrı ayrı yazılırsa biri eskir.
 */
function cardBroadcastLabel(match, locale) {
  if (!match || typeof match !== "object") return null;
  if (PLAYED_STATES.has(canonicalStatus(match.status))) return null;
  return broadcastLabel(match, locale);
}

/**
 * Yayın kanalları DİZİ olarak — yapılandırılmış veri her kanal için ayrı
 * bir `BroadcastEvent` yazabilsin diye. Elle doğrulamada ana kanal +
 * `additionalChannels`; diğer yollarda `broadcastChannel`ın tek değeri.
 */
function broadcastChannels(match) {
  const verified = verifiedBroadcast(match);
  if (verified) {
    const channels = recordChannels(verified);
    if (channels.length) return channels;
  }
  const own = ownBroadcastChannel(match);
  if (own) return [own];
  return leagueBroadcastChannels(match);
}

/** Turnuvanın kanonik görünen adı; katalogda yoksa kayıttaki ham ad. */
function competitionDisplayName(match) {
  const id = resolveCompetitionId(match);
  const competition = id ? findCompetition(id) : null;
  return (competition && competition.name) || text(match && match.league) || "";
}

module.exports = {
  applyVerifiedBroadcast,
  verifiedBroadcast,
  verifiedReferee,
  PRIORITY_CLUBS,
  PRIORITY_COMPETITION_IDS,
  broadcastChannel,
  broadcastChannels,
  broadcastLabel,
  broadcastSource,
  cardBroadcastLabel,
  primaryBroadcast,
  competitionDisplayName,
  leagueBroadcastChannels,
  involvesTurkishClub,
  istanbulDayOffset,
  isPriorityMatch,
  priorityRank,
  selectBroadcastMatches
};
