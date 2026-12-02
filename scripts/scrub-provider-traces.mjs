#!/usr/bin/env node
/**
 * VERİ SAĞLAYICISI İZİ TEMİZLİĞİ — yayımlanan dosyalarda ücretli maç verisi
 * sağlayıcısının adı ve alan adı görünmez.
 *
 * Derleme sonunda (postbuild, marka metninden sonra, doğrulamadan önce)
 * çalışır ve SADECE yayımlanacak çıktıyı değiştirir:
 *
 *   1. Kulüp arması ve oyuncu fotoğrafı adresleri sitenin kendi yoluna
 *      taşınır: https://media.api-sports.io/football/… → /media/football/…
 *      (vercel.json bu yolu görsel sunucusuna aktarır; görsel aynı kalır).
 *      HTML, sunulan JS ve public/data/*.json dosyalarında.
 *   2. Görsel sunucusuna preconnect / dns-prefetch etiketleri kaldırılır.
 *   3. Sağlayıcının belge sitesine giden bağlantılar düz metne iner.
 *   4. Görünen metindeki sağlayıcı adı "FutbolRadar" veri katmanı adıyla
 *      değiştirilir. Satır içi betiklerde küçük harfli iç değerlere
 *      ("api-football" kaynak kodu) DOKUNULMAZ: istemci mantığı onları okur.
 *
 * Kullanım: node scripts/scrub-provider-traces.mjs [--check]
 *   --check  dosya yazmaz; iz kalan dosya sayısını yazar, varsa çıkış 1.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const CHECK = process.argv.includes("--check");
const SKIP_DIRS = new Set(["node_modules", ".git", ".github", "docs", "tests", "scripts", "services", "server", "api", "lib", "supabase", "editorial", "marketing", "outputs", ".vercel"]);
const MEDIA_RE = /https?:\/\/media\.api-sports\.io\/football\//g;
const MEDIA_LOCAL = "/media/football/";
const MEDIA_TEST = /https?:\/\/media\.api-sports\.io\//;

export function scrubMedia(text) {
  return String(text).replace(MEDIA_RE, MEDIA_LOCAL);
}

const PHRASES = [
  [/API-Football · FutbolRadar Player Data Layer/g, "FutbolRadar Player Data Layer"],
  [/FutbolRadar Player Data Layer · API-Football/g, "FutbolRadar Player Data Layer"],
  [/FutbolRadar \/ API-Football/g, "FutbolRadar"],
  [/Veri kaynağı: API-Football kadro uç noktasından/g, "Veri kaynağı: resmî kadro listesinden"],
  [/API-Football kadro uç noktasından/g, "Resmî kadro listesinden"],
  [/API-Football kadro verisinden/g, "resmî kadro verisinden"],
  [/\(API-Football kaynaklı, /g, "("],
  [/API-Football kaynaklı /g, ""],
  [/API-Football(?:&#0?39;|&#x27;|')s /g, "the data provider's "],
  [/API-Football \/(?:standings|players\/squads|fixtures)/g, "FutbolRadar"],
  [/API-Football sağlayıcısından/g, "veri sağlayıcısından"],
  [/API-Football/g, "FutbolRadar"],
  [/API Football/g, "FutbolRadar"]
];

/** Görünen metin ve öznitelikler (betik dışı). */
function scrubMarkup(text) {
  let out = text
    .replace(/<link\b[^>]*href="https?:\/\/media\.api-sports\.io\/?"[^>]*>\s*/gi, "")
    .replace(/<a\b[^>]*href="https?:\/\/[^"\/]*api-(?:football\.com|sports\.io)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, "$1")
    .replace(/data-source="api-football-/g, 'data-source="provider-')
    .replace(/data-source="api-football"/g, 'data-source="provider"');
  for (const [pattern, value] of PHRASES) out = out.replace(pattern, value);
  // Metin düğümündeki küçük harfli kaynak kodu ("Kaynak: api-football").
  return out.replace(/>([^<]+)</g, (match, text) => `>${text.replace(/api-football/gi, "FutbolRadar")}<`);
}

/** HTML: betik bloklarına yalnızca büyük harfli görünen ad + görsel adresi uygulanır. */
export function scrubHtml(html) {
  const parts = String(html).split(/(<script\b[\s\S]*?<\/script>)/gi);
  return scrubMedia(parts.map((part, index) => {
    if (index % 2 === 0) return scrubMarkup(part);
    const isLd = /^<script[^>]*type="application\/ld\+json"/i.test(part);
    let out = part;
    for (const [pattern, value] of PHRASES) out = out.replace(pattern, value);
    if (isLd) out = out.replace(/api-football/gi, "FutbolRadar");
    return out;
  }).join(""));
}

export function hasTrace(text, kind) {
  const visible = kind === "html" ? String(text).replace(/<script\b(?![^>]*ld\+json)[\s\S]*?<\/script>/gi, "") : "";
  return MEDIA_TEST.test(text) || (kind === "html" && /api-football|api-sports|API Football/i.test(visible));
}

function* walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(name) && dir === root) continue;
    if (name === "node_modules" || name === ".git") continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) yield* walk(full);
    else yield full;
  }
}

function main() {
  let changed = 0;
  let remaining = 0;
  let scanned = 0;
  for (const file of walk(root)) {
    const rel = path.relative(root, file);
    let kind = null;
    if (rel.endsWith(".html")) kind = "html";
    else if (/^[^/]+\.js$/.test(rel) || /^public\/[^/]+\.js$/.test(rel)) kind = "js";
    else if (/^public\/data\/.+\.json$/.test(rel)) kind = "json";
    if (!kind || rel === "sw.js" || rel === "public/sw.js") continue;
    scanned += 1;
    const before = fs.readFileSync(file, "utf8");
    if (!/api-football|api-sports|API Football/i.test(before)) continue;
    const after = kind === "html" ? scrubHtml(before) : scrubMedia(before);
    if (CHECK) {
      if (hasTrace(before, kind)) remaining += 1;
      continue;
    }
    if (after !== before) {
      fs.writeFileSync(file, after, "utf8");
      changed += 1;
    }
    if (hasTrace(after, kind)) remaining += 1;
  }
  console.log(`[scrub-provider-traces] taranan ${scanned}, ${CHECK ? "iz taşıyan" : `temizlenen ${changed}, iz kalan`} ${remaining}`);
  if (CHECK && remaining) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
