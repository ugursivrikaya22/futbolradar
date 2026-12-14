#!/usr/bin/env node
/**
 * AVRUPA LİGİ / KONFERANS LİGİ (ücretli sağlayıcı) — sözleşme denetimi, ağ yok.
 *
 *   • Yalnızca beklenen lig kimliği (3 / 848) ve pencere içi satırlar yazılır.
 *   • Sağlayıcı biçimi korunur: kimlik, "TBD" durumu, sicile uygunluk.
 *   • Kısmi yanıt (sayı yarıya düşerse) o ligi yazdırmaz; diğer satırlara dokunulmaz.
 *   • Kapı kapalıysa betik istek atmadan çıkar.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import { mergeUefaCups } from "./sync-uefa-cup-fixtures.mjs";
import { EUROPEAN_COMPETITIONS, coverageSummary } from "./lib/europeanFixtures.mjs";

const require = createRequire(import.meta.url);
const { evaluateEligibility, pageStateOf } = require("../services/matchSeoPages.js");

let passed = 0;
function check(name, fn) {
  try { fn(); passed += 1; } catch (error) { console.error(`✗ ${name}`); throw error; }
}

const today = "2026-12-06";
const row = (id, leagueId, kickoff, home, away, extra = {}) => ({
  id: String(id), providerId: String(id), league: leagueId === "3" ? "Avrupa Ligi" : "Konferans Ligi",
  competitionId: leagueId === "3" ? "avrupa-ligi" : "konferans-ligi", providerLeagueId: leagueId,
  kickoff, homeTeam: home, awayTeam: away, status: "SCHEDULED", providerStatus: "NS",
  score: { home: null, away: null }, source: "api-football", ...extra
});

check("yalnızca beklenen lig ve pencere; sağlayıcı biçimi ve sicil uygunluğu", () => {
  const other = { id: "gs-fb", competitionId: "super-lig", kickoff: "2026-12-07T20:00:00+03:00", homeTeam: "Galatasaray", awayTeam: "Fenerbahçe", source: "tff" };
  const fetched = {
    "avrupa-ligi": [
      row(1001, "3", "2026-12-10T20:45:00+03:00", "Fenerbahçe", "Lyon"),
      row(1002, "3", "2026-12-10T23:00:00+03:00", "AS Roma", "Celtic", { providerStatus: "TBD" }),
      row(1003, "3", "2027-03-11T20:45:00+03:00", "Porto", "Ajax"),
      row(1004, "39", "2026-12-12T18:00:00+03:00", "Arsenal", "Chelsea")
    ],
    "konferans-ligi": [row(2001, "848", "2026-12-10T20:45:00+03:00", "Samsunspor", "AEK Athens")]
  };
  const { matches, report } = mergeUefaCups([other], fetched, today);
  assert.equal(report["avrupa-ligi"].status, "ok");
  assert.equal(report["avrupa-ligi"].incoming, 2, "pencere dışı ve yanlış lig kimliği girmez");
  assert.equal(report["konferans-ligi"].incoming, 1);
  assert.ok(matches.some((m) => m.id === "gs-fb"), "diğer kaynakların satırı korunur");
  const fb = matches.find((m) => m.homeTeam === "Fenerbahçe");
  assert.equal(fb.providerIds.apiFootball, "1001");
  assert.equal(evaluateEligibility(fb).eligible, true);
  assert.equal(evaluateEligibility(fb).competitionId, "avrupa-ligi");
  const sam = matches.find((m) => m.homeTeam === "Samsunspor");
  assert.equal(evaluateEligibility(sam).competitionId, "konferans-ligi");
  const roma = matches.find((m) => m.homeTeam === "AS Roma");
  const state = pageStateOf({ slug: "x", homeTeam: roma.homeTeam, awayTeam: roma.awayTeam, kickoff: roma.kickoff, status: roma.status, providerStatus: roma.providerStatus, score: roma.score }, Date.parse("2026-12-06T10:00:00Z"));
  assert.equal(state, "tbd", "sağlayıcının saat belirsiz durumu korunur");
});

check("güncelleme: saat değişirse aynı satır güncellenir, eskisi iz olarak kalır", () => {
  const first = mergeUefaCups([], { "avrupa-ligi": [row(1001, "3", "2026-12-10T20:45:00+03:00", "Fenerbahçe", "Lyon")] }, today).matches;
  const second = mergeUefaCups(first, { "avrupa-ligi": [row(1001, "3", "2026-12-10T23:00:00+03:00", "Fenerbahçe", "Lyon")] }, today).matches;
  const rows = second.filter((m) => m.providerIds && m.providerIds.apiFootball === "1001");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kickoff, "2026-12-10T23:00:00+03:00");
  assert.equal(rows[0].rescheduledFrom, "2026-12-10T20:45:00+03:00");
});

check("kısmi yanıt: sayı yarıya düşerse lig yazılmaz; çekilmeyen lige dokunulmaz", () => {
  const full = Array.from({ length: 8 }, (_, index) => row(3000 + index, "3", "2026-12-10T20:45:00+03:00", `Ev ${index}`, `Dep ${index}`));
  const base = mergeUefaCups([], { "avrupa-ligi": full }, today).matches;
  const partial = mergeUefaCups(base, { "avrupa-ligi": full.slice(0, 2) }, today);
  assert.equal(partial.report["avrupa-ligi"].status, "count-drop");
  assert.equal(partial.report["konferans-ligi"].status, "not-fetched");
  assert.equal(partial.matches.length, base.length);
});

check("pencereden düşmüş eski kupa satırı budanır, başka lige dokunulmaz", () => {
  const old = row(9, "3", "2026-11-05T20:45:00+03:00", "Eski", "Maç");
  const oldOther = { ...row(10, "39", "2026-11-05T20:45:00+03:00", "Arsenal", "Chelsea"), competitionId: "premier-league" };
  const { matches } = mergeUefaCups([old, oldOther], { "avrupa-ligi": [row(1001, "3", "2026-12-10T20:45:00+03:00", "Fenerbahçe", "Lyon")] }, today);
  assert.ok(!matches.some((m) => m.id === "9"));
  assert.ok(matches.some((m) => m.id === "10"));
});

check("Şampiyonlar Ligi de ücretli eşitlemede; football-data eşitlemesi onu atlar (çift satır yok)", () => {
  const cl = { ...row(4001, "2", "2026-12-09T23:00:00+03:00", "Galatasaray", "Bayern München"), league: "UEFA Champions League", competitionId: "sampiyonlar-ligi" };
  const { matches, report } = mergeUefaCups([], { "sampiyonlar-ligi": [cl, row(4002, "3", "2026-12-09T23:00:00+03:00", "Yanlış", "Lig")] }, today);
  assert.equal(report["sampiyonlar-ligi"].incoming, 1);
  assert.equal(evaluateEligibility(matches[0]).competitionId, "sampiyonlar-ligi");
  assert.equal(EUROPEAN_COMPETITIONS["sampiyonlar-ligi"].paidProvider, true);
  assert.ok(!("sampiyonlar-ligi" in coverageSummary([], today)));
});

check("Avrupa iş akışı anahtarsızdır ve sözleşme denetimi önce çalışır", () => {
  const official = fs.readFileSync(".github/workflows/official-data.yml", "utf8");
  const european = fs.readFileSync(".github/workflows/european-fixtures.yml", "utf8");
  assert.doesNotMatch(official, /secrets\.|sync-uefa-cup-fixtures|sync-european-fixtures/);
  assert.doesNotMatch(european, /secrets\.|node scripts\/sync-uefa-cup-fixtures\.mjs/);
  assert.match(european, /FUTBOLRADAR_PAID_PROVIDER_REQUESTS: "disabled"/);
  assert.match(european, /FUTBOLRADAR_FOOTBALL_DATA_FIXTURES: "disabled"/);
  assert.ok(european.indexOf("node scripts/test-uefa-cup-fixtures.mjs") < european.indexOf("node scripts/sync-european-fixtures.mjs --apply"));
  assert.match(european, /node scripts\/test-uefa-cup-fixtures\.mjs/);
  for (const file of ["/.github/workflows/official-data.yml", "/data/ucl-editorial-fixtures.json", "/data/fixture-calendar.json", "/public/data/fixture-calendar.json", "/data/european-team-names.json", "/data/operations-policy.json"]) {
    assert.ok(european.includes(`${file}\n`), `${file} seyrek checkout listesinde yok`);
  }
});

check("kapı kapalıyken istek atılmaz, takvim korunur", () => {
  const out = execFileSync(process.execPath, ["scripts/sync-uefa-cup-fixtures.mjs"], { env: { ...process.env, FUTBOLRADAR_PAID_PROVIDER_REQUESTS: "disabled" }, encoding: "utf8" });
  assert.match(out, /istek atılmadı/);
});

console.log(`[uefa-cup-fixtures] ${passed} kontrol geçti.`);
