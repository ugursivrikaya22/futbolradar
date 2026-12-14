#!/usr/bin/env node
/**
 * ABD / İNGİLTERE YAYIN HAKLARI TABLOSUNUN AYLIK YENİDEN DOĞRULAMASI.
 *
 * data/broadcast-rights-intl.json içindeki her satır için:
 *   - zorunlu alanlar (status, channels, sources[https], verifiedAt) yerinde mi,
 *   - verifiedAt `reverifyEveryDays` (31) günü aştı mı → uyarı,
 *   - `maxAgeDays` (45) aşıldıysa satır sitede zaten gizlenir → hata,
 *   - --fetch ile kaynak adresleri hâlâ açılıyor mu (HTTP < 400).
 *
 * Çıkış kodu: yapı hatası ya da süresi dolmuş satır varsa 1. Aylık iş
 * (.github/workflows/broadcast-rights-reverify.yml) başarısız olunca bir
 * insan kaynakları yeniden açıp tabloyu ve verifiedAt tarihlerini günceller.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const file = path.join(root, "data", "broadcast-rights-intl.json");
const table = JSON.parse(fs.readFileSync(file, "utf8"));
const now = process.argv.find((arg) => arg.startsWith("--now="))
  ? new Date(process.argv.find((arg) => arg.startsWith("--now=")).slice(6))
  : new Date();
const doFetch = process.argv.includes("--fetch");
const REQUIRED = ["super-lig", "premier-league", "la-liga", "serie-a", "bundesliga", "ligue-1", "sampiyonlar-ligi", "avrupa-ligi", "konferans-ligi"];

const errors = [];
const warnings = [];
const ageDays = (iso) => (now.getTime() - Date.parse(iso)) / 86400000;

for (const id of REQUIRED) {
  const row = table.competitions && table.competitions[id];
  if (!row) { errors.push(`${id}: tabloda yok`); continue; }
  for (const region of ["us", "uk"]) {
    const entry = row[region];
    if (!entry) { errors.push(`${id}/${region}: satır yok`); continue; }
    if (!["verified", "unverified"].includes(entry.status)) errors.push(`${id}/${region}: status geçersiz`);
    if (!Array.isArray(entry.sources) || !entry.sources.length || entry.sources.some((s) => !/^https:\/\//.test(String(s && s.url)))) errors.push(`${id}/${region}: https kaynak yok`);
    if (!entry.verifiedAt || Number.isNaN(Date.parse(entry.verifiedAt))) { errors.push(`${id}/${region}: verifiedAt yok`); continue; }
    if (entry.status === "verified") {
      if (!Array.isArray(entry.channels) || !entry.channels.length) errors.push(`${id}/${region}: kanal yok`);
      if (entry.evidence === "trade-press") errors.push(`${id}/${region}: yalnızca sektör basını kaynaklı satır verified olamaz`);
      const age = ageDays(entry.verifiedAt);
      if (age > (table.maxAgeDays || 45)) errors.push(`${id}/${region}: ${Math.floor(age)} gündür doğrulanmadı — sitede gizlendi`);
      else if (age > (table.reverifyEveryDays || 31)) warnings.push(`${id}/${region}: yeniden doğrulama zamanı (${Math.floor(age)} gün)`);
    }
  }
}

for (const [id, row] of Object.entries(table.competitions || {})) {
  if (!row || typeof row !== "object") continue;
  for (const [region, entry] of Object.entries(row)) {
    if (!entry || typeof entry !== "object" || !entry.validUntil) continue;
    const until = Date.parse(`${String(entry.validUntil).slice(0, 10)}T23:59:59Z`);
    if (!Number.isFinite(until)) errors.push(`${id}/${region}: validUntil okunamadı`);
    else if (now.getTime() > until) errors.push(`${id}/${region}: validUntil (${entry.validUntil}) geçti — satır sitede gizli`);
  }
}

if (doFetch) {
  for (const [id, row] of Object.entries(table.competitions || {})) {
    for (const region of ["us", "uk"]) {
      for (const source of (row[region] && row[region].sources) || []) {
        try {
          const response = await fetch(source.url, { method: "GET", redirect: "follow", headers: { "user-agent": "FutbolRadar rights check" }, signal: AbortSignal.timeout(20000) });
          if (response.status >= 400) warnings.push(`${id}/${region}: ${source.url} → HTTP ${response.status}`);
        } catch (error) {
          warnings.push(`${id}/${region}: ${source.url} açılamadı (${error.message})`);
        }
      }
    }
  }
}

for (const line of warnings) console.warn(`UYARI ${line}`);
for (const line of errors) console.error(`HATA ${line}`);
console.log(`[broadcast-rights-intl] ${REQUIRED.length} turnuva, ${errors.length} hata, ${warnings.length} uyarı.`);
process.exit(errors.length || (process.argv.includes("--strict") && warnings.length) ? 1 : 0);
