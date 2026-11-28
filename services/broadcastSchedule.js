/**
 * "BUGÜNKÜ MAÇLAR HANGİ KANALDA" SAYFASININ SEÇİM KURALI.
 *
 * Sayfa kasıtlı olarak DAR kapsamlı: Süper Lig, dört büyük kulüp (hangi
 * turnuvada oynarlarsa oynasınlar) ve büyük Avrupa yarışmaları/ligleri.
 * Kural burada tek yerde — sayfa üreticisi yalnızca çağırır, kendi süzgeç
 * mantığını taşımaz.
 *
 * YAYIN KANALI UYDURULMAZ. `match.broadcast` sağlayıcıdan (TheSportsDB
 * `strTVStation`) geliyor ve çoğu maçta boş — bu BEKLENEN bir durum, arıza
 * değil. Kanal bilinmiyorsa alan boş dize döner; sayfa bunu "henüz
 * açıklanmadı" gibi nötr bir ifadeyle gösterir, asla bir kanal adı tahmin
 * etmez.
 */
const { resolveCompetitionId, findCompetition } = require("./competitionCatalog.js");
const { sameClub, fixtureTeamNames } = require("./superLigTeams.js");
const { istanbulDay, kickoffMs, canonicalStatus, PLAYED_STATES } = require("./matchStatus.js");
let broadcastVerifications = require("../data/broadcast-verifications.json");
let broadcastOverrides = require("../data/broadcast-overrides.json");
let broadcastScan = require("../data/broadcast-schedule.json");

/**
 * YALNIZCA TESTLER İÇİN: paketlenmiş veri dosyalarının yerine bellekteki
 * kopyaları koyar, eskisini geri yükleyen işlevi döndürür. Üretim kodu
 * çağırmaz (derleme her zaman data/*.json ile çalışır).
 */
