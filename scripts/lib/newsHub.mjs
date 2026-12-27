/**
 * HABERLER SAYFASI (/haberler.html) — kayan manşet + süzülebilir akış + arşiv.
 *
 * Üç kaynak tek akışta birleşir: haberler (data/news.json), köşe yazıları
 * (data/columns.json) ve Transfer Radarı kayıtları (data/transfer-radar.json).
 * Yaklaşan büyük maçlar manşete ve kendi rafına girer. Köşe yazıları akışın
 * en çok üçte biridir: site sahibi "genelde köşe yazıları var" dedi (27 Aralık 2026). Sayfa yalnızca news.json'a bağlıyken son haber haftalarca
 * eski kalabiliyordu; yazılar ve radar her gün yenileniyor.
 *
 * GÖRSELLER: yalnızca sitenin kendi çizimleri (scripts/lib/trCover.mjs) ve
 * yazının kendi kapağı. Ajans/kulüp fotoğrafı, arma ya da kaynak sitenin
 * görseli KULLANILMAZ; telif doğurmaz.
 */
import fs from "node:fs";
import path from "node:path";
import { coverPng, trCover, NEWS_COVER_DIR } from "./articleImage.mjs";

const DOMAIN = "https://www.futbolradar.com";
export const RADAR_DAYS = 14;
export const SLIDES = 8;
export const FEED_CARDS = 36;
export const COVER_VARIANTS = 4;
export const FRESH_NEWS_DAYS = 4;
export const SLIDE_COLUMNS = 2;
export const FEED_COLUMNS = 12;
const SLIDE_ORDER = ["haber", "kose", "haber", "mac", "haber", "transfer", "haber", "kose"];
export const MATCH_DAYS = 14;
/** Dört büyükler, millî takım ve Türk kulüplerinin öne çıkan maçları (services/matchRelevance.js kademesi). */
const MATCH_SCORE = 1000;
export const CLUBS = [["galatasaray", "Galatasaray"], ["fenerbahce", "Fenerbahçe"], ["besiktas", "Beşiktaş"], ["trabzonspor", "Trabzonspor"]];
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
const DAY = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" });
const TIME = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const MONTH = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", month: "long", year: "numeric" });
const STATUS = { official: "Resmî", reported: "Haber", claim: "İddia" };

export const variantFile = (club, index) => `${NEWS_COVER_DIR}/${club}-${index + 1}.svg`;
const clubOf = (names) => CLUBS.find(([, name]) => names.includes(name))?.[0] || "futbol";
const clubsIn = (names) => CLUBS.filter(([, name]) => names.includes(name)).map(([id]) => id);

/** Aynı kulübün art arda gelen kartları farklı kompozisyon alır. */
function assignCovers(items) {
  const used = {};
  for (const item of items) {
    if (item.image) continue;
    used[item.club] = (used[item.club] ?? -1) + 1;
    item.image = variantFile(item.club, used[item.club] % COVER_VARIANTS);
  }
  return items;
}

export function hubItems({ columns, radar, articles, root, now }) {
  const limit = now - RADAR_DAYS * 864e5;
  const list = [
    ...columns.filter((c) => c.path && c.title && c.date).map((c) => ({
      type: "kose", label: "Köşe Yazısı", status: "column", title: c.title, summary: c.excerpt || c.spot || "", href: `./${c.path.replace(/\.html$/, "")}`, date: c.date, timed: true,
      club: clubOf(c.tags || []), clubs: clubsIn(c.tags || []),
      image: trCover(c, root)?.svg || (coverPng(c, root) ? c.featuredImage : null), alt: c.featuredImageAlt || ""
    })),
    ...radar.items.filter((r) => Date.parse(`${r.date}T12:00:00+03:00`) >= limit).map((r) => {
      const ids = [...new Set((r.moves || []).map((m) => m.team))];
      return { type: "transfer", label: STATUS[r.status], status: r.status, title: r.headlineTr, summary: r.textTr, href: `./transfer-radari.html#${r.id}`, date: `${r.date}T12:00:00+03:00`, timed: false, club: CLUBS.some(([id]) => id === ids[0]) ? ids[0] : "futbol", clubs: ids };
    }),
    ...articles.filter((a) => a.slug && a.title && a.publishedAt).map((a) => ({
      type: /transfer/i.test(`${a.category} ${(a.tags || []).join(" ")}`) ? "transfer" : "haber", label: "Haber", status: "reported", title: a.title, summary: a.summary || a.spot || "", href: `./haber/${a.slug}`, date: a.publishedAt, timed: true, archive: true, fresh: now - Date.parse(a.publishedAt) <= FRESH_NEWS_DAYS * 864e5,
      club: clubOf([a.team, a.category]), clubs: clubsIn([a.team, a.category])
    }))
  ].filter((item) => Number.isFinite(Date.parse(item.date)) && Date.parse(item.date) <= now + 12 * 36e5);
  return list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/**
 * Yaklaşan büyük maçlar. Yalnızca maç sayfası gerçekten var olan karşılaşma
 * kart alır; `exists` bunu denetler.
 */
export function hubMatches({ matches, now, score, slugFor, channelOf, exists }) {
  const seen = new Set();
  return matches
    .filter((m) => { const t = Date.parse(m.kickoff); return m.homeTeam && m.awayTeam && t > now && t <= now + MATCH_DAYS * 864e5 && score(m) >= MATCH_SCORE; })
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))
    .map((m) => {
      const slug = slugFor(m.homeTeam, m.awayTeam, m.kickoff);
      const names = [m.homeTeam, m.awayTeam];
      const channel = channelOf(m) || "";
      return { type: "mac", label: "Maç", status: "match", title: `${m.homeTeam} - ${m.awayTeam} maçı ne zaman, hangi kanalda?`, summary: [m.league, m.venue, channel].filter(Boolean).join(" · "), href: `./mac/${slug}`, slug, date: m.kickoff, timed: true, club: clubOf(names), clubs: clubsIn(names) };
    })
    .filter((m) => !seen.has(m.slug) && seen.add(m.slug) && exists(m.slug));
}

