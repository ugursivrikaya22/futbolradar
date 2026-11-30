#!/usr/bin/env node
/**
 * VERİ SAĞLAYICISININ ADI OKUYUCUYA GÖRÜNMEZ — YALNIZCA VERCEL DERLEMESİNDE.
 *
 * Site sahibinin kuralı: eski ücretli veri sağlayıcısının adı sitenin hiçbir
 * yerinde görünmez. Ad, binlerce üretilmiş sayfada kaynak notu ("Veri: …",
 * "kaynak: …", "… puan satırı") olarak geçiyor ve onlarca üreticiye
 * dağılmış durumda. Her üreticiyi tek tek değiştirmek hem çok geniş hem de
 * bir sonraki üreticide yeniden sızmaya açık olurdu; bu adım derlemenin
 * sonunda, sunulacak HTML'in tamamını tek kurala bağlar.
 *
 * Yalnızca markanın büyük harfli yazımı ("API-Football", "API Football")
 * değişir. Küçük harfli kimlikler (adres, veri alanı, `data-*` değerleri,
 * arma adresleri) DOKUNULMAZ: URL'ler ve istemci mantığı aynı kalır.
 *
 * minify-served-assets.mjs ile aynı sözleşme: yalnızca `VERCEL` ortamında
 * (ya da `--force` ile) ve derleme dizinindeki kopyada çalışır; depodaki
 * dosyalar ve onlara bakan testler değişmez.
 *
 *   node scripts/scrub-provider-name.mjs [--force] [--dir=<dizin>]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set(["node_modules", ".git", ".vercel", ".cron", "docs", "scripts", "services", "server", "api", "lib", "tests", "supabase", "data", "editorial", "marketing"]);
const NAME = /API[- ]Football/;

/** Tek bir metni dönüştürür (saf fonksiyon; test edilir). */
export function scrubProviderName(text) {
  if (!NAME.test(text)) return text;
  return String(text)
    // "API-Football · FutbolRadar Player Data …" → "FutbolRadar Player Data …"
    .replace(/API[- ]Football\s*·\s*(?=FutbolRadar)/g, "")
    // "FutbolRadar Player Data Layer · API-Football" → "FutbolRadar Player Data Layer"
    .replace(/\s*·\s*API[- ]Football(?![\w-])/g, "")
    // "sağlayıcı ölçümüdür (API-Football);" → "sağlayıcı ölçümüdür;"
    .replace(/\s*\(API[- ]Football\)/g, "")
    // Geri kalan her yerde site markası.
    .replace(/API[- ]Football/g, "FutbolRadar");
}

function* htmlFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (dir === root && SKIP_DIRS.has(entry.name)) continue;
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      yield* htmlFiles(path.join(dir, entry.name));
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      yield path.join(dir, entry.name);
    }
  }
}

export function scrubDirectory(dir = root) {
  let changed = 0;
  for (const file of htmlFiles(dir)) {
    const html = fs.readFileSync(file, "utf8");
    const next = scrubProviderName(html);
    if (next !== html) {
      fs.writeFileSync(file, next, "utf8");
      changed += 1;
    }
  }
  return changed;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const force = process.argv.includes("--force");
  const dirArg = process.argv.find((arg) => arg.startsWith("--dir="));
  if (!process.env.VERCEL && !force) {
    console.log("[scrub-provider-name] VERCEL dışında atlandı (--force ile çalıştırılabilir).");
  } else {
    const changed = scrubDirectory(dirArg ? path.resolve(dirArg.slice(6)) : root);
    console.log(`[scrub-provider-name] ${changed} HTML dosyasında sağlayıcı adı kaldırıldı.`);
  }
}
