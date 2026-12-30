/**
 * Zaman damgası gürültüsünü içerik karşılaştırmasından çıkarır.
 *
 * Saatlik / iki saatlik veri işleri her koşuda `fetchedAt`, `retrievedAt`
 * gibi alanları yeniliyordu. İçerik aynı kalsa bile `main`'e commit düşüyor
 * ve Vercel 35–42 dakikalık üretim derlemesi başlatıyordu. Bu yardımcılar
 * yalnızca uçucu damgaları yok sayar; skor, saat, kanal ve kadro değişince
 * karşılaştırma hâlâ farklı döner.
 */

const MATCH_VOLATILE_KEYS = new Set(["fetchedAt"]);
const CUP_VOLATILE_KEYS = new Set(["retrievedAt", "retrievedAtIso", "fetchedAt"]);

function omitKeys(value, keys) {
  if (Array.isArray(value)) return value.map((item) => omitKeys(item, keys));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    if (keys.has(key)) continue;
    out[key] = omitKeys(child, keys);
  }
  return out;
}

export function stableCalendarSnapshot(doc) {
  const calendar = doc && typeof doc === "object" ? doc : {};
  const matches = Array.isArray(calendar.matches)
    ? calendar.matches.map((row) => omitKeys(row, MATCH_VOLATILE_KEYS))
    : calendar.matches;
  // europeanSync / uclEditorialSync türetilmiş özetlerdir (kapsam sayıları,
  // yedek satır sayısı, saat damgası). Maç satırı değişmeden bu özetin
  // oynaması ziyaretçiye yeni skor veya saat getirmez; yine de 35–42 dk
  // üretim derlemesi başlatıyordu (29 Aralık 2026, b66905ca).
  const { europeanSync: _europeanSync, uclEditorialSync: _uclEditorialSync, fetchedAt: _fetchedAt, ...rest } = calendar;
  return JSON.stringify({
    ...rest,
    matches
  });
}

export function calendarMateriallyDifferent(previous, next) {
  return stableCalendarSnapshot(previous) !== stableCalendarSnapshot(next);
}

export function preserveUnchangedMatchFetchedAt(previousMatches, nextMatches) {
  const previousById = new Map(
    (Array.isArray(previousMatches) ? previousMatches : [])
      .filter((row) => row && row.id)
      .map((row) => [row.id, row])
  );
  return (Array.isArray(nextMatches) ? nextMatches : []).map((row) => {
    if (!row || !row.id) return row;
    const previous = previousById.get(row.id);
    if (!previous || !previous.fetchedAt) return row;
    const { fetchedAt: _nextFetchedAt, ...nextRest } = row;
    const { fetchedAt: _previousFetchedAt, ...previousRest } = previous;
    if (JSON.stringify(nextRest) === JSON.stringify(previousRest)) {
      return { ...row, fetchedAt: previous.fetchedAt };
    }
    return row;
  });
}

export function stableCupSnapshot(doc) {
  return JSON.stringify(omitKeys(doc && typeof doc === "object" ? doc : {}, CUP_VOLATILE_KEYS));
}

export function cupMateriallyDifferent(previous, next) {
  return stableCupSnapshot(previous) !== stableCupSnapshot(next);
}

const DATA_VOLATILE_KEYS = new Set([
  "fetchedAt",
  "verifiedAt",
  "validUntil",
  "lastVerifiedAt",
  "generatedAt",
  "updatedAt",
  "checkedAt",
  "retrievedAt",
  "retrievedAtIso",
  "lastStandingsSyncedAt",
  "staleAfter",
  "at"
]);

export function stableDataSnapshot(doc) {
  return JSON.stringify(omitKeys(doc && typeof doc === "object" ? doc : {}, DATA_VOLATILE_KEYS));
}

export function dataMateriallyDifferent(previous, next) {
  return stableDataSnapshot(previous) !== stableDataSnapshot(next);
}

export function isSyncDataPath(file) {
  return /^(?:public\/)?data\/[^/]+\.json$/.test(file);
}