/**
 * Manşet sırası SLIDE_ORDER'dır: sekiz kartın dördü haber. Bir kaynak boşsa
 * yerini ötekiler alır; köşe yazısı ancak en sonda SLIDE_COLUMNS'u aşabilir.
 */
export function pickSlides(items, matches = [], count = SLIDES) {
  const columns = items.filter((i) => i.type === "kose");
  const moves = items.filter((i) => i.type !== "kose" && !i.archive);
  const official = moves.filter((i) => i.status === "official" && i.clubs.length);
  const pools = {
    haber: items.filter((i) => i.fresh),
    kose: columns.slice(0, SLIDE_COLUMNS),
    mac: matches.slice(0, 2),
    transfer: [...official, ...moves.filter((i) => !official.includes(i))]
  };
  const out = [];
  while (out.length < count && Object.values(pools).some((pool) => pool.length)) {
    for (const kind of SLIDE_ORDER) if (pools[kind].length && out.length < count) out.push(pools[kind].shift());
  }
  return [...out, ...columns.slice(SLIDE_COLUMNS)].slice(0, count);
}

/** Akış: tarih sırası korunur, köşe yazısı FEED_COLUMNS kartı aşmaz. */
export function pickFeed(items, count = FEED_CARDS) {
  let columns = 0;
  return items.filter((i) => i.type !== "kose" || (columns += 1) <= FEED_COLUMNS).slice(0, count);
}

const when = (item) => `<time datetime="${esc(item.timed ? item.date : item.date.slice(0, 10))}">${esc(DAY.format(new Date(item.date)))}${item.timed ? ` ${esc(TIME.format(new Date(item.date)))}` : ""}</time>`;
const badge = (item) => `<span class="nh-badge" data-status="${item.status}">${esc(item.label)}</span>`;
const short = (text, max) => { const t = String(text); if (t.length <= max) return t; return `${t.slice(0, t.lastIndexOf(" ", max)).replace(/[,;:.]$/, "")}…`; };

function slideHtml(item, index, total, eager = true) {
  return `<li class="nh-slide" aria-label="${index + 1} / ${total}"><a href="${esc(item.href)}"><img src="./${esc(item.image)}" alt="" width="1200" height="630" ${index || !eager ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async" /><span class="nh-slide-body"><span class="nh-meta">${badge(item)}${when(item)}</span><strong>${esc(item.title)}</strong></span></a></li>`;
}

function cardHtml(item) {
  return `<li class="nh-card" data-type="${item.type}" data-clubs="${[...item.clubs, ...(item.archive ? ["haber"] : [])].join(" ")}"><a href="${esc(item.href)}"><img src="./${esc(item.image)}" alt="" width="1200" height="630" loading="lazy" decoding="async" /><span class="nh-meta">${badge(item)}${when(item)}</span><strong>${esc(item.title)}</strong><span class="nh-sum">${esc(short(item.summary, 130))}</span></a></li>`;
}

