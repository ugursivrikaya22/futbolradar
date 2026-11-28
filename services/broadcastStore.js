/**
 * YAYIN İZLEYİCİSİNİN KALICI DURUMU — Supabase veri eserleri (cron_data_artifacts).
 *
 * YENİ TABLO / MIGRATION YOK. İzleyici ve admin paneli, saatlik cron
 * motorunun zaten kullandığı `cron_data_artifacts` tablosuna `data/*.json`
 * yolu ile yazar (services/cron/runStore.js#putArtifact):
 *
 *   data/broadcast-schedule.json   tarama sonucu + maç başına son deneme
 *   data/broadcast-watch-log.json  deneme kütüğü (son 3 gün)
 *   data/broadcast-overrides.json  admin panelinden elle girilen kanallar
 *
 * Derleme öncesi `prebuild` (scripts/hydrate-data-from-supabase.mjs) bu
 * eserleri depodaki dosyaların üzerine uygular; böylece statik sayfalar ve
 * SportsEvent şeması bir sonraki derlemede yeni kanalı taşır. Derlemeyi
 * beklemeden görünmesi için `/api/broadcast-status` aynı eserleri canlı okur.
 *
 * LINEAGE. Eser, üzerine yazdığı sürümün özetini ve bu dağıtımın
 * commit'ini (`git:<sha>`) taşır; hydrate, depo dosyası o commit'ten beri
 * değişmediyse eseri uygular, depo bağımsız değiştiyse depo kazanır
 * (runStore.artifactDecision).
 */
const store = require("./cron/runStore.js");

const PATHS = Object.freeze({
  schedule: "data/broadcast-schedule.json",
  log: "data/broadcast-watch-log.json",
  overrides: "data/broadcast-overrides.json"
});

function defaultRequest() {
  return require("./supabase/client.js").request;
}

function isConfigured() {
  try { return require("./supabase/env.js").isConfigured(); } catch { return false; }
}

/** Eserin JSON'u ve özeti; yoksa null. */
async function readJsonArtifact(relPath, { request = defaultRequest() } = {}) {
  const rows = await request(`cron_data_artifacts?select=sha256,lineage&path=eq.${encodeURIComponent(relPath)}&limit=1`, { method: "GET" });
  if (!Array.isArray(rows) || !rows.length) return null;
  const buffer = await store.readArtifact({ relPath, request });
  if (!buffer) return null;
  return { json: JSON.parse(buffer.toString("utf8")), sha256: rows[0].sha256, lineage: Array.isArray(rows[0].lineage) ? rows[0].lineage : [] };
}

/**
 * JSON'u eser olarak yazar. `previous` = okunan eser (ya da null); yoksa
 * `baseBuffer` (sitenin yayımladığı depo sürümü) zincirin başı olur.
 */
async function writeJsonArtifact(relPath, json, { previous = null, baseBuffer = null, key = null, request = defaultRequest(), env = process.env } = {}) {
  const buffer = Buffer.from(`${JSON.stringify(json, null, 2)}\n`, "utf8");
  const commit = String(env.VERCEL_GIT_COMMIT_SHA || "").trim().toLowerCase();
  const marker = /^[a-f0-9]{40}$/.test(commit) ? `git:${commit}` : null;
  const chain = previous
    ? [...previous.lineage, previous.sha256]
    : (baseBuffer ? [store.sha256(baseBuffer)] : []);
  if (marker && !chain.includes(marker)) chain.push(marker);
  await store.putArtifact({ relPath, buffer, lineage: chain, key, request });
  return { sha256: store.sha256(buffer), bytes: buffer.length };
}

/**
 * Yeni bir kanal bulunduğunda (ya da elle girildiğinde) saatlik deploy
 * cron'unun (`/api/cron/deploy`) göreceği bir "değişti" koşusu bırakır.
 * Deploy adımı tamamlanmış + changed + deploy istenmemiş koşuyu arar ve
 * Deploy Hook'u saatte en fazla bir kez tetikler (DEPLOY_DEBOUNCE_MS).
 */
async function requestRebuild({ reason, now = new Date(), request = defaultRequest() } = {}) {
  const stamp = now.toISOString().slice(0, 16);
  const key = `broadcast:${stamp}`;
  await store.acquireRun({ key, type: "broadcast", runner: "vercel", request });
  await store.updateRun({ key, request, patch: { status: "complete", changed: true, finished_at: now.toISOString(), cursor: { reason: String(reason || "").slice(0, 200) } } });
  return key;
}

module.exports = { PATHS, isConfigured, readJsonArtifact, requestRebuild, writeJsonArtifact };
