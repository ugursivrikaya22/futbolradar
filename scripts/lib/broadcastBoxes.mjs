/**
 * YAYIN KUTULARI — "Bugün Hangi Maç Hangi Kanalda" sayfası ve ana sayfa kutusu.
 * ----------------------------------------------------------------------------
 * İki yüzey de AYNI maç listesinden (services/broadcastSchedule.js#
 * selectBroadcastMatches) ve AYNI kanal kuralından (broadcastChannels /
 * broadcastLabel) beslenir. Burada yeni veri ya da kanal üretilmez:
 *   - kanal adı maç bazında özel kayıttan, yoksa lig yayıncı tablosundan
 *     gelir (services/broadcastTable.js);
 *   - ikisi de yoksa maçın kanal satırı hiç çizilmez, kanal tahmin edilmez;
 *   - YAYIN BAĞLANTISI YOKTUR: yalnızca kanal adı. Gömülü oynatıcı, canlı
 *     yayın adresi ya da lisanssız akış bu modülden çıkmaz.
 *
 * Saf fonksiyonlar (dosya/ağ yok): üretici, ön işleyici ve test aynı kodu çağırır.
 */
import { createRequire } from "node:module";
import { escapeHtml } from "./matchCards.mjs";

const require = createRequire(import.meta.url);
const { broadcastChannels, broadcastLabel, competitionDisplayName } = require("../../services/broadcastSchedule.js");
const { matchDetailPath } = require("../../services/matchProgram.js");

function text(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

/** Başlama saati "HH:MM" (Europe/Istanbul); saat yoksa boş dize. */
export function kickoffTime(match) {
  const explicit = text(match && match.time);
  if (/^\d{1,2}:\d{2}$/.test(explicit)) return explicit.padStart(5, "0");
  const parsed = new Date(text(match && match.kickoff));
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hour12: false }).format(parsed);
}

/**
 * Maç bitti mi? Sağlayıcı durumu "bitti" diyorsa ya da başlama saatinden
 * MATCH_WINDOW_MINUTES geçtiyse (90 dk + devre arası + uzatmalar) evet.
 * Ana sayfa "Bugünün Maç Yayınları" kutusu biten maçı göstermez.
 */
export const MATCH_WINDOW_MINUTES = 150;
const FINISHED_STATUSES = new Set(["FINISHED", "FT", "AET", "PEN", "AWARDED", "AWD", "WO", "CANCELLED", "CANC", "ABANDONED", "ABD", "POSTPONED", "PST"]);

export function matchEndMs(match) {
  const kick = Date.parse(text(match && match.kickoff));
  return Number.isFinite(kick) ? kick + MATCH_WINDOW_MINUTES * 60000 : NaN;
}

export function isMatchOver(match, nowMs = Date.now()) {
  const status = text(match && match.status).toUpperCase();
  const provider = text(match && match.providerStatus).toUpperCase();
  if (FINISHED_STATUSES.has(status) || FINISHED_STATUSES.has(provider)) return true;
  const end = matchEndMs(match);
  return Number.isFinite(end) && nowMs >= end;
}

/** Bitmemiş maçlar (ana sayfa kutusu için). */
export function dropFinishedMatches(matches, nowMs = Date.now()) {
  return (Array.isArray(matches) ? matches : []).filter((match) => !isMatchOver(match, nowMs));
}

/** Kanal adı → o kanaldaki maçlar. Kanalı bilinmeyen maç özete girmez. */
export function groupByChannel(matches) {
  const groups = new Map();
  for (const match of Array.isArray(matches) ? matches : []) {
    // Aynı yayının iki beslemesi (ör. beIN SPORTS 1 + 4K) iki grupta da görünür.
    for (const channel of broadcastChannels(match)) {
      if (!groups.has(channel)) groups.set(channel, { key: channel, label: channel, matches: [] });
      groups.get(channel).matches.push(match);
    }
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, "tr"));
}

function matchLine(match) {
  const time = kickoffTime(match);
  return `<li><span class="broadcast-channel-time">${escapeHtml(time || "Saat bekleniyor")}</span> ${escapeHtml(text(match.homeTeam))} – ${escapeHtml(text(match.awayTeam))} <small>${escapeHtml(competitionDisplayName(match))}</small></li>`;
}

