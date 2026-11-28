/**
 * BEŞİKTAŞ - GALATASARAY DERBİ ANKETİ — SAYFA BLOĞU.
 *
 * Soru, seçenekler ve kapanış saati TEK yerden gelir: sunucu tanımı
 * (`server/matchWinnerVoteRoute.js` → DERBY_POLL). Burada metin ikinci kez
 * yazılmaz; yalnızca çerçeve metinleri (rozet, düğme) TR/EN sözlükte durur.
 * Davranış `site.js` içindeki "DERBİYİ KİM KAZANIR" bölümündedir.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { DERBY_POLL } = require("../../server/matchWinnerVoteRoute.js");

export const DERBY_POLL_KEY = "bjk-gs-derby";

const FRAME = {
  tr: { badge: "🔮 Okuyucu Tahmini", submit: "Oy Ver", legend: "Derbiyi kim kazanır?" },
  en: { badge: "🔮 Reader Prediction", submit: "Vote", legend: "Who wins the derby?" }
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
          <p class="motm-poll__note" data-derby-note hidden></p>
        </section>
`;
}
