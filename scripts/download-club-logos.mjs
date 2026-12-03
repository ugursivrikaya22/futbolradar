#!/usr/bin/env node
/**
 * KULÜP / LİG ARMALARI VE BAYRAKLAR — YEREL KOPYA.
 *
 * Sayfalar armaları `media.api-sports.io` adresinden çekiyordu. Bu betik
 * depoda geçen her arma adresini bulur, görseli bir kez indirir ve
 * `assets/logos/` altına küçültülmüş WebP olarak yazar (bayraklar SVG olarak
 * aynen saklanır). Ücretli API uç noktası ÇAĞRILMAZ: yalnızca herkese açık
 * görsel CDN'i (media.api-sports.io) okunur, ve zaten inmiş dosya atlanır.
 *
 * Çıktı:
 *   assets/logos/football/teams/<id>.webp     (128 px)
 *   assets/logos/football/leagues/<id>.webp   (128 px)
 *   assets/logos/flags/<kod>.svg
 *
 * Kullanım: FUTBOLRADAR_IMAGE_CDN_REQUESTS=enabled NODE_USE_ENV_PROXY=1 node scripts/download-club-logos.mjs [--concurrency=8]
 * (vekil sunucu arkasında NODE_USE_ENV_PROXY gerekir). Yerelde olmayan arma
 * vercel.json geri düşüşüyle yine aynı yoldan sunulur.
 * Gerekenler: ImageMagick `convert` (PNG → WebP).
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ENV_NAMES, externalSourceEnabled } = require("../services/externalSources.js");

// Görsel CDN'ine istek de dış kaynak anahtarından geçer (services/externalSources.js).
if (!externalSourceEnabled("imageCdn")) {
  console.error(`[logos] görsel CDN istekleri kapalı. Bilerek indirmek için: ${ENV_NAMES.imageCdn}=enabled NODE_USE_ENV_PROXY=1 node scripts/download-club-logos.mjs`);
  process.exit(1);
}

const root = process.cwd();
const OUT = path.join(root, "assets", "logos");
const SIZE = 128;
const concurrency = Number((process.argv.find((a) => a.startsWith("--concurrency=")) || "=8").split("=")[1]) || 8;
const URL_RE = /https:\/\/media\.api-sports\.io\/(football\/(?:teams|leagues)\/\d+\.png|flags\/[a-z0-9-]+\.svg)/g;

function collectUrls() {
  const files = execFileSync("git", ["ls-files", "*.html", "*.js", "*.mjs", "*.cjs", "*.json"], { cwd: root, maxBuffer: 1 << 28 })
    .toString().split("\n").filter(Boolean).filter((f) => !f.startsWith("node_modules/"));
  const found = new Set();
  for (const file of files) {
    let text;
    try { text = fs.readFileSync(path.join(root, file), "utf8"); } catch { continue; }
    if (!text.includes("media.api-sports.io")) continue;
    for (const match of text.matchAll(URL_RE)) found.add(match[1]);
  }
  return [...found].sort();
}

function targetFor(rel) {
  if (rel.startsWith("flags/")) return path.join(OUT, rel);
  return path.join(OUT, rel.replace(/\.png$/, ".webp"));
}

async function fetchOne(rel) {
  const target = targetFor(rel);
  if (fs.existsSync(target) && fs.statSync(target).size > 0) return "kept";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`https://media.api-sports.io/${rel}`, { headers: { "user-agent": "FutbolRadarLogoMirror/1.0" } });
      if (response.status === 404) return "missing";
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.length) throw new Error("boş yanıt");
      if (rel.startsWith("flags/")) {
        fs.writeFileSync(target, body);
      } else {
        const result = spawnSync("convert", ["-", "-resize", `${SIZE}x${SIZE}>`, "-strip", "-quality", "82", "-define", "webp:alpha-quality=90", `webp:${target}`], { input: body });
        if (result.status !== 0) throw new Error(`convert: ${String(result.stderr).slice(0, 200)}`);
      }
      return "downloaded";
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
  return `failed: ${lastError && lastError.message}`;
}

const urls = collectUrls();
console.log(`[logos] ${urls.length} adres bulundu`);
const tally = {};
const failed = [];
let next = 0;
async function worker() {
  while (next < urls.length) {
    const rel = urls[next++];
    const status = await fetchOne(rel);
    const key = status.startsWith("failed") ? "failed" : status;
    tally[key] = (tally[key] || 0) + 1;
    if (key === "failed") failed.push(`${rel} ${status}`);
    if (next % 500 === 0) console.log(`[logos] ${next}/${urls.length}`, JSON.stringify(tally));
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

console.log(`[logos] bitti`, JSON.stringify(tally));
if (failed.length) { console.log("[logos] başarısız:"); failed.slice(0, 50).forEach((line) => console.log(`  - ${line}`)); }
