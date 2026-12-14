/**
 * DERLEMEDE ÜRETİLEN SAYFALAR — depoda olmayan ama yayında olan adresler.
 *
 * Bazı sayfalar depoya işlenmez, her derlemede (postbuild / postprocess
 * zinciri) yeniden üretilir: `en/archive/`, `en/on-this-day/` gibi
 * .gitignore'daki çıktı klasörleri ve `generate-en-league-standings-pages.mjs`
 * ile basılan İngilizce puan durumu sayfaları. Derlenmemiş bir checkout'ta
 * bağlantı denetimi (audit-interaction-routes) bunları "kırık" sanıyordu.
 *
 * Bu modül yalnızca "bu hedef derlemede üretilir mi?" sorusunu yanıtlar.
 * Derleme içindeki kapı (`verify-production` → `--strict`) bu listeyi
 * KULLANMAZ: orada sayfalar diskte olmak zorundadır.
 */
import fs from "node:fs";
import path from "node:path";
import { STANDINGS_LEAGUES } from "./standingsCatalog.mjs";

/** .gitignore'daki çıktı klasörleri: `en/archive/` → `/en/archive/`. */
export function ignoredOutputPrefixes(root = process.cwd()) {
  let source = "";
  try {
    source = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
  } catch {
    return [];
  }
  return source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("!") && line.endsWith("/") && !/[*?[\]]/.test(line))
    .map((line) => "/" + line.replace(/^\/+/, ""));
}

/** Derlemede üretilen tekil sayfalar (uzantısız kanonik yol). */
export function generatedPagePaths() {
  return Object.values(STANDINGS_LEAGUES)
    .filter((entry) => entry && entry.slugEn)
    .map((entry) => `/en/${entry.slugEn}`);
}

export function createBuildGeneratedMatcher(root = process.cwd()) {
  const prefixes = ignoredOutputPrefixes(root);
  const pages = new Set(generatedPagePaths());
  return function isBuildGenerated(urlPath) {
    const clean = String(urlPath || "").replace(/\/index\.html$/, "/").replace(/\.html$/, "");
    return pages.has(clean) || prefixes.some((prefix) => clean.startsWith(prefix) || clean + "/" === prefix);
  };
}
