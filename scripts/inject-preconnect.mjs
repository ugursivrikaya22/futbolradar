/**
 * ESKİ DIŞ ARMA BAĞLANTISINI SÖKER.
 *
 * Kulüp armaları artık sitenin kendi `/public/img/teams/` dosyalarından
 * geliyor. Aynı kökene preconnect gerekmez; eski dış origin bloğu her
 * sayfadan kaldırılır ki yayınlanan HTML'de o adres kalmasın.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

const MARKER_START = "<!-- preconnect:start -->";
const MARKER_END = "<!-- preconnect:end -->";
const BLOCK_RE = /[\t ]*<!-- preconnect:start -->[\s\S]*?<!-- preconnect:end -->\n?/g;

/** Dış arma sunucusu kalmadı. Liste boşken blok yazılmaz, eskisi sökülür. */
const ORIGINS = [];

const BLOCK = ORIGINS.length
  ? `${MARKER_START}
${ORIGINS.map((origin) => `<link rel="preconnect" href="${origin}" crossorigin />
<link rel="dns-prefetch" href="${origin}" />`).join("\n")}
${MARKER_END}`
  : "";

const SKIP_DIRS = new Set(["node_modules", ".git", ".vercel", "work", "outputs", "public"]);

function collectHtmlFiles(dir) {
  const found = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    return found;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectHtmlFiles(full));
    else if (entry.name.endsWith(".html")) found.push(full);
  }
  return found;
}

let updated = 0;
let already = 0;
let headless = 0;

for (const file of collectHtmlFiles(root)) {
  const original = fs.readFileSync(file, "utf8");

  // Önceki blok sökülür: orijin listesi değişirse eski satır kalmasın.
  const stripped = original.replace(BLOCK_RE, "");

  const headIndex = stripped.indexOf("</head>");
  if (headIndex === -1) {
    headless += 1;
    continue;
  }

  const next = BLOCK
    ? stripped.slice(0, headIndex) + BLOCK + "\n" + stripped.slice(headIndex)
    : stripped;
  if (next === original) {
    already += 1;
    continue;
  }

  fs.writeFileSync(file, next, "utf8");
  updated += 1;
}

console.log(
  `preconnect: ${updated} sayfa güncellendi, ${already} zaten güncel` +
  (headless ? `, ${headless} dosyada <head> yok` : "") +
  ` (${ORIGINS.join(", ")}).`
);
