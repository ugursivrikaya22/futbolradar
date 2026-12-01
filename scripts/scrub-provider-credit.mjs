#!/usr/bin/env node
/**
 * Son işlem zincirinde (scripts/lib/postprocessChain.mjs, asset-version öncesi) TR ve EN bütün
 * HTML sayfalarında okura görünen "API-Football" adını FutbolRadar yapar.
 * Kural ve sınırlar: scripts/lib/providerCredit.mjs.
 *
 *   node scripts/scrub-provider-credit.mjs          → yazar
 *   node scripts/scrub-provider-credit.mjs --check  → yalnızca sayar, kalan varsa 1 ile çıkar
 */
import fs from "node:fs";
import path from "node:path";
import { scrubProviderHtml } from "./lib/providerCredit.mjs";

const root = process.cwd();
const CHECK = process.argv.includes("--check");
const SKIP = new Set(["node_modules", ".git", ".vercel", "outputs", "docs", "tests"]);
// Yalnızca iç kullanım sayfaları (okura açık değil, indekslenmez).
const INTERNAL = new Set(["admin-updates.html", "admin-comparison-quality.html"]);

function* htmlFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(full);
    else if (entry.isFile() && entry.name.endsWith(".html")) yield full;
  }
}

let scanned = 0;
let changed = 0;
for (const file of htmlFiles(root)) {
  scanned += 1;
  if (INTERNAL.has(path.basename(file))) continue;
  const html = fs.readFileSync(file, "utf8");
  if (!/api[- ]football/i.test(html)) continue;
  const next = scrubProviderHtml(html);
  if (next === html) continue;
  changed += 1;
  if (!CHECK) fs.writeFileSync(file, next);
}

if (CHECK) {
  console.log(`provider-credit: ${scanned} sayfa tarandı, ${changed} sayfada görünen sağlayıcı adı var.`);
  if (changed) process.exitCode = 1;
} else {
  console.log(`provider-credit: ${scanned} sayfa tarandı, ${changed} sayfada sağlayıcı adı FutbolRadar yapıldı.`);
}
