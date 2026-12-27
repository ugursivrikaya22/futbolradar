#!/usr/bin/env node
/**
 * OYUNCU PİYASA DEĞERLERİNİ OYUNCU KAYITLARINA İŞLE.
 *
 * Kaynak: data/player-market-values.json — her satır kendi tarihini (asOf)
 * ve izinli kaynak künyesini taşır. Değerler Transfermarkt tahminidir;
 * tahmin üretilmez, kaynaksız satır işlenmez.
 *
 * Hedef: data/players.json ve public/data/players.json (aynı içerik).
 * Yazılan alanlar: marketValueEur, marketValue, marketValueAsOf,
 * marketValueSource. Kayıttaki başka hiçbir alana dokunulmaz.
 *
 * Kayıtta kaynaksız eski bir değer varsa (marketValueAsOf yok) ve yeni
 * dosyada o oyuncu için satır yoksa eski değer silinmez; kapı
 * (services/cardCredibility.js) zaten kaynaksız değeri yayımlamaz.
 *
 * Kullanım: node scripts/apply-player-market-values.mjs [--check]
 *   --check: dosyaya yazmaz; işlenmemiş fark varsa 1 ile çıkar.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isAllowedSourceUrl } = require("../services/sourceLinks.js");
const { formatMarketValueEur } = require("../services/playerService.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));

export function validRows(doc) {
  const rows = Array.isArray(doc && doc.players) ? doc.players : [];
  return rows.filter((row) => row && row.id
    && Number.isFinite(Number(row.valueEur)) && Number(row.valueEur) > 0
    && /^\d{4}-\d{2}-\d{2}$/.test(String(row.asOf || ""))
    && row.source && row.source.name && isAllowedSourceUrl(row.source.url));
}

export function applyMarketValues(players, doc) {
  const byId = new Map(validRows(doc).map((row) => [row.id, row]));
  let changed = 0;
  const next = players.map((player) => {
    const row = player && byId.get(player.id);
    if (!row) return player;
    const patch = {
      marketValueEur: Number(row.valueEur),
      marketValue: formatMarketValueEur(row.valueEur),
      marketValueAsOf: row.asOf,
      marketValueSource: { name: row.source.name, url: row.source.url }
    };
    const same = Object.entries(patch).every(([key, value]) => JSON.stringify(player[key]) === JSON.stringify(value));
    if (same) return player;
    changed += 1;
    return { ...player, ...patch };
  });
  return { players: next, changed, matched: [...byId.keys()].filter((id) => players.some((p) => p && p.id === id)).length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const doc = readJson("data/player-market-values.json");
  const targets = ["data/players.json", "public/data/players.json"].filter((rel) => fs.existsSync(path.join(root, rel)));
  let pending = 0;
  for (const rel of targets) {
    const players = readJson(rel);
    const result = applyMarketValues(players, doc);
    pending += result.changed;
    if (!check && result.changed) {
      fs.writeFileSync(path.join(root, rel), `${JSON.stringify(result.players, null, 2)}\n`);
    }
    console.log(`apply-player-market-values: ${rel} — ${result.matched} oyuncu eşleşti, ${result.changed} kayıt ${check ? "güncel değil" : "güncellendi"}.`);
  }
  if (check && pending) process.exit(1);
}
