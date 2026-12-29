/**
 * SAĞLAYICI KİMLİĞİ OLMAYAN MAÇA CANLI SKOR.
 *
 * Avrupa ligi maçlarının takvim kaydı ücretsiz fikstür kaynağından gelir ve
 * sağlayıcı fikstür kimliği taşımaz. Kalıcı maç sayfası bu yüzden canlı
 * detayı bulamıyor, maç oynanırken "Sonuç bekleniyor" yazıyordu
 * (26 Aralık 2026, Newcastle - Manchester City).
 *
 * Burada maç, sitenin zaten okuduğu CANLI LİSTEDE kalıcı sayfa adresi
 * üzerinden bulunur; yalnızca durum, dakika, skor ve olaylar alınır. Kadro,
 * istatistik gibi ek (ücretli) detay istekleri AÇILMAZ. Eşleşme yoksa kayıt
 * olduğu gibi kalır; skor uydurulmaz.
 */
const { istanbulDay, matchState } = require("./matchStatus");
const { canonicalTeamName, slugForMatch } = require("./matchSeoPages");

const MINUTE = 60 * 1000;
const BEFORE_KICKOFF_MS = 10 * MINUTE;
const EARLIEST_FULL_TIME_MS = 95 * MINUTE;
const WINDOW_MS = 6 * 60 * MINUTE;

function needsOverlay(detail, nowMs) {
  if (!detail || matchState(detail) !== "SCHEDULED") return false;
  const elapsed = nowMs - Date.parse(detail.kickoff);
  return Number.isFinite(elapsed) && elapsed >= -BEFORE_KICKOFF_MS && elapsed <= WINDOW_MS;
}

function readable(match) {
  return Boolean(match && match.score) && [match.score.home, match.score.away].every(Number.isInteger);
}

/** Kalıcı sayfa adresi; sicil henüz bu maçı bilmiyorsa kanonik takım çifti. */
function identityOf(match) {
  return slugForMatch(match) || [match.homeTeam, match.awayTeam].map((name) => String(canonicalTeamName(name) || name || "").toLocaleLowerCase("tr-TR")).join("|");
}

async function overlayLiveScore(detail, provider, options = {}) {
  const nowMs = options.nowMs || Date.now();
  const slugOf = options.slugOf || identityOf;
  if (!needsOverlay(detail, nowMs) || !provider || typeof provider.getMatches !== "function") return detail;
  const slug = slugOf(detail);
  if (!slug) return detail;
  const day = istanbulDay(detail.kickoff);
  const find = (rows) => (Array.isArray(rows) ? rows : []).find((row) => row && istanbulDay(row.kickoff) === day && slugOf(row) === slug);

  let current = find(await provider.getMatches({ live: true }).catch(() => []));
  // Canlı akıştan düşen maç bitmiş olabilir: günün listesi son durumu verir.
  if (!current && nowMs - Date.parse(detail.kickoff) >= EARLIEST_FULL_TIME_MS) {
    current = find(await provider.getMatches({ date: day }).catch(() => []));
  }
  if (!readable(current) || matchState(current) === "SCHEDULED") return detail;

  return {
    ...detail,
    status: current.status,
    providerStatus: current.providerStatus,
    live: current.live,
    minute: current.minute,
    elapsed: current.elapsed,
    score: current.score,
    events: Array.isArray(current.events) && current.events.length ? current.events : detail.events,
    fetchedAt: current.fetchedAt,
    staleAfter: current.staleAfter
  };
}

module.exports = { identityOf, needsOverlay, overlayLiveScore };
