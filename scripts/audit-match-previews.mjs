#!/usr/bin/env node
/**
 * MAÇ ÖNÜ ANALİZİ DENETİMİ — önümüzdeki 48 saatteki kapsam maçlarını tarar.
 *
 * KURAL: kapsamdaki (scripts/lib/matchPreviewPage.mjs#PREVIEW_COMPETITIONS)
 * HER maçın maç önü analizi yayında olur ve maça 3 saat kala "son durum"
 * aşamasıyla (sakat-cezalı, muhtemel 11) yeniden üretilir.
 *
 * Her maç için bakılanlar:
 *   • kaynaklarda (takvim, editoryal kayıt, TFF fikstürü) olan maç kalıcı
 *     sicile (data/match-seo-pages.json) girmiş mi?           → not-in-registry
 *   • TR ve EN analiz dosyası diskte var mı?                   → missing
 *   • sayfadaki aşama damgası beklenen aşamayla aynı mı?        → stale-phase
 *
 * MODLAR
 *   --plan     (saatlik koşu, derlemeden ÖNCE, --apply ile) Sorun varsa
 *              data/match-preview-audit.json'a `pending` yazar. Dosya anlamca
 *              değiştiği için koşu derlemeyi tetikler ve analizler AYNI koşuda
 *              üretilip yayınlanır. Sorun sürdükçe `pending` saat damgası
 *              taşır: her saat yeniden denenir.
 *   --verify   (derlemeden SONRA) Üretilemeyen maçları `failures` ve `log`
 *              alanlarına yazar, konsola hata basar. Günlük sağlık raporu
 *              (scripts/daily-health-check.mjs) bu alanları okur.
 *   --live     (bağımsız saatlik iş, .github/workflows/match-preview-audit.yml)
 *              YAYINDAKİ analiz sayfalarını okur. Sorun varsa --apply ile
 *              denetim dosyasını yazar; iş akışı commit'ler ve commit Vercel
 *              derlemesini tetikler (analiz üretilip yayınlanır).
 *              --check-deployment: son commit'in dağıtımı sürüyorsa yeniden
 *              tetikleme yapılmaz ve "üretilemedi" sayılmaz.
 *
 * Bu betik sağlayıcıya istek ATMAZ; yalnızca depodaki dosyaları okur.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  AUDIT_WINDOW_MS,
  PREVIEW_COMPETITIONS as PREVIEW_COMPETITIONS_LIST,
  isPreviewCompetition,
  isPreviewEntry,
  previewPathEn,
  previewPathTr,
  previewPhase,
  readPhaseFromHtml
} from "./lib/matchPreviewPage.mjs";

const require = createRequire(import.meta.url);
const AUDIT_FILE = path.join("data", "match-preview-audit.json");
const LOG_FILE = path.join("outputs", "match-preview-audit.log");
const LOG_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** Üretilemeyen maç için en fazla bu kadar saatlik yeniden deneme (derleme) tetiklenir. */
export const MAX_RETRIES = 3;
const REPO = "ugursivrikaya22/futbolradar";

function readJson(root, relative, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
  } catch {
    return fallback;
  }
}

function hourKey(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 13);
}

/** Kaynaklarda duran, kapsamda ve pencerede olan maçlar (sicilde olmasa bile). */
function sourceMatches(root, nowMs) {
  return sourceMatchesIn(root, nowMs, nowMs + AUDIT_WINDOW_MS);
}

