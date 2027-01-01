#!/usr/bin/env node
/**
 * YAYIN ÇIKTISINDA VERİ KAYNAĞINI GİZLE — YALNIZCA VERCEL DERLEMESİNDE.
 *
 * Ziyaretçiye giden statik çıktının (HTML, istemci JS/CSS, sitemap, manifest
 * …) hiçbir yerinde veri sağlayıcısının adı, adresi ya da görsel sunucusu
 * görünmesin diye derlemenin EN SONUNDA, minify-served-assets'ten sonra
 * çalışır. Dönüşümün kendisi server/publicScrub.js'te; /api/* yanıtları da
 * aynı dönüşümden geçer (server/publicResponse.js), böylece istemci kodu ile
 * veri yayında aynı nötr adları taşır.
 *
 * Ne yapar:
 *   1. Kökteki ve sayfa klasörlerindeki metin dosyalarını yerinde dönüştürür.
 *      İç klasörler (scripts/, services/, server/, docs/ …) ve `data/`
 *      DOKUNULMAZ: işlevler ve cron motoru onları ham hâliyle okur.
 *   2. `data/` klasörünün nötrleştirilmiş kopyasını `veri/` altına yazar.
 *      Tarayıcılar `/data/*` yerine `/veri/*` alır (istemci kodundaki
 *      `/data/` başvuruları 1. adımda `/veri/`ye çevrilir; doğrudan gelen
 *      tarayıcı istekleri vercel.json'daki yönlendirmeyle `/veri/`ye düşer).
 *   3. İçeriği değişen kök varlıkların (`app.js?v=…`) sürüm damgasını
 *      yeniler; "immutable" önbellekteki eski sürüm yeni veriyle buluşmasın.
 *   4. Denetler: dönüşümden sonra yayın çıktısında ad kalırsa derleme DÜŞER.
 *
 * Kaynak dosyalar DEĞİŞMEZ: saatlik GitHub Actions güncellemesi `VERCEL`
 * tanımsız koşar, dönüştürülmüş dosyayı depoya yazmaz; depodaki kaynak ve
 * ona bakan testler aynı kalır (minify-served-assets ile aynı sözleşme).
 *
 *   node scripts/scrub-public-output.mjs [--force] [--root=<dizin>] [--audit-only]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const scrub = require("../server/publicScrub.js");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Yayında sunulmayan (vercel.json 404'e yönlendirir) ya da ham kalması gereken klasörler. */
export const INTERNAL_TOP_DIRS = Object.freeze([
  "scripts", "services", "server", "lib", "api", "docs", "tests", "supabase",
  "components", "marketing", "editorial"
]);
/** Hiç taranmayan klasörler: araç dizinleri, ham veri, tarayıcıların yönlendirildiği kopya. */
const SKIP_TOP_DIRS = new Set([
  ...INTERNAL_TOP_DIRS,
  "data", "public", "veri", "node_modules", "work", "outputs", "mobile",
  ".git", ".github", ".claude", ".cron", ".vercel", ".agents", ".codex", ".pnpm-store"
]);
/** Kökte olup yayında sunulmayan dosyalar (vercel.json 404'e yönlendirir). */
export const INTERNAL_ROOT_FILES = Object.freeze([
  "package.json", "package-lock.json", "tsconfig.json", "vercel.json", "DEPLOYMENT.md"
]);
const TEXT_EXTENSIONS = new Set([
  ".html", ".htm", ".js", ".mjs", ".cjs", ".css", ".json", ".xml", ".txt",
  ".webmanifest", ".svg", ".md", ".map", ".rss", ".atom", ".csv", ".ics"
]);
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

function isTextFile(name) {
  return TEXT_EXTENSIONS.has(path.extname(name).toLowerCase());
}

function readText(file) {
  try {
    return strictUtf8.decode(fs.readFileSync(file));
  } catch {
    return null; // ikili ya da UTF-8 olmayan dosya: dokunulmaz
  }
}

function* walkServed(root) {
  const stack = [""];
  while (stack.length) {
    const rel = stack.pop();
    const abs = path.join(root, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!rel && (SKIP_TOP_DIRS.has(entry.name) || entry.name.startsWith("."))) continue;
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        stack.push(childRel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!rel && (INTERNAL_ROOT_FILES.includes(entry.name) || entry.name.startsWith("."))) continue;
      yield childRel;
    }
  }
}

function* walkAll(dir, base = "") {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkAll(abs, rel);
    else if (entry.isFile()) yield rel;
  }
}

