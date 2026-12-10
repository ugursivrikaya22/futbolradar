#!/usr/bin/env node
/**
 * BEŞİKTAŞ - GALATASARAY DERBİ ANKETİNİ SAYFALARA YAZ.
 *
 * Dört yüzey: Türkçe ana sayfa, İngilizce ana sayfa, derbinin Türkçe maç
 * sayfası ve İngilizce maç sayfası (`-r13` takma ad sayfaları kanonik adrese işaret eden kopyalar; ankete girmez). Kök
 * ve `public/` aynaları birlikte işlenir.
 *
 * Blok işaretle sarılır (`derby-poll:start/end`) ve her koşuda önce silinip
 * yeniden yazılır — idempotent. Anketin kapanış saatinden SONRA bile blok
 * yerinde kalır: sayfa sonuçları yüzde olarak göstermeye devam eder (davranış
 * `site.js`te). Anketi sayfalardan kaldırmak için aşağıdaki `SURFACES`
 * listesini boşaltmak yeterlidir; betik kalan blokları siler.
 *
 * `--check` yalnızca doğrular. Sayfa ya da apankor bulunamazsa SESSİZCE
 * atlanmaz, hata verilir (mevcut maç sayfası dosyası yoksa atlanır: o sayfa
 * bu derlemede üretilmemiş demektir).
 */
import fs from "node:fs";
import path from "node:path";
import { derbyHomeBanner, derbyHomeResultCard, derbyHomeState, derbyPollBlock, findDerbyResult } from "./lib/derbyPoll.mjs";

const root = process.cwd();
const CHECK_ONLY = process.argv.includes("--check");
// Test için saat sabitlenebilir: FUTBOLRADAR_NOW=2026-12-01T12:00:00Z
const NOW = process.env.FUTBOLRADAR_NOW ? Date.parse(process.env.FUTBOLRADAR_NOW) : Date.now();

function readRecords(relativePath) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
    if (Array.isArray(data)) return data;
    return Array.isArray(data && data.matches) ? data.matches : [];
  } catch {
    return [];
  }
}

// Bitmiş skor yalnızca veri katmanından (maç kayıtları, takvim) okunur.
const DERBY_RESULT = findDerbyResult([...readRecords("data/matches.json"), ...readRecords("data/fixture-calendar.json")]);
const HOME_STATE = derbyHomeState(NOW, DERBY_RESULT);

const BLOCK_RE = /\n?[\t ]*<!-- derby-poll:start -->[\s\S]*?<!-- derby-poll:end -->\n?/g;

const MAIN_OPEN_RE = /(<main class="home-main">\r?\n)/;
// Maç sayfası: geri sayım bölümünün ardına; yoksa (maç başlamış) H1'in ardına.
const COUNTDOWN_END_RE = /(<section class="msp-countdown"[\s\S]*?<\/section>)/;
const H1_END_RE = /(<h1 class="msp-h1"[\s\S]*?<\/h1>)/;

export const SURFACES = [
  { file: "index.html", locale: "tr", surface: "home", anchors: [MAIN_OPEN_RE], required: true, home: true },
  { file: "en/index.html", locale: "en", surface: "home", anchors: [MAIN_OPEN_RE], required: true, home: true },
  { file: "mac/besiktas-galatasaray-30-kasim-2026.html", locale: "tr", surface: "match", anchors: [COUNTDOWN_END_RE, H1_END_RE], required: false },
  { file: "en/match/besiktas-galatasaray-november-30-2026.html", locale: "en", surface: "match", anchors: [COUNTDOWN_END_RE, H1_END_RE], required: false }
];

function targetsFor(relativePath) {
  return [path.join(root, relativePath), path.join(root, "public", relativePath)]
    .filter((file) => fs.existsSync(file));
}

const problems = [];
let updated = 0;
let present = 0;

for (const surface of SURFACES) {
  const files = targetsFor(surface.file);
  if (!files.length) {
    if (surface.required) problems.push(`${surface.file}: dosya yok`);
    continue;
  }

  let block;
  if (!surface.home) block = derbyPollBlock(surface.locale, { surface: surface.surface });
  else if (HOME_STATE === "countdown") block = derbyHomeBanner(surface.locale, { surface: surface.surface });
  else if (HOME_STATE === "result") block = derbyHomeResultCard(surface.locale, DERBY_RESULT);
  else block = "";
  block = block.replace(/^\n|\n$/g, "");
  const wrapped = block ? `\n        <!-- derby-poll:start -->\n${block}\n        <!-- derby-poll:end -->\n` : "\n";

  for (const file of files) {
    const original = fs.readFileSync(file, "utf8");
    const stripped = original.replace(BLOCK_RE, "");
    const anchor = surface.anchors.find((re) => re.test(stripped));
    if (!anchor) {
      problems.push(`${path.relative(root, file)}: apankor bulunamadı, anket yazılamadı`);
      continue;
    }
    const next = block ? stripped.replace(anchor, (match) => `${match}${wrapped}`) : stripped;
    present += 1;
    if (next === original) continue;
    if (CHECK_ONLY) {
      problems.push(`${path.relative(root, file)}: derbi anketi bloğu güncel değil`);
      continue;
    }
    fs.writeFileSync(file, next, "utf8");
    updated += 1;
  }
}

if (problems.length) {
  console.error("derby-poll injection FAILED:");
  problems.forEach((line) => console.error(`  - ${line}`));
  process.exitCode = 1;
} else if (CHECK_ONLY) {
  console.log(`derby-poll: ${present} dosyada anket bloğu güncel.`);
} else {
  console.log(`derby-poll: ${present} dosyada anket var (${updated} dosya güncellendi; ana sayfa: ${HOME_STATE}).`);
}
