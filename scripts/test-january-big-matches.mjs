#!/usr/bin/env node
/**
 * Ocak 2027'nin büyük maçları: Süper Kupa ve Türk takımlarının Avrupa maçları
 * kendi sayfasını alır; saat, kanal ve "yalın Süper Kupa" kuralı korunur.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { clockLocativeTr } from "./lib/matchSeoPage.mjs";

const require = createRequire(import.meta.url);
const { evaluateEligibility, trSlugFor } = require("../services/matchSeoPages.js");
const { applyVerifiedBroadcast, broadcastChannel } = require("../services/broadcastSchedule.js");
const { competitionLabel } = require("../services/i18n.js");
const load = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

const matches = [...load("data/matches.json"), ...load("data/ucl-editorial-fixtures.json")];
const expected = {
  "galatasaray-konyaspor-4-ocak-2027": ["2027-01-04T20:30:00+03:00", "turkcell-super-kupa", "ATV / A Spor"],
  "trabzonspor-fenerbahce-5-ocak-2027": ["2027-01-05T20:30:00+03:00", "turkcell-super-kupa", "ATV / A Spor"],
  "galatasaray-feyenoord-19-ocak-2027": ["2027-01-19T20:45:00+03:00", "sampiyonlar-ligi", "TRT"],
  "fenerbahce-villarreal-20-ocak-2027": ["2027-01-20T20:45:00+03:00", "sampiyonlar-ligi", "TRT"],
  "besiktas-union-st-gilloise-21-ocak-2027": ["2027-01-21T20:45:00+03:00", "avrupa-ligi", "TRT"],
  "paris-saint-germain-galatasaray-27-ocak-2027": ["2027-01-27T23:00:00+03:00", "sampiyonlar-ligi", "TRT"],
  "atletico-madrid-fenerbahce-27-ocak-2027": ["2027-01-27T23:00:00+03:00", "sampiyonlar-ligi", "TRT"],
  "omonia-nicosia-besiktas-28-ocak-2027": ["2027-01-28T23:00:00+03:00", "avrupa-ligi", "TRT"]
};
for (const [slug, [kickoff, competitionId, channel]] of Object.entries(expected)) {
  const found = matches.filter((match) => trSlugFor(match.homeTeam, match.awayTeam, match.kickoff) === slug);
  assert.equal(found.length, 1, `${slug}: tek kayıt`);
  assert.equal(found[0].kickoff, kickoff, `${slug}: saat`);
  const verdict = evaluateEligibility(found[0]);
  assert.deepEqual([verdict.eligible, verdict.competitionId], [true, competitionId], `${slug}: sayfa açılır`);
  assert.ok(broadcastChannel(applyVerifiedBroadcast(found[0])).startsWith(channel), `${slug}: kanal`);
}
assert.equal(evaluateEligibility({ homeTeam: "Inter", awayTeam: "Lazio", kickoff: "2026-12-22T22:00:00+03:00", league: "Süper Kupa" }).eligible, false, "yalın ad başka ülkenin kupasını açmaz");
assert.equal(competitionLabel("Turkcell Süper Kupa", "en"), "Turkish Super Cup");
assert.deepEqual(["20:30", "20:45", "20:00", "23:00", "19:00", "21:40", "17:15"].map(clockLocativeTr),
  ["20:30'da", "20:45'te", "20:00'de", "23:00'te", "19:00'da", "21:40'ta", "17:15'te"]);
console.log("Ocak büyük maç testleri geçti.");
