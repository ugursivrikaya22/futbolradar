/**
 * Yayınlanan HTML'den sağlayıcı adını ve eski medya adresini siler.
 * Idempotent. `public/data/news-ticker.json` dosyasına dokunmaz.
 */
import fs from "node:fs";
import path from "node:path";
import { stripProviderFromHtml, containsProviderName } from "./lib/providerSurface.mjs";

const root = process.cwd();
const SKIP_DIRS = new Set(["node_modules", ".git", ".vercel", "work", "outputs", "scripts", "services", "server", "tests", "api"]);

function collect(dir, found) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, found);
    else if (entry.name.endsWith(".html")) found.push(full);
  }
}

const files = [];
collect(root, files);
let updated = 0;
let dirty = 0;
for (const file of files) {
  const original = fs.readFileSync(file, "utf8");
  if (!containsProviderName(original)) continue;
  const next = stripProviderFromHtml(original);
  if (next !== original) {
    fs.writeFileSync(file, next);
    updated += 1;
  }
  if (containsProviderName(next)) dirty += 1;
}
console.log(`provider-surface: ${updated} html updated, ${dirty} still contain a provider token`);
if (dirty) process.exitCode = 1;
