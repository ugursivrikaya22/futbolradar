"use strict";

/**
 * GÖRSEL VEKİLİ — `/medya/<tür>/<dosya>` (vercel.json → /api/medya/…).
 *
 * Takım logoları, oyuncu fotoğrafları, lig amblemleri ve bayraklar
 * sağlayıcının görsel sunucusundan BİR KEZ çekilir, CDN'de uzun süre
 * önbelleklenir ve ziyaretçiye yalnızca kendi alan adımızdan sunulur:
 * tarayıcının ağ sekmesinde sağlayıcının alan adı hiç görünmez.
 *
 * Neden dış yeniden yazma (rewrite) değil de işlev: dış yeniden yazmada
 * sağlayıcının yanıt başlıkları ve hata sayfası gövdesi olduğu gibi
 * ziyaretçiye geçer; burada yanıtın her baytı bizim kontrolümüzde.
 *
 * DOSYA `api/` ALTINDA DEĞİL: Vercel Hobby planının 12 işlev sınırı dolu;
 * yönlendirme `api/[...route].js`.
 *
 * Maliyet: yalnızca önbellek ıskasında işlev çalışır. Başarılı yanıtlar
 * CDN'de 1 yıl (arka planda tazeleme ile), tarayıcıda 7 gün tutulur.
 */

const { mediaUpstreamUrl } = require("./publicScrub");

const MAX_BYTES = 2 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8000;
const CACHE_OK = {
  browser: "public, max-age=604800, stale-while-revalidate=2592000",
  cdn: "public, max-age=31536000, stale-while-revalidate=2592000"
};
const CACHE_MISSING = "public, max-age=86400";

function setCache(res, browser, cdn = browser) {
  res.setHeader("Cache-Control", browser);
  res.setHeader("CDN-Cache-Control", cdn);
  res.setHeader("Vercel-CDN-Cache-Control", cdn);
}

function finish(res, status, cache, body = "") {
  res.statusCode = status;
  if (cache) setCache(res, cache);
  else setCache(res, "no-store");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(body);
}

function normalizedImageType(value, upstreamUrl) {
  const type = String(value || "").split(";")[0].trim().toLowerCase();
  if (upstreamUrl.endsWith(".svg")) return type === "image/svg+xml" || type === "text/xml" || type === "application/xml" || type === "" ? "image/svg+xml" : null;
  return type === "image/png" || type === "image/jpeg" || type === "image/webp" ? type : (type === "" ? "image/png" : null);
}

async function handleMedia(req, res, { fetcher = globalThis.fetch } = {}) {
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return finish(res, 405, null, "Yöntem desteklenmiyor.");
  }

  const pathname = new URL(req.url || "/", "http://localhost").pathname;
  const upstream = mediaUpstreamUrl(pathname);
  if (!upstream) return finish(res, 404, CACHE_MISSING, "Görsel bulunamadı.");

  let response;
  try {
    response = await fetcher(upstream, {
      headers: { accept: "image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });
  } catch (error) {
    return finish(res, 504, null, "Görsel şu an alınamadı.");
  }

  if (response.status === 404 || response.status === 410) return finish(res, 404, CACHE_MISSING, "Görsel bulunamadı.");
  if (!response.ok) return finish(res, 502, null, "Görsel şu an alınamadı.");

  const type = normalizedImageType(response.headers.get("content-type"), upstream);
  if (!type) return finish(res, 502, null, "Görsel şu an alınamadı.");

  const body = Buffer.from(await response.arrayBuffer());
  if (!body.length || body.length > MAX_BYTES) return finish(res, 502, null, "Görsel şu an alınamadı.");

  res.statusCode = 200;
  setCache(res, CACHE_OK.browser, CACHE_OK.cdn);
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", String(body.length));
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (type === "image/svg+xml") {
    // Vekillenen SVG içindeki olası betik ya da dış başvuru çalışmasın.
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  return res.end(method === "HEAD" ? undefined : body);
}

module.exports = { handleMedia };