function __setBroadcastDataForTests(next = {}) {
  const previous = { scan: broadcastScan, overrides: broadcastOverrides, verifications: broadcastVerifications };
  if ("scan" in next) broadcastScan = next.scan;
  if ("overrides" in next) broadcastOverrides = next.overrides;
  if ("verifications" in next) broadcastVerifications = next.verifications;
  return () => { broadcastScan = previous.scan; broadcastOverrides = previous.overrides; broadcastVerifications = previous.verifications; };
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

/**
 * ELLE GİRİLEN KAYITLAR — İKİ DOSYA, TEK KATMAN, AYNI BİÇİM.
 *
 * `data/broadcast-overrides.json` admin panelinden (`/admin-yayin-rehberi.html`
 * → `POST /api/broadcast-override`) yazılır; sunucusuz işlev depoya commit
 * atamadığı için kayıt Supabase veri eserine gider ve derleme öncesi
 * (prebuild hydrate) bu dosyanın üzerine uygulanır. Kayıt biçimi
 * `data/broadcast-verifications.json` ile birebir aynıdır ve AYNI öncelik
 * katmanındadır; panelden girilen daha yeni olduğu için önce bakılır.
 * Otomatik izleyici (services/broadcastWatch.js) bu iki dosyadan birinde
 * kaydı olan maçı hiç aramaz ve hiçbir zaman bu dosyalara yazmaz.
 */
function manualRecords() {
  const overrides = broadcastOverrides && Array.isArray(broadcastOverrides.records) ? broadcastOverrides.records : [];
  return [...overrides, ...(Array.isArray(broadcastVerifications) ? broadcastVerifications : [])];
}

/** Maçın elle girilmiş (kanal taşıyan) kaydı var mı? İzleyici bu maçları aramaz. */
function isManualMatch(match, records = manualRecords()) {
  return (Array.isArray(records) ? records : []).some((record) => matchesRecord(match, record) && text(record.turkey));
}

/** Taramanın bu maç için son deneme kaydı (yedek görünümdeki "son kontrol" saati). */
function broadcastCheck(match) {
  const checks = broadcastScan && Array.isArray(broadcastScan.checks) ? broadcastScan.checks : [];
  return (match && checks.find((record) => matchesRecord(match, record))) || null;
}

/** "2026-11-28T13:20:00Z" → "16:20" (Europe/Istanbul). */
function istanbulClock(iso) {
  const parsed = new Date(text(iso));
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(parsed);
}

/** Kayıt tek kaynaklı mı (ya da kaynaklar çelişiyor mu)? Eski kayıtlarda alan yok → doğrulanmış sayılır. */
function isUnverifiedRecord(record) {
  return Boolean(record) && (record.state === "unverified" || record.conflict === true);
}

function matchesRecord(match, record) {
  if (!record || istanbulDay(match.kickoff) !== record.date) return false;
  const ids = [match.id, match.fixtureId, match.providerId, match.providerIds && match.providerIds.apiFootball].map(String);
  if (record.providerId && ids.includes(String(record.providerId))) return true;
  return sameClub(match.homeTeam, record.homeTeam) && sameClub(match.awayTeam, record.awayTeam);
}

function verifiedBroadcast(match) {
  if (!match) return null;
  const manual = manualRecords().find((record) => matchesRecord(match, record));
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
    const name = text(value);
    if (name && !channels.includes(name)) channels.push(name);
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
  const manual = manualRecords().find((record) => matchesRecord(match, record));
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
  const record = verifiedBroadcast(match);
  const referee = verifiedReferee(match);
  let next = match;
  if (record) {
    next = { ...next, broadcast: { ...(typeof next.broadcast === "object" ? next.broadcast : {}), turkey: channelLabel(recordChannels(record)) || record.turkey },
      broadcastSourceUrl: record.sourceUrl, broadcastVerifiedAt: record.verifiedAt };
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
 * İki durum vardır ve üçüncüsü YOKTUR:
 *
 *   verified → kanal gerçekten doğrulandı, adı yazılır.
 *   pending  → doğrulanmadı, "Yayın bilgisi bekleniyor" yazılır.
 *
 * Tahmin diye bir durum bilerek yok. `services/broadcastRights.js`
 * turnuva bazlı hak haritası taşır ama o harita yalnızca hangi akışın
 * taranacağını söyler; buraya kadar gelen kanal adı her zaman ya
 * sağlayıcıdan ya da doğrulama kaydından, yani maç düzeyinde bir
 * kaynaktan gelir.
 *
 * Boş dize DÖNMEZ. Eski davranışta kanal bilinmiyorsa `broadcastChannel`
 * boş dize döndürüyor ve her çağıran "boşsa ne yazayım" sorusunu kendi
 * cevaplıyordu; satır kimi sayfada hiç çizilmiyordu. Artık cevap tek
 * yerde: bilinmiyorsa da bir satır vardır ve okuyucuya beklemesi
 * gerektiğini söyler.
 */
function broadcastLabel(match, locale) {
  const en = String(locale || "").toLowerCase().startsWith("en");
  const channel = broadcastChannel(match);
  if (channel) {
    // `state: "verified"` = GÖSTERİLEBİLİR bir kanal var (kartların mevcut
    // sözleşmesi). Tek kaynaklı tarama sonucu ayrıca `unverified: true`
    // taşır ve metinde açıkça "doğrulanmamış" yazar.
    const record = verifiedBroadcast(match);
    const unverified = isUnverifiedRecord(record);
    return {
      state: "verified",
      channel,
      key: broadcastKey(match),
      unverified,
      text: `${en ? "TV" : "Yayın"}: ${channel}${unverified ? (en ? " (unverified)" : " (doğrulanmamış)") : ""}`,
      sourceUrl: (record || {}).sourceUrl || text(match && match.broadcastSourceUrl)
    };
  }
  // YEDEK GÖRÜNÜM: "bekleniyor" yerine ne zaman bakıldığını söyler.
  const checkedAt = istanbulClock((broadcastCheck(match) || {}).lastCheckedAt);
  return {
    state: "pending",
    channel: "",
    key: broadcastKey(match),
    unverified: false,
    lastCheckedAt: checkedAt,
    text: en
      ? `Broadcaster not announced yet${checkedAt ? `, last checked: ${checkedAt}` : ""}`
      : `Yayıncı kuruluş henüz açıklamadı${checkedAt ? `, son kontrol: ${checkedAt}` : ""}`,
    sourceUrl: ""
  };
}

/**
 * YAPILANDIRILMIŞ VERİYE GİRECEK KANALLAR — yalnızca doğrulanmış olanlar.
 *
 * Sayfada tek kaynaklı kanal "doğrulanmamış" notuyla gösterilir; ama
 * SportsEvent/BroadcastEvent işaretlemesi arama motoruna kesin bilgi diye
 * gider, orada not düşülemez. Bu yüzden şemaya yalnızca elle girilmiş,
 * iki kaynakça doğrulanmış ya da sağlayıcının verdiği kanal yazılır.
 */
function broadcastDisplayChannel(match, locale) {
  const channel = broadcastChannel(match);
  if (!channel) return "";
  if (!isUnverifiedRecord(verifiedBroadcast(match))) return channel;
  return `${channel} ${String(locale || "").toLowerCase().startsWith("en") ? "(unverified)" : "(doğrulanmamış)"}`;
}

/** Sayfadaki yayın satırının canlı güncelleme anahtarı (bkz. broadcast-live.js, /api/broadcast-status). */
function broadcastKey(match) {
  if (!match) return "";
  const day = istanbulDay(match.kickoff);
  return day ? `${day}|${text(match.homeTeam)}|${text(match.awayTeam)}` : "";
}

function schemaBroadcastChannels(match) {
  const record = verifiedBroadcast(match);
  if (isUnverifiedRecord(record)) return [];
  return broadcastChannels(match);
}

/**
 * Yayın kanalı — YALNIZCA sağlayıcı verdiyse. `broadcast` ya düz bir dize
 * ya da `{ turkey, ... }` biçiminde ülke bazlı bir nesne olabilir
 * (bkz. data/matches.json). Türkiye'deki okuyucu için Türkiye kanalı
 * öncelikli; yoksa boş dize döner ve sayfa bunu uydurmaz.
 */
function broadcastChannel(match) {
  const verified = verifiedBroadcast(match);
  if (verified) return channelLabel(recordChannels(verified)) || verified.turkey;
  const broadcast = match && match.broadcast;
  if (!broadcast) return "";
  if (typeof broadcast === "string") return text(broadcast);
  if (typeof broadcast === "object") return text(broadcast.turkey) || text(broadcast.tr) || "";
  return "";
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
  const single = broadcastChannel(match);
  return single ? [single] : [];
}

/** Turnuvanın kanonik görünen adı; katalogda yoksa kayıttaki ham ad. */
function competitionDisplayName(match) {
  const id = resolveCompetitionId(match);
  const competition = id ? findCompetition(id) : null;
  return (competition && competition.name) || text(match && match.league) || "";
}

module.exports = {
  __setBroadcastDataForTests,
  applyVerifiedBroadcast,
  broadcastCheck,
  broadcastDisplayChannel,
  broadcastKey,
  isManualMatch,
  isUnverifiedRecord,
  manualRecords,
  matchesRecord,
  schemaBroadcastChannels,
  verifiedBroadcast,
  verifiedReferee,
  PRIORITY_CLUBS,
  PRIORITY_COMPETITION_IDS,
  broadcastChannel,
  broadcastChannels,
  broadcastLabel,
  cardBroadcastLabel,
  primaryBroadcast,
  competitionDisplayName,
  involvesTurkishClub,
  istanbulDayOffset,
  isPriorityMatch,
  priorityRank,
  selectBroadcastMatches
};
