#!/usr/bin/env node
/**
 * SON GEÇİŞ: VERİ SAĞLAYICISININ ADI VE GÖRSEL SUNUCUSU SAYFALARDAN ÇIKAR.
 *
 * Derlemenin en son adımıdır (scripts/lib/postprocessChain.mjs). Üretilmiş
 * bütün HTML sayfalarında:
 *
 *   • okuyucunun gördüğü metinden sağlayıcının ticari adını çıkarır
 *     ("Veri: …", "Source: …" künyeleri, bağlantılar, meta açıklamaları),
 *   • takım arması adreslerini sağlayıcının görsel sunucusundan kendi alan
 *     adımızdaki yola çevirir (/logo/teams/<id>.png → vercel.json).
 *
 * Kurallar tek yerde: services/providerBrand.js. Bu betik yalnızca dosya
 * gezer. AĞA ÇIKMAZ; hiçbir sağlayıcı isteği atmaz.
 *
 * ETKİSİZ TEKRAR: temiz sayfa bayt bayt aynı kalır ve yeniden yazılmaz;
 * betik ikinci kez koşunca hiçbir dosyaya dokunmaz.
 *
 * NEDEN SON ADIM: onlarca üretici ve veri dosyası bu adı künyeye yazıyor.
 * Her birini ayrı ayrı değiştirmek, bir sonraki üreticide aynı sızıntının
 * geri gelmesi demekti. Tek geçiş, yeni üreticiyi de kapsar;
 * scripts/test-provider-brand.mjs kuralları sınar.
 *
 *   --check   hiçbir şey yazmaz; değişecek dosya varsa çıkış kodu 1
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { scrubProviderBrandHtml } = require("../services/providerBrand.js");

const root = process.cwd();
const checkOnly = process.argv.includes("--check");
const SKIP_DIRS = new Set(["node_modules", ".git", ".vercel", "work", "outputs", "docs", "scripts", "tests", "supabase", "server", "services", "lib", "api"]);
// Yönetim ekranları okuyucu yüzeyi değil: sağlayıcı adını bilerek gösterir.
const SKIP_FILES = new Set(["admin-updates.html", "admin-comparison-quality.html", "canli-veri-testi.html"]);

function collectHtmlFiles(dir, found = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    return found;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectHtmlFiles(full, found);
    } else if (entry.name.endsWith(".html") && !SKIP_FILES.has(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

let scanned = 0;
let changed = 0;
const samples = [];
for (const file of collectHtmlFiles(root)) {
  scanned += 1;
  const html = fs.readFileSync(file, "utf8");
  // Hızlı çıkış: sayfaların çoğunda ne ad ne de arma adresi var.
  if (!/api[-\s]?(?:football|sports)/i.test(html)) continue;
  const next = scrubProviderBrandHtml(html, { head: true, teamLogos: true });
  if (next === html) continue;
  changed += 1;
  if (samples.length < 5) samples.push(path.relative(root, file));
  if (!checkOnly) fs.writeFileSync(file, next, "utf8");
}

console.log(`[provider-brand] ${scanned} sayfa tarandı, ${changed} sayfa ${checkOnly ? "değişecek" : "temizlendi"}.` +
  (samples.length ? ` Örnek: ${samples.join(", ")}` : ""));
if (checkOnly && changed) process.exit(1);