function sourceMatchesIn(root, nowMs, untilMs) {
  const { evaluateEligibility } = require("../services/matchSeoPages.js");
  const { canonicalStatus } = require("../services/matchStatus.js");
  const calendar = readJson(root, "data/fixture-calendar.json", { matches: [] });
  const editorial = readJson(root, "data/matches.json", []);
  const fixtures = readJson(root, "data/super-lig-fixtures.json", { rounds: [] });
  let confirmed = null;
  try { confirmed = require("../services/superLigFixtureService.js").CONFIRMED_FIXTURE_STATUSES; } catch { confirmed = null; }
  const rows = [];
  for (const match of Array.isArray(calendar.matches) ? calendar.matches : []) rows.push(match);
  for (const match of Array.isArray(editorial) ? editorial : (editorial.matches || [])) rows.push(match);
  for (const round of fixtures.rounds || []) {
    for (const match of round.matches || []) {
      if (!match || !match.kickoff) continue;
      if (confirmed && !confirmed.has(match.fixtureStatus)) continue;
      rows.push({ ...match, league: "Süper Lig", competitionId: "super-lig", round: round.round });
    }
  }
  const out = [];
  for (const match of rows) {
    const kickoff = Date.parse(match && match.kickoff);
    if (!Number.isFinite(kickoff) || kickoff < nowMs || kickoff > untilMs) continue;
    const status = canonicalStatus(match.status || match.providerStatus);
    if (["FINISHED", "AWARDED", "CANCELLED", "ABANDONED", "POSTPONED", "LIVE", "HALFTIME"].includes(status)) continue;
    let eligibility;
    try { eligibility = evaluateEligibility(match); } catch { continue; }
    if (!eligibility.eligible || !isPreviewCompetition(eligibility.competitionId)) continue;
    out.push(match);
  }
  return out;
}

/**
 * Denetim çekirdeği — saf okuma. `root` altındaki dosyalara bakar.
 */
export function auditPreviews({ root = process.cwd(), now = Date.now() } = {}) {
  const { identityOf, pageStateOf } = require("../services/matchSeoPages.js");
  const registry = readJson(root, "data/match-seo-pages.json", { pages: [] });
  const pages = Array.isArray(registry.pages) ? registry.pages : [];
  const byIdentity = new Map();
  const byApiFootball = new Map();
  for (const entry of pages) {
    if (entry.identity) byIdentity.set(entry.identity, entry);
    if (entry.providerIds && entry.providerIds.apiFootball) byApiFootball.set(String(entry.providerIds.apiFootball), entry);
  }

  const matches = [];
  const seen = new Set();
  const inWindow = (entry) => {
    const kickoff = Date.parse(entry.kickoff);
    return Number.isFinite(kickoff) && kickoff >= now && kickoff <= now + AUDIT_WINDOW_MS;
  };

  for (const entry of pages) {
    if (!isPreviewEntry(entry) || !inWindow(entry)) continue;
    const state = pageStateOf(entry, now);
    if (state !== "pre" && state !== "tbd") continue;
    seen.add(entry.slug);
    const expectedPhase = previewPhase(entry, state, now);
    const files = [previewPathTr(entry.slug), previewPathEn(entry.enSlug)];
    const problems = [];
    for (const relative of files) {
      const full = path.join(root, relative);
      if (!fs.existsSync(full)) { problems.push(`missing:${relative}`); continue; }
      const phase = readPhaseFromHtml(fs.readFileSync(full, "utf8"));
      if (phase !== expectedPhase) problems.push(`stale-phase:${relative}:${phase || "none"}->${expectedPhase}`);
    }
    matches.push({
      key: entry.slug,
      slug: entry.slug,
      kickoff: entry.kickoff,
      competitionId: entry.competitionId,
      expectedPhase,
      status: problems.length ? (problems.some((p) => p.startsWith("missing")) ? "missing" : "stale-phase") : "ok",
      problems
    });
  }

  for (const match of sourceMatches(root, now)) {
    const ids = match.providerIds || {};
    const known = (ids.apiFootball && byApiFootball.get(String(ids.apiFootball))) || byIdentity.get(identityOf(match));
    if (known) continue;
    const key = identityOf(match) || `${match.homeTeam}|${match.awayTeam}|${match.kickoff}`;
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push({
      key,
      slug: null,
      kickoff: match.kickoff,
      competitionId: match.competitionId || match.league || null,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      expectedPhase: null,
      status: "not-in-registry",
      problems: ["not-in-registry"]
    });
  }

  matches.sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)) || String(a.key).localeCompare(String(b.key)));
  return { matches, problems: matches.filter((row) => row.status !== "ok") };
}

function appendLog(root, lines) {
  if (!lines.length) return;
  const file = path.join(root, LOG_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, lines.map((line) => `${line}\n`).join(""), "utf8");
}

