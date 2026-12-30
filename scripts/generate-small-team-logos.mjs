#!/usr/bin/env node
/**
 * Küçük gösterilen takım logoları için 88px WebP üretir.
 *
 * Kaynak PNG ~150px / ~70–90 KB ve Vercel `/media/football/*` rewrite ile
 * api-sports'tan vekilleniyor. Ana sayfa ve şeritler bunları 22–28 px
 * gösteriyor. Vercel Image Optimization kullanılmaz.
 *
 *   node scripts/generate-small-team-logos.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SMALL_TEAM_LOGO_DIR, teamLogoId } from "./lib/smallTeamLogo.mjs";

const root = process.cwd();
const outDir = path.join(root, SMALL_TEAM_LOGO_DIR);
const SIZE = 88;
const CONCURRENCY = 8;
const SKIP_DIRS = new Set([
  ".git", "node_modules", "public", "outputs", "work", "veri", "data",
  "scripts", "services", "server", "docs", "tests", "supabase"
]);
const LOGO_IN_TEXT = /(?:\/medya\/takim\/|\/media\/football\/teams\/|media\.api-sports\.io\/football\/teams\/)(\d+)\.png/gi;

function collectIds() {
  const ids = new Set();
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) stack.push(abs);
        continue;
      }
      if (!/\.(?:html|js)$/i.test(entry.name)) continue;
      let text;
      try { text = fs.readFileSync(abs, "utf8"); } catch { continue; }
      for (const match of text.matchAll(LOGO_IN_TEXT)) ids.add(match[1]);
      const id = teamLogoId(entry.name);
      if (id) ids.add(id);
    }
  }
  const teamsFile = path.join(root, "data", "teams.json");
  try {
    const teams = JSON.parse(fs.readFileSync(teamsFile, "utf8"));
    for (const team of Array.isArray(teams) ? teams : []) {
      const id = String(team && (team.providerId || team.id) || "").trim();
      if (/^\d+$/.test(id)) ids.add(id);
      const fromLogo = teamLogoId(team && team.logo);
      if (fromLogo) ids.add(fromLogo);
    }
  } catch { /* takım listesi yoksa HTML taraması yeter */ }
  return [...ids].sort((a, b) => Number(a) - Number(b));
}

async function loadSharp() {
  try {
    const mod = await import("sharp");
    return mod.default;
  } catch (error) {
    console.warn(`[team-logos] sharp yüklenemedi, küçük logo üretilmedi: ${error.message}`);
    return null;
  }
}

async function downloadPng(id) {
  const url = `https://media.api-sports.io/football/teams/${id}.png`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function writeLogo(sharp, id) {
  const target = path.join(outDir, `${id}.webp`);
  if (fs.existsSync(target) && fs.statSync(target).size > 0) return "kept";
  const png = await downloadPng(id);
  const webp = await sharp(png).resize(SIZE, SIZE, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
  fs.writeFileSync(target, webp);
  return "wrote";
}

async function runPool(items, worker) {
  let index = 0;
  const results = [];
  async function next() {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      results.push(await worker(current));
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, next));
  return results;
}

async function main() {
  const sharp = await loadSharp();
  if (!sharp) return;
  const ids = collectIds();
  fs.mkdirSync(outDir, { recursive: true });
  let wrote = 0;
  let kept = 0;
  let failed = 0;
  await runPool(ids, async (id) => {
    try {
      const result = await writeLogo(sharp, id);
      if (result === "wrote") wrote += 1;
      else kept += 1;
    } catch (error) {
      failed += 1;
      console.warn(`[team-logos] ${id}: ${error.message}`);
    }
  });
  console.log(`[team-logos] ${ids.length} kimlik · yazılan ${wrote} · duran ${kept} · hata ${failed}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.warn(`[team-logos] üretim atlandı: ${error.message}`);
  });
}
