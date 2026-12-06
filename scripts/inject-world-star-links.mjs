#!/usr/bin/env node
/**
 * DÜNYA YILDIZLARI — OTOMATİK İÇ BAĞLANTI.
 *
 * Maç raporlarında, maç analizlerinde ve köşe yazılarında (TR + EN) seçili
 * yıldızlardan birinin adı geçtiğinde, sayfadaki İLK geçiş oyuncunun
 * kalıcı analiz sayfasına bağlanır.
 *
 * DOKUNULMAYAN YERLER: yalnızca `<main>` gövdesindeki düz metin işlenir.
 * `<head>` (başlık, meta, JSON-LD), başlıklar (h1–h6), mevcut bağlantılar,
 * düğmeler, betikler, paylaşım blokları ve öznitelikler değişmez — sayfanın
 * URL'si, başlığı, H1'i ve yapısal verisi aynı kalır.
 *
 * İDEMPOTENT: sayfada o yıldızın sayfasına giden bir bağlantı zaten varsa
 * yeni bağlantı eklenmez; ikinci koşu sıfır değişiklik üretir.
 *
 *   node scripts/inject-world-star-links.mjs          # uygular
 *   node scripts/inject-world-star-links.mjs --check  # yalnızca sayar
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const WS = require("../services/worldStars.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Taranan klasörler; dil, bağlantının hangi sayfaya gideceğini belirler. */
export const TARGETS = [
  { dir: "mac-raporu", locale: "tr" },
  { dir: "mac", locale: "tr" },
  { dir: "mac-dosyasi", locale: "tr" },
  { dir: "kose-yazilari", locale: "tr" },
  { dir: ".", locale: "tr", pattern: /-mac-analizi\.html$/ },
  { dir: "en/match-report", locale: "en" },
  { dir: "en/match", locale: "en" },
  { dir: "en/columns", locale: "en" }
];

const SKIP_TAGS = new Set(["a", "h1", "h2", "h3", "h4", "h5", "h6", "script", "style", "button", "label", "select", "option", "textarea", "title", "noscript", "svg", "template", "time", "nav", "summary"]);
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

const stripMarks = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC");
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Yıldız başına güvenli ad biçimleri. Tek sözcüklük ad (ör. "Raphinha")
 * ancak 8+ harfse kullanılır: kısa tek ad başka oyuncuyla karışabilir.
 * Aksansız yazım da ("Kylian Mbappe") aynı oyuncuya bağlanır.
 */
export function aliasesFor(star) {
  const raw = new Set([star.name, ...(star.aliases || [])].filter(Boolean).map((s) => String(s).trim()));
  const out = new Set();
  for (const a of raw) {
    const words = a.split(/\s+/);
    if (words.length === 1 && a.length < 8) continue;
    if (words.length > 1 && words.some((w) => /^[A-ZÇĞİÖŞÜ]\.$/.test(w))) continue;
    out.add(a);
    const plain = stripMarks(a).replace(/ı/g, "i").replace(/İ/g, "I");
    if (plain !== a) out.add(plain);
  }
  return [...out].sort((x, y) => y.length - x.length);
}

export function buildMatchers(stars) {
  const entries = [];
  for (const star of stars) {
    for (const alias of aliasesFor(star)) entries.push({ id: star.id, alias });
  }
  entries.sort((a, b) => b.alias.length - a.alias.length);
  if (!entries.length) return null;
  const byAlias = new Map(entries.map((e) => [e.alias, e.id]));
  const source = `(?<![\\p{L}\\p{N}])(?:${entries.map((e) => reEscape(e.alias)).join("|")})(?![\\p{L}\\p{N}])`;
  return {
    byAlias,
    quick: new RegExp(entries.map((e) => reEscape(e.alias)).join("|"), "u"),
    source
  };
}

