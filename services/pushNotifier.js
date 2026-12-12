/**
 * FAVORİ TAKIM PUSH BİLDİRİMİ — GOL, İLK YARI SONU, MAÇ SONU (+ kırmızı kart,
 * ilk 11, maç başı).
 *
 * `services/liveScoreStream.js`teki `LiveScoreHub`, her yoklamada önceki
 * anlık görüntüyle yenisini karşılaştırıp (`detectMatchEvents`) gol ve maç
 * başı olaylarını burada tanımlı `notifyMatchEvents`e iletir
 * (`getLiveScoreHub` üzerinden bağlanır — bkz. o dosyadaki gerekçe).
 *
 * TAKIM EŞLEŞTİRMESİ ÖNCE SAĞLAYICI KİMLİĞİYLE YAPILIR (bkz. `teamRecord`):
 * canlı veri adı ASCII yazımla getiriyor ("Besiktas"), kütük Türkçe
 * ("Beşiktaş"); yalnızca adla eşleştirme favori takım abonelerine hiç
 * ulaşmıyordu.
 *
 * YAPILANDIRILMAMIŞSA SESSİZCE HİÇBİR ŞEY GÖNDERMEZ. VAPID anahtarları ya
 * da abonelik deposu yoksa `notifyMatchEvents` erken döner — canlı skor
 * hattının kendisi bundan hiç etkilenmez (bkz. çağıran taraftaki
 * try/catch).
 */

const webPush = require("./webPush");
const pushSubscriptionStore = require("./pushSubscriptionStore");

/** Maç takibi abonelik anahtarının öneki; takım kimlikleriyle çakışmaz. */
const MATCH_FOLLOW_PREFIX = "match:";

// AD → KİMLİK EŞLEMESİ ARTIK TEK YERDE (services/teamIdentity.js).
// Aynı mantık ana sayfa kişiselleştirmesinde de gerekiyordu; kopyalamak
// yerine ortak yardımcıya taşındı, böylece iki yüzey aynı takım için
// farklı cevap veremez.
const { loadTeams, normalizeName, teamIdForName } = require("./teamIdentity");
const { clubDisplayName, clubKey } = require("./turkishNames");
const pushConfig = require("./pushConfig");
const pushPreferences = require("./pushPreferences");

/**
 * MAÇ TARAFI → `data/teams.json` KAYDI.
 *
 * Canlı veri takım adını sağlayıcının ASCII yazımıyla getiriyor ("Besiktas",
 * "Istanbul Basaksehir"); kütükteki ad ise Türkçe ("Beşiktaş"). Yalnızca ad
 * karşılaştırması bu yüzden 18 takımın çoğunda tutmuyordu ve favori takım
 * abonelerine hiçbir bildirim ulaşmıyordu. Sıra:
 *   1. sağlayıcı takım kimliği (`homeTeamId`) ↔ kütükteki `providerId`/`id`
 *   2. birebir görünen ad (eski davranış)
 *   3. aksan/ön ek bağımsız kulüp anahtarı (`clubKey`: "basaksehir")
 * Hiçbiri tutmazsa null — yakın eşleşme TAHMİN EDİLMEZ.
 */
function teamRecord(name, providerTeamId, teams) {
  const list = Array.isArray(teams) ? teams : loadTeams();
  if (providerTeamId) {
    const id = String(providerTeamId);
    const byId = list.find((team) => team && (String(team.providerId || "") === id || String(team.id) === id));
    if (byId) return byId;
  }
  const exact = teamIdForName(name, list);
  if (exact) return list.find((team) => String(team.id) === exact) || null;
  const key = clubKey(name);
  if (!key) return null;
  return list.find((team) => team && clubKey(team.name) === key) || null;
}

function slugForTeamName(teamName, teams, providerTeamId) {
  const team = teamRecord(teamName, providerTeamId, teams);
  return team ? String(team.id) : null;
}

/** Bildirimde görünen takım adı: kütükte varsa Türkçe adı, yoksa düzeltilmiş sağlayıcı adı. */
function displayTeamName(name, providerTeamId, teams) {
  const team = teamRecord(name, providerTeamId, teams);
  return (team && team.name) || clubDisplayName(String(name || "")) || "";
}

