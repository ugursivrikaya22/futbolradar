/**
 * BEŞİKTAŞ - GALATASARAY DERBİ ANKETİ — SAYFA BLOĞU.
 *
 * Soru, seçenekler ve kapanış saati TEK yerden gelir: sunucu tanımı
 * (`server/matchWinnerVoteRoute.js` → DERBY_POLL). Burada metin ikinci kez
 * yazılmaz; yalnızca çerçeve metinleri (rozet, düğme, paylaşım) TR/EN
 * sözlükte durur. Davranış `site.js` içindeki "DERBİYİ KİM KAZANIR"
 * bölümündedir.
 *
 * PAYLAŞIM ADRESİ: dört yüzeyde de (TR/EN ana sayfa ve maç sayfası) o
 * dilin maç sayfasının kanonik adresi paylaşılır, `#derby-anket` çapasından
 * sonra. Ana sayfadan paylaşılsa bile alıcı anketin durduğu maç sayfasına
 * iner. Oylama mantığına dokunulmaz: bağlantılar sabit intent adresleridir.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { DERBY_POLL } = require("../../server/matchWinnerVoteRoute.js");

export const DERBY_POLL_KEY = "bjk-gs-derby";

export const DERBY_SHARE_PAGES = {
  tr: "https://www.futbolradar.com/mac/besiktas-galatasaray-30-kasim-2026",
  en: "https://www.futbolradar.com/en/match/besiktas-galatasaray-november-30-2026"
};

const SHARE_ANCHOR = "#derby-anket";

const FRAME = {
  tr: { badge: "🔮 Okuyucu Tahmini", submit: "Oy Ver", legend: "Derbiyi kim kazanır?" },
  en: { badge: "🔮 Reader Prediction", submit: "Vote", legend: "Who wins the derby?" }
};

const SHARE_COPY = {
  tr: {
    region: "Anketi paylaş",
    title: "Paylaş",
    facebook: "Facebook'ta paylaş",
    x: "X'te paylaş",
    whatsapp: "WhatsApp'ta paylaş"
  },
  en: {
    region: "Share this poll",
    title: "Share",
    facebook: "Share on Facebook",
    x: "Share on X",
    whatsapp: "Share on WhatsApp"
  }
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** RFC 3986: encodeURIComponent kesme işaretini ve !'()* karakterlerini bırakır. */
function encodeShareParam(value) {
  return encodeURIComponent(String(value ?? "")).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function derbyPollShareUrl(locale = "tr") {
  const base = locale === "en" ? DERBY_SHARE_PAGES.en : DERBY_SHARE_PAGES.tr;
  return `${base}${SHARE_ANCHOR}`;
}

export function derbyPollShareLinks(locale = "tr") {
  const en = locale === "en";
  const title = en ? DERBY_POLL.questionEn : DERBY_POLL.question;
  const url = derbyPollShareUrl(locale);
  return {
    url,
    title,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeShareParam(url)}`,
    x: `https://x.com/intent/post?text=${encodeShareParam(title)}&url=${encodeShareParam(url)}`,
    whatsapp: `https://wa.me/?text=${encodeShareParam(`${title} ${url}`)}`
  };
}

