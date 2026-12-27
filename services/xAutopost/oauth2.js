/**
 * X API — OAuth 2.0 KULLANICI BAĞLAMI (yenileme belirteciyle).
 *
 * NEDEN: X, 1 Aralık 2026 ve sonrasında açılan uygulamalara OAuth 1.0a
 * kullanıcı anahtarı (Access Token + Secret) vermiyor. Bu uygulamalarda
 * tweet atmak için OAuth 2.0 kullanıcı erişim belirteci gerekir.
 *
 * AKIŞ: Geliştirici konsolunda "Access Token → Generate" (tweet.write +
 * offline.access) bir kez üretilir; yalnızca YENİLEME belirteci
 * X_OAUTH2_REFRESH_TOKEN olarak Vercel'e girilir. Erişim belirteci kısa
 * ömürlüdür (≈2 sa); süresi dolunca `POST /2/oauth2/token`
 * (grant_type=refresh_token, gizli istemci: Basic client_id:client_secret)
 * ile yenilenir. X yenilemede YENİ bir yenileme belirteci verir ve eskisi
 * geçersizleşir; bu yüzden son belirteç Supabase `x_oauth_tokens`
 * tablosunda tutulur (bkz. supabase/migrations/0018_x_oauth_tokens.sql).
 *
 * EŞZAMANLILIK: Kayıt, okunan eski yenileme belirtecine koşullu güncellenir
 * (iyimser kilit). Aynı anda iki cron yenilerse kaybeden taraf tablodan
 * yeni belirteci okuyup onu kullanır.
 *
 * GÜVENLİK: Belirteçler hiçbir log satırına ya da hata metnine yazılmaz.
 */
const TOKEN_ENDPOINT = "https://api.x.com/2/oauth2/token";
const TABLE = "x_oauth_tokens";
const ROW_ID = "x-default";
const EARLY_REFRESH_MS = 120_000; // bitişe 2 dk kala yenile

function oauth2Config(env = process.env) {
  return {
    clientId: String(env.X_OAUTH2_CLIENT_ID || "").trim(),
    clientSecret: String(env.X_OAUTH2_CLIENT_SECRET || "").trim(),
    seedRefreshToken: String(env.X_OAUTH2_REFRESH_TOKEN || "").trim()
  };
}

function oauth2Missing(cfg) {
  return Object.entries({ X_OAUTH2_CLIENT_ID: cfg.clientId, X_OAUTH2_CLIENT_SECRET: cfg.clientSecret, X_OAUTH2_REFRESH_TOKEN: cfg.seedRefreshToken })
    .filter(([, v]) => !v).map(([k]) => k);
}

function defaultRequest() {
  return require("../supabase/client").request;
}

/** Supabase deposu; testte sahte `request` verilir. */
function createTokenStore({ request = defaultRequest() } = {}) {
  return {
    async read() {
      const rows = await request(`${TABLE}?select=id,refresh_token,access_token,expires_at&id=eq.${ROW_ID}`, { method: "GET" });
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    },
    /** İlk kayıt (satır yoksa). Varsa dokunmaz; dönen: yazıldı mı. */
    async insert(row) {
      const out = await request(`${TABLE}?on_conflict=id`, {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify([{ id: ROW_ID, ...row, updated_at: new Date().toISOString() }])
      });
      return Array.isArray(out) && out.length > 0;
    },
    /** Yalnızca satırdaki yenileme belirteci hâlâ `previous` ise günceller. */
    async swap(previous, row) {
      const out = await request(`${TABLE}?id=eq.${ROW_ID}&refresh_token=eq.${encodeURIComponent(previous)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...row, updated_at: new Date().toISOString() })
      });
      return Array.isArray(out) && out.length > 0;
    }
  };
}

async function refresh(cfg, refreshToken, fetcher) {
  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64");
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: cfg.clientId });
  const response = await fetcher(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000)
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.access_token) {
    // Belirteç değerleri hata metnine YAZILMAZ; yalnızca X'in hata kodu.
    const error = new Error(`x-oauth2-refresh-${response.status}: ${String(json.error || json.title || "").slice(0, 60)}`);
    error.status = response.status;
    error.code = json.error || null;
    throw error;
  }
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token || refreshToken,
    expires_at: new Date(Date.now() + Math.max(60, Number(json.expires_in) || 7200) * 1000).toISOString()
  };
}

/**
 * Geçerli bir kullanıcı erişim belirteci döndürür; gerekirse yeniler ve
 * yeni yenileme belirtecini depoya yazar.
 */
async function getUserAccessToken({ cfg, store, fetcher = fetch, now = Date.now() } = {}) {
  const row = await store.read();
  if (row && row.access_token && Date.parse(row.expires_at) - now > EARLY_REFRESH_MS) return row.access_token;

  const current = (row && row.refresh_token) || cfg.seedRefreshToken;
  let fresh;
  try {
    fresh = await refresh(cfg, current, fetcher);
  } catch (error) {
    // Depodaki belirteç geçersizse ve kullanıcı Vercel'e YENİ bir başlangıç
    // belirteci girdiyse onunla bir kez dene (konsolda yeniden üretildiğinde).
    if (row && row.refresh_token && cfg.seedRefreshToken && cfg.seedRefreshToken !== row.refresh_token && (error.status === 400 || error.status === 401)) {
      fresh = await refresh(cfg, cfg.seedRefreshToken, fetcher);
      await store.swap(row.refresh_token, fresh);
      return fresh.access_token;
    }
    // Eşzamanlı başka bir koşu az önce yenilediyse onun belirtecini kullan.
    const again = await store.read();
    if (again && again.refresh_token !== current && again.access_token && Date.parse(again.expires_at) - now > EARLY_REFRESH_MS) return again.access_token;
    throw error;
  }
  if (!row) {
    if (!(await store.insert(fresh))) {
      const again = await store.read();
      if (again && again.access_token) return again.access_token;
    }
  } else if (!(await store.swap(row.refresh_token || current, fresh))) {
    const again = await store.read();
    if (again && again.access_token) return again.access_token;
  }
  return fresh.access_token;
}

module.exports = { TOKEN_ENDPOINT, TABLE, ROW_ID, oauth2Config, oauth2Missing, createTokenStore, getUserAccessToken };
