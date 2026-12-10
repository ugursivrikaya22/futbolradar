#!/usr/bin/env node
/**
 * Dış veri kaynağı anahtarı — AĞSIZ test.
 *
 * Politikayı ve açıkça kapatılan kaynakların anahtar ortamda olsa bile
 * hiçbir yoldan istek atmadığını denetler. `fetch` bu testte sayaçlı bir sahteyle
 * değiştirilir; gerçek ağa çıkılmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}\n${error.stack}`); }
}

// Anahtar ortamda TANIMLI: kapalılık anahtarın yokluğundan gelmemeli.
process.env.APIFOOTBALL_API_KEY = "0123456789abcdef0123456789abcdef";
process.env.FOOTBALL_API_KEY = "ornek-anahtar";
for (const name of ["FUTBOLRADAR_PAID_PROVIDER_REQUESTS", "FUTBOLRADAR_FOOTBALL_DATA_REQUESTS", "FUTBOLRADAR_THESPORTSDB_REQUESTS"]) process.env[name] = "disabled";

const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => { calls.push(String(url)); throw new Error("bu testte ağa çıkılmamalı"); };

const { externalSourceEnabled, ENV_NAMES } = require("../services/externalSources.js");
const policy = require("../data/operations-policy.json");
const providers = require("../services/providers");
const paid = providers.apiFootballProvider;

await check("canlı sağlayıcı açık, diğer kaynaklar kapalı", () => {
  assert.deepEqual(policy.externalSources, { paidProvider: "enabled", footballData: "disabled", theSportsDb: "disabled", footballDataFixtures: "enabled", openfootballFixtures: "enabled" });
  assert.equal(externalSourceEnabled("paidProvider", {}), true);
  assert.equal(externalSourceEnabled("footballData", {}), false);
  assert.equal(externalSourceEnabled("theSportsDb", {}), false);
});

await check("bilinmeyen kaynak kapalı, geçersiz override politika değerini kullanır", () => {
  assert.equal(externalSourceEnabled("bilinmeyen", {}), false);
  assert.equal(externalSourceEnabled("paidProvider", { FUTBOLRADAR_PAID_PROVIDER_REQUESTS: "evet" }), true);
});

await check("varsayılan politikada canlı maçlar sağlayıcıya yönlenir", () => {
  delete process.env.FUTBOLRADAR_PAID_PROVIDER_REQUESTS;
  try {
    assert.equal(paid.hasConfig(), true);
    assert.equal(providers.getProvider("matches").name, "api-football");
  } finally { process.env.FUTBOLRADAR_PAID_PROVIDER_REQUESTS = "disabled"; }
});

await check("anahtar ortamda dursa bile ücretli servis yapılandırılmamış sayılır ve zincire girmez", () => {
  assert.equal(paid.hasConfig(), false);
  for (const resource of ["matches", "standings", "super-lig-fixtures", "players", "teams", "squad", "transfers"]) {
    assert.deepEqual(providers.getProviderChain(resource).map((provider) => provider.name), ["mock"], `${resource} zinciri`);
    assert.equal(providers.getProvider(resource).name, "mock");
  }
});

await check("hangi fonksiyon çağrılırsa çağrılsın ağa çıkılmaz", async () => {
  const attempts = [
    () => paid.getMatches({ date: "2026-12-01" }),
    () => paid.getMatches({ live: "all" }),
    () => paid.getStandings({ league: "203" }),
    () => paid.getSeasonFixtures({ league: "203" }),
    () => paid.getTopScorers({ league: "203" }),
    () => paid.getLineups({ fixtureId: "1" }),
    () => paid.getFixtureEvents({ fixtureId: "1" }),
    () => paid.getPredictions({ fixtureId: "1" }),
    () => providers.footballProvider.getMatches({ date: "2026-12-01" })
  ];
  for (const attempt of attempts) {
    await assert.rejects(Promise.resolve().then(attempt), (error) => ["PROVIDER_DISABLED", "PROVIDER_CONFIG_MISSING"].includes(error.code));
  }
  const probe = await paid.probeCredentials();
  assert.equal(probe.disabled, true);
  assert.deepEqual(probe.candidates, []);
  assert.deepEqual(calls, [], "hiçbir fetch çağrısı yapılmamalı");
});

await check("yeniden açma yalnızca açık bir kararla: ortam değişkeni 'enabled'", () => {
  assert.equal(externalSourceEnabled("paidProvider", { FUTBOLRADAR_PAID_PROVIDER_REQUESTS: "enabled" }), true);
  assert.equal(externalSourceEnabled("paidProvider", { FUTBOLRADAR_PAID_PROVIDER_REQUESTS: " Disabled " }), false);
  process.env.FUTBOLRADAR_PAID_PROVIDER_REQUESTS = "enabled";
  try { assert.equal(paid.hasConfig(), true, "anahtar ve kod yerinde: açılınca çalışır durumda"); } finally { process.env.FUTBOLRADAR_PAID_PROVIDER_REQUESTS = "disabled"; }
  assert.equal(paid.hasConfig(), false);
});

await check("anahtar koddan kaldırılmadı: ortam değişkeni adları ve okuyan kod yerinde", () => {
  const utils = fs.readFileSync(path.join(root, "api", "_utils.js"), "utf8");
  assert.match(utils, /APIFOOTBALL_API_KEY/);
  assert.match(fs.readFileSync(path.join(root, ".env.example"), "utf8"), /APIFOOTBALL_API_KEY=/);
});

await check("ücretli servise doğrudan istek atan her dosya anahtarı denetliyor", () => {
  const hostPattern = /fetch\([^)]*api-sports\.io|https:\/\/v3\.football\.api-sports\.io/;
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!/^(scripts\/fixtures|scripts\/tests\.d)$/.test(rel)) walk(rel); continue; }
      if (!/\.(js|mjs|cjs)$/.test(entry.name) || /^test-/.test(entry.name)) continue;
      const text = fs.readFileSync(path.join(root, rel), "utf8");
      if (!/fetch\(/.test(text) || !hostPattern.test(text)) continue;
      if (!/externalSources/.test(text)) offenders.push(rel);
    }
  };
  for (const dir of ["services", "api", "server", "scripts"]) walk(dir);
  assert.deepEqual(offenders, []);
});

await check("Vercel zamanlanmış görevleri ücretli güncelleme zincirini çalıştırmıyor", () => {
  const crons = require("../vercel.json").crons.map((cron) => cron.path);
  assert.ok(crons.every((cronPath) => !/scheduled-update|full-update|cron\/daily/.test(cronPath)), crons.join(", "));
});

globalThis.fetch = realFetch;
if (failed) { console.error(`\n${failed} test başarısız.`); process.exit(1); }
console.log("\nexternal-sources: tüm testler geçti.");
