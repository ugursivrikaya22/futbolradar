#!/usr/bin/env node
/**
 * Zaman damgası / türetilmiş özet dışında değişmeyen veri dosyalarını geri alır.
 *
 * official-data her başarılı TFF doğrulamasında lastVerifiedAt yazar; gol
 * krallığı tutarlılık denetimi bu damgayı aynı koşuda okur. Damga git'e
 * girerse Vercel 35–42 dakikalık üretim derlemesi başlatır. Bu betik
 * commit'ten hemen önce çalışır: içerik aynıysa dosya HEAD'e döner, iş
 * içindeki taze damga diske yazılmış olsa bile yayın tetiklenmez.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  calendarMateriallyDifferent,
  dataMateriallyDifferent,
  isSyncDataPath
} from "./lib/stableSyncCompare.mjs";

const root = process.cwd();

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function headJson(rel) {
  try {
    return JSON.parse(git(["show", `HEAD:${rel}`]));
  } catch {
    return null;
  }
}

/**
 * PUAN DURUMU "SON GÜNCELLEME" İSTİSNASI. Tablo değişmese de (ara dönem)
 * sayfalardaki zaman son doğrulama anını göstermeli; 48 saati geçen tablo
 * "güncelleniyor" diye gizlenir (services/standingsStamp.js). Senkron bu
 * zamanı en çok ~20 saatte bir yeniler; o yenileme geri alınmaz. Günde en
 * çok bir derleme doğar.
 */
const STAMP_REFRESH_HOURS = 20;
function standingsStampDue(rel, previous, next) {
  if (!/^(?:public\/)?data\/league-standings\.json$/.test(rel)) return false;
  return Object.keys(next || {}).some((key) => {
    const before = Date.parse((previous && previous[key] && previous[key].updatedAt) || "");
    const after = Date.parse((next[key] && next[key].updatedAt) || "");
    return Number.isFinite(after) && (!Number.isFinite(before) || after - before >= STAMP_REFRESH_HOURS * 3600000);
  });
}

const porcelain = git(["status", "--porcelain", "-z"]).split("\0").filter(Boolean);
const changed = [];
for (const entry of porcelain) {
  const rel = entry.slice(3);
  if (rel) changed.push(rel);
}

let restored = 0;
for (const rel of changed) {
  if (!isSyncDataPath(rel)) continue;
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) continue;
  const previous = headJson(rel);
  const next = readJson(abs);
  if (!previous || !next) continue;
  const different = rel.endsWith("fixture-calendar.json")
    ? calendarMateriallyDifferent(previous, next)
    : dataMateriallyDifferent(previous, next);
  if (different) continue;
  if (standingsStampDue(rel, previous, next)) {
    console.log(`[discard-timestamp] ${rel}: puan durumu doğrulama zamanı ${STAMP_REFRESH_HOURS}+ saat ilerledi, korunuyor.`);
    continue;
  }
  git(["checkout", "--", rel]);
  restored += 1;
  console.log(`[discard-timestamp] ${rel}: yalnızca damga/özet değişmiş, geri alındı.`);
}

if (!restored) console.log("[discard-timestamp] geri alınacak damga dosyası yok.");
