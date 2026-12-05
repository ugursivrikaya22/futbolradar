"use strict";
/**
 * KULÜP VE LİG LOGOLARI KENDİ /assets KLASÖRÜMÜZDEN.
 *
 * Logolar sağlayıcı CDN'inde (media.api-sports.io) duruyordu. Takip edilen
 * liglerin kulüp logoları depoda: assets/logos/teams/<id>.png (96 px).
 * Bir logo adresi YALNIZCA dosyası depoda varsa /assets/logos/... yoluna
 * çevrilir; olmayan kimlik özgün adresiyle kalır (yerel yol 404 verirdi).
 * vercel.json ayrıca /assets/logos/... için yedek bir yeniden yazma taşır.
 *
 * Uygulama: son derleme adımı scripts/localize-team-logos.mjs (HTML) ve
 * api/_utils.js sendJson (API yanıtları). Bekçi: scripts/test-team-logos.mjs.
 */
const fs = require("node:fs");
const path = require("node:path");

// Sağlayıcı adresi ya da sitenin görsel vekil yolu (/media/football/…, vercel.json).
const MEDIA_LOGO = /(?:https?:\/\/media(?:-\d+)?\.api-sports\.io|\/media)\/football\/(teams|leagues)\/(\d+)\.png/g;
let cache = null;

function localLogos() {
  if (cache) return cache;
  const set = new Set();
  for (const kind of ["teams", "leagues"]) {
    try {
      for (const name of fs.readdirSync(path.join(__dirname, "..", "assets", "logos", kind))) {
        const m = /^(\d+)\.png$/.exec(name);
        if (m) set.add(`${kind}/${m[1]}`);
      }
    } catch {
      // Klasör yoksa yerel logo da yoktur.
    }
  }
  cache = set;
  return set;
}

function localizeLogoUrls(value) {
  if (typeof value !== "string" || value.indexOf("/football/") === -1) return value;
  const local = localLogos();
  return value.replace(MEDIA_LOGO, (all, kind, id) => (local.has(`${kind}/${id}`) ? `/assets/logos/${kind}/${id}.png` : all));
}

function localizeLogoUrlsDeep(value, depth = 0) {
  if (depth > 40) return value;
  if (typeof value === "string") return localizeLogoUrls(value);
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const out = localizeLogoUrlsDeep(item, depth + 1);
      if (out !== item) changed = true;
      return out;
    });
    return changed ? next : value;
  }
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    let next = null;
    for (const [key, item] of Object.entries(value)) {
      const out = localizeLogoUrlsDeep(item, depth + 1);
      if (out !== item) {
        if (!next) next = { ...value };
        next[key] = out;
      }
    }
    return next || value;
  }
  return value;
}

module.exports = { localLogos, localizeLogoUrls, localizeLogoUrlsDeep };
