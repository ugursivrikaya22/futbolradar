/**
 * VERCEL CRON UÇ NOKTALARI — `/api/cron/<iş>`.
 *
 * GİRİŞ: `api/cron/[job].js` (ayrı, küçük işlev; paket içinde `data/` yok).
 * Pro planı: her iş kendi cron takviminde koşar (vercel.json).
 *
 *   /api/cron/daily                            (yalnızca elle) full-update → health →
 *                                              search-demand (hafta içi) → deploy
 *   /api/cron/scheduled-update[?phase=resume]  saatlik veri çekme (parçalı)
 *   /api/cron/full-update[?phase=resume]       günlük tam güncelleme (parçalı)
 *   /api/cron/deploy                           Deploy Hook (3 saatte en fazla 1)
 *   /api/cron/health                           günlük sağlık raporu
 *   /api/cron/search-demand                    arama talebi verisi
 *   /api/cron/newsletter                       haftalık e-posta bülteni (Pzt 09:00 TSİ;
 *                                              NEWSLETTER_ENABLED=1 değilse kuru çalışma)
 *   /api/cron/x-autopost                       X (Twitter) otomatik paylaşım (varsayılan kuru koşu)
 *   /api/cron/x-live                           canlı maç tweetleri (elle/Actions; Vercel'de x-autopost içinde koşar)
 *   /api/cron/x-news                           X haber tweeti (data/news.json; varsayılan kuru koşu)
 *   /api/cron/x-trends                         X gündem paylaşımı (futbol trendi + sitedeki içerik; varsayılan kuru koşu)
 *   /api/cron/telegram-notify                  Telegram haber + maç sonucu bildirimi (varsayılan kuru koşu)
 *   /api/cron/match-push-cleanup               Maç bazlı push: bitmiş maçların aboneliklerini sil (saatlik)
 *
 * HER İSTEK ÖNCE `CRON_SECRET` İLE DOĞRULANIR (server/cronAuth.js). Ortam
 * değişkeni yoksa ya da başlık eşleşmezse 401 döner ve hiçbir iş yapılmaz.
 */
const path = require("path");
const { pathToFileURL } = require("url");
const { verifyCronRequest } = require("./cronAuth");

// Motor, işlev paketine vercel.json `includeFiles` ile girer (scripts/**,
// services/**). Yol bilerek çalışma zamanında kurulur: dosya izleyici (nft)
// motorun `process.cwd()` okumalarını izleyip tüm depoyu (data/ dahil, ~1 GB)
// pakete çekmesin diye.
function enginePath() {
  return path.join(__dirname, "..", ["scripts", "lib", "cronJobEngine.mjs"].join(String(path.sep)));
}

const SOURCE = "vercel-cron";
const JOBS = new Set(["daily", "scheduled-update", "full-update", "deploy", "health", "search-demand", "newsletter", "x-autopost", "match-push-cleanup", "x-news", "telegram-notify", "x-live", "x-trends"]);

function send(res, statusCode, payload) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (typeof res.status === "function" && typeof res.json === "function") return res.status(statusCode).json(payload);
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

function parse(req) {
  const url = new URL(req.url || "/", "http://localhost");
  const job = url.pathname.replace(/^\/api\/cron\/?/, "").split("/")[0];
  return { job, phase: url.searchParams.get("phase") === "resume" ? "resume" : "start" };
}

/** Hobby planında tek günlük cron: işleri sırayla, 300 sn işlev sınırı içinde koşturur. */
const DAILY_TOTAL_MS = 270_000;
const DAILY_FULL_SHARE_MS = 180_000;

async function runDaily(table, { now = () => Date.now(), date = new Date() } = {}) {
  const t0 = now();
  const left = () => DAILY_TOTAL_MS - (now() - t0);
  const out = {};
  const step = async (name, opts) => {
    try { out[name] = await table[name](opts); } catch (error) { out[name] = { status: "failed", error: String(error && error.message || error).slice(0, 200) }; }
  };
  await step("full-update", { phase: "start", budgetMs: DAILY_FULL_SHARE_MS });
  await step("health", {});
  const weekday = date.getUTCDay() >= 1 && date.getUTCDay() <= 5;
  if (!weekday) out["search-demand"] = { status: "skipped", reason: "weekend" };
  else if (left() < 60_000) out["search-demand"] = { status: "skipped", reason: "budget" };
  else await step("search-demand", { budgetMs: left() - 20_000 });
  await step("deploy", {});
  return { status: Object.values(out).some((r) => r && r.status === "failed") ? "partial" : "complete", jobs: out };
}