function shareBlockHtml(locale) {
  const en = locale === "en";
  const copy = en ? SHARE_COPY.en : SHARE_COPY.tr;
  const links = derbyPollShareLinks(locale);
  const button = (platform, href, label, text) =>
    `<a class="poll-share__button is-${platform}" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" data-derby-share="${platform}" aria-label="${escapeHtml(label)}">${escapeHtml(text)}</a>`;

  return `
            <div class="poll-share" data-derby-share-panel aria-label="${escapeHtml(copy.region)}">
              <p class="poll-share__title">${escapeHtml(copy.title)}</p>
              <div class="poll-share__buttons is-triple">
                ${button("facebook", links.facebook, copy.facebook, "Facebook")}
                ${button("x", links.x, copy.x, "X")}
                ${button("whatsapp", links.whatsapp, copy.whatsapp, "WhatsApp")}
              </div>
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

const DERBY_FIXTURE = Object.freeze({
  providerId: "1584476",
  kickoff: "2026-11-30T21:00:00+03:00",
  hideAt: "2026-11-30T23:30:00+03:00",
  homeTeam: "Beşiktaş",
  awayTeam: "Galatasaray"
});

/** Sonuç kartı başlama saatinden bu kadar sonra ana sayfadan düşer. */
export const DERBY_RESULT_DWELL_HOURS = 48;

const FINISHED_STATUSES = new Set(["FINISHED", "FT", "AET", "PEN", "AWARDED", "AWD"]);

const RESULT_COPY = {
  tr: { eyebrow: "Süper Lig · Maç sonucu", label: "Beşiktaş – Galatasaray derbisi sonucu", match: "Maç sayfası" },
  en: { eyebrow: "Süper Lig · Full time", label: "Beşiktaş v Galatasaray derby result", match: "Match report" }
};

/**
 * Derbinin kaydı `data/matches.json`tan okunur. Skor burada YAZILMAZ;
 * kayıt yoksa ya da bitmiş görünmüyorsa sonuç kartı çizilmez.
 */
export function readDerbyMatch(root = process.cwd()) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, "data", "matches.json"), "utf8"));
    const rows = Array.isArray(parsed) ? parsed : (parsed && (parsed.matches || parsed.data)) || [];
    return rows.find((row) => row && String(row.providerId || "") === DERBY_FIXTURE.providerId) || null;
  } catch {
    return null;
  }
}

function finishedScore(match) {
  if (!match || !FINISHED_STATUSES.has(String(match.status || "").toUpperCase())) return null;
  const home = match.score && match.score.home;
  const away = match.score && match.score.away;
  if (!Number.isInteger(home) || !Number.isInteger(away)) return null;
  return { home, away };
}

/**
 * Ana sayfa derbi alanının o anki hâli:
 *  - "countdown": maç başlamadı ya da sürüyor (başlama + 2,5 saate kadar).
 *  - "result":    kayıt bitmiş ve skorlu; başlamadan 48 saat sonrasına kadar.
 *  - "hidden":    sonuç penceresi kapandı ya da maç saati geçti ama doğrulanmış
 *                 sonuç yok — geri sayım bayat kalmasın diye alan basılmaz.
 */
export function derbyHomeState({ now = Date.now(), match = readDerbyMatch() } = {}) {
  const nowMs = typeof now === "number" ? now : Date.parse(now);
  const kickoffMs = Date.parse(DERBY_FIXTURE.kickoff);
  const score = finishedScore(match);
  if (score) {
    const resultUntil = kickoffMs + DERBY_RESULT_DWELL_HOURS * 3600 * 1000;
    return nowMs < resultUntil ? { mode: "result", score, hideAt: new Date(resultUntil).toISOString() } : { mode: "hidden" };
  }
  if (nowMs >= Date.parse(DERBY_FIXTURE.hideAt)) return { mode: "hidden" };
  return { mode: "countdown" };
}

/**
 * Ana sayfanın en üstündeki derbi alanı. Anket bloğunu olduğu gibi taşır.
 * Maç öncesi geri sayım; kayıt bitmiş ve skorluysa sonuç kartı; ikisi de
 * değilse (pencere kapandı) boş döner ve alan sayfaya basılmaz.
 * İstemci tarafı (`site.js`) `data-hide-at` damgasında alanı yine kaldırır.
 */
export function derbyHomeBanner(locale = "tr", options = {}) {
  const en = locale === "en";
  const links = en ? HOME_LINKS.en : HOME_LINKS.tr;
  const state = derbyHomeState(options);
  if (state.mode === "hidden") return "";
  const poll = derbyPollBlock(locale).trim();

  if (state.mode === "result") {
    const copy = en ? RESULT_COPY.en : RESULT_COPY.tr;
    const title = `${DERBY_FIXTURE.homeTeam} ${state.score.home}–${state.score.away} ${DERBY_FIXTURE.awayTeam}`;
    return `
<section class="derby-home derby-home--result" data-derby-home data-derby-state="result" data-hide-at="${escapeHtml(state.hideAt)}" aria-label="${escapeHtml(copy.label)}">
  <div class="derby-home__card">
    <p class="derby-home__eyebrow">${escapeHtml(copy.eyebrow)}</p>
    <p class="derby-home__title">${escapeHtml(title)}</p>
    <div class="derby-home__links">
      <a class="derby-home__cta" href="${links.match}">${escapeHtml(copy.match)}</a>
    </div>
    ${poll}
  </div>
</section>`;
  }

  const copy = en ? HOME.en : HOME.tr;
  return `
<section class="derby-home" data-derby-home data-derby-state="countdown" data-kickoff="${DERBY_FIXTURE.kickoff}" data-hide-at="${DERBY_FIXTURE.hideAt}" data-fixture-query="fixtureId=${DERBY_FIXTURE.providerId}&amp;date=2026-11-30" aria-label="${escapeHtml(copy.label)}">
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

export function derbyPollBlock(locale = "tr") {
  const en = locale === "en";
  const frame = en ? FRAME.en : FRAME.tr;
  const question = en ? DERBY_POLL.questionEn : DERBY_POLL.question;
  const subtitle = en ? DERBY_POLL.subtitleEn : DERBY_POLL.subtitle;

  const options = DERBY_POLL.options.map((option) => {
    const id = `derby-${option.id}`;
    const label = en ? option.labelEn : option.label;
    return `
              <li class="motm-poll__option">
                <input class="motm-poll__radio" type="radio" name="derby-winner" id="${id}" value="${escapeHtml(option.id)}">
                <label class="motm-poll__label" for="${id}"><span class="motm-poll__name">${escapeHtml(label)}</span></label>
              </li>`;
  }).join("");

  return `
        <section class="container section motm-poll" id="derby-anket" aria-labelledby="derby-poll-title" data-derby-poll="${DERBY_POLL_KEY}" data-derby-closes="${escapeHtml(DERBY_POLL.closesAt)}" data-derby-locale="${en ? "en" : "tr"}" hidden>
          <div class="motm-poll__badge" aria-hidden="true">${frame.badge}</div>
          <h2 class="motm-poll__title" id="derby-poll-title">${escapeHtml(question)}</h2>
          <p class="motm-poll__subtitle">${escapeHtml(subtitle)}</p>
          <form class="motm-poll__form" data-derby-form>
            <ul class="motm-poll__options">${options}
            </ul>
            <button class="motm-poll__submit" type="submit" data-derby-submit>${frame.submit}</button>
          </form>
          <p class="motm-poll__note" data-derby-error role="alert" hidden></p>
          <p class="motm-poll__thanks" data-derby-thanks hidden></p>
          <div class="motm-poll__results" data-derby-results hidden></div>
          <p class="motm-poll__note" data-derby-note hidden></p>${shareBlockHtml(locale)}
        </section>
`;
}
