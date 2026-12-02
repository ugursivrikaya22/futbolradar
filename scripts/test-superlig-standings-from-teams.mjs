/**
 * Süper Lig puan durumu teams.json'dan (ağ isteği yok):
 * league-standings.json["super-lig"] teams.json ile aynı tabloyu taşır,
 * tutarsız satır tabloyu bozamaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSuperLigTable } from "./sync-superlig-standings-from-teams.mjs";

const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const teams = read("data/teams.json");
const standings = read("data/league-standings.json")["super-lig"];

const { problems, entry } = buildSuperLigTable(teams, standings);
assert.deepEqual(problems, []);
const pick = (r) => [r.rank, r.team, r.played, r.won, r.drawn, r.lost, r.goalsFor, r.goalsAgainst, r.points];
assert.deepEqual(standings.table.map(pick), entry.table.map(pick),
  "league-standings.json super-lig bayat: node scripts/sync-superlig-standings-from-teams.mjs --apply");
assert.ok(Date.parse(standings.updatedAt) >= Date.parse(entry.updatedAt));

const broken = structuredClone(teams);
broken[0].points += 3;
assert.ok(buildSuperLigTable(broken, standings).problems.some((p) => p.includes("3G+B")), "puan tutarsızlığı yakalanmalı");

console.log(`superlig-standings-from-teams OK (${entry.table.length} takım)`);
