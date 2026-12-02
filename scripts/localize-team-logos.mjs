#!/usr/bin/env node
/**
 * Son adım: üretilmiş tüm HTML'de (TR + EN, public/ kopyaları dahil) kulüp ve
 * lig logolarını, dosyası depoda olanlar için /assets/logos/... yoluna çevirir.
 * Vercel derlemesinde (VERCEL=1) istemcinin okuduğu data/*.json kopyaları da
 * çevrilir; yerel/CI çalıştırmasında kaynak veri dosyalarına dokunulmaz.
 * Kurallar: services/teamLogos.js.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { localizeLogoUrls } = require("../services/teamLogos.js");
const root = process.cwd();
const SKIP = new Set(["node_modules", "outputs", "tests", "scripts", "docs", "supabase", "server", "services", "api", "lib"]);

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dir === root && SKIP.has(entry.name)) continue;
      yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

let changed = 0;
for (const file of walk(root)) {
  const rel = path.relative(root, file).split(path.sep).join("/");
  const html = rel.endsWith(".html");
  const servedJson = Boolean(process.env.VERCEL) && /^(?:public\/)?data\/[^/]+\.json$/.test(rel);
  if (!html && !servedJson) continue;
  const before = fs.readFileSync(file, "utf8");
  if (before.indexOf("api-sports.io/football/") === -1) continue;
  const after = localizeLogoUrls(before);
  if (after === before) continue;
  fs.writeFileSync(file, after);
  changed += 1;
}
console.log(`[team-logos] ${changed} dosyada logolar /assets/logos yoluna çevrildi.`);
