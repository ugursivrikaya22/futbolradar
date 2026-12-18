/**
 * ANA SAYFA "BU AKŞAM" MAÇ BANDI — İŞARETLEME.
 * Veri: data/home-match-banner.json. Derleme anında index.html'e basılır
 * (prerender:home-match-banner yuvası). Süresi dolan öğe derlemede düşer;
 * satır içi betik sayfa açıkken/önbellekten gelse bile expiresAt geçince
 * bandı gizler ve bir sonraki pencere varsa (ör. "Yarın" → "Bu akşam")
 * başlığı günceller. Öğe yoksa yuva boş kalır. Mobil öncelikli: 390 px'te
 * taşmaz, dokunma hedefi ≥ 44 px. Bant, Transfer Radarı (home-ticker--top,
 * z-index: 2) ve Son Dakika şeridinin altına yerleştirilir; bu işaretleme
 * z-index vermez.
 */
import { createRequire } from "node:module";
import { CSS as LIVE_CSS } from "./liveScoreWidget.mjs";

const require = createRequire(import.meta.url);
const { isAllowedSourceHost, hostOf } = require("../../services/sourceLinks.js");

const esc = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const REQUIRED = ["id", "headline", "url", "showFrom", "expiresAt", "sourceUrl", "sourceName"];

function isValidItem(item) {
  if (!REQUIRED.every((k) => String(item?.[k] || "").trim())) return false;
  if (!String(item.url).startsWith("/")) return false;
  if (!isAllowedSourceHost(hostOf(item.sourceUrl))) return false;
  const from = Date.parse(item.showFrom);
  const to = Date.parse(item.expiresAt);
  return Number.isFinite(from) && Number.isFinite(to) && from < to && from < effectiveExpiresMs(item);
}

/**
 * Maç bitince bant düşer: başlama saati (kickoff) biliniyorsa pencere en geç
 * kickoff + MATCH_WINDOW_MINUTES'te kapanır (90 dk + devre arası + uzatmalar).
 * Elle girilen expiresAt daha erkense o geçerlidir.
 */
export const MATCH_WINDOW_MINUTES = 150;

export function effectiveExpiresMs(item) {
  const to = Date.parse(item?.expiresAt);
  const kick = Date.parse(item?.kickoff || "");
  if (!Number.isFinite(kick)) return to;
  return Math.min(to, kick + MATCH_WINDOW_MINUTES * 60000);
}

/** Süresi henüz dolmamış geçerli öğeler (şimdi görünmeyen gelecek pencereler dahil). */
export function selectHomeMatchBannerSchedule(data, now = new Date()) {
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.filter((item) => isValidItem(item) && effectiveExpiresMs(item) > now.getTime());
}

export function selectHomeMatchBannerItems(data, now = new Date()) {
  return selectHomeMatchBannerSchedule(data, now).filter((item) => Date.parse(item.showFrom) <= now.getTime());
}

const CSS = `.home-match-banner{margin:12px auto 0;padding:0 12px;max-width:1200px;box-sizing:border-box}
.home-match-banner__card{display:flex;flex-direction:column;gap:0;padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#a90432 0%,#fdb912 140%);color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.home-match-banner__inner{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px}
.home-match-banner__row+.home-match-banner__row>.home-match-banner__inner{margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.35)}
.home-match-banner__text{flex:1 1 220px;min-width:0}
.home-match-banner__eyebrow{display:block;font-size:12px;font-weight:600;opacity:.92;letter-spacing:.02em}
.home-match-banner__headline{margin:2px 0;font-size:clamp(19px,5.4vw,26px);line-height:1.2;font-weight:800;color:#fff;overflow-wrap:anywhere}
.home-match-banner__detail{margin:0;font-size:14px;font-weight:600}
.home-match-banner__actions{display:flex;flex-wrap:wrap;gap:8px;max-width:100%}
.home-match-banner__cta{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 16px;border-radius:10px;background:#fff;color:#a90432;font-weight:800;text-decoration:none;max-width:100%;box-sizing:border-box;text-align:center}
.home-match-banner__cta--ghost{background:transparent;color:#fff;border:2px solid rgba(255,255,255,.85)}
.home-match-banner__source{flex-basis:100%;font-size:11px;opacity:.9}
.home-match-banner__source a{color:#fff;display:inline-block;min-height:32px;line-height:32px}
.home-match-banner--multi .home-match-banner__card{padding:10px 14px}
.home-match-banner--multi .home-match-banner__inner{gap:6px 12px}
.home-match-banner--multi .home-match-banner__headline{font-size:clamp(16px,4.4vw,20px)}
.home-match-banner--multi .home-match-banner__detail{font-size:13px}
.home-match-banner--multi .home-match-banner__eyebrow{font-size:11px}
.home-match-banner--multi .home-match-banner__cta{min-height:44px;padding:8px 12px;font-size:14px}
.home-match-banner--multi .home-match-banner__source{font-size:10px}
.home-match-banner--multi .home-match-banner__source a{min-height:24px;line-height:24px}
@media (max-width:480px){.home-match-banner__actions{width:100%}.home-match-banner__cta{flex:1 1 0}}`;

