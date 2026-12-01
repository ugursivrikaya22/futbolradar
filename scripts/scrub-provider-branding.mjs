#!/usr/bin/env node
/**
 * SON ADIM: SAĞLAYICI MARKASINI KULLANICIDAN GİZLE.
 *
 * Tüm üretilmiş HTML sayfalarında (TR + EN, public/ kopyaları dahil):
 *   - kulüp/lig logoları sağlayıcı CDN'i yerine /assets/logos/... yolundan,
 *   - "Veri: API-Football", "Source: API-Football" gibi künyeler kaldırılır,
 *   - cümle içindeki sağlayıcı adı nötr ifadeye çevrilir.
 * Kurallar: services/providerBranding.js. Bekçi: scripts/test-provider-branding.mjs.
 *
 * Vercel derlemesinde (VERCEL=1) istemcinin doğrudan okuduğu data/*.json
 * dosyalarındaki logo adresleri de yerelleştirilir. Yerel/CI çalıştırmasında
 * kaynak veri dosyalarına dokunulmaz.
 *
 *   node scripts/scrub-provider-branding.mjs [--check]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { neutralizeProviderHtml, localizeProviderMediaUrl, findVisibleProviderMentions } = require("../services/providerBranding.js");

const root = process.cwd();
const checkOnly = process.argv.includes("--check");
const SKIP_DIRS = new Set(["node_modules", ".git", ".vercel", "outputs", "tests", "scripts", "docs", "supabase", "server", "services", "api", "lib"]);
const PATTERN = /api[-‑ ]?football|api-sports/i;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) && dir === root) continue;
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      yield* walk(path.join(dir, entry.name));
    } else {
      yield path.join(dir, entry.name);
    }
  }
}

let scanned = 0;
let changed = 0;
const leftovers = [];
for (const file of walk(root)) {
  const isHtml = file.endsWith(".html");
  const isServedJson = process.env.VERCEL && file.endsWith(".json")
    && /^(?:public\/)?data\//.test(path.relative(root, file).split(path.sep).join("/"));
  if (!isHtml && !isServedJson) continue;
  const before = fs.readFileSync(file, "utf8");
  scanned += 1;
  if (!PATTERN.test(before)) continue;
  const after = isHtml ? neutralizeProviderHtml(before) : localizeProviderMediaUrl(before);
  if (isHtml) {
    const left = findVisibleProviderMentions(after);
    if (left.length) leftovers.push({ file: path.relative(root, file), sample: left[0] });
  }
  if (after === before) continue;
  changed += 1;
  if (!checkOnly) fs.writeFileSync(file, after);
}

console.log(`[provider-branding] ${scanned} dosya tarandı; ${changed} dosya ${checkOnly ? "değişecek" : "güncellendi"}.`);
if (leftovers.length) {
  console.error(`[provider-branding] ${leftovers.length} sayfada görünür sağlayıcı izi kaldı:`);
  for (const item of leftovers.slice(0, 20)) console.error(`  - ${item.file}: ${item.sample}`);
  process.exit(1);
}
