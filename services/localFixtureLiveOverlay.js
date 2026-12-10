/**
 * KENDİ VERİSİYLE YAYINLANAN MAÇ İÇİN CANLI SKOR KATMANI.
 *
 * Bazı maç sayfaları (ör. Arsenal–Real Madrid) doğrulanmış yerel veriyle
 * yayımlanır ve maç detayı sağlayıcıya GİTMEZ: fikstür/olay/istatistik/oyuncu
 * uçlarının her biri ayrı istektir. Ama bu, canlı skorun hiç gelmemesi demekti.
 *
 * Bu katman, sitenin ZATEN yoklamakta olduğu tek küresel canlı akışı
 * (`/fixtures?live=all`, `/api/matches?live=all` ile aynı kaynak) okur ve
 * yalnızca bu maçın satırını yerel kaydın üzerine bindirir: durum, dakika,
 * skor, olaylar. İstatistik/oyuncu YOK; olmayan veri uydurulmaz.
 *
 *  - Yalnızca maç penceresinde (başlangıç - 5 dk ... başlangıç + 4 saat) çalışır.
 *  - Canlı akış bellekte 40 sn tutulur ve eşzamanlı istekler birleşir:
 *    işlev örneği başına en çok ~1,5 istek/dk.
 *  - Satır akıştan düştüğünde (maç bitti) maç saatinden 100 dk sonra TEK bir
 *    fikstür sorgusu yapılır; "bitti" yanıtı kalıcı bellekte tutulur.
 *  - Hata/zaman aşımında yerel kayıt olduğu gibi döner.
 */
"use strict";

const LIVE_TTL_MS = 40 * 1000;
const ONE_TTL_MS = 5 * 60 * 1000;
const LAST_SEEN_MS = 10 * 60 * 1000;
const WINDOW_BEFORE_MS = 5 * 60 * 1000;
const WINDOW_AFTER_MS = 4 * 60 * 60 * 1000;
const FINISH_LOOKUP_AFTER_MS = 100 * 60 * 1000;
const FINAL = new Set(["FINISHED", "FT", "AET", "PEN", "FINAL"]);

function createLiveOverlay(options = {}) {
  const fetchLive = options.fetchLive;
  const fetchOne = options.fetchOne;
  const now = options.now || (() => Date.now());
  const timeout = options.withTimeout || ((promise) => promise);
  const state = new Map();

  function slot(key) {
    if (!state.has(key)) state.set(key, { live: null, liveAt: 0, livePending: null, seen: null, seenAt: 0, one: null, oneAt: 0, onePending: null, final: null });
    return state.get(key);
  }

  async function liveRows(s) {
    if (s.live && now() - s.liveAt < LIVE_TTL_MS) return s.live;
    if (!s.livePending) {
      s.livePending = Promise.resolve()
        .then(() => timeout(fetchLive()))
        .then((rows) => { s.live = Array.isArray(rows) ? rows : []; s.liveAt = now(); return s.live; })
        .finally(() => { s.livePending = null; });
    }
    return s.livePending;
  }

  async function oneRow(s, fixtureId) {
    if (s.one !== null && now() - s.oneAt < ONE_TTL_MS) return s.one;
    if (!s.onePending) {
      s.onePending = Promise.resolve()
        .then(() => timeout(fetchOne(fixtureId)))
        .then((rows) => {
          const row = (Array.isArray(rows) ? rows : []).find((item) => String(item.providerId || item.id) === String(fixtureId)) || false;
          s.one = row; s.oneAt = now();
          if (row && FINAL.has(String(row.status || row.providerStatus).toUpperCase())) s.final = row;
          return row;
        })
        .finally(() => { s.onePending = null; });
    }
    return s.onePending;
  }

  function apply(detail, row) {
    const merged = { ...detail };
    for (const key of ["status", "providerStatus", "minute", "elapsed", "live", "score"]) {
      if (row[key] !== undefined) merged[key] = row[key];
    }
    if (Array.isArray(row.events)) merged.events = row.events;
    merged.liveOverlay = true;
    return merged;
  }

  /** Dönüş: bindirilmiş kayıt, ya da değişmemiş `detail`. */
  async function overlay(detail, { fixtureId, kickoff }) {
    const start = Date.parse(kickoff);
    if (!detail || !fixtureId || !Number.isFinite(start)) return detail;
    const t = now();
    if (t < start - WINDOW_BEFORE_MS || t > start + WINDOW_AFTER_MS) return detail;
    const s = slot(String(fixtureId));
    try {
      if (s.final) return apply(detail, s.final);
      const rows = await liveRows(s);
      const row = rows.find((item) => String(item.providerId || item.id) === String(fixtureId));
      if (row) { s.seen = row; s.seenAt = t; return apply(detail, row); }
      if (t - start >= FINISH_LOOKUP_AFTER_MS) {
        const one = await oneRow(s, fixtureId);
        if (one) return apply(detail, one);
      }
      if (s.seen && t - s.seenAt < LAST_SEEN_MS) return apply(detail, s.seen);
    } catch (error) {
      /* Yerel kayıt olduğu gibi döner. */
    }
    return detail;
  }

  return { overlay, _state: state };
}

module.exports = { createLiveOverlay, LIVE_TTL_MS, FINAL };
