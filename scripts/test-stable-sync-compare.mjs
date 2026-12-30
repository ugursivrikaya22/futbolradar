import assert from "node:assert/strict";
import {
  calendarMateriallyDifferent,
  cupMateriallyDifferent,
  preserveUnchangedMatchFetchedAt
} from "./lib/stableSyncCompare.mjs";

const calendar = {
  fetchedAt: "2026-11-30T13:17:56.833Z",
  matches: [{ id: "a", status: "SCHEDULED", fetchedAt: "2026-12-29T01:00:00.000Z" }],
  europeanSync: { at: "2026-12-29T01:00:00.000Z", fallbackRows: 1 },
  uclEditorialSync: { at: "2026-12-09T12:35:00.000Z", rows: 1 }
};
const stamped = {
  ...calendar,
  matches: [{ id: "a", status: "SCHEDULED", fetchedAt: "2026-12-29T03:00:00.000Z" }],
  europeanSync: { at: "2026-12-29T03:00:00.000Z", fallbackRows: 1 },
  uclEditorialSync: { at: "2026-12-29T03:00:00.000Z", rows: 1 }
};
assert.equal(calendarMateriallyDifferent(calendar, stamped), false);
assert.equal(
  calendarMateriallyDifferent(calendar, { ...stamped, matches: [{ id: "a", status: "FINISHED", fetchedAt: stamped.matches[0].fetchedAt }] }),
  true
);
assert.equal(preserveUnchangedMatchFetchedAt(calendar.matches, stamped.matches)[0].fetchedAt, calendar.matches[0].fetchedAt);
assert.equal(
  calendarMateriallyDifferent(calendar, {
    ...stamped,
    europeanSync: { at: "2026-12-29T22:50:36.406Z", fallbackRows: 248, coverage: { "premier-league": { rows: 60 } } }
  }),
  false,
  "coverage-only europeanSync drift is not a publication"
);

const cup = {
  retrievedAt: "2026-12-28",
  retrievedAtIso: "2026-12-28T22:26:22.591Z",
  currentRound: 5,
  leagueTables: { "super-lig": { retrievedAt: "2026-12-28T22:26:18.803Z", rows: [{ rank: 1 }] } },
  details: { 1: { fetchedAt: "2026-12-02T14:34:35.410Z", score: "1-0" } }
};
const cupStamped = {
  ...cup,
  retrievedAt: "2026-12-29",
  retrievedAtIso: "2026-12-29T01:37:17.706Z",
  leagueTables: { "super-lig": { retrievedAt: "2026-12-29T01:37:14.974Z", rows: [{ rank: 1 }] } }
};
assert.equal(cupMateriallyDifferent(cup, cupStamped), false);
assert.equal(cupMateriallyDifferent(cup, { ...cupStamped, currentRound: 6 }), true);

console.log("stable sync compare tests passed");
