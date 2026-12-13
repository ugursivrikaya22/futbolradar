#!/usr/bin/env node
/** Bağlantı denetimi: derlemede üretilen sayfaları tanıyan eşleyici. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createBuildGeneratedMatcher } from "./lib/buildGeneratedRoutes.mjs";

const isBuildGenerated = createBuildGeneratedMatcher();
for (const target of [
  "/en/archive/squad-2026-2027-amed.html",
  "/en/archive/season-2026-2027.html",
  "/en/on-this-day/30-november",
  "/en/turkish-first-league-standings",
  "/en/turkish-first-league-standings.html"
]) assert.equal(isBuildGenerated(target), true, `${target} derlemede üretilir`);
for (const target of ["/en/stats-hub.html", "/arsiv/sezon-2026-2027.html", "/en/archived.html", "/istatistik-merkezi.html"]) {
  assert.equal(isBuildGenerated(target), false, `${target} depoda olmalı`);
}

// Derleme içindeki kapı atlama yapmaz.
const gate = fs.readFileSync("scripts/verify-production.mjs", "utf8");
assert.match(gate, /\['scripts\/audit-interaction-routes\.mjs', '--strict'\]/);
const audit = fs.readFileSync("scripts/audit-interaction-routes.mjs", "utf8");
assert.match(audit, /!strict && isBuildGenerated/);

console.log("build-generated route matcher tests passed");
