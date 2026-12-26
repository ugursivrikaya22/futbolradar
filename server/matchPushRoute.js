"use strict";

const { enforceRateLimit, sendError, sendSuccess, setCachePolicy } = require("../api/_utils");
const matchPushStore = require("../services/matchPushStore");
const pushConfig = require("../services/pushConfig");
const { matchKeysForUpdate, resolveMatchForSubscribe, safePath } = require("../services/matchPushIdentity");

/**
 * MAÇ BAZLI PUSH ABONELİĞİ UÇ NOKTASI — /api/match-push
 *
 *   GET    → { configured, publicKey }   (genel anahtar ortam değişkeninden)
 *   POST   { subscription, matchIds[], href }   → bu maça abone ol
 *   DELETE { endpoint, matchIds[] }             → bu maçın bildirimini durdur
 *   PUT    { endpoint, keep: [{ matchIds[] }] } → cihazın listesini istemciyle eşitle
 *
 * İstemci yalnızca hem favoride (★) hem bildirimi açık (🔔) olan maçlar için
 * POST eder; favoriden çıkarma ya da bildirimi kapatma DELETE gönderir.
 * Sunucu istemcinin gönderdiği maça güvenmez: yalnızca sicilde gerçekten var
 * olan ve henüz bitmemiş bir maç kabul edilir.
 */

const SOURCE = "match-push";

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.trim()) {
    try { return JSON.parse(req.body); } catch (error) { return null; }
  }
  if (!req || typeof req[Symbol.asyncIterator] !== "function") return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) return null;
    chunks.push(chunk);
  }
  if (!chunks.length) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (error) { return null; }
}

function isValidEndpoint(value) {
  if (typeof value !== "string" || value.length > 2000) return false;
  try { return new URL(value).protocol === "https:"; } catch (error) { return false; }
}

function idsOf(value) {
  return (Array.isArray(value) ? value : [value]).map((id) => String(id == null ? "" : id)).filter(Boolean).slice(0, 10);
}

function configured() {
  return pushConfig.hasVapidKeys() && matchPushStore.isConfigured();
}

async function handleMatchPush(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  const allow = "GET, POST, PUT, DELETE, OPTIONS";
  if (method === "OPTIONS") {
    res.setHeader("Allow", allow);
    res.statusCode = 204;
    return res.end();
  }
  if (!["GET", "POST", "PUT", "DELETE"].includes(method)) {
    res.setHeader("Allow", allow);
    return sendError(res, 405, "Desteklenmeyen yontem.", "METHOD_NOT_ALLOWED", SOURCE);
  }

  setCachePolicy(res, "push-subscription");
  if (enforceRateLimit(req, res, { windowMs: 60000, limit: method === "GET" ? 90 : 40 })) return undefined;

  if (method === "GET") {
    return sendSuccess(res, configured()
      ? { configured: true, publicKey: pushConfig.vapidConfig().publicKey }
      : { configured: false, publicKey: null }, SOURCE);
  }
  if (!configured()) {
    return sendError(res, 503, "Bildirim su anda kullanilamiyor.", "PUSH_UNAVAILABLE", SOURCE);
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== "object") {
    return sendError(res, 400, "Gecersiz istek.", "INVALID_BODY", SOURCE);
  }

  if (method === "DELETE" || method === "PUT") {
    const endpoint = String(body.endpoint || "").trim();
    if (!isValidEndpoint(endpoint)) return sendError(res, 400, "Gecerli bir endpoint gerekli.", "INVALID_ENDPOINT", SOURCE);
    try {
      if (method === "PUT") {
        const keep = [...new Set((Array.isArray(body.keep) ? body.keep : []).slice(0, 60)
          .flatMap((entry) => matchKeysForUpdate(idsOf(entry && entry.matchIds))))];
        await matchPushStore.retainOnly(endpoint, keep);
        return sendSuccess(res, { kept: keep.length }, SOURCE);
      }
      const keys = matchKeysForUpdate(idsOf(body.matchIds));
      if (keys.length) for (const key of keys) await matchPushStore.remove(endpoint, key);
      else if (body.all === true) await matchPushStore.removeEndpoint(endpoint);
      return sendSuccess(res, { removed: true }, SOURCE);
    } catch (error) {
      return sendError(res, 502, "Abonelik guncellenemedi.", "PUSH_STORE_ERROR", SOURCE);
    }
  }

  // POST — abone ol.
  const subscription = body.subscription || {};
  const endpoint = String(subscription.endpoint || "").trim();
  const p256dh = String((subscription.keys && subscription.keys.p256dh) || "").trim();
  const auth = String((subscription.keys && subscription.keys.auth) || "").trim();
  if (!isValidEndpoint(endpoint) || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) {
    return sendError(res, 400, "Gecerli bir push abonelik nesnesi gerekli.", "INVALID_SUBSCRIPTION", SOURCE);
  }
  const now = Date.now();
  const match = await resolveMatchForSubscribe(idsOf(body.matchIds), { now });
  if (!match) return sendError(res, 400, "Bu mac icin bildirim acilamiyor.", "MATCH_UNKNOWN", SOURCE);
  if (match.expiresAt <= now) return sendError(res, 410, "Mac sona erdi.", "MATCH_OVER", SOURCE);

  try {
    await matchPushStore.purgeExpired(new Date(now)).catch(() => {});
    await matchPushStore.add({
      endpoint,
      p256dh,
      auth,
      matchKey: match.matchKey,
      matchUrl: match.url || safePath(body.href) || null,
      expiresAt: match.expiresAt
    });
  } catch (error) {
    return sendError(res, 502, "Abonelik kaydedilemedi.", "PUSH_STORE_ERROR", SOURCE);
  }
  return sendSuccess(res, { saved: true, expiresAt: new Date(match.expiresAt).toISOString() }, SOURCE);
}

module.exports = { handleMatchPush };
