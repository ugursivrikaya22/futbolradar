#!/usr/bin/env node
/**
 * Resmî kaynak iş akışı (official-data.yml) — AĞSIZ sözleşme testi.
 *
 * Süper Lig puan durumunu TFF'den okuyan betik depoda vardı ama onu düzenli
 * çalıştıran bir zamanlayıcı yoktu. Bu test, üç eşitlemenin (fikstür → puan
 * durumu → gol krallığı) zamanlanmış işte, doğru sırada ve ANAHTARSIZ
 * çalıştığını; puan durumu betiğinin de canlı maç korumasını ve maç
 * sonuçlarıyla çapraz doğrulamayı koruduğunu denetler.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
}

const workflow = read(".github/workflows/official-data.yml");
const steps = ["sync-super-lig-fixtures-tff.mjs", "sync-superlig-standings-tff.mjs", "sync-super-lig-leaders-tff.mjs"];

check("üç eşitleme de zamanlanmış işte ve fikstür → puan durumu → gol krallığı sırasında", () => {
  const order = steps.map((name) => workflow.indexOf(`node scripts/${name} --apply`));
  assert.ok(order.every((index) => index > 0), "üç adım da iş akışında olmalı");
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(workflow, /schedule:\n(?:\s+#.*\n)*\s+- cron: "/);
});

check("iş akışı hiçbir sır/anahtar kullanmaz ve ücretli sağlayıcı betiği çalıştırmaz", () => {
  assert.doesNotMatch(workflow, /secrets\./);
  assert.doesNotMatch(workflow, /run-scheduled-update|sync-standings\.mjs|sync-super-lig-leaders\.mjs|sync-live-fixtures/);
});

check("bir adımın başarısızlığı diğer verilerin güncellenmesini durdurmaz", () => {
  for (const name of steps) {
    const index = workflow.indexOf(`node scripts/${name} --apply`);
    const step = workflow.slice(workflow.lastIndexOf("      - name:", index), index);
    assert.match(step, /continue-on-error: true/, `${name} adımı continue-on-error taşımalı`);
  }
});

check("seyrek checkout, adımların okuduğu ve yazdığı her dosyayı içerir", () => {
  const sparse = workflow.slice(workflow.indexOf("sparse-checkout: |"), workflow.indexOf("- uses: actions/setup-node"));
  for (const file of [
    "/scripts/", "/services/", "/data/super-lig-fixtures.json", "/public/data/super-lig-fixtures.json",
    "/data/teams.json", "/public/data/teams.json", "/data/league-standings.json", "/public/data/league-standings.json",
    "/data/momentum.json", "/public/data/momentum.json", "/data/league-leaders.json", "/public/data/league-leaders.json", "/data/players.json", "/data/tff-player-aliases.json",
    "/.github/workflows/official-data.yml"
  ]) assert.ok(sparse.includes(`${file}\n`), `${file} seyrek checkout listesinde yok`);
});

check("puan durumu betiği canlı maç korumasını ve çapraz doğrulamayı koruyor", () => {
  const script = read("scripts/sync-superlig-standings-tff.mjs");
  assert.match(script, /LIVE_WINDOW_MS = 150 \* 60 \* 1000/);
  assert.match(script, /CANLI MAÇ KORUMASI/);
  assert.match(script, /ÇAPRAZ DOĞRULAMA/);
  assert.doesNotMatch(script, /api-sports\.io|apiFootballProvider/);
});

if (failed) { console.error(`\n${failed} test başarısız.`); process.exit(1); }
console.log("\nsuperlig-standings-guard: tüm testler geçti.");