/** "D. Vlahović" → "Vlahović"; baş harfsiz adlar olduğu gibi kalır. */
function shortPlayerName(name) {
  const text = String(name || "").trim().replace(/\s+/g, " ");
  const initial = text.match(/^\p{Lu}\p{Ll}?\.\s+(.+)$/u);
  return initial ? initial[1] : text;
}

function vapidConfig() {
  return pushConfig.vapidConfig();
}

function isConfigured() {
  return pushConfig.hasVapidKeys() && pushSubscriptionStore.isConfigured();
}

/**
 * Bildirim metni. Aynı payload hem golü atan hem rakip takımın
 * abonelerine gider (ikisi de "kendi maçları" için haber almak ister);
 * bu yüzden metin "kim attı"yı belirtir ama "sen kazandın/kaybettin"
 * demez.
 */
/**
 * Bildirimin açacağı adres: mümkünse MAÇIN KENDİ sayfası.
 *
 * Eskiden her bildirim canlı skor listesine gidiyordu ve okuyucu bildirimi
 * gönderen maçı listede tekrar aramak zorunda kalıyordu. Sicilde kalıcı
 * sayfası olan maçta doğrudan oraya gidilir; olmayan maçta liste kalır.
 */
function matchUrl(match) {
  try {
    // eslint-disable-next-line global-require
    const { slugForMatch, trPagePath } = require("./matchSeoPages");
    const slug = slugForMatch({
      providerIds: { apiFootball: match && match.providerId },
      providerId: match && match.providerId,
      providerName: "api-football",
      homeTeam: match && match.homeTeam,
      awayTeam: match && match.awayTeam,
      kickoff: match && match.kickoff
    });
    if (slug) return `/${trPagePath(slug).replace(/\.html$/, "")}`;
  } catch (error) {
    /* sicil okunamazsa listeye düşülür */
  }
  return "/canli-skor.html";
}

/** İngilizce maç sayfası adresi (sicilde varsa); yoksa İngilizce canlı skor listesi. */
let registryCache = null;
function cachedRegistryPages() {
  if (registryCache && Date.now() - registryCache.at < 10 * 60 * 1000) return registryCache.pages;
  // eslint-disable-next-line global-require
  const { loadRegistry } = require("./matchSeoPages");
  registryCache = { at: Date.now(), pages: loadRegistry().pages };
  return registryCache.pages;
}

function matchUrlEn(match) {
  try {
    // eslint-disable-next-line global-require
    const { enPathForMatch } = require("./matchSeoPages");
    const registry = { pages: cachedRegistryPages() };
    const path = enPathForMatch({
      providerIds: { apiFootball: match && match.providerId },
      providerId: match && match.providerId,
      providerName: "api-football",
      homeTeam: match && match.homeTeam,
      awayTeam: match && match.awayTeam,
      kickoff: match && match.kickoff
    }, registry && registry.pages);
    if (path) return `/${path}`;
  } catch (error) {
    /* sicil okunamazsa listeye düşülür */
  }
  return "/en/live-football-scores.html";
}

/**
 * İngilizce sayfadan abone olan okur için aynı bildirimin İngilizcesi.
 * Servis çalışanı (sw.js) okurun dil tercihine göre `en` alanını gösterir.
 */
