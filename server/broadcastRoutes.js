/**
 * YAYIN REHBERİ UÇ NOKTALARI (catch-all `api/[...route].js` içinde; yeni işlev açmaz).
 *
 *   GET  /api/broadcast-watch      Vercel cron (10 dk'da bir). CRON_SECRET zorunlu.
 *                                  Günün maçlarını tarar, sonucu Supabase veri eserine
 *                                  yazar, yeni kanal bulunursa yeniden derleme ister,
 *                                  maça 1 saat kala kanalı olmayanlar için bildirim.
 *   GET  /api/broadcast-status     HERKESE AÇIK, salt okuma. Bugünün (ve yarının)
 *                                  kanal durumunu canlı eserden döner; sayfalardaki
 *                                  `broadcast-live.js` derlemeyi beklemeden günceller.
 *                                  CDN önbelleği 60 sn (s-maxage) — "anında" tazeleme.
 *   GET|POST|DELETE /api/broadcast-override
 *                                  ADMIN. `Authorization: Bearer <EDITOR_TOKEN>` (köşe yazısı
 *                                  yayın ucuyla aynı editör anahtarı). Elle kanal girer/siler;
 *                                  GET elle kayıtları + deneme kütüğünü + uyarıları döner.
 *
 * Hiçbir yanıt ya da kütük satırı anahtar/sır taşımaz.
 */
const crypto = require("crypto");
const { verifyCronRequest, bearerToken } = require("./cronAuth");

const SITE = "https://www.futbolradar.com";
const RUN_BUDGET_MS = 60000;

function send(res, status, payload, cache = "no-store") {
  res.setHeader("Cache-Control", cache);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (typeof res.status === "function" && typeof res.json === "function") return res.status(status).json(payload);
  res.statusCode = status;
  return res.end(JSON.stringify(payload));
}

function fail(res, status, code, message) {
  return send(res, status, { ok: false, error: { code, message } });
}

