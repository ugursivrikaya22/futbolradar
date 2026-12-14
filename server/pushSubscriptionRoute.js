const { enforceRateLimit, sendError, sendSuccess, setCachePolicy } = require("../api/_utils");
const { isConfigured, removeSubscription } = require("../services/pushSubscriptionStore");

/**
 * ESKİ TAKIM BAZLI PUSH ABONELİĞİ — KALDIRILDI.
 *
 * Telefon bildirimi artık YALNIZCA favoriye alınıp 🔔 ile bildirimi açılan
 * maçlardan gelir (bkz. server/matchPushRoute.js, /api/match-push). Bu uç
 * nokta yalnızca eski kayıtları silmek için açık kalır:
 *
 *   GET    → { configured:false }  (önbellekteki eski istemciler izin istemesin)
 *   POST   → 410 (yeni takım aboneliği kabul edilmez)
 *   DELETE → eski kaydı sil (pwa.js açılışta bir kez gönderir)
 */
const SOURCE = "push-subscribe";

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
    if (size > 8192) return null;
    chunks.push(chunk);
  }
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null; } catch (error) { return null; }
}

function isValidEndpoint(value) {
  if (typeof value !== "string" || value.length > 2000) return false;
  try { return new URL(value).protocol === "https:"; } catch (error) { return false; }
}

async function handlePushSubscription(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  if (method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
    res.statusCode = 204;
    return res.end();
  }
  setCachePolicy(res, "push-subscription");
  if (enforceRateLimit(req, res, { windowMs: 60000, limit: 30 })) return undefined;

  if (method === "GET") {
    return sendSuccess(res, { configured: false, publicKey: null, retired: true }, SOURCE, null, {
      note: "Takim bazli bildirim kaldirildi; mac bazli bildirim /api/match-push."
    });
  }
  if (method === "POST") {
    return sendError(res, 410, "Takim bazli bildirim kaldirildi.", "TEAM_PUSH_RETIRED", SOURCE);
  }
  if (method !== "DELETE") {
    res.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
    return sendError(res, 405, "Desteklenmeyen yontem.", "METHOD_NOT_ALLOWED", SOURCE);
  }
  if (!isConfigured()) return sendSuccess(res, { removed: false }, SOURCE);
  const body = await readJsonBody(req);
  const endpoint = String((body && body.endpoint) || "").trim();
  if (!isValidEndpoint(endpoint)) return sendError(res, 400, "Gecerli bir endpoint gerekli.", "INVALID_ENDPOINT", SOURCE);
  try {
    await removeSubscription(endpoint);
    return sendSuccess(res, { removed: true }, SOURCE);
  } catch (error) {
    return sendError(res, 502, "Abonelik silinemedi.", "PUSH_STORE_ERROR", SOURCE);
  }
}

module.exports = { handlePushSubscription };
