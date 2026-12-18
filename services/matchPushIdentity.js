"use strict";

/**
 * MAÇ BAZLI PUSH — MAÇ KİMLİĞİ.
 *
 * İstemcideki maç kartları farklı kimlikler taşır: kalıcı maç sayfasının
 * slug'ı ("gaziantep-fk-besiktas-14-aralik-2026"), takvim kimliği
 * ("atletico-mg-vasco-da-gama-2026-11-30") ya da canlı skor maç kimliği
 * ("1492470"). Canlı skor akışı ise yalnızca takım adı + başlama saati +
 * canlı skor kimliğini bilir. İki tarafı aynı anahtarda buluşturmak için:
 *
 *   page:<slug>  — maçın sitede kalıcı sayfası varsa (tercih edilen)
 *   pid:<kimlik> — sayfası yoksa canlı skor kimliği
 *
 * Abonelikte sunucu istemcinin gönderdiği kimliklere GÜVENMEZ: yalnızca
 * sicilde (maç sayfası sicili ya da bildirim kimlik tablosu) gerçekten var
 * olan bir maç kabul edilir.
 */

const MATCH_WINDOW_MS = 4 * 60 * 60 * 1000; // başlama + 4 saat: uzatma ve penaltılar dahil
const DAY_ONLY_WINDOW_MS = 30 * 60 * 60 * 1000; // yalnız gün biliniyorsa: o günün 00:00'ı + 30 saat

let registryCache = null;
let identitiesCache = null;

function registry() {
  if (registryCache) return registryCache;
  const bySlug = new Map();
  const byProvider = new Map();
  try {
    // eslint-disable-next-line global-require
    const { loadRegistry } = require("./matchSeoPages");
    const loaded = loadRegistry();
    for (const page of (loaded && Array.isArray(loaded.pages)) ? loaded.pages : []) {
      if (!page || !page.slug) continue;
      bySlug.set(String(page.slug), page);
      const pid = page.providerIds && page.providerIds.apiFootball;
      if (pid) byProvider.set(String(pid), page);
    }
  } catch (error) {
    /* sicil okunamazsa yalnızca kimlik tablosu kullanılır */
  }
  registryCache = { bySlug, byProvider };
  return registryCache;
}

function identities() {
  if (identitiesCache) return identitiesCache;
  let data = {};
  try {
    // eslint-disable-next-line global-require
    data = require("../data/match-notification-identities.json");
  } catch (error) {
    data = {};
  }
  const calendarIds = (data && data.calendarIds) || {};
  const aliases = (data && data.aliases) || {};
  const calendarToProvider = new Map();
  for (const [pid, calendarId] of Object.entries(calendarIds)) calendarToProvider.set(String(calendarId), String(pid));
  const slugToProvider = new Map();
  for (const [pid, alias] of Object.entries(aliases)) {
    const m = String(alias).match(/^match-page:(.+)$/);
    if (m) slugToProvider.set(m[1], String(pid));
  }
  identitiesCache = { calendarIds, aliases, calendarToProvider, slugToProvider };
  return identitiesCache;
}