function tokensMatch(expected, provided) {
  if (!expected || !provided) return false;
  const a = crypto.createHash("sha256").update(String(expected)).digest();
  const b = crypto.createHash("sha256").update(String(provided)).digest();
  return crypto.timingSafeEqual(a, b);
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return null; } }
  if (typeof req.on !== "function") return null;
  const raw = await new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => { data += chunk; if (data.length > 16384) { data = ""; resolve(null); } });
    req.on("end", () => resolve(data));
    req.on("error", () => resolve(null));
  });
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function siteJson(rel, { siteUrl = process.env.SITE_URL || SITE, fetcher = fetch } = {}) {
  const url = `${String(siteUrl).replace(/\/+$/, "")}/${rel}`;
  const res = await fetcher(url, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`site-http-${res.status}: ${rel}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  return { json: JSON.parse(buffer.toString("utf8")), buffer };
}

/** Eser varsa eser, yoksa sitenin yayımladığı sürüm (zincirin başı için gövdesiyle). */
async function loadState(relPath, deps) {
  const store = deps.store;
  let artifact = null;
  try { artifact = await store.readJsonArtifact(relPath, { request: deps.request }); } catch (error) { deps.log(`[broadcast] eser okunamadı ${relPath}: ${error.message}`); }
  if (artifact) return { json: artifact.json, previous: artifact, baseBuffer: null };
  try {
    const site = await siteJson(relPath, deps);
    return { json: site.json, previous: null, baseBuffer: site.buffer };
  } catch {
    return { json: null, previous: null, baseBuffer: null };
  }
}

function defaultDeps(overrides = {}) {
  return {
    env: process.env,
    fetcher: fetch,
    store: require("../services/broadcastStore.js"),
    request: undefined,
    log: (line) => console.log(line),
    now: () => new Date(),
    ...overrides
  };
}

/* ------------------------------------------------------------------ */
/* Cron: /api/broadcast-watch                                          */
/* ------------------------------------------------------------------ */

async function handleBroadcastWatch(req, res, injected = {}) {
  const deps = defaultDeps(injected);
  const auth = verifyCronRequest(req, deps.env);
  if (!auth.ok) return fail(res, 401, auth.code, "Yetkisiz.");
  if (!deps.store.isConfigured() && !injected.store) return send(res, 200, { ok: true, status: "skipped", reason: "supabase-not-configured" });

  const { runBroadcastWatch } = require("../services/broadcastWatch.js");
  const { createFetchText } = require("../services/broadcastFetch.js");
  const { sendBroadcastAlerts } = require("../services/broadcastAlerts.js");
  const verifications = require("../data/broadcast-verifications.json");
  const { PATHS } = deps.store;

  const t0 = Date.now();
  try {
    const [calendar, curated, schedule, log, overrides] = await Promise.all([
      siteJson("data/fixture-calendar.json", deps).then((r) => r.json),
      siteJson("data/matches.json", deps).then((r) => r.json).catch(() => []),
      loadState(PATHS.schedule, deps),
      loadState(PATHS.log, deps),
      loadState(PATHS.overrides, deps)
    ]);
    const matches = [
      ...(Array.isArray(calendar && calendar.matches) ? calendar.matches : []),
      ...(Array.isArray(curated) ? curated : (curated && curated.matches) || [])
    ];
    const manualRecords = [
      ...((overrides.json && Array.isArray(overrides.json.records)) ? overrides.json.records : []),
      ...(Array.isArray(verifications) ? verifications : [])
    ];
    const result = await runBroadcastWatch({
      now: deps.now(),
      matches,
      state: schedule.json || {},
      manualRecords,
      log: (log.json && log.json.entries) || [],
      fetchText: injected.fetchText || createFetchText({ fetcher: deps.fetcher })
    });
    for (const entry of result.entries) deps.log(`[broadcast] ${entry.date} ${entry.kickoff || ""} ${entry.match} · ${entry.source}: ${entry.result}${entry.channels && entry.channels.length ? ` (${entry.channels.join(", ")})` : ""}${entry.reason ? ` — ${entry.reason}` : ""}`);

    // Hiç deneme yapılmadıysa (aranacak maç yok) yazma yok: Supabase'e 10 dk'da bir boş yazım olmasın.
    const wrote = [];
    if (result.entries.length || result.state.dailyScanDay !== (schedule.json || {}).dailyScanDay) {
      await deps.store.writeJsonArtifact(PATHS.schedule, result.state, { previous: schedule.previous, baseBuffer: schedule.baseBuffer, request: deps.request, env: deps.env });
      await deps.store.writeJsonArtifact(PATHS.log, { _comment: "Yayın izleyicisinin deneme kütüğü (son 3 gün). services/broadcastWatch.js yazar.", entries: result.log }, { previous: log.previous, baseBuffer: log.baseBuffer, request: deps.request, env: deps.env });
      wrote.push(PATHS.schedule, PATHS.log);
    }
    let rebuild = null;
    if (result.changed) {
      try { rebuild = await deps.store.requestRebuild({ reason: "broadcast-watch: yeni/değişen kanal", now: deps.now(), request: deps.request }); }
      catch (error) { deps.log(`[broadcast] yeniden derleme isteği yazılamadı: ${error.message}`); }
    }
    const alerts = await sendBroadcastAlerts(result.alerts, { env: deps.env, fetcher: deps.fetcher });
    if (result.alerts.length) deps.log(`[broadcast] bildirim: ${alerts.status}${alerts.reason ? ` (${alerts.reason})` : ""} — ${result.alerts.map((a) => `${a.kickoff} ${a.match}`).join("; ")}`);
    return send(res, 200, { ok: true, status: "complete", durationMs: Date.now() - t0, budgetMs: RUN_BUDGET_MS, summary: result.summary, changed: result.changed, wrote, rebuild, alerts: { count: result.alerts.length, status: alerts.status, sent: alerts.sent || [] } });
  } catch (error) {
    deps.log(`[broadcast] koşu düştü: ${error && error.message}`);
    return fail(res, 500, "BROADCAST_WATCH_FAILED", String((error && error.message) || error).slice(0, 200));
  }
}

/* ------------------------------------------------------------------ */
/* Herkese açık: /api/broadcast-status                                 */
/* ------------------------------------------------------------------ */

function istanbulClock(iso) {
  const d = new Date(String(iso || ""));
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

/** Sayfadaki `data-broadcast-key` ile aynı biçim: gün|ev|deplasman. */
function statusKey(date, home, away) {
  return `${date}|${String(home || "").trim()}|${String(away || "").trim()}`;
}

function buildStatus({ schedule, overrides, verifications, today }) {
  const items = {};
  const put = (record, kind) => {
    if (!record || !record.date || record.date < today || !String(record.turkey || "").trim()) return;
    const key = statusKey(record.date, record.homeTeam, record.awayTeam);
    if (items[key] && items[key].kind === "manual") return;
    const channels = [record.turkey, ...(Array.isArray(record.additionalChannels) ? record.additionalChannels : [])].map((c) => String(c || "").trim()).filter(Boolean);
    items[key] = { kind, state: kind === "manual" ? "verified" : (record.state === "unverified" || record.conflict ? "unverified" : "verified"), channels, sourceUrl: record.sourceUrl || "" };
  };
  for (const record of (overrides && overrides.records) || []) put(record, "manual");
  for (const record of verifications || []) put(record, "manual");
  for (const record of (schedule && schedule.records) || []) put(record, "scan");
  for (const check of (schedule && schedule.checks) || []) {
    if (!check || !check.date || check.date < today) continue;
    const key = statusKey(check.date, check.homeTeam, check.awayTeam);
    if (items[key]) { items[key].lastChecked = istanbulClock(check.lastCheckedAt); continue; }
    items[key] = { kind: "pending", state: "pending", channels: [], lastChecked: istanbulClock(check.lastCheckedAt) };
  }
  return items;
}

async function handleBroadcastStatus(req, res, injected = {}) {
  const deps = defaultDeps(injected);
  if (!["GET", "HEAD"].includes(String(req.method || "GET").toUpperCase())) return fail(res, 405, "METHOD_NOT_ALLOWED", "Yalnızca GET.");
  const { istanbulParts } = require("../services/broadcastWatch.js");
  const today = istanbulParts(deps.now()).day;
  let schedule = null;
  let overrides = null;
  if (deps.store.isConfigured() || injected.store) {
    try {
      const [s, o] = await Promise.all([
        deps.store.readJsonArtifact(deps.store.PATHS.schedule, { request: deps.request }),
        deps.store.readJsonArtifact(deps.store.PATHS.overrides, { request: deps.request })
      ]);
      schedule = s && s.json;
      overrides = o && o.json;
    } catch (error) { deps.log(`[broadcast-status] eser okunamadı: ${error.message}`); }
  }
  // Eser yoksa derlemedeki dosyalar (fail-open).
  if (!schedule) schedule = require("../data/broadcast-schedule.json");
  if (!overrides) overrides = require("../data/broadcast-overrides.json");
  const items = buildStatus({ schedule, overrides, verifications: require("../data/broadcast-verifications.json"), today });
  return send(res, 200, { ok: true, today, scannedAt: (schedule && schedule.scannedAt) || null, items }, "public, max-age=0, s-maxage=60, stale-while-revalidate=120");
}

/* ------------------------------------------------------------------ */
/* Admin: /api/broadcast-override                                      */
/* ------------------------------------------------------------------ */

const LIMITS = { team: 80, channel: 60, note: 400, url: 400 };

function validateOverride(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "JSON gövdesi gerekli." };
  const str = (v) => (typeof v === "string" ? v.trim() : "");
  const date = str(body.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "date YYYY-MM-DD olmalı." };
  const homeTeam = str(body.homeTeam);
  const awayTeam = str(body.awayTeam);
  if (!homeTeam || !awayTeam || homeTeam.length > LIMITS.team || awayTeam.length > LIMITS.team) return { error: "homeTeam ve awayTeam zorunlu (en fazla 80 karakter)." };
  const channels = (Array.isArray(body.channels) ? body.channels : String(body.turkey || "").split(/\s*[,/]\s*/)).map(str).filter(Boolean);
  if (!channels.length || channels.some((c) => c.length > LIMITS.channel) || channels.length > 4) return { error: "En az bir, en fazla dört kanal (her biri en fazla 60 karakter)." };
  const sourceUrl = str(body.sourceUrl);
  if (sourceUrl) {
    const { isAllowedSourceUrl } = require("../services/sourceLinks.js");
    if (sourceUrl.length > LIMITS.url || !/^https:\/\//.test(sourceUrl) || !isAllowedSourceUrl(sourceUrl)) return { error: "sourceUrl izinli bir https kaynağı olmalı (services/sourceLinks.js)." };
  }
  const note = str(body.note).slice(0, LIMITS.note);
  const providerId = str(body.providerId).slice(0, 40);
  return { value: { date, homeTeam, awayTeam, ...(providerId ? { providerId } : {}), turkey: channels[0], ...(channels.length > 1 ? { additionalChannels: channels.slice(1) } : {}), sourceUrl, note } };
}

async function handleBroadcastOverride(req, res, injected = {}) {
  const deps = defaultDeps(injected);
  const method = String(req.method || "GET").toUpperCase();
  if (!["GET", "POST", "DELETE"].includes(method)) { res.setHeader("Allow", "GET, POST, DELETE"); return fail(res, 405, "METHOD_NOT_ALLOWED", "GET, POST ya da DELETE."); }
  const editorToken = String(deps.env.EDITOR_TOKEN || "").trim();
  if (!editorToken) return fail(res, 503, "NOT_CONFIGURED", "EDITOR_TOKEN tanımlı değil.");
  if (!tokensMatch(editorToken, bearerToken(req))) return fail(res, 401, "UNAUTHORIZED", "Yetkisiz.");
  if (!deps.store.isConfigured() && !injected.store) return fail(res, 503, "NOT_CONFIGURED", "Supabase yapılandırılmamış.");

  const { PATHS } = deps.store;
  const current = await loadState(PATHS.overrides, deps);
  const doc = current.json && Array.isArray(current.json.records) ? current.json : { ...(current.json || {}), records: [] };
  const sameMatch = (r, v) => r.date === v.date && r.homeTeam === v.homeTeam && r.awayTeam === v.awayTeam;

  if (method === "GET") {
    const log = await loadState(PATHS.log, deps);
    const entries = (log.json && log.json.entries) || [];
    return send(res, 200, { ok: true, overrides: doc.records, log: entries.slice(-300), alerts: entries.filter((e) => e.source === "bildirim").slice(-50) });
  }

  const body = await readJsonBody(req);
  if (method === "DELETE") {
    const checked = validateOverride({ ...(body || {}), turkey: "x" });
    if (checked.error) return fail(res, 400, "INVALID_BODY", checked.error);
    const before = doc.records.length;
    doc.records = doc.records.filter((r) => !sameMatch(r, checked.value));
    if (doc.records.length === before) return fail(res, 404, "NOT_FOUND", "Bu maç için elle kayıt yok.");
  } else {
    const checked = validateOverride(body);
    if (checked.error) return fail(res, 400, "INVALID_BODY", checked.error);
    const now = deps.now().toISOString();
    const record = { ...checked.value, verifiedAt: now, enteredBy: "admin-panel" };
    doc.records = [record, ...doc.records.filter((r) => !sameMatch(r, record))];
  }
  try {
    await deps.store.writeJsonArtifact(PATHS.overrides, doc, { previous: current.previous, baseBuffer: current.baseBuffer, request: deps.request, env: deps.env });
    await deps.store.requestRebuild({ reason: `broadcast-override: ${method}`, now: deps.now(), request: deps.request });
  } catch (error) {
    return fail(res, 502, "UPSTREAM_ERROR", "Supabase'e yazılamadı.");
  }
  return send(res, 200, { ok: true, overrides: doc.records });
}

module.exports = { buildStatus, handleBroadcastOverride, handleBroadcastStatus, handleBroadcastWatch, statusKey, validateOverride };