const payloadOf = (item) => ({
  id: item.id,
  eyebrow: item.eyebrow || "",
  headline: item.headline,
  detail: item.detail || "",
  cta: item.cta || "Maç sayfasını aç",
  url: item.url,
  analysisUrl: item.analysisUrl || "",
  showFrom: item.showFrom,
  expiresAt: new Date(effectiveExpiresMs(item)).toISOString(),
  sourceUrl: item.sourceUrl,
  sourceName: item.sourceName,
  fixtureId: item.fixtureId ? String(item.fixtureId) : "",
  kickoff: item.kickoff || "",
});

const LIVE_ENDPOINT = "/api/matches?league=203";
const BAND_LIVE_CSS = `.home-match-banner__live{flex-basis:100%;min-width:0;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.22)}
.home-match-banner__live .lsw__body{min-height:96px}
.home-match-banner__live .lsw-card__link{display:none}
.home-match-banner__live .lsw__credit{margin-top:4px}`;

/**
 * CANLI SKOR YUVASI (live-score-widget.js). Yalnızca öğe bir API-Football
 * fikstür kimliği taşıyorsa basılır. Skor/dakika/golcüler tarayıcıda mevcut
 * /api/matches yanıtından gelir; sunucu tarafında skor yazılmaz.
 */
function liveMarkup(item, base, hidden) {
  const fixtureId = String(item.fixtureId || "");
  if (!/^\d+$/.test(fixtureId)) return "";
  return `<div class="home-match-banner__live" data-lsw data-lsw-fixture="${esc(fixtureId)}" data-lsw-endpoint="${LIVE_ENDPOINT}" data-lsw-poll="60" data-lsw-base="${esc(base)}"${hidden ? " hidden" : ""}>
      <div class="lsw__body" data-lsw-body aria-live="polite"><p class="lsw-empty">Canlı skor, dakika ve golcüler maç başlayınca burada güncellenir.</p></div>
      <p class="lsw__note" data-lsw-note hidden></p>
      <p class="lsw__credit">Veri: lisanslı veri sağlayıcı</p>
    </div>`;
}

function isAllowedAnalysisUrl(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//");
}

function rowMarkup(item, base, visible, live = "") {
  const href = `${base}${item.url.slice(1)}`;
  const analysis = isAllowedAnalysisUrl(item.analysisUrl) ? `${base}${item.analysisUrl.slice(1)}` : "";
  const actions = analysis
    ? `<a class="home-match-banner__cta" href="${esc(analysis)}">${esc(item.analysisCta || "Maç önü analizi")}</a>
        <a class="home-match-banner__cta home-match-banner__cta--ghost" href="${esc(href)}">${esc(item.cta || "Maç sayfasını aç")}</a>`
    : `<a class="home-match-banner__cta" href="${esc(href)}">${esc(item.cta || "Maç sayfasını aç")}</a>`;
  return `<div class="home-match-banner__row" data-banner-row data-id="${esc(item.id)}" data-from="${esc(new Date(Date.parse(item.showFrom)).toISOString())}" data-expires="${esc(new Date(effectiveExpiresMs(item)).toISOString())}"${item.kickoff ? ` data-kickoff="${esc(item.kickoff)}"` : ""}${visible ? "" : " hidden"}><div class="home-match-banner__inner">
    <div class="home-match-banner__text">
      ${item.eyebrow ? `<span class="home-match-banner__eyebrow">${esc(item.eyebrow)}</span>` : ""}
      <h2 class="home-match-banner__headline">${esc(item.headline)}</h2>
      ${item.detail ? `<p class="home-match-banner__detail">${esc(item.detail)}</p>` : ""}
    </div>
    ${live}
    <div class="home-match-banner__actions">
        ${actions}
    </div>
    <span class="home-match-banner__source">Kaynak: <a href="${esc(item.sourceUrl)}" target="_blank" rel="nofollow noopener noreferrer">${esc(item.sourceName)}</a></span>
  </div></div>`;
}