function dayFromCalendarId(id) {
  const m = String(id || "").match(/(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const start = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00+03:00`);
  return Number.isFinite(start) ? start : null;
}

/** Yalnızca site içi yol kabul edilir; dış adres ya da betik şeması asla. */
function safePath(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.length > 300) return null;
  if (!/^\/[A-Za-z0-9/_\-.%~?=&#:+,]*$/.test(raw) || raw.startsWith("//")) return null;
  return raw;
}

function clean(id) {
  const value = String(id == null ? "" : id).trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value) ? value : null;
}

/**
 * İstemcinin gönderdiği kimliklerden kanonik maçı bulur.
 * Dönüş: `{ matchKey, expiresAt, url }` ya da bilinmeyen maçta `null`.
 */
function resolveMatch(ids, now = Date.now()) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(clean).filter(Boolean).slice(0, 10);
  if (!list.length) return null;
  const reg = registry();
  const idt = identities();

  for (const id of list) {
    const slug = id.replace(/^match-page:/, "");
    let page = reg.bySlug.get(slug) || reg.byProvider.get(id) || null;
    if (!page && idt.calendarToProvider.has(id)) page = reg.byProvider.get(idt.calendarToProvider.get(id)) || null;
    if (!page && idt.aliases[id]) page = reg.bySlug.get(String(idt.aliases[id]).replace(/^match-page:/, "")) || null;
    if (page) {
      const kickoff = Date.parse(page.kickoff || "");
      const expiresAt = Number.isFinite(kickoff) ? kickoff + MATCH_WINDOW_MS : now + DAY_ONLY_WINDOW_MS;
      return { matchKey: `page:${page.slug}`, expiresAt, url: `/mac/${page.slug}` };
    }
  }

  for (const id of list) {
    let pid = null;
    let calendarId = null;
    if (Object.prototype.hasOwnProperty.call(idt.calendarIds, id)) { pid = id; calendarId = idt.calendarIds[id]; }
    else if (idt.calendarToProvider.has(id)) { pid = idt.calendarToProvider.get(id); calendarId = id; }
    else if (idt.slugToProvider.has(id)) pid = idt.slugToProvider.get(id);
    if (!pid) continue;
    const day = dayFromCalendarId(calendarId);
    const expiresAt = day !== null ? day + DAY_ONLY_WINDOW_MS : now + DAY_ONLY_WINDOW_MS;
    return { matchKey: `pid:${pid}`, expiresAt, url: null };
  }
  return null;
}

const PROVIDER_ID = /^\d{5,10}$/;

/** Günün canlı listesi (/api/matches ile aynı kaynak; sağlayıcı önbelleği 60 sn). */
async function loadTodayRows() {
  // eslint-disable-next-line global-require
  const { resolveFromProviders } = require("./liveDataService");
  const result = await resolveFromProviders({
    resource: "matches",
    query: {},
    run: (provider, providerQuery) => provider.getMatches(providerQuery)
  });
  return result && Array.isArray(result.data) ? result.data : [];
}

function rowIds(row) {
  return [row && row.id, row && row.providerId, row && row.providerIds && row.providerIds.apiFootball]
    .filter((id) => id != null && id !== "")
    .map(String);
}

/**
 * Sicilde sayfası olmayan maç (ör. fikstür takvimine girmemiş bir Avrupa
 * kupası maçı): istemcinin gönderdiği sayısal kimlik yine de GÜVENİLMEZ;
 * günün canlı listesinde gerçekten var olan maç kabul edilir. Anahtar,
 * bildirim gönderen tarafın (`keysForLiveMatch`) ürettiğiyle aynıdır.
 */
async function resolveMatchForSubscribe(ids, { now = Date.now(), loadRows = loadTodayRows } = {}) {
  const known = resolveMatch(ids, now);
  if (known) return known;
  const wanted = (Array.isArray(ids) ? ids : [ids]).map(clean).filter((id) => id && PROVIDER_ID.test(id)).slice(0, 10);
  if (!wanted.length) return null;
  let rows = [];
  try { rows = await loadRows(); } catch (error) { return null; }
  for (const row of Array.isArray(rows) ? rows : []) {
    const own = rowIds(row);
    if (!wanted.some((id) => own.includes(id))) continue;
    const keys = keysForLiveMatch(row);
    const pageKey = keys.find((key) => key.startsWith("page:"));
    const pidKey = keys.find((key) => key.startsWith("pid:"));
    if (!pageKey && !pidKey) continue;
    const kickoff = Date.parse(row.kickoff || "");
    const expiresAt = Number.isFinite(kickoff) ? kickoff + MATCH_WINDOW_MS : now + DAY_ONLY_WINDOW_MS;
    return { matchKey: pageKey || pidKey, expiresAt, url: pageKey ? `/mac/${pageKey.slice(5)}` : null };
  }
  return null;
}

/**
 * Silme ve eşitleme yalnızca cihazın KENDİ kayıtlarına dokunur; orada
 * sağlayıcıya sormadan sayısal kimlik `pid:` anahtarı olarak kabul edilir.
 * Yoksa sayfasız maçın aboneliği eşitlemede yanlışlıkla silinirdi.
 */
function matchKeysForUpdate(ids) {
  const known = resolveMatch(ids);
  const list = (Array.isArray(ids) ? ids : [ids]).map(clean).filter((id) => id && PROVIDER_ID.test(id)).slice(0, 10);
  const keys = list.map((id) => `pid:${id}`);
  if (known) keys.unshift(known.matchKey);
  return [...new Set(keys)];
}

/**
 * Canlı skor akışındaki bir maçın olası abonelik anahtarları. Sayfa slug'ı
 * önce takım adı + İstanbul günüyle (sağlayıcıdan bağımsız), bulunamazsa
 * canlı skor kimliğiyle aranır.
 */
function keysForLiveMatch(match) {
  if (!match) return [];
  const keys = [];
  try {
    // eslint-disable-next-line global-require
    const { slugForMatch } = require("./matchSeoPages");
    const base = { homeTeam: match.homeTeam, awayTeam: match.awayTeam, kickoff: match.kickoff };
    const slug = slugForMatch(base) || (match.providerId ? slugForMatch({ ...base, providerIds: { apiFootball: String(match.providerId) } }) : null);
    if (slug) keys.push(`page:${slug}`);
  } catch (error) {
    /* sicil yoksa yalnız kimlik anahtarı */
  }
  for (const id of [match.providerId, match.id]) {
    if (id) keys.push(`pid:${id}`);
  }
  return [...new Set(keys)];
}

function resetForTests() {
  registryCache = null;
  identitiesCache = null;
}

module.exports = { MATCH_WINDOW_MS, keysForLiveMatch, matchKeysForUpdate, resolveMatch, resolveMatchForSubscribe, resetForTests, safePath };