function englishPayload(event, home, away, scoreText) {
  const { match, type, side } = event;
  const url = matchUrlEn(match);
  const line = `${home} ${scoreText} ${away}`.replace(/\s+/g, " ").trim();
  if (type === "lineup") return { title: "Line-ups announced", body: `${home} - ${away}: ${(event.teams || []).join(", ")}`, url };
  if (type === "kickoff") return { title: "🟢 Kick-off", body: `${home} - ${away} has started.`, url };
  if (type === "goal") {
    const scorer = event.scorer && event.scorer.player ? event.scorer : null;
    const minute = scorer && scorer.time
      ? String(scorer.time).replace(/'+$/, "")
      : (Number.isFinite(match.minute) && match.minute > 0 ? String(match.minute) : "");
    const suffix = scorer && scorer.ownGoal ? " (o.g.)" : (scorer && scorer.penalty ? " (pen.)" : "");
    const body = scorer
      ? `${shortPlayerName(scorer.player)}${minute ? ` ${minute}'` : ""}${suffix}`
      : `${side === "home" ? home : away} goal${minute ? ` · ${minute}'` : ""}`;
    return { title: `⚽ GOAL! ${line}`, body: body.trim(), url };
  }
  if (type === "halftime") return { title: "⏸ Half-time", body: line, url };
  if (type === "fulltime") return { title: "🏁 Full-time", body: line, url };
  if (type === "red-card") return { title: "🟥 Red card", body: `${line}${match.minute ? ` · ${match.minute}'` : ""}`, url };
  return null;
}

function buildPayload(event, teams) {
  const payload = buildTurkishPayload(event, teams);
  if (!payload) return null;
  const { match } = event;
  const home = displayTeamName(match.homeTeam, match.homeTeamId, teams);
  const away = displayTeamName(match.awayTeam, match.awayTeamId, teams);
  const scoreHome = match.score && Number.isFinite(match.score.home) ? match.score.home : null;
  const scoreAway = match.score && Number.isFinite(match.score.away) ? match.score.away : null;
  const scoreText = scoreHome !== null && scoreAway !== null ? `${scoreHome}-${scoreAway}` : "";
  const en = englishPayload(event, home, away, scoreText);
  return en ? { ...payload, en } : payload;
}

function buildTurkishPayload(event, teams) {
  const { match, type, side } = event;
  const home = displayTeamName(match.homeTeam, match.homeTeamId, teams);
  const away = displayTeamName(match.awayTeam, match.awayTeamId, teams);
  const scoreHome = match.score && Number.isFinite(match.score.home) ? match.score.home : null;
  const scoreAway = match.score && Number.isFinite(match.score.away) ? match.score.away : null;
  const scoreText = scoreHome !== null && scoreAway !== null ? `${scoreHome}-${scoreAway}` : "";
  const url = matchUrl(match);

  if (type === "lineup") {
    return { title: "İlk 11 açıklandı", body: `${home} - ${away}: ${(event.teams || []).join(", ")}`, tag: `lineup-${match.id}-${(event.teams || []).join("-")}`, url };
  }

  if (type === "kickoff") {
    return {
      title: "🟢 Maç başladı",
      body: `${home} - ${away} başladı.`,
      tag: `kickoff-${match.id}`,
      url
    };
  }

  // GOL: "⚽ GOL! Beşiktaş 1-1 Galatasaray" + "Vlahović 31'".
  //
  // Golcü ve dakika sağlayıcının olay akışından gelir (bkz.
  // services/liveScoreStream.js#goalScorer). Olay henüz akışta yoksa golü
  // atan TAKIM ve maçın dakikası yazılır; oyuncu adı uydurulmaz.
  if (type === "goal") {
    const scoringTeam = side === "home" ? home : away;
    const scorer = event.scorer && event.scorer.player ? event.scorer : null;
    const minute = scorer && scorer.time
      ? String(scorer.time).replace(/'+$/, "")
      : (Number.isFinite(match.minute) && match.minute > 0 ? String(match.minute) : "");
    const minuteText = minute ? ` ${minute}'` : "";
    const suffix = scorer && scorer.ownGoal ? " (k.k.)" : (scorer && scorer.penalty ? " (pen.)" : "");
    const body = scorer
      ? `${shortPlayerName(scorer.player)}${minuteText}${suffix}`
      : `${scoringTeam} golü${minute ? ` · ${minute}'` : ""}`;
    return {
      title: `⚽ GOL! ${home} ${scoreText} ${away}`.replace(/\s+/g, " ").trim(),
      body: body.trim(),
      tag: `goal-${match.id}-${scoreHome}-${scoreAway}`,
      url
    };
  }

  // DEVRE ARASI / MAÇ SONU / KIRMIZI KART.
  //
  // Üçü de yalnızca DURUM GEÇİŞİNDE üretiliyor (bkz.
  // services/liveScoreStream.js#detectMatchEvents), bu yüzden her yoklamada
  // tekrarlanmıyor. Metin hiçbir yerde yorum yapmaz: ne olduğunu söyler,
  // "iyi/kötü" demez — bildirimi kimin aldığını bilmiyoruz.
  if (type === "halftime") {
    return {
      title: "⏸ İlk yarı sona erdi",
      body: `${home} ${scoreText} ${away}`.replace(/\s+/g, " ").trim(),
      tag: `halftime-${match.id}`,
      url
    };
  }

  if (type === "fulltime") {
    return {
      title: "🏁 Maç sona erdi",
      body: `${home} ${scoreText} ${away}`.replace(/\s+/g, " ").trim(),
      tag: `fulltime-${match.id}`,
      url
    };
  }

  if (type === "red-card") {
    return {
      title: "🟥 Kırmızı kart",
      body: `${home} ${scoreText} ${away}${match.minute ? ` · ${match.minute}'` : ""}`.replace(/\s+/g, " ").trim(),
      // Etikete dakika giriyor: aynı maçta ikinci bir kırmızı kart
      // birincinin bildirimini EZMESİN.
      tag: `red-${match.id}-${match.minute || ""}`,
      url
    };
  }

  // PENALTI: verilen ve kaçan penaltı. Gole dönen penaltı gol bildirimiyle gider.
  if (type === "penalty" || type === "penalty-missed") {
    const info = event.penalty || {};
    const team = side === "home" ? home : (side === "away" ? away : "");
    const minute = info.time
      ? String(info.time).replace(/'+$/, "")
      : (Number.isFinite(match.minute) && match.minute > 0 ? String(match.minute) : "");
    const who = info.player ? shortPlayerName(info.player) : team;
    const detail = [who, minute ? `${minute}'` : ""].filter(Boolean).join(" ");
    return {
      title: type === "penalty" ? `🎯 Penaltı! ${home} ${scoreText} ${away}` : `❌ Penaltı kaçtı! ${home} ${scoreText} ${away}`,
      body: (type === "penalty" ? (team ? `${team} lehine penaltı${minute ? ` · ${minute}'` : ""}` : detail) : detail || "Penaltı kaçtı").replace(/\s+/g, " ").trim(),
      tag: `${type}-${match.id}-${minute}`,
      url
    };
  }

  return null;
}

async function sendToSubscriber(subscriber, payload, vapid) {
  try {
    const result = await webPush.sendNotification(
      { endpoint: subscriber.endpoint, keys: { p256dh: subscriber.p256dh, auth: subscriber.auth } },
      payload,
      { vapidPublicKey: vapid.publicKey, vapidPrivateKey: vapid.privateKey, vapidSubject: vapid.subject }
    );
    if (result.expired) {
      // 404/410: push servisi aboneliğin artık geçersiz olduğunu söylüyor.
      await pushSubscriptionStore.removeSubscription(subscriber.endpoint);
      return false;
    }
    if (result.ok) {
      await pushSubscriptionStore.markSent(subscriber.endpoint).catch(() => {});
      return true;
    }
    return false;
  } catch (error) {
    // Tek bir aboneye gönderim hatası (ağ, geçici 5xx) diğerlerini etkilemez
    // ve canlı skor hattını asla kesmez.
    return false;
  }
}

/**
 * AYNI OLAYA İKİNCİ BİLDİRİM YOK.
 *
 * Canlı skor hub'ı her sıcak sunucu örneğinde ayrı çalışıyor; iki örnek aynı
 * golü ayrı ayrı görür. Bu yüzden her olay için kalıcı bir anahtar alınır:
 * `push_reminder_log` tablosuna İLK INSERT kazanır (0015 migrasyonu,
 * matchday hatırlatmasıyla aynı desen), ikinci örnek boş satır alır ve
 * göndermez. Depo geçici olarak erişilemezse süreç içi küme yedek olarak
 * kalır — aynı örnekte tekrar asla olmaz.
 *
 * Gol anahtarı skoru içerir (`1-1`), dakikayı İÇERMEZ: iki örnek aynı golü
 * farklı yoklamalarda, farklı dakikada görebilir.
 */
const LOG_TABLE = "push_reminder_log";
const MEMORY_TTL_MS = 12 * 60 * 60 * 1000;
const claimedInProcess = new Map();

function eventDedupeKey(event) {
  const match = event && event.match;
  if (!match) return null;
  const id = String(match.providerId || match.id || "");
  if (!id) return null;
  const home = match.score && Number.isFinite(match.score.home) ? match.score.home : "";
  const away = match.score && Number.isFinite(match.score.away) ? match.score.away : "";
  switch (event.type) {
    case "goal": return `live:goal:${id}:${home}-${away}`;
    case "halftime": return `live:halftime:${id}`;
    case "fulltime": return `live:fulltime:${id}`;
    case "kickoff": return `live:kickoff:${id}`;
    case "red-card": return `live:red:${id}:${match.minute || ""}`;
    case "penalty":
    case "penalty-missed": return `live:${event.type}:${id}:${(event.penalty && (event.penalty.key || event.penalty.time)) || match.minute || ""}`;
    case "lineup": return `live:lineup:${id}:${(event.teams || []).join("|")}`;
    default: return null;
  }
}

function claimInMemory(key, now = Date.now()) {
  for (const [stored, at] of claimedInProcess) {
    if (now - at > MEMORY_TTL_MS) claimedInProcess.delete(stored);
  }
  if (claimedInProcess.has(key)) return false;
  claimedInProcess.set(key, now);
  return true;
}

function createEventLog({ request } = {}) {
  return {
    async claim(key, info) {
      const req = request || require("./supabase/client").request;
      const rows = await req(`${LOG_TABLE}?on_conflict=reminder_key`, {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify([{ reminder_key: key, kind: "live", info: String(info || "").slice(0, 200) }])
      });
      return Array.isArray(rows) && rows.length > 0;
    }
  };
}

let eventLog = createEventLog();

async function claimEvent(key, info) {
  if (!claimInMemory(key)) return false;
  try {
    return await eventLog.claim(key, info);
  } catch (error) {
    // Tablo yoksa/erişilemiyorsa süreç içi kilit yeter; bildirim düşmez.
    return true;
  }
}

/** `LiveScoreHub`in çağırdığı kanca. Bkz. `services/liveScoreStream.js` `onMatchEvents`. */
async function notifyMatchEvents(events) {
  const summary = { events: 0, sent: 0, duplicates: 0 };
  if (!Array.isArray(events) || !events.length || !isConfigured()) return summary;

  const vapid = vapidConfig();
  const teams = loadTeams();

  for (const event of events) {
    const payload = buildPayload(event, teams);
    if (!payload) continue;
    const key = eventDedupeKey(event);
    if (key && !(await claimEvent(key, `${payload.title} ${payload.body}`))) {
      summary.duplicates += 1;
      continue;
    }
    summary.events += 1;

    // ABONE ANAHTARLARI: takım takipçileri + BU MAÇIN takipçileri.
    //
    // "Bu Maçı Takip Et" düğmesi aboneliği `match:<sağlayıcı-kimliği>`
    // anahtarıyla kaydediyor (bkz. server/pushSubscriptionRoute.js). Depo
    // sütunu serbest metin olduğu için şema değişmedi; burada yalnızca
    // aranacak anahtar listesi genişledi. Küme (`Set`) sayesinde hem
    // takımı hem maçı takip eden kişiye AYNI olay iki kez gitmez.
    const slugs = [...new Set([
      slugForTeamName(event.match.homeTeam, teams, event.match.homeTeamId),
      slugForTeamName(event.match.awayTeam, teams, event.match.awayTeamId),
      event.match.providerId ? `${MATCH_FOLLOW_PREFIX}${event.match.providerId}` : null,
      event.match.id ? `${MATCH_FOLLOW_PREFIX}${event.match.id}` : null
    ].filter(Boolean))];

    const sent = new Set();
    for (const slug of slugs) {
      let subscribers = [];
      try {
        subscribers = await pushSubscriptionStore.listByTeam(slug);
      } catch (error) {
        continue;
      }
      if (!subscribers.length) continue;
      const selected = subscribers.filter(subscriber => {
        if (sent.has(subscriber.endpoint) || !pushPreferences.accepts(subscriber, event.type)) return false;
        sent.add(subscriber.endpoint); return true;
      });
      // Bound simultaneous push requests for larger subscriber sets.
      for (let i = 0; i < selected.length; i += 20) {
        const results = await Promise.allSettled(selected.slice(i, i + 20).map(subscriber => sendToSubscriber(subscriber, payload, vapid)));
        summary.sent += results.filter((result) => result.status === "fulfilled" && result.value === true).length;
      }
    }
  }
  return summary;
}

/** Yalnızca testler: olay kilidini taklit depoyla değiştirir. */
function setEventLogForTests(log) {
  eventLog = log || createEventLog();
  claimedInProcess.clear();
}

module.exports = {
  MATCH_FOLLOW_PREFIX,
  buildPayload,
  displayTeamName,
  eventDedupeKey,
  sendToSubscriber,
  setEventLogForTests,
  shortPlayerName,
  teamRecord,
  matchUrl,
  isConfigured,
  notifyMatchEvents,
  slugForTeamName,
  vapidConfig
};
