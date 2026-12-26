/**
 * BEŞİKTAŞ - GALATASARAY DERBİ ANKETİ — SAYFA BLOĞU.
 *
 * Soru, seçenekler ve kapanış saati TEK yerden gelir: sunucu tanımı
 * (`server/matchWinnerVoteRoute.js` → DERBY_POLL). Burada metin ikinci kez
 * yazılmaz; yalnızca çerçeve metinleri (rozet, düğme, paylaşım) TR/EN
 * sözlükte durur. Davranış `site.js` içindeki "DERBİYİ KİM KAZANIR"
 * bölümündedir.
 */
import { createRequire } from "node:module";
import { DOMAIN } from "./structuredData.mjs";

const require = createRequire(import.meta.url);
const { DERBY_POLL } = require("../../server/matchWinnerVoteRoute.js");

export const DERBY_POLL_KEY = "bjk-gs-derby";

/**
 * PAYLAŞILAN BAĞLANTI DERBİNİN MAÇ SAYFASINA GİDER, ANA SAYFAYA DEĞİL.
 *
 * Bağlantı önizlemesini (WhatsApp, X kartı) hedef sayfanın `og:title`/
 * `og:image` etiketleri çizer. Ana sayfanın başlığı genel bir site başlığı
 * ("Canlı Skor, Maç Sonuçları…"); maç sayfasınınki derbinin kendisi. Anket
 * iki sayfada da var, `#derby-anket` okuyucuyu doğrudan oy kutusuna indirir.
 * Ana sayfadan paylaşılsa da aynı adres kullanılır — hangi yüzeyden
 * paylaşıldığı `utm_content` ile ayrışır.
 */
export const DERBY_SHARE_PATH = {
  tr: "/mac/besiktas-galatasaray-30-kasim-2026",
  en: "/en/match/besiktas-galatasaray-november-30-2026"
};
export const DERBY_SHARE_ANCHOR = "derby-anket";

/** Kampanya etiketi anket kimliğinden türer (site.js#withUtm ile aynı kural). */
export const DERBY_SHARE_CAMPAIGN = `poll_${DERBY_POLL.id.replace(/-/g, "_")}`;

export function derbyShareUrl(locale = "tr") {
  return `${DOMAIN}${DERBY_SHARE_PATH[locale === "en" ? "en" : "tr"]}`;
}

const FRAME = {
  tr: {
    badge: "🔮 Okuyucu Tahmini",
    submit: "Oy Ver",
    legend: "Derbiyi kim kazanır?",
    shareTitle: "Anketi paylaş",
    shareText: "Derbiyi kim kazanır? Tahminini yap",
    shareNative: "Paylaş",
    shareCopy: "Linki kopyala"
  },
  en: {
    badge: "🔮 Reader Prediction",
    submit: "Vote",
    legend: "Who wins the derby?",
    shareTitle: "Share the poll",
    shareText: "Who wins the derby? Make your prediction",
    shareNative: "Share",
    shareCopy: "Copy link"
  }
};

// Sıra sabittir; test ve site.js aynı kimlikleri bekler.
const NETWORKS = [
  { id: "x", label: "X" },
  { id: "facebook", label: "Facebook" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "telegram", label: "Telegram" }
];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * PAYLAŞIM SATIRI.
 *
 * Bağlantılar `href`SİZ basılır; adresi site.js kurar. İki sebep: (1) her
 * ağın adresi kendi `utm_source` etiketini taşır ve hangi düğmenin hangi
 * etiketi aldığı tek yerde (site.js) karar verilir; (2) bölüm zaten
 * `hidden` doğuyor ve yalnızca JS tarafından açılıyor — JS'siz bir okuyucu
 * bu düğmeleri hiç görmez. `href`siz `<a>` ayrıca sayfanın bağlantı sayısını
 * (SEO parmak izi, `compare-html-seo-fingerprint.mjs`) değiştirmez.
 *
 * Harici betik YOK: düğmeler ağların düz paylaşım adresleridir
 * (intent/sharer bağlantıları), SDK yüklenmez.
 */
function shareBlock(locale, surface) {
  const frame = locale === "en" ? FRAME.en : FRAME.tr;
  const links = NETWORKS.map((network) =>
    `
              <a class="poll-share__button derby-share__button" data-derby-share-net="${network.id}" target="_blank" rel="noopener noreferrer">${escapeHtml(network.label)}</a>`
  ).join("");
  return `
          <div class="poll-share derby-share" data-derby-share data-derby-share-url="${escapeHtml(derbyShareUrl(locale))}" data-derby-share-anchor="${DERBY_SHARE_ANCHOR}" data-derby-share-campaign="${escapeHtml(DERBY_SHARE_CAMPAIGN)}" data-derby-share-surface="${escapeHtml(surface)}" data-derby-share-text="${escapeHtml(frame.shareText)}" hidden>
            <p class="poll-share__title" id="derby-share-title-${locale}">${escapeHtml(frame.shareTitle)}</p>
            <div class="poll-share__buttons derby-share__buttons" role="group" aria-labelledby="derby-share-title-${locale}">
              <button class="poll-share__button is-native derby-share__native" type="button" data-derby-share-native hidden>${escapeHtml(frame.shareNative)}</button>${links}
              <button class="poll-share__button derby-share__button derby-share__copy" type="button" data-derby-share-copy>${escapeHtml(frame.shareCopy)}</button>
            </div>
            <p class="poll-share__status" data-derby-share-status role="status" aria-live="polite" hidden></p>
          </div>`;
}