/**
 * Yalnızca ANLAMCA değişince yazar: `checkedAt` gibi gözlem alanları
 * (services/operationsPolicy.js#OBSERVATION_KEYS) tek başına commit/derleme
 * tetiklemez.
 */
function writeAudit(root, value) {
  const { version } = require("../services/operationsPolicy.js");
  const file = path.join(root, AUDIT_FILE);
  const payload = `${JSON.stringify(value, null, 2)}\n`;
  const previousRaw = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  let previous = null;
  try { previous = previousRaw ? JSON.parse(previousRaw) : null; } catch { previous = null; }
  // Pencereye giren/çıkan maç listesi tek başına commit (= Vercel derlemesi) sebebi değildir.
  const decisive = (row) => ({ pending: row.pending || [], failures: row.failures || [], log: row.log || [], coverage: row.coverage || [] });
  if (previous && version(decisive(previous)) === version(decisive(value))) return false;
  fs.writeFileSync(file, payload, "utf8");
  const mirror = path.join(root, "public", AUDIT_FILE);
  if (fs.existsSync(path.dirname(mirror))) fs.writeFileSync(mirror, payload, "utf8");
  return true;
}

function summaryRows(matches) {
  return matches.map(({ key, slug, kickoff, competitionId, expectedPhase, status }) => ({ key, slug, kickoff, competitionId, expectedPhase, status }));
}

export function planRun({ root = process.cwd(), now = Date.now(), apply = false } = {}) {
  const previous = readJson(root, AUDIT_FILE, {});
  const { matches, problems } = auditPreviews({ root, now });
  const hour = hourKey(now);
  const next = {
    version: 1,
    windowHours: AUDIT_WINDOW_MS / 3600000,
    checkedAt: new Date(now).toISOString(),
    matches: summaryRows(matches),
    // Sorun sürdükçe saat damgası değişir → dosya anlamca değişir → derleme
    // yeniden tetiklenir (bir saat sonra tekrar dener).
    pending: problems.map((row) => ({ key: row.key, reason: row.status, problems: row.problems, hour })),
    failures: Array.isArray(previous.failures) ? previous.failures : [],
    log: Array.isArray(previous.log) ? previous.log : [],
    coverage: coverageGaps({ root, now })
  };
  const lines = problems.map((row) => `${new Date(now).toISOString()} plan ${row.status} ${row.key} ${row.problems.join(",")}`);
  for (const line of lines) console.warn(`[match-preview-audit] ${line}`);
  console.log(`[match-preview-audit] plan: 48 saatte ${matches.length} maç, ${problems.length} sorun (${problems.length ? "derleme tetiklenecek" : "hepsi yayında"}).`);
  if (apply) {
    writeAudit(root, next);
    appendLog(root, lines);
  }
  return next;
}

export function verifyRun({ root = process.cwd(), now = Date.now(), apply = false } = {}) {
  const previous = readJson(root, AUDIT_FILE, {});
  const { matches, problems } = auditPreviews({ root, now });
  const stamp = new Date(now).toISOString();
  const oldFailures = new Map((Array.isArray(previous.failures) ? previous.failures : []).map((row) => [row.key, row]));
  const failures = problems.map((row) => {
    const old = oldFailures.get(row.key);
    return {
      key: row.key,
      slug: row.slug,
      kickoff: row.kickoff,
      competitionId: row.competitionId,
      reason: row.status,
      problems: row.problems,
      firstSeenAt: old ? old.firstSeenAt : stamp,
      lastSeenAt: stamp,
      attempts: (old ? Number(old.attempts) || 0 : 0) + 1
    };
  });
  const resolved = [...oldFailures.keys()].filter((key) => !failures.some((row) => row.key === key));
  const events = [
    ...failures.map((row) => ({ at: stamp, key: row.key, event: "failed", reason: row.reason, problems: row.problems })),
    ...resolved.map((key) => ({ at: stamp, key, event: "resolved" }))
  ];
  const log = [...(Array.isArray(previous.log) ? previous.log : []), ...events]
    .filter((row) => Date.parse(row.at) >= now - LOG_RETENTION_MS)
    .slice(-500);
  const next = {
    version: 1,
    windowHours: AUDIT_WINDOW_MS / 3600000,
    checkedAt: stamp,
    matches: summaryRows(matches),
    pending: [],
    failures,
    log,
    coverage: coverageGaps({ root, now })
  };
  for (const row of failures) console.error(`[match-preview-audit] ÜRETİLEMEDİ: ${row.key} (${row.reason}; ${row.problems.join(", ")}) — deneme ${row.attempts}`);
  for (const key of resolved) console.log(`[match-preview-audit] düzeldi: ${key}`);
  console.log(`[match-preview-audit] doğrulama: 48 saatte ${matches.length} maç, ${failures.length} üretilemeyen analiz.`);
  if (apply) {
    writeAudit(root, next);
    appendLog(root, events.map((row) => `${row.at} verify ${row.event} ${row.key}${row.reason ? ` ${row.reason}` : ""}${row.problems ? ` ${row.problems.join(",")}` : ""}`));
  }
  return next;
}