async function defaultRunners() {
  const engine = await import(pathToFileURL(enginePath()).href);
  return {
    "scheduled-update": ({ phase }) => engine.runChunk({ type: "hourly", phase }),
    "full-update": ({ phase, budgetMs }) => engine.runChunk({ type: "full", phase, ...(budgetMs ? { budgetMs } : {}) }),
    deploy: () => engine.runDeploy(),
    "search-demand": ({ budgetMs } = {}) => engine.runSearchDemand(budgetMs ? { budgetMs } : {}),
    // Sağlık raporu catch-all'daki mevcut `/api/daily-health-check` ucundan
    // alınır: rapor `data/` okuyor ve bu işlevin paketinde `data/` yok.
    health: () => engine.runHealth(),
    // Bülten motoru veri çekme motorundan bağımsız: veriyi SITE_URL/data/... üzerinden okur.
    newsletter: () => require("../services/newsletter/weekly").runWeekly(),
    // X paylaşımı motoru kullanmaz: yayımlanmış veriyi okur, tweet atar
    // (ya da X_AUTOPOST_ENABLED kapalıyken yalnızca loglar).
    // Canlı maç tweetleri (X_LIVE_ENABLED) AYNI koşuda, AYNI indirilmiş veriyle
    // çalışır: 33 MB'lık takvim ikinci kez indirilmez. Önce x-autopost (maç
    // sonu/gol/köşe yazısı), sonra canlı olaylar.
    "x-autopost": async () => {
      const xa = require("../services/xAutopost");
      const data = await xa.loadFromSite();
      const result = await xa.runXAutopost({ data });
      let live;
      try { live = await require("../services/socialAutopost/xLive").runXLive({ data }); }
      catch (error) { live = { status: "failed", error: String(error && error.message || error).slice(0, 200) }; }
      return { ...result, live };
    },
    "x-live": () => require("../services/socialAutopost/xLive").runXLive(),
    // Sosyal paylaşım (services/socialAutopost): yayımlanmış data/news.json +
    // takvimi okur; bayrak/anahtar yoksa yalnızca loglar.
    // Önce sahibin onayladığı tek seferlik zamanlı gönderiler (data/x-scheduled-posts.json).
    "x-news": async () => {
      let scheduled;
      try { scheduled = await require("../services/socialAutopost/xScheduled").runXScheduled(); }
      catch (error) { scheduled = { status: "failed", error: String(error && error.message || error).slice(0, 200) }; }
      const result = await require("../services/socialAutopost/xNews").runXNews();
      return { ...result, scheduled };
    },
    // Gündem: futbolla ilgili trend başlığı sitedeki yazı/haberle eşleşirse tek gönderi (X_TRENDS_ENABLED).
    "x-trends": () => require("../services/socialAutopost/xTrends").runXTrends(),
    "telegram-notify": () => require("../services/socialAutopost/telegram").runTelegramNotify(),
    // Maç bazlı push: süresi geçmiş (bitmiş maç) abonelikleri siler. Veri
    // isteği yok, bildirim göndermez.
    "match-push-cleanup": async () => {
      const store = require("../services/matchPushStore");
      if (!store.isConfigured()) return { status: "skipped", reason: "store-not-configured" };
      await store.purgeExpired();
      return { status: "complete" };
    }
  };
}

async function handleCron(req, res, { env = process.env, runners } = {}) {
  const auth = verifyCronRequest(req, env);
  if (!auth.ok) return send(res, 401, { ok: false, source: SOURCE, error: { code: auth.code } });

  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") return send(res, 405, { ok: false, source: SOURCE, error: { code: "METHOD_NOT_ALLOWED" } });

  const { job, phase } = parse(req);
  if (!JOBS.has(job)) return send(res, 404, { ok: false, source: SOURCE, error: { code: "CRON_JOB_NOT_FOUND" } });

  try {
    const table = runners || await defaultRunners();
    const result = job === "daily" ? await runDaily(table) : await table[job]({ phase });
    console.log(`[cron] ${job} ${phase} → ${JSON.stringify(result).slice(0, 500)}`);
    return send(res, 200, { ok: true, source: SOURCE, job, phase, result });
  } catch (error) {
    console.error(`[cron] ${job} hata: ${error && error.message}`);
    return send(res, 500, { ok: false, source: SOURCE, job, error: { code: "CRON_JOB_FAILED", message: String(error && error.message || error).slice(0, 300) } });
  }
}

module.exports = { handleCron, runDaily, JOBS };