const HOME = {
  tr: {
    label: "Beşiktaş – Galatasaray derbisi",
    eyebrow: "Süper Lig · Pazartesi 21.00",
    title: "Beşiktaş – Galatasaray",
    countdown: "Başlamaya kalan süre",
    started: "Maç başladı",
    match: "Maç sayfası",
    column: "Maç öncesi köşe yazısı"
  },
  en: {
    label: "Beşiktaş v Galatasaray derby",
    eyebrow: "Süper Lig · Monday 21:00 TRT",
    title: "Beşiktaş v Galatasaray",
    countdown: "Time to kick-off",
    started: "The match has kicked off",
    match: "Match page",
    column: "Pre-match column"
  }
};

const HOME_LINKS = {
  tr: {
    match: "mac/besiktas-galatasaray-30-kasim-2026.html",
    column: "kose-yazilari/pazartesi-gecesi-dolmabahce-besiktas-galatasaray-28-kasim-2026.html"
  },
  en: {
    match: "match/besiktas-galatasaray-november-30-2026.html",
    column: "columns/monday-night-at-dolmabahce-besiktas-galatasaray-28-november-2026.html"
  }
};

/**
 * Derbinin kimliği ve ana sayfa penceresi.
 *  - `hideAt` öncesi: geri sayım kartı (derbyHomeBanner).
 *  - `hideAt` sonrası, `resultUntil` öncesi: veri katmanında DOĞRULANMIŞ
 *    bitmiş skor varsa sonuç kartı (derbyHomeResultCard); yoksa kart basılmaz.
 *  - `resultUntil` sonrası: ana sayfada derbi alanı yok.
 * Skor asla uydurulmaz: yalnızca bitmiş durum + iki tarafta sayı.
 */
export const DERBY_FIXTURE = Object.freeze({
  providerId: "1584476",
  matchId: "besiktas-galatasaray-2026-11-30",
  homeTeam: "Beşiktaş",
  awayTeam: "Galatasaray",
  kickoff: "2026-11-30T21:00:00+03:00",
  hideAt: "2026-11-30T23:30:00+03:00",
  resultUntil: "2026-12-03T21:00:00+03:00"
});

const FINISHED_STATUSES = new Set(["FINISHED", "FT", "AET", "PEN", "AWARDED", "AWD"]);

/** Maç kayıtları arasından derbinin doğrulanmış bitmiş skorunu bulur; yoksa null. */
export function findDerbyResult(records) {
  for (const row of Array.isArray(records) ? records : []) {
    if (!row || typeof row !== "object") continue;
    const ids = [row.providerId, row.id, row.fixtureId, row.providerIds && row.providerIds.apiFootball].map((v) => String(v ?? ""));
    if (!ids.includes(DERBY_FIXTURE.providerId) && !ids.includes(DERBY_FIXTURE.matchId)) continue;
    const status = String(row.providerStatus || row.status || "").toUpperCase();
    const home = row.score && row.score.home;
    const away = row.score && row.score.away;
    if (!FINISHED_STATUSES.has(status) || !Number.isInteger(home) || !Number.isInteger(away)) continue;
    if (row.homeTeam !== DERBY_FIXTURE.homeTeam || row.awayTeam !== DERBY_FIXTURE.awayTeam) continue;
    return { home, away, round: Number.isInteger(row.round) ? row.round : null };
  }
  return null;
}

/** Ana sayfa derbi alanının o anki hâli: "countdown" | "result" | "none". */
export function derbyHomeState(now, result) {
  const at = Number.isFinite(now) ? now : Date.now();
  if (at < Date.parse(DERBY_FIXTURE.hideAt)) return "countdown";
  if (result && at < Date.parse(DERBY_FIXTURE.resultUntil)) return "result";
  return "none";
}

const RESULT_COPY = {
  tr: { label: "Beşiktaş – Galatasaray derbisi sonucu", eyebrow: (round) => `Süper Lig${round ? ` · ${round}. hafta` : ""} · Derbi`, status: "Maç sona erdi", match: "Maç sayfası", standings: "Puan durumu" },
  en: { label: "Beşiktaş v Galatasaray derby result", eyebrow: (round) => `Süper Lig${round ? ` · Matchweek ${round}` : ""} · Derby`, status: "Full time", match: "Match page", standings: "Standings" }
};