const isCurrent = (item, nowMs) => Date.parse(item.showFrom) <= nowMs && nowMs < effectiveExpiresMs(item);

/**
 * Aynı anda birden çok maç penceresi açıksa (ör. iki 20.00 maçı) hepsi tek
 * kırmızı kartta alt alta, küçültülmüş (--multi) satırlar olarak basılır.
 * Henüz açılmamış pencereler gizli satır olarak durur; istemci betiği
 * showFrom/expiresAt'e göre satırları açar/kapatır, hiç satır kalmazsa bandı kaldırır.
 */
export function renderHomeMatchBanner(items, { base = "./", now = new Date() } = {}) {
  const list = Array.isArray(items) ? items.filter(isValidItem) : [];
  if (!list.length) return "";
  const nowMs = now.getTime();
  const current = list.filter((item) => isCurrent(item, nowMs));
  const rows = current.length ? [...current, ...list.filter((item) => !isCurrent(item, nowMs))] : list;
  const payload = JSON.stringify(list.map(payloadOf)).replaceAll("<", "\\u003c");
  let anyLive = false;
  const rowsHtml = rows.map((item) => {
    const visible = current.includes(item);
    const live = visible ? liveMarkup(item, base, false) : "";
    if (live) anyLive = true;
    return rowMarkup(item, base, visible, live);
  }).join("\n  ");
  const label = current.length ? current.map((i) => i.headline).join(" · ") : rows[0].headline;
  const multi = current.length > 1;
  const sectionExpires = new Date(Math.max(...list.map(effectiveExpiresMs))).toISOString();
  return `<style>${CSS}${anyLive ? `\n${LIVE_CSS}\n${BAND_LIVE_CSS}` : ""}</style>
<script type="application/json" id="home-match-banner-data">${payload}</script>
<section class="home-match-banner${multi ? " home-match-banner--multi" : ""}" data-home-match-banner data-expires="${esc(sectionExpires)}" aria-label="${esc(label)}"${current.length ? "" : " hidden"}>
  <div class="home-match-banner__card">
  ${rowsHtml}
  </div>
</section>
<script>(function(){var b=document.querySelector("[data-home-match-banner]");if(!b)return;
function dayOf(ms){return new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms))}
function relabel(text,kickoff){var kick=Date.parse(kickoff||"");if(!isFinite(kick))return text;var today=dayOf(Date.now()),kickDay=dayOf(kick),tomorrow=dayOf(Date.now()+86400000);var word=kickDay===today?"Bugün":(kickDay===tomorrow?"Yarın":"");if(!word)return text;return String(text||"").replace(/^(Bugün|Yarın)\\b/,word)}
function tick(){var rows=b.querySelectorAll("[data-banner-row]"),now=Date.now(),next=Infinity,shown=0,future=0,labels=[];for(var i=0;i<rows.length;i++){var r=rows[i],from=Date.parse(r.getAttribute("data-from")),to=Date.parse(r.getAttribute("data-expires"));if(from<=now&&now<to){r.removeAttribute("hidden");shown++;var h=r.querySelector(".home-match-banner__headline");if(h){h.textContent=relabel(h.textContent,r.getAttribute("data-kickoff"));labels.push(h.textContent)}var l=r.querySelector("[data-lsw]");if(l)l.removeAttribute("hidden")}else{r.setAttribute("hidden","");if(now>=to){r.remove();continue}future++}if(from>now&&from<next)next=from;if(to>now&&to<next)next=to}
if(!shown&&!future){b.remove();return}if(shown){b.removeAttribute("hidden");b.setAttribute("aria-label",labels.join(" · "))}else b.setAttribute("hidden","");b.classList.toggle("home-match-banner--multi",shown>1);if(isFinite(next))setTimeout(tick,Math.max(50,Math.min(next-now+50,2147483647)))}
tick();})();</script>${anyLive ? `\n<script src="/live-score-widget.js" defer></script>` : ""}`;
}
