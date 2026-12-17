#!/usr/bin/env node
/**
 * VERİ SAĞLAYICININ TİCARİ ADI YAYIMLANAN YÜZEYLERDE GÖRÜNMEZ.
 *
 *   1. Kural modülü (services/providerName.js) bilinen künye kalıplarını
 *      nötr künyeye çeviriyor, kimlik değerlerine dokunmuyor.
 *   2. Son-işlem zinciri temizleme adımını damgadan önce koşturuyor.
 *   3. Depodaki yayımlanan HTML/XML ve veri JSON'larında ad kalmamış.
 *   4. Tarayıcıya giden istemci betikleri adı taşımıyor.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { POSTPROCESS_CHAIN } from "./lib/postprocessChain.mjs";

const require = createRequire(import.meta.url);
const { scrubProviderName, scrubDisplayFields, hasProviderName } = require("../services/providerName.js");

// 1. Kurallar
assert.equal(scrubProviderName("<div><span>Veri kaynağı</span><b>API-Football</b></div>", "tr"), "<div><span>Veri kaynağı</span><b>Lisanslı veri sağlayıcı</b></div>");
assert.equal(scrubProviderName("Bu kulüp için kayıtlı API-Football maçı yok.", "tr"), "Bu kulüp için kayıtlı maç yok.");
assert.equal(scrubProviderName("Season statistics sourced from API-Football.", "en"), "Season statistics sourced from a licensed data provider.");
assert.equal(
  scrubProviderName('<a href="https://www.api-football.com/documentation-v3" rel="nofollow">API-Football</a> · Kayıt', "tr"),
  "Lisanslı veri sağlayıcı · Kayıt"
);
const ids = { providerName: "api-football", source: "api-football", sourceName: "API-Football" };
assert.deepEqual(scrubDisplayFields(ids), { providerName: "api-football", source: "api-football", sourceName: "Lisanslı veri sağlayıcı" });
assert.equal(hasProviderName("media.api-sports.io"), false);

// 2. Zincir
const ids2 = POSTPROCESS_CHAIN.map((step) => step.id);
assert.ok(ids2.includes("provider-name"), "son-işlem zincirinde provider-name adımı yok");
assert.ok(ids2.indexOf("provider-name") < ids2.indexOf("asset-version"), "provider-name damgadan önce koşmalı");

// 3. Yayımlanan dosyalar
execFileSync(process.execPath, ["scripts/scrub-provider-name.mjs", "--check"], { stdio: "inherit" });

// 4. İstemci betikleri
const clientFiles = ["app.js", "app-compare.js", "match-timeline.js", "match-center-plus-core.js", "matchday-summary.js",
  "radar-pulse.js", "operations-dashboard.js", "live-score-widget.js", "en-live-scores.js", "site.js", "page.css"];
for (const file of clientFiles) {
  for (const target of [file, `public/${file}`]) {
    if (!fs.existsSync(target)) continue;
    assert.equal(hasProviderName(fs.readFileSync(target, "utf8")), false, `${target} sağlayıcı adını taşıyor`);
  }
}

console.log("test-provider-name: tamam");