/** Maç bittikten sonra geri sayımın yerini alan sonuç kartı. */
export function derbyHomeResultCard(locale = "tr", result) {
  const en = locale === "en";
  const copy = en ? RESULT_COPY.en : RESULT_COPY.tr;
  const links = en ? HOME_LINKS.en : HOME_LINKS.tr;
  const standings = en ? "super-lig-standings.html" : "super-lig-puan-durumu";
  const poll = derbyPollBlock(locale, { surface: "home" }).trim();
  const score = `${result.home}–${result.away}`;
  return `
<section class="derby-home derby-home--result" data-derby-result aria-label="${escapeHtml(copy.label)}">
  <div class="derby-home__card">
    <p class="derby-home__eyebrow">${escapeHtml(copy.eyebrow(result.round))}</p>
    <p class="derby-home__title">${escapeHtml(DERBY_FIXTURE.homeTeam)} <strong class="derby-home__score">${escapeHtml(score)}</strong> ${escapeHtml(DERBY_FIXTURE.awayTeam)}</p>
    <p class="derby-home__countdown"><span class="derby-home__countdown-label">${escapeHtml(copy.status)}</span></p>
    <div class="derby-home__links">
      <a class="derby-home__cta" href="${links.match}">${escapeHtml(copy.match)}</a>
      <a class="derby-home__cta derby-home__cta--ghost" href="${standings}">${escapeHtml(copy.standings)}</a>
    </div>
    ${poll}
  </div>
</section>`;
}

/**
 * Ana sayfanın en üstündeki derbi alanı. Anket bloğunu olduğu gibi taşır.
 * Kapanış: canlı durum "finished" ya da başlama + 2,5 saat (`data-hide-at`).
 */
export function derbyHomeBanner(locale = "tr", options = {}) {
  const en = locale === "en";
  const copy = en ? HOME.en : HOME.tr;
  const links = en ? HOME_LINKS.en : HOME_LINKS.tr;
  const poll = derbyPollBlock(locale, { surface: options.surface || "home" }).trim();
  return `
<section class="derby-home" data-derby-home data-kickoff="2026-11-30T21:00:00+03:00" data-hide-at="2026-11-30T23:30:00+03:00" data-fixture-query="fixtureId=1584476&amp;date=2026-11-30" aria-label="${escapeHtml(copy.label)}">
  <div class="derby-home__card">
    <p class="derby-home__eyebrow">${escapeHtml(copy.eyebrow)}</p>
    <p class="derby-home__title">${escapeHtml(copy.title)}</p>
    <p class="derby-home__countdown"><span data-derby-countdown data-started="${escapeHtml(copy.started)}">--:--:--</span><span class="derby-home__countdown-label">${escapeHtml(copy.countdown)}</span></p>
    <div class="derby-home__links">
      <a class="derby-home__cta" href="${links.match}">${escapeHtml(copy.match)}</a>
      <a class="derby-home__cta derby-home__cta--ghost" href="${links.column}">${escapeHtml(copy.column)}</a>
    </div>
    ${poll}
  </div>
</section>`;
}

/**
 * @param {"tr"|"en"} locale
 * @param {{ surface?: "home"|"match" }} [options] Paylaşımın hangi yüzeyden
 *   yapıldığı (`utm_content`). Varsayılan "home".
 */
export function derbyPollBlock(locale = "tr", options = {}) {
  const en = locale === "en";
  const frame = en ? FRAME.en : FRAME.tr;
  const question = en ? DERBY_POLL.questionEn : DERBY_POLL.question;
  const subtitle = en ? DERBY_POLL.subtitleEn : DERBY_POLL.subtitle;
  const surface = options.surface === "match" ? "match" : "home";

  const options_ = DERBY_POLL.options.map((option) => {
    const id = `derby-${option.id}`;
    const label = en ? option.labelEn : option.label;
    return `
              <li class="motm-poll__option">
                <input class="motm-poll__radio" type="radio" name="derby-winner" id="${id}" value="${escapeHtml(option.id)}">
                <label class="motm-poll__label" for="${id}"><span class="motm-poll__name">${escapeHtml(label)}</span></label>
              </li>`;
  }).join("");

  return `
        <section class="container section motm-poll" id="${DERBY_SHARE_ANCHOR}" aria-labelledby="derby-poll-title" data-derby-poll="${DERBY_POLL_KEY}" data-derby-closes="${escapeHtml(DERBY_POLL.closesAt)}" data-derby-locale="${en ? "en" : "tr"}" hidden>
          <div class="motm-poll__badge" aria-hidden="true">${frame.badge}</div>
          <h2 class="motm-poll__title" id="derby-poll-title">${escapeHtml(question)}</h2>
          <p class="motm-poll__subtitle">${escapeHtml(subtitle)}</p>
          <form class="motm-poll__form" data-derby-form>
            <ul class="motm-poll__options">${options_}
            </ul>
            <button class="motm-poll__submit" type="submit" data-derby-submit>${frame.submit}</button>
          </form>
          <p class="motm-poll__note" data-derby-error role="alert" hidden></p>
          <p class="motm-poll__thanks" data-derby-thanks hidden></p>
          <div class="motm-poll__results" data-derby-results hidden></div>
          <p class="motm-poll__note" data-derby-note hidden></p>${shareBlock(en ? "en" : "tr", surface)}
        </section>
`;
}
