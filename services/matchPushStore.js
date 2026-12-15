"use strict";

/**
 * MAÇ BAZLI PUSH ABONELİK DEPOSU — SUPABASE (PostgREST, düz fetch).
 *
 * Şema: supabase/migrations/20261214120000_push_match_subscriptions.sql.
 * Bir satır = bir tarayıcı aboneliği × bir maç (`match_key`).
 *
 * Testler `setRequestForTests` ile ağsız bir taklit verir.
 */

const env = require("./supabase/env");

const TABLE = "push_match_subscriptions";
const REQUEST_TIMEOUT_MS = 4000;

async function defaultRequest(pathname, options = {}) {
  const base = env.restUrl();
  const key = env.serviceKey();
  if (!base || !key) throw new Error("match-push-store-not-configured");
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
    if (!response.ok) throw new Error(`match-push-store-http-${response.status}`);
    return raw ? JSON.parse(raw) : [];
  } finally {
    clearTimeout(timer);
  }
}

let request = defaultRequest;
let configuredOverride = null;

function isConfigured() {
  return configuredOverride !== null ? configuredOverride : env.isConfigured();
}

const enc = encodeURIComponent;

/** Abone ol (aynı cihaz + maç varsa anahtarlar/süre güncellenir). */
async function add({ endpoint, p256dh, auth, matchKey, matchUrl, expiresAt }) {
  await request(`${TABLE}?on_conflict=endpoint,match_key`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      endpoint,
      p256dh,
      auth,
      match_key: matchKey,
      match_url: matchUrl || null,
      expires_at: new Date(expiresAt).toISOString()
    })
  });
}

/** Bu cihazın tek bir maçtaki aboneliğini sil (favoriden çıkarma / bildirimi kapatma). */
async function remove(endpoint, matchKey) {
  await request(`${TABLE}?endpoint=eq.${enc(endpoint)}&match_key=eq.${enc(matchKey)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
}

/** Bu cihazın bütün maç abonelikleri (push servisi 404/410 döndüğünde). */
async function removeEndpoint(endpoint) {
  await request(`${TABLE}?endpoint=eq.${enc(endpoint)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
}

/**
 * Cihazın listesini istemcideki gerçek durumla eşitle: `keepKeys` dışında
 * kalan bütün satırlar silinir. Okur favoriyi başka bir sayfada (ör. "Takip
 * Ettiklerim") kaldırdıysa sunucudaki abonelik de bir sonraki ziyarette düşer.
 */
async function retainOnly(endpoint, keepKeys) {
  const keys = (Array.isArray(keepKeys) ? keepKeys : []).filter(Boolean);
  const filter = keys.length ? `&match_key=not.in.(${keys.map((k) => `"${String(k).replace(/"/g, "")}"`).map(enc).join(",")})` : "";
  await request(`${TABLE}?endpoint=eq.${enc(endpoint)}${filter}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
}

/** Bir maçın (birden çok anahtar olabilir) bütün aboneleri. */
async function listByMatchKeys(matchKeys) {
  const keys = [...new Set((matchKeys || []).filter(Boolean))];
  if (!keys.length) return [];
  const list = keys.map((k) => `"${String(k).replace(/"/g, "")}"`).map(enc).join(",");
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await request(
      `${TABLE}?match_key=in.(${list})&expires_at=gt.${enc(new Date().toISOString())}&select=endpoint,p256dh,auth,match_key,match_url&order=id&limit=1000&offset=${offset}`,
      { method: "GET" }
    );
    if (!Array.isArray(page)) throw new Error("match-push-store-invalid-response");
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/** Maç bitti: o maçın bütün abonelikleri silinir. */
async function deleteMatch(matchKeys) {
  const keys = [...new Set((matchKeys || []).filter(Boolean))];
  if (!keys.length) return;
  const list = keys.map((k) => `"${String(k).replace(/"/g, "")}"`).map(enc).join(",");
  await request(`${TABLE}?match_key=in.(${list})`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
}

/** Süresi geçmiş (bitmiş maç) satırları temizle. */
async function purgeExpired(now = new Date()) {
  await request(`${TABLE}?expires_at=lt.${enc(new Date(now).toISOString())}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" }
  });
}

function setRequestForTests(fn, configured = true) {
  request = fn || defaultRequest;
  configuredOverride = fn ? configured : null;
}

module.exports = {
  TABLE,
  add,
  deleteMatch,
  isConfigured,
  listByMatchKeys,
  purgeExpired,
  remove,
  removeEndpoint,
  retainOnly,
  setRequestForTests
};
