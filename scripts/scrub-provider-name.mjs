#!/usr/bin/env node
/**
 * VERİ SAĞLAYICININ TİCARİ ADINI YAYIMLANAN DOSYALARDAN TEMİZLE.
 *
 * Kural ve ifadeler tek kaynakta: services/providerName.js. Bu adım
 * son-işlem zincirinde, sayfaları yazan bütün üretici ve enjektörlerden
 * SONRA, varlık damgasından ÖNCE koşar; hangi şablon adı basmış olursa
 * olsun yayımlanan HTML/XML'de ad kalmaz.
 *
 * Kapsam:
 *   • Tüm .html ve .xml dosyaları (kod klasörleri hariç).
 *   • data/ ve public/data/ altındaki JSON'ların YALNIZCA görünen metin
 *     alanları (bkz. DISPLAY_KEYS). Kimlik/mantık alanlarına dokunulmaz.
 *
 * Idempotent. `--check` yazmaz; ad kalan dosya varsa çıkış kodu 1.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { hasProviderName, scrubHtmlDocument, scrubDisplayFields } = require("../services/providerName.js");

const root = process.cwd();
const CHECK_ONLY = process.argv.includes("--check");

// Kaynak kod ve iç belgeler sayfa değil; bu klasörlerdeki metinler derleme
// girdisi ya da test fikstürü.
const SKIP_DIRS = new Set([
  ".git", "node_modules", ".github", ".claude", ".vercel", "scripts", "tests", "docs",
  "services", "server", "supabase", "api", "lib", "editorial", "work", "outputs", "locales"
]);

function* walk(dir, depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) && (depth === 0 || entry.name === "node_modules" || entry.name === ".git")) continue;
      yield* walk(path.join(dir, entry.name), depth + 1);
    } else if (entry.isFile()) {
      yield path.join(dir, entry.name);
    }
  }
}

function isDataJson(relative) {
  return /\.json$/i.test(relative) && /^(?:public\/)?data\//.test(relative);
}

let scanned = 0;
let changed = 0;
const remaining = [];

for (const file of walk(root)) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  const isPage = /\.(?:html|xml)$/i.test(relative);
  const isJson = isDataJson(relative);
  if (!isPage && !isJson) continue;
  scanned += 1;
  const before = fs.readFileSync(file, "utf8");
  if (!hasProviderName(before)) continue;

  let after = before;
  if (isPage) {
    after = scrubHtmlDocument(before);
  } else {
    try {
      const parsed = JSON.parse(before);
      const next = scrubDisplayFields(parsed);
      if (next !== parsed) {
        const indent = /^\{\n( +)"/.exec(before);
        after = JSON.stringify(next, null, indent ? indent[1].length : (before.includes("\n") ? 2 : 0)) + (before.endsWith("\n") ? "\n" : "");
      }
    } catch {
      continue;
    }
  }

  if (after === before) continue;
  if (CHECK_ONLY) {
    remaining.push(relative);
    continue;
  }
  fs.writeFileSync(file, after, "utf8");
  changed += 1;
}

if (CHECK_ONLY) {
  if (remaining.length) {
    console.error(`provider-name: ${remaining.length} yayımlanan dosyada sağlayıcı adı var:`);
    for (const file of remaining.slice(0, 20)) console.error(`  ${file}`);
    process.exit(1);
  }
  console.log(`provider-name: ${scanned} dosya tarandı, sağlayıcı adı yok.`);
} else {
  console.log(`provider-name: ${scanned} dosya tarandı, ${changed} dosyada sağlayıcı adı nötr künyeyle değiştirildi.`);
}
