#!/usr/bin/env node
/**
 * 48 px ve altındaki takım logolarını derlemede üretilmiş WebP'ye çevirir.
 * Dosya yoksa özgün PNG adresi kalır.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SMALL_TEAM_LOGO_DIR, SMALL_TEAM_LOGO_MAX_PX, smallTeamLogoPath, teamLogoId } from "./lib/smallTeamLogo.mjs";

const SKIP_DIRS = new Set([
  ".git", "node_modules", "public", "outputs", "work", "veri", "data",
  "scripts", "services", "server", "docs", "tests", "supabase"
]);

function logoExists(id) {
  return fs.existsSync(path.join(process.cwd(), SMALL_TEAM_LOGO_DIR, `${id}.webp`));
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  return match ? match[1] : "";
}

export function rewriteLogoHtml(html) {
  return String(html).replace(/<img\b[^>]*>/gi, (tag) => {
    const src = attr(tag, "src");
    const id = teamLogoId(src);
    if (!id || !logoExists(id)) return tag;
    const width = Number(attr(tag, "width"));
    const height = Number(attr(tag, "height"));
    const size = Math.max(Number.isFinite(width) ? width : 0, Number.isFinite(height) ? height : 0);
    if (!size || size > SMALL_TEAM_LOGO_MAX_PX) return tag;
    const next = smallTeamLogoPath(id);
    let out = tag.replace(src, next);
    if (!/\bonerror=/i.test(out)) {
      out = out.replace(/<img\b/i, `<img onerror="this.onerror=null;this.src='${src}'"`);
    } else if (!out.includes("data-full-logo")) {
      out = out.replace(/<img\b/i, `<img data-full-logo="${src}"`);
      out = out.replace(/\bonerror=(["'])(.*?)\1/i, (full, quote, handler) => {
        return `onerror=${quote}if(!this.dataset.fb){this.dataset.fb=1;this.src=this.dataset.fullLogo||this.src;}else{${handler}}${quote}`;
      });
    }
    return out;
  });
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(abs, files);
    } else if (entry.name.endsWith(".html")) {
      files.push(abs);
    }
  }
  return files;
}

function main() {
  let changed = 0;
  for (const file of walk(process.cwd())) {
    const before = fs.readFileSync(file, "utf8");
    const after = rewriteLogoHtml(before);
    if (after !== before) {
      fs.writeFileSync(file, after);
      changed += 1;
    }
  }
  console.log(`[team-logos] ${changed} HTML dosyasında küçük logo adresi güncellendi.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
