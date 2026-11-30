/**
 * Bugün/yarın etiketleri Europe/Istanbul takviminden, kickoff anına göre.
 * 29 Kasım 23:30 UTC = 30 Kasım TSİ → "bugün".
 * Günün listesi boşsa boş kalır; başka günün maçı bugüne yazılmaz.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { whenPhrase } from "./lib/featuredMatchSpotlight.mjs";

const require = createRequire(import.meta.url);
const { istanbulDay, relativeDayWord, matchesOnIstanbulDay } = require("../services/relativeDayLabel.js");

const clock = new Date("2026-11-29T23:30:00Z");
assert.equal(istanbulDay(clock), "2026-11-30", "23:30Z 29 Kasım, İstanbul'da 30 Kasım");
assert.equal(relativeDayWord("2026-11-29T23:30:00Z", clock, "tr"), "bugün");
assert.equal(relativeDayWord("2026-11-29T23:30:00Z", clock, "en"), "today");
assert.equal(relativeDayWord("2026-11-30T21:00:00+03:00", clock, "tr"), "bugün");
assert.equal(relativeDayWord("2026-11-30T21:00:00+03:00", clock, "en"), "today");

const eveningBefore = new Date("2026-11-29T18:00:00Z");
assert.equal(istanbulDay(eveningBefore), "2026-11-29");
assert.equal(relativeDayWord("2026-11-30T21:00:00+03:00", eveningBefore, "tr"), "yarın");
assert.equal(relativeDayWord("2026-11-30T21:00:00+03:00", eveningBefore, "en"), "tomorrow");

assert.match(whenPhrase({ kickoff: "2026-11-29T23:30:00Z", locale: "tr", now: clock }), /^bugün saat 02:30/);
assert.match(whenPhrase({ kickoff: "2026-11-30T21:00:00+03:00", locale: "en", now: eveningBefore }), /^tomorrow at 21:00/);

const derby = { id: "besiktas-galatasaray-2026-11-30", kickoff: "2026-11-30T21:00:00+03:00", homeTeam: "Beşiktaş", awayTeam: "Galatasaray", status: "SCHEDULED" };
const yesterday = { id: "fenerbahce-erzurumspor-2026-11-29", kickoff: "2026-11-29T19:00:00+03:00", status: "SCHEDULED" };

assert.deepEqual(matchesOnIstanbulDay([], clock), [], "boş gün boş kalır");
assert.deepEqual(matchesOnIstanbulDay([yesterday], clock).map((m) => m.id), [], "dünün maçı bugünün listesine girmez");
assert.deepEqual(matchesOnIstanbulDay([yesterday, derby], clock).map((m) => m.id), [derby.id], "İstanbul günündeki maç listede");
assert.equal(matchesOnIstanbulDay([derby], eveningBefore).length, 0, "aynı maç bir önceki İstanbul gününde bugün değildir");

console.log("PASS: relative day labels — 23:30Z 29 Kasım → bugün; boş gün boş.");
