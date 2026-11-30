#!/usr/bin/env node
/**
 * Sonuç tazeleme kilidi, bitmiş maçın skoru, fikstürden puan ve bayatlık.
 *
 * Skorlar bu dosyada yalnızca aritmetik örnektir; data/ altına yazılmaz
 * ve API-Football'dan gelmiş bir sonuç gibi sunulmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { lockIsHeld, LOCK_TTL_MS } = require("../services/cron/runStore.js");
const { sharedLockDecision, VERCEL_LOCK_FRESH_MS } = await import("./run-scheduled-update.mjs");
const status = require("../services/matchStatus.js");
const seo = require("../services/matchSeoPages.js");
const standings = require("../services/liveStandings.js");
const { checkDataStaleness } = require("../services/dataStaleness.js");

const NOW = Date.parse("2026-11-30T09:00:00Z");
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`not ok - ${name}\n${error.stack}`);
  }
}

function vercelRow(patch) {
  return {
    acquired: false,
    row: {
      runner: "vercel",
      status: "failed",
      changed: false,
      heartbeat_at: "2026-11-30T02:01:34.871Z",
      started_at: "2026-11-30T02:00:21.491Z",
      ...patch
    }
  };
}

await check("failed Vercel lock is released even when the heartbeat is fresh", () => {
  const fresh = new Date(NOW - 60 * 1000).toISOString();
  const row = { runner: "vercel", status: "failed", changed: false, heartbeat_at: fresh, started_at: fresh };
  assert.equal(lockIsHeld(row, NOW), false);
  const decision = sharedLockDecision({ acquired: false, row }, NOW);
  assert.equal(decision.skip, false);
  assert.equal(decision.reclaim, true);
  assert.match(decision.reason, /failed/);
});

await check("a fresh running Vercel lock still blocks, so two writers do not both call the provider", () => {
  const decision = sharedLockDecision(vercelRow({
    status: "running",
    heartbeat_at: new Date(NOW - 60 * 1000).toISOString()
  }), NOW);
  assert.equal(decision.skip, true);
  assert.equal(decision.reclaim, false);
  assert.equal(decision.reason, "vercel-running");
});

await check("an expired running lock is released after the TTL", () => {
  const heartbeat = new Date(NOW - LOCK_TTL_MS - 1000).toISOString();
  const row = { runner: "vercel", status: "running", changed: false, heartbeat_at: heartbeat, started_at: heartbeat };
  assert.equal(lockIsHeld(row, NOW), false);
  assert.equal(VERCEL_LOCK_FRESH_MS, LOCK_TTL_MS);
  const decision = sharedLockDecision({ acquired: false, row }, NOW);
  assert.equal(decision.skip, false);
  assert.equal(decision.reclaim, true);
  assert.match(decision.reason, /expired/);
});

await check("a completed Vercel run that changed no files does not block; one that published data does", () => {
  const empty = sharedLockDecision(vercelRow({ status: "complete", changed: false }), NOW);
  assert.equal(empty.skip, false);
  assert.equal(empty.reclaim, true);
  const published = sharedLockDecision(vercelRow({
    status: "complete",
    changed: true,
    heartbeat_at: new Date(NOW - 60 * 1000).toISOString()
  }), NOW);
  assert.equal(published.skip, true);
  assert.equal(published.reclaim, false);
});

await check("a lock this run already owns, or one held by GitHub Actions, is not a Vercel skip", () => {
  assert.equal(sharedLockDecision({ acquired: true, row: { runner: "vercel", status: "failed" } }, NOW).skip, false);
  const ours = sharedLockDecision({ acquired: false, row: { runner: "github-actions", status: "running" } }, NOW);
  assert.equal(ours.skip, false);
  assert.equal(ours.reclaim, false);
});

await check("a failed full lock does not stop the mocked 05:00 full-update", async () => {
  const engine = await import("./lib/cronJobEngine.mjs");
  const runs = new Map();
  const key = "full:2026-11-30";
  runs.set(key, {
    run_key: key, type: "full", runner: "vercel", status: "failed", changed: false,
    heartbeat_at: "2026-11-30T02:01:34.871Z", started_at: "2026-11-30T02:00:21.491Z", cursor: { records: [{ id: "api-football-preflight", status: "failed" }] }
  });
  const request = async (pathname, options = {}) => {
    const method = options.method || "GET";
    const [table, query = ""] = String(pathname).split("?");
    if (table !== "cron_runs") return [];
    const body = options.body ? JSON.parse(options.body) : null;
    const runKey = decodeURIComponent((query.match(/run_key=eq\.([^&]+)/) || [])[1] || "");
    if (method === "POST") {
      const row = body[0];
      if (runs.has(row.run_key)) return [];
      runs.set(row.run_key, { ...row, heartbeat_at: new Date().toISOString() });
      return [runs.get(row.run_key)];
    }
    if (method === "PATCH") {
      runs.set(runKey, { ...runs.get(runKey), ...body, heartbeat_at: new Date().toISOString() });
      return [];
    }
    return runKey && runs.has(runKey) ? [runs.get(runKey)] : [];
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fr-full-"));
  fs.mkdirSync(path.join(dir, "data"));
  fs.writeFileSync(path.join(dir, "data", "operations-policy.json"), "{\"mode\":\"normal\"}");
  const executed = [];
  const step = (id, kind, extra = {}) => ({ id, command: process.execPath, args: [`/scripts/${id}.mjs`], kind, source: "api-football", timeoutMs: 60_000, ...extra });
  const pipeline = {
    sourceSteps: () => [step("live-fixtures", "source"), step("standings", "source")],
    fullMaintenanceSteps: () => [],
    transformSteps: () => [],
    validationSteps: () => [],
    providerKeyConfigured: () => false,
    detectProviderCode: () => null,
    nonRetryableProviderCode: () => null
  };
  const result = await engine.runChunk({
    type: "full",
    phase: "start",
    now: () => Date.parse("2026-11-30T02:00:00Z"),
    request,
    pipeline,
    prepare: async () => ({ workdir: dir, baseline: {}, lineage: {} }),
    runProcess: async (_cmd, args) => { executed.push(path.basename(args[0], ".mjs")); return { ok: true, durationMs: 1, output: "" }; },
    budgetMs: 60_000,
    log: () => {}
  });
  assert.notEqual(result.reason, "git-writer-is-github-actions");
  assert.ok(!String(result.reason || "").startsWith("held-by-"), result.reason);
  assert.ok(executed.includes("live-fixtures"), executed.join(","));
  assert.equal(runs.get(key).runner, "vercel");
  assert.notEqual(runs.get(key).status, "failed");
  fs.rmSync(dir, { recursive: true, force: true });
});

await check("a crashed live-fixtures step fails the cron run instead of complete/changedFiles 0", async () => {
  const engine = await import("./lib/cronJobEngine.mjs");
  const crashed = engine.chunkTerminalStatus([{ id: "live-fixtures", status: "failed", required: false }], 0);
  assert.equal(crashed.status, "failed");
  assert.equal(crashed.changed, false);
  const ok = engine.chunkTerminalStatus([{ id: "live-fixtures", status: "success" }], 0);
  assert.equal(ok.status, "complete");
  assert.equal(ok.changed, false);
});

await check("cron preload reads data JSON the function bundle does not ship", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fr-mod-"));
  const bundle = path.join(dir, "bundle");
  const work = path.join(dir, "work");
  fs.mkdirSync(path.join(bundle, "services"), { recursive: true });
  fs.mkdirSync(path.join(work, "data"), { recursive: true });
  fs.writeFileSync(path.join(work, "data", "operations-policy.json"), "{\"mode\":\"normal\"}\n");
  fs.writeFileSync(path.join(bundle, "services", "needs-data.cjs"), "module.exports = require('../data/operations-policy.json');\n");
  const missing = spawnSync(process.execPath, ["-e", "require('./services/needs-data.cjs')"], { cwd: bundle, encoding: "utf8" });
  assert.notEqual(missing.status, 0);
  assert.match(`${missing.stderr}`, /Cannot find module '\.\.\/data\/operations-policy\.json'|Cannot find module/);
  const found = spawnSync(process.execPath, ["--require", path.join(root, "scripts/lib/cronModulePaths.cjs"), "-e", "const v=require('./services/needs-data.cjs'); if(v.mode!=='normal') process.exit(2);"], {
    cwd: bundle,
    encoding: "utf8",
    env: { ...process.env, FUTBOLRADAR_CRON_WORKDIR: work, FUTBOLRADAR_BUNDLE_ROOT: bundle }
  });
  assert.equal(found.status, 0, found.stderr);
  const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.match(config.functions["api/cron/[job].js"].includeFiles, /api\/_utils\.js/);
  assert.doesNotMatch(config.functions["api/cron/[job].js"].includeFiles, /data\//);
  fs.rmSync(dir, { recursive: true, force: true });
});

const kickoff = "2026-11-21T16:00:00+03:00";
const pending = {
  id: "sample-pending",
  homeTeam: "Ev",
  awayTeam: "Deplasman",
  kickoff,
  status: "SCHEDULED",
  providerStatus: "NS",
  score: { home: null, away: null }
};
const finished = {
  ...pending,
  id: "sample-finished",
  status: "FINISHED",
  providerStatus: "FT",
  score: { home: 2, away: 1 }
};

await check("a finished match past kickoff with a result shows the score, not result pending", () => {
  for (const locale of ["tr", "en"]) {
    const phase = status.cardPhase(finished, { nowMs: NOW, locale });
    assert.equal(phase.phase, "final");
    assert.equal(phase.showScore, true);
    assert.notEqual(phase.label, "Sonuç bekleniyor");
    assert.notEqual(phase.label, "Result pending");
  }
  assert.equal(seo.pageStateOf(finished, NOW), "post");
  assert.equal(status.hasReadableScore(finished), true);
});

await check("the same kickoff without a verified result stays result pending and invents no score", () => {
  const phase = status.cardPhase(pending, { nowMs: NOW, locale: "tr" });
  assert.equal(phase.phase, "awaiting-result");
  assert.equal(phase.label, "Sonuç bekleniyor");
  assert.equal(phase.showScore, false);
  assert.equal(status.cardPhase(pending, { nowMs: NOW, locale: "en" }).label, "Result pending");
  assert.equal(seo.pageStateOf(pending, NOW), "pending");
});

await check("standings generation applies a finished fixture result and ignores a pending one", () => {
  const rows = [
    { id: "home", name: "Ev", team: "Ev", rank: 1, played: 10, won: 8, drawn: 1, lost: 1, goalsFor: 23, goalsAgainst: 12, points: 25 },
    { id: "away", name: "Deplasman", team: "Deplasman", rank: 2, played: 10, won: 5, drawn: 3, lost: 2, goalsFor: 15, goalsAgainst: 10, points: 18 }
  ];
  const played = standings.applyLiveMatches(rows, [finished], {});
  const home = played.rows.find((row) => row.id === "home");
  const away = played.rows.find((row) => row.id === "away");
  assert.equal(played.appliedMatchIds.length, 1);
  assert.equal(home.played, 11);
  assert.equal(home.won, 9);
  assert.equal(home.points, 28);
  assert.equal(home.goalsFor, 25);
  assert.equal(home.goalsAgainst, 13);
  assert.equal(away.played, 11);
  assert.equal(away.lost, 3);
  assert.equal(away.points, 18);
  assert.equal(home.rank, 1);

  const untouched = standings.applyLiveMatches(rows, [pending], {});
  assert.equal(untouched.appliedMatchIds.length, 0);
  assert.equal(untouched.rows.find((row) => row.id === "home").points, 25);
  assert.equal(untouched.rows.find((row) => row.id === "home").played, 10);
});

await check("staleness detection flags the 6 Nov fixture calendar and standings on 30 Nov", () => {
  const files = {
    "data/fixture-calendar.json": { fetchedAt: "2026-11-06T12:00:42.273Z" },
    "data/league-standings.json": { "super-lig": { updatedAt: "2026-11-06T02:20:43.916Z" } },
    "data/teams.json": [{ lastStandingsSyncedAt: "2026-11-06T02:20:43.916Z" }],
    "data/super-lig-fixtures.json": { lastVerifiedAt: "2026-11-06T12:00:42.273Z" },
    "data/super-lig-squads.json": []
  };
  const report = checkDataStaleness({ readJson: (file) => files[file], now: NOW });
  const byId = Object.fromEntries(report.results.map((row) => [row.id, row.status]));
  assert.equal(byId["fixture-calendar"], "stale");
  assert.equal(byId["league-standings"], "stale");
  assert.equal(byId["teams-standings"], "stale");
  assert.equal(byId["super-lig-fixtures"], "stale");
  assert.equal(byId["super-lig-squads"], "unknown");
  assert.equal(report.ok, false);
  const calendar = report.stale.find((row) => row.id === "fixture-calendar");
  assert.ok(calendar.ageHours > 48);
  assert.equal(calendar.syncedAt, "2026-11-06T12:00:42.273Z");
});

if (failed) {
  console.error(`${failed} test failed`);
  process.exit(1);
}
console.log("result refresh tests passed");