function stampOf(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 8);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function optionsFor(rel, text) {
  const ext = path.extname(rel).toLowerCase();
  const html = ext === ".html" || ext === ".htm";
  return { html, locale: html ? scrub.htmlLocale(text, rel) : (/^en\//.test(rel) ? "en" : "tr") };
}

/**
 * @returns {{ files: number, changed: number, veri: number, restamped: string[], leaks: Array<{file: string, samples: string[]}>, ms: number }}
 */
export function scrubPublicOutput({ root = repoRoot, auditOnly = false, log = console.log } = {}) {
  const started = Date.now();
  const report = { files: 0, changed: 0, veri: 0, restamped: [], leaks: [], ms: 0 };

  if (!auditOnly) {
    // 1a. Kök varlıklar önce: yeni damgaları HTML dönüşümünde kullanacağız.
    const restamp = new Map();
    for (const name of fs.readdirSync(root)) {
      if (!/\.(?:js|css)$/.test(name) || INTERNAL_ROOT_FILES.includes(name)) continue;
      const file = path.join(root, name);
      if (!fs.statSync(file).isFile()) continue;
      const text = readText(file);
      if (text == null) continue;
      let next = scrub.scrubText(text, optionsFor(name, text));
      // Service worker sürüm etiketi: eski (ham) API ve sayfa anlık
      // görüntülerini tutan önbellekler bir kez boşalsın.
      if (name === "sw.js") next = next.replace(/(const SW_VERSION = ")([^"]+)(";)/, "$1$2-vm$3");
      if (next !== text) {
        fs.writeFileSync(file, next);
        restamp.set(name, stampOf(next));
        report.changed += 1;
      }
    }
    report.restamped = [...restamp.keys()].sort();
    const stampRules = [...restamp].map(([name, stamp]) => [
      new RegExp(`(?<![\\w.-])${escapeRegExp(name)}\\?v=[0-9a-f]{8}\\b`, "g"),
      `${name}?v=${stamp}`
    ]);

    // 1b. Sayfalar ve diğer yayın dosyaları.
    for (const rel of walkServed(root)) {
      if (!isTextFile(rel)) continue;
      if (!rel.includes("/") && /\.(?:js|css)$/.test(rel)) { report.files += 1; continue; }
      const file = path.join(root, rel);
      const text = readText(file);
      if (text == null) continue;
      report.files += 1;
      let next = scrub.scrubText(text, optionsFor(rel, text));
      for (const [pattern, replacement] of stampRules) {
        if (next.includes("?v=")) next = next.replace(pattern, replacement);
      }
      if (next !== text) {
        fs.writeFileSync(file, next);
        report.changed += 1;
      }
    }

    // 2. data/ → veri/ (nötr kopya). Ham data/ yerinde kalır.
    const dataDir = path.join(root, "data");
    const veriDir = path.join(root, "veri");
    fs.rmSync(veriDir, { recursive: true, force: true });
    for (const rel of walkAll(dataDir)) {
      const source = path.join(dataDir, rel);
      const target = path.join(veriDir, scrub.scrubPath(rel));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const text = isTextFile(rel) ? readText(source) : null;
      if (text == null) fs.copyFileSync(source, target);
      else fs.writeFileSync(target, scrub.scrubText(text, { locale: "tr" }));
      report.veri += 1;
    }
  }

  // 3. Denetim: yayın çıktısında ad, sağlayıcı adresi ya da kaynak haritası kalmamalı.
  const auditTargets = [...walkServed(root)].map((rel) => rel);
  for (const rel of walkAll(path.join(root, "veri"))) auditTargets.push(`veri/${rel}`);
  for (const rel of auditTargets) {
    if (rel.endsWith(".map")) {
      report.leaks.push({ file: rel, samples: ["kaynak haritası yayında olmamalı"] });
      continue;
    }
    if (!isTextFile(rel)) continue;
    if (scrub.containsSourceName(rel)) {
      report.leaks.push({ file: rel, samples: ["dosya adı"] });
      continue;
    }
    const text = readText(path.join(root, rel));
    if (text == null) continue;
    if (scrub.containsSourceName(text)) {
      report.leaks.push({ file: rel, samples: scrub.findSourceNames(text, 2) });
    } else if (/\.m?js$/.test(rel) && /[#@]\s*sourceMappingURL=/.test(text)) {
      report.leaks.push({ file: rel, samples: ["sourceMappingURL"] });
    }
  }

  report.ms = Date.now() - started;
  log(`scrub-public-output: ${report.files} yayın dosyası tarandı, ${report.changed} dosya nötrleştirildi, ` +
    `${report.veri} veri kopyası yazıldı, ${report.restamped.length} varlık yeniden damgalandı (${report.ms} ms).`);
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const force = process.argv.includes("--force");
  const auditOnly = process.argv.includes("--audit-only");
  const rootArg = process.argv.find((arg) => arg.startsWith("--root="));
  if (!process.env.VERCEL && !force && !rootArg && !auditOnly) {
    console.log("scrub-public-output: Vercel derlemesi değil; atlandı (--force ya da --root=<kopya> ile zorla).");
  } else {
    const report = scrubPublicOutput({ root: rootArg ? path.resolve(rootArg.slice(7)) : repoRoot, auditOnly });
    if (report.leaks.length) {
      console.error(`scrub-public-output: yayın çıktısında ${report.leaks.length} dosyada veri kaynağı izi kaldı:`);
      for (const leak of report.leaks.slice(0, 25)) console.error(`  - ${leak.file}: ${leak.samples.join(" | ")}`);
      process.exitCode = 1;
    }
  }
}
