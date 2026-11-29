"use strict";

/**
 * /api/* YANITLARINDA VERİ KAYNAĞINI GİZLE.
 *
 * Her api/*.js işleyicisi `withPublicResponse(handler)` ile sarılır. Sarmal,
 * yanıt gövdesini (JSON, SSE akışı, HTML) yazılırken server/publicScrub.js'in
 * statik çıktıya uyguladığı AYNI dönüşümden geçirir; böylece yayındaki
 * istemci kodu (derlemede dönüştürülmüş) ile API verisi aynı nötr adları
 * taşır.
 *
 * Ne zaman DÖNÜŞTÜRMEZ (ham yanıt):
 *   • Vercel dışı (yerel sunucu, CI, testler): istemci kodu da ham, tutarlı.
 *   • Derleme sırasında işleyiciyi süreç içinden çağıran betikler: gerçek
 *     bir Vercel isteği her zaman `x-vercel-id` taşır, onlar taşımaz.
 *   • `?ham=1` — iç izleme/denetim betikleri sağlayıcı kimliğine bakıyor
 *     (ör. scripts/audit-match-source.mjs). Ayrı sorgu dizesi ayrı CDN
 *     önbellek anahtarı demek: ham yanıt hiçbir zaman ziyaretçinin
 *     önbellek kaydına karışmaz.
 *   • Geçerli CRON_SECRET taşıyan istekler (cron motoru).
 */

const { scrubText, hasCandidate } = require("./publicScrub");

const TEXTUAL_TYPE = /json|text\/|javascript|xml|event-stream/i;

function headerValue(req, name) {
  const value = req && req.headers ? req.headers[name] : undefined;
  return Array.isArray(value) ? value[0] : value;
}

function rawRequested(req) {
  try {
    const url = new URL((req && req.url) || "/", "http://localhost");
    if (url.searchParams.get("ham") === "1") return true;
  } catch {
    // geçersiz adres: dönüştürmeye devam
  }
  const secret = process.env.CRON_SECRET;
  const auth = String(headerValue(req, "authorization") || "");
  return Boolean(secret) && auth === `Bearer ${secret}`;
}

function shouldScrub(req, env = process.env) {
  if (env.VERCEL_ENV !== "production" && env.VERCEL_ENV !== "preview") return false;
  if (!headerValue(req, "x-vercel-id")) return false;
  return !rawRequested(req);
}

function contentTypeOf(res) {
  const value = typeof res.getHeader === "function" ? res.getHeader("content-type") : "";
  return String(Array.isArray(value) ? value[0] : value || "");
}

function installScrub(res) {
  if (!res || res.__frPublicScrub) return;
  res.__frPublicScrub = true;
  const originalWrite = res.write;
  const originalEnd = res.end;

  const transform = (chunk, encoding) => {
    if (chunk == null || typeof chunk === "function") return chunk;
    const type = contentTypeOf(res);
    if (type && !TEXTUAL_TYPE.test(type)) return chunk;
    if (typeof res.getHeader === "function" && res.getHeader("content-encoding")) return chunk;
    const html = /text\/html/i.test(type);
    if (typeof chunk === "string") {
      return hasCandidate(chunk) || chunk.includes("/data/") || chunk.includes("\\/data\\/") ? scrubText(chunk, { html }) : chunk;
    }
    if (chunk instanceof Uint8Array) {
      const text = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString(typeof encoding === "string" && Buffer.isEncoding(encoding) ? encoding : "utf8");
      if (!hasCandidate(text) && !text.includes("/data/") && !text.includes("\\/data\\/")) return chunk;
      const next = scrubText(text, { html });
      return next === text ? chunk : Buffer.from(next, "utf8");
    }
    return chunk;
  };

  res.write = function write(chunk, encoding, callback) {
    const next = transform(chunk, encoding);
    if (next !== chunk && typeof next !== "string") return originalWrite.call(this, next, callback || (typeof encoding === "function" ? encoding : undefined));
    return originalWrite.call(this, next, encoding, callback);
  };

  res.end = function end(chunk, encoding, callback) {
    if (typeof chunk === "function") return originalEnd.call(this, chunk);
    const next = transform(chunk, encoding);
    if (next !== chunk) {
      if (!this.headersSent && typeof this.getHeader === "function" && this.getHeader("content-length") != null) {
        this.setHeader("Content-Length", String(Buffer.byteLength(next)));
      }
      if (typeof next !== "string") return originalEnd.call(this, next, typeof encoding === "function" ? encoding : callback);
    }
    return originalEnd.call(this, next, encoding, callback);
  };
}

/** api/*.js işleyicisini sarar; `config` gibi ekli alanlar korunur. */
function withPublicResponse(handler) {
  const wrapped = function publicResponseHandler(req, res) {
    if (shouldScrub(req)) installScrub(res);
    return handler.call(this, req, res);
  };
  for (const key of Object.keys(handler)) wrapped[key] = handler[key];
  return wrapped;
}

module.exports = { installScrub, rawRequested, shouldScrub, withPublicResponse };
