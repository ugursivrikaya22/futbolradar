/**
 * PUSH BİLDİRİMİ ABONELİK DEPOSU — SUPABASE.
 *
 * `services/homePollVoteStore.js` ile aynı desen: `@supabase/supabase-js`
 * yerine PostgREST'e düz `fetch`, kimlik bilgisi `services/supabase/env.js`
 * üzerinden tek noktadan okunuyor. Şema: `supabase/migrations/
 * 0003_push_subscriptions.sql`.
 *
 * TAKIM BAZLI BİLDİRİM KALDIRILDI: bu tablo artık hiçbir olayda okunmaz;
 * yalnızca eski kayıtların silinmesi için `removeSubscription` kalır. Maç
 * bazlı abonelikler: services/matchPushStore.js.
 */

const {
  isConfigured,
  configurationHint,
  restUrl,
  serviceKey
} = require("./supabase/env");

const TABLE = "push_subscriptions";
const REQUEST_TIMEOUT_MS = 4000;

async function supabaseRequest(pathname, options = {}) {
  const base = restUrl();
  const key = serviceKey();
  if (!base || !key) throw new Error("push-subscription-store-not-configured");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${base}/rest/v1/${pathname}`, {
      ...options,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      signal: controller.signal
    });

    const raw = await response.text();

    if (!response.ok) {
      let detail = "";
      try {
        const parsed = JSON.parse(raw);
        detail = String((parsed && (parsed.message || parsed.hint || parsed.code)) || "").slice(0, 200);
      } catch (error) {
        detail = raw.slice(0, 200);
      }
      throw new Error(`push-subscription-store-http-${response.status}${detail ? `: ${detail}` : ""}`);
    }

    return raw ? JSON.parse(raw) : [];
  } finally {
    clearTimeout(timer);
  }
}

/** Abonelik sil — kullanıcı bildirimi kapattığında ya da push servisi 404/410 döndürdüğünde. */
async function removeSubscription(endpoint) {
  await supabaseRequest(`${TABLE}?endpoint=eq.${encodeURIComponent(endpoint)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
}

module.exports = {
  TABLE,
  configurationHint,
  isConfigured,
  removeSubscription
};