/**
 * Pencerede beklenen maçlar: sicildeki kapsam maçları + kaynakta olup sicile
 * henüz girmemiş maçlar (slug'ı derlemenin vereceğiyle AYNI kuraldan).
 */
export function expectedMatches({ root = process.cwd(), now = Date.now() } = {}) {
  const seo = require("../services/matchSeoPages.js");
  const { evaluateEligibility } = seo;
  const registry = readJson(root, "data/match-seo-pages.json", { pages: [] });
  const pages = Array.isArray(registry.pages) ? registry.pages : [];
  const out = new Map();
  for (const entry of pages) {
    if (!isPreviewEntry(entry)) continue;
    const kickoff = Date.parse(entry.kickoff);
    if (!Number.isFinite(kickoff) || kickoff < now || kickoff > now + AUDIT_WINDOW_MS) continue;
    const state = seo.pageStateOf(entry, now);
    if (state !== "pre" && state !== "tbd") continue;
    out.set(entry.identity || entry.slug, { key: entry.slug, slug: entry.slug, enSlug: entry.enSlug, kickoff: entry.kickoff, competitionId: entry.competitionId, expectedPhase: previewPhase(entry, state, now), inRegistry: true });
  }
  for (const match of sourceMatches(root, now)) {
    const identity = seo.identityOf(match);
    if (!identity || out.has(identity)) continue;
    const slug = seo.trSlugFor(match.homeTeam, match.awayTeam, match.kickoff);
    const enSlug = seo.enSlugFor(match.homeTeam, match.awayTeam, match.kickoff);
    if (!slug || !enSlug) continue;
    if ([...out.values()].some((row) => row.slug === slug)) continue;
    const competitionId = evaluateEligibility(match).competitionId;
    out.set(identity, { key: slug, slug, enSlug, kickoff: match.kickoff, competitionId, expectedPhase: previewPhase(match, "pre", now), inRegistry: false });
  }
  return [...out.values()].sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)) || a.key.localeCompare(b.key));
}

