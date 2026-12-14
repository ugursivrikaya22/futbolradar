"use strict";

/**
 * MAÇ BAZLI PUSH BİLDİRİMİ — GOL, KIRMIZI KART, PENALTI.
 *
 * KURAL: bildirim YALNIZCA okurun favoriye aldığı (★) VE bildirimini açtığı
 * (🔔) maçlardan gider. Abone listesi tek kaynaktan okunur:
 * `push_match_subscriptions` (services/matchPushStore.js). Takım bazlı eski
 * abonelikler (`push_subscriptions`) hiçbir olayda okunmaz.
 *
 * OLAY KAYNAĞI: sitenin mevcut canlı skor güncellemesi. `services/
 * liveScoreStream.js`teki `LiveScoreHub` her yoklamada önceki anlık
 * görüntüyle yenisini karşılaştırır (`detectMatchEvents`) ve olayları
 * buradaki `notifyMatchEvents`e verir. Bu dosya hiçbir veri isteği atmaz.
 *
 * TEKİLLEŞTİRME: her olayın kalıcı bir kimliği var (`eventId`). Aynı golü
 * iki sıcak sunucu örneği ayrı ayrı görse de `push_reminder_log`a ilk
 * INSERT kazanır; ikinci örnek göndermez.
 *
 * MAÇ BİTİNCE: `fulltime` olayında o maçın bütün abonelikleri silinir;
 * bildirim gönderilmez. Yedek olarak süresi geçen satırlar da temizlenir.
 *
 * YAPILANDIRILMAMIŞSA SESSİZCE HİÇBİR ŞEY GÖNDERMEZ ve canlı skor hattını
 * asla kesmez.
 */

const webPush = require("./webPush");
const matchPushStore = require("./matchPushStore");
const { keysForLiveMatch } = require("./matchPushIdentity");
const { loadTeams, teamIdForName } = require("./teamIdentity");
const { clubDisplayName, clubKey } = require("./turkishNames");
const pushConfig = require("./pushConfig");

const NOTIFY_TYPES = new Set(["goal", "red-card", "penalty", "penalty-missed"]);
const FINISH_TYPES = new Set(["fulltime"]);

/** Maç tarafı → `data/teams.json` kaydı (kimlik, birebir ad, aksansız kulüp anahtarı). */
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

/** Bildirimde görünen takım adı: kütükte varsa Türkçe adı, yoksa düzeltilmiş ad. */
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
  return pushConfig.hasVapidKeys() && matchPushStore.isConfigured();
}

/** Maçın kendi sayfası (sicilde varsa), yoksa canlı skor listesi. */
function matchUrl(match) {
  const page = keysForLiveMatch(match).find((key) => key.startsWith("page:"));
  return page ? `/mac/${page.slice(5)}` : "/canli-skor.html";
}