const CSS = `<style>
.nh-carousel{position:relative;margin:18px 0 28px}
.nh-track{display:flex;gap:14px;margin:0;padding:0;list-style:none;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.nh-track::-webkit-scrollbar{display:none}
.nh-slide{flex:0 0 min(88%,760px);scroll-snap-align:start;margin:0}
.nh-slide a{position:relative;display:block;border-radius:var(--radius-lg,14px);overflow:hidden;color:#fff;text-decoration:none;background:#0c1a22}
.nh-slide img{display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover}
.nh-slide-body{position:absolute;inset:auto 0 0;display:grid;gap:8px;padding:72px 18px 18px;background:linear-gradient(180deg,rgba(6,16,13,0),rgba(6,16,13,.86) 46%,rgba(6,16,13,.95))}
.nh-slide strong{font-size:clamp(1.15rem,4.6vw,1.7rem);line-height:1.2;text-wrap:balance}
.nh-slide .nh-meta{color:#dfe9e5}
.nh-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:.8125rem;color:var(--muted,#5b6b65)}
.nh-badge{border-radius:999px;padding:3px 9px;font-size:.75rem;font-weight:700;color:#fff;background:#0b7a4c}
.nh-badge[data-status="claim"]{background:#8f5600}.nh-badge[data-status="reported"]{background:#1f5f99}.nh-badge[data-status="column"]{background:#5b3d99}.nh-badge[data-status="match"]{background:#a3263b}
.nh-controls{display:flex;align-items:center;gap:8px;margin-top:12px}
.nh-controls[hidden]{display:none}
.nh-controls button,.nh-filters button{min-height:44px;min-width:44px;border:1px solid var(--line-strong,#cfe3da);border-radius:999px;background:var(--surface,#fff);color:var(--text,#0e1a16);font:inherit;font-weight:700;cursor:pointer}
.nh-controls button:focus-visible,.nh-filters button:focus-visible,.nh-slide a:focus-visible,.nh-card a:focus-visible{outline:3px solid var(--green,#0b8f5a);outline-offset:2px}
.nh-count{margin-left:auto;font-size:.875rem;color:var(--muted,#5b6b65);font-variant-numeric:tabular-nums}
.nh-filters{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 12px;scrollbar-width:none}
.nh-filters[hidden]{display:none}
.nh-filters button{flex:none;padding:0 16px;font-size:.875rem}
.nh-filters button[aria-pressed="true"]{background:var(--green-fill,#087a4d);border-color:transparent;color:#fff}
.nh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:20px 16px;margin:0;padding:0;list-style:none}
.nh-card[hidden]{display:none}
.nh-card a{display:grid;gap:8px;color:inherit;text-decoration:none}
.nh-card img{display:block;width:100%;height:auto;aspect-ratio:40/21;object-fit:cover;border-radius:var(--radius,8px)}
.nh-card strong{font-size:1.0625rem;line-height:1.3}
.nh-card a:hover strong{text-decoration:underline}
.nh-sum{font-size:.9375rem;line-height:1.5;color:var(--text-soft,#3f4f49)}
.nh-archive details{border-top:1px solid var(--line-strong,#cfe3da)}
.nh-archive summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:700}
.nh-archive ul{margin:0 0 14px;padding-left:18px;line-height:1.7}
@media(min-width:760px){.nh-slide img{aspect-ratio:16/9}.nh-slide-body{padding:90px 26px 24px}}
</style>`;

const SCRIPT = `<script>(function(){var r=document.querySelector("[data-news-carousel]");if(r){var t=r.querySelector(".nh-track"),s=[].slice.call(t.children),c=r.querySelector(".nh-controls"),n=r.querySelector(".nh-count"),p=r.querySelector("[data-pause]"),still=matchMedia("(prefers-reduced-motion: reduce)").matches,off=still,hold=false,seen=true;
function at(){var x=t.scrollLeft,b=0,d=1e9;if(x+t.clientWidth>=t.scrollWidth-4)return s.length-1;s.forEach(function(e,i){var k=Math.abs(e.offsetLeft-s[0].offsetLeft-x);if(k<d){d=k;b=i}});return b}
function go(i){i=(i+s.length)%s.length;t.scrollTo({left:s[i].offsetLeft-s[0].offsetLeft,behavior:still?"auto":"smooth"})}
function show(){n.textContent=(at()+1)+" / "+s.length}function label(){p.textContent=off?"Oynat":"Durdur"}
c.hidden=false;show();label();t.addEventListener("scroll",show,{passive:true});
r.querySelector("[data-prev]").onclick=function(){off=true;label();go(at()-1)};r.querySelector("[data-next]").onclick=function(){off=true;label();go(at()+1)};p.onclick=function(){off=!off;label()};
["pointerenter","focusin"].forEach(function(e){r.addEventListener(e,function(){hold=true})});["pointerleave","focusout"].forEach(function(e){r.addEventListener(e,function(){hold=false})});t.addEventListener("touchstart",function(){off=true;label()},{passive:true});
if("IntersectionObserver" in window)new IntersectionObserver(function(e){seen=e[0].isIntersecting},{threshold:.5}).observe(t);
setInterval(function(){if(!off&&!hold&&seen&&!document.hidden)go(at()+1)},6000)}
var f=document.querySelector(".nh-filters");if(f){f.hidden=false;var cards=[].slice.call(document.querySelectorAll(".nh-card")),e=document.querySelector(".nh-empty");f.addEventListener("click",function(v){var b=v.target.closest("button");if(!b)return;var k=b.dataset.filter,m=0;[].forEach.call(f.children,function(x){x.setAttribute("aria-pressed",String(x===b))});cards.forEach(function(x){var ok=!k||x.dataset.type===k||x.dataset.clubs.split(" ").indexOf(k)>-1;x.hidden=!ok;if(ok)m++});e.hidden=m>0})}})();</script>`;