async function fetchPhase(url, fetcher) {
  try {
    const response = await fetcher(url, { redirect: "follow", headers: { "user-agent": "FutbolRadar-preview-audit" }, signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return { state: "missing" };
    if (!response.ok) return { state: "unreachable", detail: `HTTP ${response.status}` };
    const phase = readPhaseFromHtml(await response.text());
    return phase ? { state: "ok", phase } : { state: "missing", detail: "no-preview-marker" };
  } catch (error) {
    return { state: "unreachable", detail: String(error && error.message || error).slice(0, 120) };
  }
}

/** Son `main` commit'inin Vercel dağıtımı hâlâ sürüyor mu? (GitHub commit durumu) */
export function vercelDeploymentPending() {
  try {
    const commit = JSON.parse(execFileSync("gh", ["api", `repos/${REPO}/commits/main`], { encoding: "utf8", timeout: 20000 }));
    const status = JSON.parse(execFileSync("gh", ["api", `repos/${REPO}/commits/${commit.sha}/status`], { encoding: "utf8", timeout: 20000 }));
    const vercel = (status.statuses || []).find((row) => row.context === "Vercel");
    return Boolean(vercel && vercel.state === "pending");
  } catch {
    return false;
  }
}

/**
 * CANLI DENETİM (bağımsız saatlik iş, .github/workflows/match-preview-audit.yml).
 *
 * Site her `main` commit'inde Vercel derlemesiyle yeniden üretilir; depodaki
 * HTML değil, YAYINDAKİ sayfa esastır. Önümüzdeki 48 saatin her maçı için TR
 * ve EN analiz adresi okunur:
 *   404 / işaret yok          → missing
 *   aşama beklenenden farklı  → stale-phase (3 saat güncellemesi)
 *   ağ hatası / 5xx           → unreachable (uyarı; eksik sayılmaz)
 * Sorun varsa `pending` (saat damgalı) yazılır; iş akışı dosyayı commit'ler
 * ve commit Vercel derlemesini tetikler → analiz üretilip yayınlanır. Bir
 * önceki saatte de bekleyen ve arada dağıtım tamamlanmış maç "üretilemedi"
 * sayılır: `failures` + `log` (günlük rapor) ve konsol hatası.
 */
export async function liveRun({ root = process.cwd(), now = Date.now(), fetcher = fetch, origin = "https://www.futbolradar.com", deploymentPending = false, apply = false } = {}) {
  const previous = readJson(root, AUDIT_FILE, {});
  const expected = expectedMatches({ root, now });
  const hour = hourKey(now);
  const stamp = new Date(now).toISOString();
  const rows = [];
  for (const match of expected) {
    const tr = await fetchPhase(`${origin}/mac-onu-analiz/${match.slug}`, fetcher);
    const en = await fetchPhase(`${origin}/en/match-preview/${match.enSlug}`, fetcher);
    const problems = [];
    let unreachable = false;
    for (const [label, result] of [["tr", tr], ["en", en]]) {
      if (result.state === "missing") problems.push(`missing:${label}${result.detail ? `:${result.detail}` : ""}`);
      else if (result.state === "unreachable") unreachable = true;
      else if (result.phase !== match.expectedPhase) problems.push(`stale-phase:${label}:${result.phase}->${match.expectedPhase}`);
    }
    rows.push({ ...match, status: problems.length ? (problems.some((p) => p.startsWith("missing")) ? "missing" : "stale-phase") : unreachable ? "unreachable" : "ok", problems });
  }
  const problems = rows.filter((row) => row.status === "missing" || row.status === "stale-phase");
  const previousPending = new Map((Array.isArray(previous.pending) ? previous.pending : []).map((row) => [row.key, row]));
  const previousFailures = new Map((Array.isArray(previous.failures) ? previous.failures : []).map((row) => [row.key, row]));
  // Bir saat önce de bekliyordu ve arada dağıtım bitti → üretilemedi.
  const failures = [];
  for (const row of problems) {
    const old = previousFailures.get(row.key);
    const waited = previousPending.get(row.key);
    // Deneme sınırına ulaşan kayıt DONDURULUR: aynı kalır, yeniden tetiklemez.
    if (old && Number(old.attempts) >= MAX_RETRIES) { failures.push(old); continue; }
    if (old && deploymentPending) { failures.push(old); continue; }
    if (old || (waited && waited.hour !== hour && !deploymentPending)) {
      failures.push({ key: row.key, slug: row.slug, kickoff: row.kickoff, competitionId: row.competitionId, reason: row.status, problems: row.problems, firstSeenAt: old ? old.firstSeenAt : stamp, lastSeenAt: stamp, attempts: (old ? Number(old.attempts) || 0 : 0) + 1 });
    }
  }
  const exhausted = new Set(failures.filter((row) => Number(row.attempts) >= MAX_RETRIES).map((row) => row.key));
  const resolved = [...previousFailures.keys()].filter((key) => !failures.some((row) => row.key === key));
  const events = [
    ...failures.filter((row) => !previousFailures.has(row.key)).map((row) => ({ at: stamp, key: row.key, event: "failed", reason: row.reason, problems: row.problems })),
    ...resolved.map((key) => ({ at: stamp, key, event: "resolved" }))
  ];
  const next = {
    version: 1,
    mode: "live",
    windowHours: AUDIT_WINDOW_MS / 3600000,
    checkedAt: stamp,
    matches: rows.map(({ key, slug, kickoff, competitionId, expectedPhase, status, inRegistry }) => ({ key, slug, kickoff, competitionId, expectedPhase, status, inRegistry })),
    // Dağıtım sürerken yeniden tetikleme yapılmaz (aynı commit zaten derleniyor).
    pending: deploymentPending ? (Array.isArray(previous.pending) ? previous.pending : []) : problems.filter((row) => !exhausted.has(row.key)).map((row) => ({ key: row.key, reason: row.status, problems: row.problems, hour })),
    failures,
    log: [...(Array.isArray(previous.log) ? previous.log : []), ...events].filter((row) => Date.parse(row.at) >= now - LOG_RETENTION_MS).slice(-500),
    coverage: coverageGaps({ root, now })
  };
  for (const row of rows.filter((r) => r.status !== "ok")) console.log(`::${failures.some((f) => f.key === row.key) ? "error" : "warning"} title=Maç önü analizi::${row.key} — ${row.status} ${row.problems.join(", ")}`);
  for (const gap of next.coverage) console.log(`::warning title=Fikstür verisi yok::${gap.competitionId} — önümüzdeki ${gap.days} günde hiçbir kaynakta maç yok (ara dönem değilse fikstür verisi eksik).`);
  console.log(`[match-preview-audit] canlı: 48 saatte ${rows.length} maç, ${problems.length} sorun, ${failures.length} üretilemeyen${deploymentPending ? " (dağıtım sürüyor; yeniden tetikleme yok)" : ""}.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = ["## Maç önü analizi denetimi (canlı site)", "", `48 saatlik pencerede **${rows.length}** maç, **${problems.length}** sorun, **${failures.length}** üretilemeyen.`, ""];
    if (rows.length) lines.push("| Maç | Başlama | Beklenen aşama | Durum |", "|---|---|---|---|", ...rows.map((row) => `| ${row.key} | ${row.kickoff} | ${row.expectedPhase} | ${row.status}${row.problems.length ? ` (${row.problems.join(", ")})` : ""} |`));
    if (next.coverage.length) lines.push("", "**Fikstür verisi olmayan yarışmalar:** " + next.coverage.map((gap) => gap.competitionId).join(", "));
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  }
  let changed = false;
  if (apply) {
    changed = writeAudit(root, next);
    appendLog(root, events.map((row) => `${row.at} live ${row.event} ${row.key}${row.reason ? ` ${row.reason}` : ""}`));
  }
  return { ...next, changed };
}

/**
 * KAPSAM BOŞLUĞU: kapsamdaki bir yarışmanın önümüzdeki 7 gününde hiçbir
 * kaynakta (sicil, takvim, editoryal, TFF fikstürü) maç yoksa, denetim o
 * yarışmanın maçlarını GÖREMEZ. Bu bir uyarıdır (ara dönem de olabilir);
 * günlük raporda ve iş özetinde görünür.
 */
export function coverageGaps({ root = process.cwd(), now = Date.now(), days = 7 } = {}) {
  const seo = require("../services/matchSeoPages.js");
  const horizon = now + days * 86400000;
  const seen = new Set();
  const registry = readJson(root, "data/match-seo-pages.json", { pages: [] });
  for (const entry of Array.isArray(registry.pages) ? registry.pages : []) {
    const kickoff = Date.parse(entry.kickoff);
    if (Number.isFinite(kickoff) && kickoff >= now && kickoff <= horizon) seen.add(entry.competitionId);
  }
  for (const match of sourceMatchesIn(root, now, horizon)) {
    try { seen.add(seo.evaluateEligibility(match).competitionId); } catch { /* yok say */ }
  }
  return PREVIEW_COMPETITIONS_LIST.filter((id) => !seen.has(id)).map((competitionId) => ({ competitionId, days }));
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const nowArg = args.find((arg) => arg.startsWith("--now="));
  const now = nowArg ? Date.parse(nowArg.slice(6)) : Date.now();
  if (args.includes("--live")) {
    const result = await liveRun({ apply, now, deploymentPending: args.includes("--check-deployment") ? vercelDeploymentPending() : false });
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${result.changed ? "true" : "false"}\n`);
  } else if (args.includes("--verify")) verifyRun({ apply, now });
  else planRun({ apply, now });
}