/** "34'" / "45+2'" → "34" / "45+2"; yoksa maçın dakikası. */
function minuteText(time, match) {
  const raw = String(time || "").replace(/['′\s]+/g, "");
  if (/^\d{1,3}(\+\d{1,2})?$/.test(raw)) return raw;
  return Number.isFinite(match && match.minute) && match.minute > 0 ? String(match.minute) : "";
}

/** Olay kimliği: tekilleştirme ve bildirim etiketi bunu kullanır. */
function eventId(event) {
  const match = event && event.match;
  if (!match) return null;
  const id = String(match.providerId || match.id || "");
  if (!id) return null;
  const home = match.score && Number.isFinite(match.score.home) ? match.score.home : "";
  const away = match.score && Number.isFinite(match.score.away) ? match.score.away : "";
  switch (event.type) {
    case "goal": return `goal:${id}:${home}-${away}:${event.side || ""}`;
    case "red-card": return `red:${id}:${event.ordinal || minuteText(event.card && event.card.time, match)}`;
    case "penalty":
    case "penalty-missed": return `${event.type}:${id}:${(event.penalty && (event.penalty.key || event.penalty.time)) || match.minute || ""}`;
    default: return null;
  }
}

/**
 * Kısa bildirim metni. Başlık tek satırda her şeyi söyler:
 *   "GOL! Gaziantep FK 0-1 Beşiktaş (34')"
 * Gövde varsa yalnızca kim (golcü / kart gören / penaltı kullanan). Ad olay
 * akışında yoksa takım yazılır; oyuncu adı UYDURULMAZ.
 */
function buildPayload(event, teams) {
  if (!event || !event.match || !NOTIFY_TYPES.has(event.type)) return null;
  const { match, type, side } = event;
  const home = displayTeamName(match.homeTeam, match.homeTeamId, teams);
  const away = displayTeamName(match.awayTeam, match.awayTeamId, teams);
  const scoreHome = match.score && Number.isFinite(match.score.home) ? match.score.home : null;
  const scoreAway = match.score && Number.isFinite(match.score.away) ? match.score.away : null;
  const scoreText = scoreHome !== null && scoreAway !== null ? `${scoreHome}-${scoreAway}` : "-";
  const sideTeam = side === "home" ? home : (side === "away" ? away : "");
  const line = (label, minute, extra) => {
    const inside = [minute ? `${minute}'` : "", extra || ""].filter(Boolean).join(", ");
    return `${label} ${home} ${scoreText} ${away}${inside ? ` (${inside})` : ""}`.replace(/\s+/g, " ").trim();
  };
  const id = eventId(event);
  const base = { tag: id ? `fr-${id}` : undefined, url: matchUrl(match) };

  if (type === "goal") {
    const scorer = event.scorer && event.scorer.player ? event.scorer : null;
    const minute = minuteText(scorer && scorer.time, match);
    const extra = scorer && scorer.ownGoal ? "k.k." : (scorer && scorer.penalty ? "pen." : "");
    return { ...base, title: line("GOL!", minute, extra), body: scorer ? shortPlayerName(scorer.player) : (sideTeam ? `${sideTeam} golü` : "") };
  }
  if (type === "red-card") {
    const card = event.card || {};
    const minute = minuteText(card.time, match);
    const who = [card.player ? shortPlayerName(card.player) : "", sideTeam].filter(Boolean).join(" · ");
    return { ...base, title: line("KIRMIZI KART!", minute), body: who };
  }
  const info = event.penalty || {};
  const minute = minuteText(info.time, match);
  if (type === "penalty") {
    return { ...base, title: line("PENALTI!", minute), body: sideTeam ? `${sideTeam} lehine` : "" };
  }
  return { ...base, title: line("PENALTI KAÇTI!", minute), body: [info.player ? shortPlayerName(info.player) : "", sideTeam].filter(Boolean).join(" · ") };
}

async function sendToSubscriber(subscriber, payload, vapid) {
  try {
    const result = await webPush.sendNotification(
      { endpoint: subscriber.endpoint, keys: { p256dh: subscriber.p256dh, auth: subscriber.auth } },
      payload,
      { vapidPublicKey: vapid.publicKey, vapidPrivateKey: vapid.privateKey, vapidSubject: vapid.subject }
    );
    if (result.expired) {
      // 404/410: push servisi aboneliğin geçersiz olduğunu söylüyor → cihazın bütün maç aboneliklerini sil.
      await matchPushStore.removeEndpoint(subscriber.endpoint).catch(() => {});
      return false;
    }
    return Boolean(result.ok);
  } catch (error) {
    return false; // tek aboneye gönderim hatası diğerlerini ve canlı skoru etkilemez
  }
}

/* ------------------------------------------------------------------ */
/* Aynı olaya ikinci bildirim yok                                      */
/* ------------------------------------------------------------------ */
const LOG_TABLE = "push_reminder_log";
const MEMORY_TTL_MS = 12 * 60 * 60 * 1000;
const claimedInProcess = new Map();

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
        body: JSON.stringify([{ reminder_key: key, kind: "match-push", info: String(info || "").slice(0, 200) }])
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
    return true; // kalıcı kilit erişilemezse süreç içi kilit yeter
  }
}

let lastPurgeAt = 0;
const PURGE_EVERY_MS = 10 * 60 * 1000;

/** `LiveScoreHub`in çağırdığı kanca. */
async function notifyMatchEvents(events) {
  const summary = { events: 0, sent: 0, duplicates: 0, finished: 0 };
  if (!Array.isArray(events) || !events.length || !isConfigured()) return summary;

  if (Date.now() - lastPurgeAt > PURGE_EVERY_MS) {
    lastPurgeAt = Date.now();
    await matchPushStore.purgeExpired().catch(() => {});
  }

  const vapid = vapidConfig();
  const teams = loadTeams();

  for (const event of events) {
    if (!event || !event.match) continue;
    const keys = keysForLiveMatch(event.match);
    if (FINISH_TYPES.has(event.type)) {
      // Maç bitti: abonelik kendiliğinden silinir, bildirim gitmez.
      await matchPushStore.deleteMatch(keys).then(() => { summary.finished += 1; }, () => {});
      continue;
    }
    if (!NOTIFY_TYPES.has(event.type)) continue; // maç başı, devre, ilk 11: telefon bildirimi yok

    let subscribers = [];
    try {
      subscribers = await matchPushStore.listByMatchKeys(keys);
    } catch (error) {
      continue;
    }
    if (!subscribers.length) continue; // bu maça abone yok → hiçbir şey gitmez

    const payload = buildPayload(event, teams);
    if (!payload) continue;
    const key = eventId(event);
    if (key && !(await claimEvent(`mpush:${key}`, payload.title))) {
      summary.duplicates += 1;
      continue;
    }
    summary.events += 1;

    const unique = new Map();
    for (const row of subscribers) if (row && row.endpoint && !unique.has(row.endpoint)) unique.set(row.endpoint, row);
    const rows = [...unique.values()];
    for (let i = 0; i < rows.length; i += 20) {
      const results = await Promise.allSettled(rows.slice(i, i + 20).map((row) => sendToSubscriber(
        row,
        { ...payload, url: (row.match_url && String(row.match_url).startsWith("/") ? row.match_url : payload.url) },
        vapid
      )));
      summary.sent += results.filter((result) => result.status === "fulfilled" && result.value === true).length;
    }
  }
  return summary;
}

/** Yalnızca testler: olay kilidini taklit depoyla değiştirir. */
function setEventLogForTests(log) {
  eventLog = log || createEventLog();
  claimedInProcess.clear();
  lastPurgeAt = 0;
}

module.exports = {
  NOTIFY_TYPES,
  buildPayload,
  displayTeamName,
  eventId,
  isConfigured,
  matchUrl,
  notifyMatchEvents,
  sendToSubscriber,
  setEventLogForTests,
  shortPlayerName,
  teamRecord,
  vapidConfig
};
