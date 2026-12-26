import assert from "node:assert/strict";
import fs from "node:fs";
import { COMPETITIONS, buildSnapshot } from "./sync-european-standings-snapshot.mjs";

const store = JSON.parse(fs.readFileSync("data/league-standings.json", "utf8"));
for (const id of COMPETITIONS) assert.ok(store[id]?.table?.length >= 18, `${id}: depoda tablo yok`);

const row = (id, rank, won, drawn, lost, gf, ga) => ({ id, name: `T${id}`, logo: `L${id}`, rank, played: won + drawn + lost, won, drawn, lost, goalsFor: gf, goalsAgainst: ga, goalDifference: gf - ga, points: won * 3 + drawn, season: "2026", form: ["W"] });
const previous = { league: "X", season: "2026", updatedAt: "2026-11-06T00:00:00Z", source: "eski", table: [row("1", 1, 2, 0, 0, 4, 1), row("2", 2, 0, 0, 2, 1, 4)] };
const live = (rows, extra = {}) => ({ ok: true, updatedAt: "2026-12-26T00:00:00Z", meta: { degraded: false }, data: rows, ...extra });
const good = [row("2", 1, 3, 0, 2, 9, 5), row("1", 2, 2, 0, 3, 5, 9)];

const { entry } = buildSnapshot(previous, live(good));
assert.deepEqual(entry.table.map((r) => [r.id, r.rank, r.points, r.logo]), [["2", 1, 9, "L2"], ["1", 2, 6, "L1"]]);
assert.equal(entry.updatedAt, "2026-12-26T00:00:00Z");
assert.equal(entry.source, undefined, "eski kaynak adı yeni veriye yapışmamalı");

const rejected = (response, pattern) => assert.match(buildSnapshot(previous, response).reason, pattern);
rejected({ ok: false }, /takım sayısı/);
rejected(live(good, { meta: { degraded: true } }), /yedek/);
rejected(live([good[0], { ...good[1], id: "9" }]), /kimlik/);
rejected(live(good.map((r) => ({ ...r, season: "2025" }))), /sezon/);
rejected(live([{ ...good[0], points: 99 }, good[1]]), /P\(99\)/);
rejected(live(good, { updatedAt: "2026-11-01T00:00:00Z" }), /yeni değil/);
rejected(live([row("1", 1, 1, 0, 0, 1, 0), row("2", 2, 0, 0, 1, 0, 1)]), /geriye/);
rejected(live([{ ...good[0], points: null }, good[1]]), /eksik/);
console.log("PASS european-standings-snapshot");
