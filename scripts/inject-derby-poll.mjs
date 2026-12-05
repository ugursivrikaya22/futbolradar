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
 * ANA SAYFA ALANININ SÜRESİ VAR. Ana sayfadaki derbi alanı istemcide
 * `data-hide-at` anında (başlama + 2,5 saat) zaten gizleniyor; ama işaretleme
 * sayfada kalıyor ve dünkü maçın `data-kickoff` değerini taşımaya devam
 * ediyordu ("ana sayfada geçmiş maç kartı kalamaz": test-hero-freshness).
 * O andan sonraki derlemede blok ana sayfalara YAZILMAZ, varsa silinir.
 * Maç sayfalarındaki anket (sonuç yüzdeleri) kalıcıdır.
 *
 * `--check` yalnızca doğrular. Sayfa ya da apankor bulunamazsa SESSİZCE
 * atlanmaz, hata verilir (mevcut maç sayfası dosyası yoksa atlanır: o sayfa
 * bu derlemede üretilmemiş demektir).
 */
import fs from "node:fs";
import path from "node:path";
import { DERBY_HOME_HIDE_AT, derbyHomeBanner, derbyPollBlock } from "./lib/derbyPoll.mjs";

const root = process.cwd();
const CHECK_ONLY = process.argv.includes("--check");

const BLOCK_RE = /\n?[\t ]*<!-- derby-poll:start -->[\s\S]*?<!-- derby-poll:end -->\n?/g;

const MAIN_OPEN_RE = /(<main class="home-main">\r?\n)/;
// Maç sayfası: geri sayım bölümünün ardına; yoksa (maç başlamış) H1'in ardına.
const COUNTDOWN_END_RE = /(<section class="msp-countdown"[\s\S]*?<\/section>)/;
const H1_END_RE = /(<h1 class="msp-h1"[\s\S]*?<\/h1>)/;

export const SURFACES = [
  { file: "index.html", locale: "tr", anchors: [MAIN_OPEN_RE], required: true, home: true },
  { file: "en/index.html", locale: "en", anchors: [MAIN_OPEN_RE], required: true, home: true },
  { file: "mac/besiktas-galatasaray-30-kasim-2026.html", locale: "tr", anchors: [COUNTDOWN_END_RE, H1_END_RE], required: false },
  { file: "en/match/besiktas-galatasaray-november-30-2026.html", locale: "en", anchors: [COUNTDOWN_END_RE, H1_END_RE], required: false }
];

function targetsFor(relativePath) {
  return [path.join(root, relativePath), path.join(root, "public", relativePath)]
    .filter((file) => fs.existsSync(file));
}

const HOME_EXPIRED = Date.now() > Date.parse(DERBY_HOME_HIDE_AT);

const problems = [];
let updated = 0;
let present = 0;

for (const surface of SURFACES) {
  const files = targetsFor(surface.file);
  if (!files.length) {
    if (surface.required) problems.push(`${surface.file}: dosya yok`);
    continue;
  }

  if (surface.home && HOME_EXPIRED) {
    for (const file of files) {
      const original = fs.readFileSync(file, "utf8");
      const stripped = original.replace(BLOCK_RE, "");
      if (stripped === original) continue;
      if (CHECK_ONLY) {
        problems.push(`${path.relative(root, file)}: süresi dolan derbi alanı hâlâ ana sayfada`);
        continue;
      }
      fs.writeFileSync(file, stripped, "utf8");
      updated += 1;
    }
    continue;
  }

  const block = (surface.home ? derbyHomeBanner(surface.locale) : derbyPollBlock(surface.locale)).replace(/^\n|\n$/g, "");
  const wrapped = `\n        <!-- derby-poll:start -->\n${block}\n        <!-- derby-poll:end -->\n`;

  for (const file of files) {
    const original = fs.readFileSync(file, "utf8");
    const stripped = original.replace(BLOCK_RE, "");
    const anchor = surface.anchors.find((re) => re.test(stripped));
    if (!anchor) {
      problems.push(`${path.relative(root, file)}: apankor bulunamadı, anket yazılamadı`);
      continue;
    }
    const next = stripped.replace(anchor, (match) => `${match}${wrapped}`);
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
  console.log(`derby-poll: ${present} dosyada anket var (${updated} dosya güncellendi).`);
}