/** Kayan manşet: haberler sayfası ve ana sayfa aynı işaretlemeyi kullanır. */
function carouselHtml(slides, labelId, eager) {
  return `<div class="nh-carousel" data-news-carousel role="group" aria-roledescription="kayan manşet" aria-labelledby="${labelId}">
          <ul class="nh-track">${slides.map((item, i) => slideHtml(item, i, slides.length, eager)).join("")}</ul>
          <div class="nh-controls" hidden><button type="button" data-prev aria-label="Önceki haber">‹</button><button type="button" data-next aria-label="Sonraki haber">›</button><button type="button" data-pause style="padding:0 16px">Durdur</button><span class="nh-count"></span></div>
        </div>`;
}

/** Ana sayfa girişi: "Maçlar ve canlı skorlar" bölümünün hemen altında. */
export function homeNewsCarousel({ items, matches = [] }) {
  const slides = assignCovers(pickSlides(items, matches));
  if (!slides.length) return "";
  return `${CSS}<div class="section-head"><div class="section-title"><h2 id="ana-haberler-baslik">Haberler</h2></div><a class="section-link" href="./haberler.html">Tüm haberler</a></div>
        ${carouselHtml(slides, "ana-haberler-baslik", false)}
        ${SCRIPT}`;
}

export function newsHubHtml({ items, matches = [] }) {
  const slides = assignCovers(pickSlides(items, matches));
  const feed = assignCovers(pickFeed(items));
  const next = assignCovers(matches.slice(0, 4));
  const shown = new Set(feed.map((i) => i.href));
  const months = new Map();
  for (const item of items.filter((i) => i.archive && !shown.has(i.href))) {
    const key = MONTH.format(new Date(item.date));
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(item);
  }
  const filters = [["", "Tümü"], ["haber", "Haber"], ["transfer", "Transfer"], ["kose", "Köşe yazıları"], ...CLUBS];
  const schema = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: feed.map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.title, url: `${DOMAIN}/${item.href.slice(2)}` })) };
  return `${CSS}
      <section class="container" aria-labelledby="manset-baslik"><h2 id="manset-baslik">Manşetler</h2>
        ${carouselHtml(slides, "manset-baslik", true)}
      </section>
      ${next.length ? `<section class="container section" aria-labelledby="buyuk-maclar-baslik"><h2 id="buyuk-maclar-baslik">Yaklaşan büyük maçlar</h2>
        <ul class="nh-grid">${next.map(cardHtml).join("")}</ul>
      </section>` : ""}
      <section class="container section" aria-labelledby="akis-baslik"><h2 id="akis-baslik">Son haberler</h2>
        <div class="nh-filters" role="group" aria-label="Haberleri süz" hidden>${filters.map(([id, label]) => `<button type="button" data-filter="${id}" aria-pressed="${id ? "false" : "true"}">${esc(label)}</button>`).join("")}</div>
        <ul class="nh-grid">${feed.map(cardHtml).join("")}</ul>
        <p class="nh-empty" hidden>Son haberler arasında bu başlıkta kayıt yok.</p>
      </section>
      <section class="container section nh-archive" aria-labelledby="arsiv-baslik"><h2 id="arsiv-baslik">Haber arşivi</h2>${[...months].map(([month, rows]) => `<details><summary>${esc(month)} (${rows.length})</summary><ul>${rows.map((row) => `<li><a href="${esc(row.href)}">${esc(row.title)}</a></li>`).join("")}</ul></details>`).join("")}</section>
      <script type="application/ld+json">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>
      ${SCRIPT}`;
}

export function writeVariants(root, draw) {
  for (const [id, name] of [...CLUBS, ["futbol", null]]) for (let i = 0; i < COVER_VARIANTS; i += 1) {
    const file = path.join(root, variantFile(id, i));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, draw({ slug: `${id}-kart-${i * 7 + 1}`, tags: name ? [name] : [] }));
  }
}