/**
 * Sayfadaki "Kanala göre" özeti: her kanal bir blok, altında o kanalın günün
 * maçları. Okuyucunun asıl sorusu ("TRT 1'de ne var?") kart ızgarasında
 * aranmadan cevaplanır. Maç yoksa boş dize (sayfa zaten boş gün kutusu basar).
 */
export function channelSummaryHtml(matches) {
  const groups = groupByChannel(matches);
  if (!groups.length) return "";
  const blocks = groups.map((group) => `<li class="broadcast-channel" data-channel="${escapeHtml(group.label)}">
      <h3><span class="broadcast-channel-icon" aria-hidden="true">📺</span>${escapeHtml(group.label)} <small>${group.matches.length} maç</small></h3>
      <ul>${group.matches.map(matchLine).join("")}</ul>
    </li>`).join("\n    ");
  return `<section class="broadcast-channel-summary" aria-labelledby="broadcast-channel-title">
  <h2 id="broadcast-channel-title">Kanala göre bugünün maçları</h2>
  <ul class="broadcast-channel-list">
    ${blocks}
  </ul>
</section>`;
}

/**
 * Ana sayfa "Bugünün Maç Yayınları" kutusunun GÖVDESİ (başlık sayfada sabit).
 * En fazla `limit` maç; fazlası için sayfa bağlantısı zaten var. Maç satırı
 * yalnızca saat, takımlar, lig ve kanal adıdır — yayın bağlantısı yok.
 */
export function homeBroadcastBoxHtml(matches, { limit = 6, playedCount = 0 } = {}) {
  const list = Array.isArray(matches) ? matches : [];
  if (!list.length) {
    return playedCount > 0
      ? `<p class="broadcast-box-empty">Bugünün öncelikli maçları tamamlandı.</p>`
      : `<p class="broadcast-box-empty">Bugün öncelikli liglerde ve Türk takımlarında maç bulunmuyor.</p>`;
  }
  const rows = list.slice(0, limit).map((match) => {
    const label = broadcastLabel(match, "tr");
    const channelHtml = label
      ? `\n        <span class="broadcast-box-channel"><span aria-hidden="true">📺</span> ${escapeHtml(label.channel)}</span>`
      : "";
    const end = matchEndMs(match);
    const endAttr = Number.isFinite(end) ? ` data-ends="${new Date(end).toISOString()}"` : "";
    return `<li class="broadcast-box-row"${label ? ' data-broadcast="verified"' : ""}${endAttr}>
        <span class="broadcast-box-time">${escapeHtml(kickoffTime(match) || "—")}</span>
        <span class="broadcast-box-match"><a href="${escapeHtml("./" + String(matchDetailPath(match)).replace(/^\.?\//, ""))}">${escapeHtml(text(match.homeTeam))} – ${escapeHtml(text(match.awayTeam))}</a><small>${escapeHtml(competitionDisplayName(match))}</small></span>${channelHtml}
      </li>`;
  }).join("\n      ");
  const more = list.length > limit ? `<p class="broadcast-box-more">+${list.length - limit} maç daha — tamamı yayın sayfasında.</p>` : "";
  // Sayfa önbellekten açılsa da biten maç satırı tarayıcıda düşer.
  const guard = `<script>(function(){var l=document.currentScript&&document.currentScript.previousElementSibling;while(l&&!(l.classList&&l.classList.contains("broadcast-box-list")))l=l.previousElementSibling;if(!l)return;function t(){var n=Date.now(),r=l.querySelectorAll("[data-ends]"),x=Infinity;for(var i=0;i<r.length;i++){var e=Date.parse(r[i].getAttribute("data-ends"));if(n>=e)r[i].remove();else if(e<x)x=e}if(!l.querySelector("li")){var p=document.createElement("p");p.className="broadcast-box-empty";p.textContent="Bugünün öncelikli maçları tamamlandı.";l.replaceWith(p);return}if(isFinite(x))setTimeout(t,Math.min(x-n+50,2147483647))}t()})();</script>`;
  return `<ul class="broadcast-box-list">
      ${rows}
    </ul>${more}${guard}`;
}