function hrefFor(id, locale, fileRel) {
  const target = locale === "en" ? `${WS.EN_DIR}/${id}.html` : `${WS.TR_DIR}/${id}.html`;
  const fromDir = path.posix.dirname(fileRel.split(path.sep).join("/"));
  let rel = path.posix.relative(fromDir === "." ? "" : fromDir, target);
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

/**
 * `<main>` içindeki metin düğümlerinde ilk geçişleri bağlar. Saf işlev:
 * testler doğrudan çağırır.
 */
export function linkHtml(html, { matchers, locale, fileRel }) {
  if (!matchers || !matchers.quick.test(html)) return { html, linked: [] };
  const start = html.search(/<main\b/i);
  const end = html.lastIndexOf("</main>");
  if (start < 0 || end < start) return { html, linked: [] };
  const head = html.slice(0, start);
  const main = html.slice(start, end);
  const tail = html.slice(end);

  const done = new Set();
  for (const id of new Set(matchers.byAlias.values())) {
    const dirName = locale === "en" ? "world-stars" : "dunya-yildizlari";
    if (main.includes(`${dirName}/${id}.html`)) done.add(id);
  }

  const tokens = main.split(/(<!--[\s\S]*?-->|<[^>]+>)/);
  const stack = [];
  let skipDepth = 0;
  const linked = [];
  const re = new RegExp(matchers.source, "gu");

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;
    if (tok.startsWith("<!--")) continue;
    if (tok.startsWith("<")) {
      const m = tok.match(/^<\s*(\/)?\s*([a-zA-Z][\w-]*)/);
      if (!m) continue;
      const name = m[2].toLowerCase();
      if (m[1]) {
        // Kapanış: eşleşen açılışa kadar yığından düş.
        const idx = stack.map((s) => s.name).lastIndexOf(name);
        if (idx >= 0) {
          for (let k = stack.length - 1; k >= idx; k -= 1) if (stack[k].skip) skipDepth -= 1;
          stack.length = idx;
        }
        continue;
      }
      if (VOID_TAGS.has(name) || /\/\s*>$/.test(tok)) continue;
      const cls = (tok.match(/\bclass\s*=\s*"([^"]*)"/i) || [])[1] || "";
      const skip = SKIP_TAGS.has(name) || /\bshare\b|share-block|breadcrumb|ws-autolink-off/.test(cls) || /\bdata-share\b/.test(tok);
      stack.push({ name, skip });
      if (skip) skipDepth += 1;
      continue;
    }
    if (skipDepth > 0 || !stack.length) continue;
    tokens[i] = tok.replace(re, (match) => {
      const id = matchers.byAlias.get(match);
      if (!id || done.has(id)) return match;
      done.add(id);
      linked.push(id);
      return `<a class="ws-autolink" href="${hrefFor(id, locale, fileRel)}">${match}</a>`;
    });
  }
  if (!linked.length) return { html, linked };
  return { html: head + tokens.join("") + tail, linked };
}

function listFiles(target) {
  const dir = path.join(root, target.dir);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".html") && (!target.pattern || target.pattern.test(e.name)))
    .map((e) => path.posix.join(target.dir === "." ? "" : target.dir, e.name));
}

export function run({ check = false } = {}) {
  const config = WS.loadConfig();
  const stars = [...config.players, ...(Array.isArray(config.alumni) ? config.alumni : [])];
  const matchers = buildMatchers(stars);
  let files = 0;
  let changed = 0;
  let links = 0;
  for (const target of TARGETS) {
    for (const rel of listFiles(target)) {
      for (const outRoot of [root, path.join(root, "public")]) {
        const file = path.join(outRoot, rel);
        if (!fs.existsSync(file)) continue;
        files += 1;
        const html = fs.readFileSync(file, "utf8");
        const result = linkHtml(html, { matchers, locale: target.locale, fileRel: rel });
        if (!result.linked.length) continue;
        changed += 1;
        links += result.linked.length;
        if (!check) fs.writeFileSync(file, result.html, "utf8");
      }
    }
  }
  return { files, changed, links };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const check = process.argv.includes("--check");
  const r = run({ check });
  console.log(`[world-star-links] ${r.files} sayfa tarandı; ${r.changed} sayfada ${r.links} bağlantı ${check ? "eklenecek (--check)" : "eklendi"}`);
}
