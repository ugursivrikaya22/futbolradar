"use strict";

const { finalScore } = require("../verifiedFinalReport");
const THREE_HOURS = 3 * 60 * 60 * 1000;
const SLOT = 15 * 60 * 1000;
const kickoffDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
});
const noResultExpected = new Set(["PST", "POSTPONED", "CANC", "CANCELLED", "ABD", "ABANDONED", "AWD", "AWARDED", "WO"]);

function dayOf(time) {
  const parts = Object.fromEntries(kickoffDay.formatToParts(time).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join("-");
}

function unresolvedResults(rows, now) {
  const seen = new Set();
  return rows.filter((row) => {
    if (!row || row.needsReview || row.dataStatus !== "provider" || !row.competitionId) return false;
    if (!/^\d+$/.test(String(row.providerId || row.id || ""))) return false;
    const age = now - Date.parse(row.kickoff);
    if (!(age >= THREE_HOURS && age < THREE_HOURS + SLOT)) return false;
    const status = String(row.providerStatus || row.status || "").toUpperCase();
    if (noResultExpected.has(status) || finalScore(row)) return false;
    const id = String(row.providerId || row.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map((row) => ({ fixtureId: String(row.providerId || row.id), kickoff: row.kickoff }));
}

async function runPostMatchWatchdog({
  now = Date.now(),
  origin = "https://www.futbolradar.com",
  fetcher = fetch,
  log = console.error,
} = {}) {
  // One fixed schedule window; account for dates crossing Istanbul midnight.
  const slot = Math.floor(now / SLOT) * SLOT;
  const until = slot - THREE_HOURS;
  const dates = [...new Set([dayOf(until - SLOT + 1), dayOf(until)])];
  const errors = [];
  let pending = [];
  await Promise.all(dates.map(async (date) => {
    try {
      const response = await fetcher(new URL("/api/matches?date=" + date, origin), { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const payload = await response.json();
      if (!payload || payload.ok !== true || !Array.isArray(payload.data) || payload.meta?.degraded === true) {
        throw new Error("invalid fixture payload");
      }
      if (payload.data.length > 0 && !payload.data.some((row) => row?.dataStatus === "provider" && !row.needsReview)) {
        throw new Error("no verified fixture data");
      }
      pending = pending.concat(unresolvedResults(payload.data, slot));
    } catch {
      log("[post-match] FIXTURE_CHECK_UNAVAILABLE", { date });
      errors.push(date);
    }
  }));
  const unique = new Map(pending.map((row) => [row.fixtureId, row]));
  for (const row of unique.values()) log("[post-match] FINAL_RESULT_OVERDUE", row);
  return { status: errors.length ? "partial" : "complete", pending: unique.size, unavailableDays: errors.length };
}

module.exports = { runPostMatchWatchdog, unresolvedResults };
