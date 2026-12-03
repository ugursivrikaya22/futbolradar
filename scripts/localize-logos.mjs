#!/usr/bin/env node
/**
 * Son işlem zincirinde (scripts/lib/postprocessChain.mjs) HTML, istemci JS ve /data JSON dosyalarındaki
 * `media.api-sports.io` arma ve bayrak adreslerini sitenin kendi yoluna
 * (/assets/logos/...) çevirir. Kural: services/localLogos.js.
 * Oyuncu fotoğraflarına dokunulmaz.
 *
 *   node scripts/localize-logos.mjs          → yazar
 *   node scripts/localize-logos.mjs --check  → yalnızca sayar, kalan varsa 1 ile çıkar
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { localizeLogoUrls } = require("../services/localLogos.js");

const root = process.cwd();
const CHECK = process.argv.includes("--check");
// Sunucu kodu (api/, server/, services/) çalışma anında çevirir; betikler ve testler sunulmaz.
const SKIP = new Set(["node_modules", ".git", ".vercel", "outputs", "docs", "tests", "scripts", "api", "server", "services", "supabase", "lib"]);
const EXT = new Set([".html", ".js", ".json", ".xml", ".webmanifest"]);

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (entry.isFile() && EXT.has(path.extname(entry.name))) yield full;
  }
}

let scanned = 0;
let changed = 0;
for (const file of files(root)) {
  if (path.dirname(file) === root && /^(package(-lock)?|tsconfig|vercel)\.json$/.test(path.basename(file))) continue;
  scanned += 1;
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes("media.api-sports.io")) continue;
  const next = localizeLogoUrls(text);
  if (next === text) continue;
  changed += 1;
  if (!CHECK) fs.writeFileSync(file, next);
}
console.log(`localize-logos: ${scanned} dosya tarandı, ${changed} dosyada arma adresi ${CHECK ? "çevrilmeyi bekliyor" : "yerel yola çevrildi"}.`);
if (CHECK && changed) process.exitCode = 1;
