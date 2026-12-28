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
import { writeNewsCard } from "./newsCard.mjs";

const DOMAIN = "https://www.futbolradar.com";
export const RADAR_DAYS = 14;
export const SLIDES = 6;
export const FEED_CARDS = 36;
export const COVER_VARIANTS = 4;
export const FRESH_NEWS_DAYS = 4;
export const SLIDE_COLUMNS = 1;
export const FEED_COLUMNS = 12;
const SLIDE_ORDER = ["haber", "haber", "haber", "mac", "transfer", "kose"];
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

/** Kendi kapağı olmayan kart, haberin konusundan çizilen görseli alır (newsCard.mjs). */
function assignCovers(items, root) {
  const used = {};
  for (const item of items) {
    if (item.image) continue;
    if (root) {
      const key = item.href.replace(/^\.\//, "").replace(/^(haber|mac)\//, "").replace(/[^a-z0-9]+/gi, "-").slice(0, 90);
      item.image = writeNewsCard(root, { ...item, key, teams: item.clubs.map((id) => CLUBS.find(([club]) => club === id)?.[1]) });
      continue;
    }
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
 * Manşet sırası SLIDE_ORDER'dır: altı kartın üçü haber. Bir kaynak boşsa
 * yerini ötekiler alır; köşe yazısı ancak en sonda SLIDE_COLUMNS'u aşabilir.
 */
export function pickSlides(items, matches = [], count = SLIDES) {
  const columns = items.filter((i) => i.type === "kose");
  const moves = items.filter((i) => i.type !== "kose" && !i.archive);
  const official = moves.filter((i) => i.status === "official" && i.clubs.length);
  const pools = {
    haber: items.filter((i) => i.fresh),
    kose: columns.slice(0, SLIDE_COLUMNS),
    mac: matches.slice(0, 1),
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

function slideHtml(item, index, total, eager = true) {
  return `<li class="nh-slide" id="nh-${index + 1}" aria-label="${index + 1} / ${total}"><a href="${esc(item.href)}"><img src="./${esc(item.image)}" alt="" width="1200" height="630" ${index || !eager ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async" /><span class="nh-slide-body"><span class="nh-meta">${badge(item)}${when(item)}</span><strong>${esc(item.title)}</strong></span></a></li>`;
}

/** Sıradaki manşetler: telefonda numara, geniş ekranda başlık. Tıklanınca haber açılır. */
function pickerHtml(item, index) {
  return `<li><a href="${esc(item.href)}" data-go="${index}" aria-label="${index + 1}. haber: ${esc(item.title)}"><b>${index + 1}</b><span>${esc(item.title)}</span></a></li>`;
}

function cardHtml(item) {
  return `<li class="nh-card" data-type="${item.type}" data-clubs="${[...item.clubs, ...(item.archive ? ["haber"] : [])].join(" ")}"><a href="${esc(item.href)}"><img src="./${esc(item.image)}" alt="" width="1200" height="630" loading="lazy" decoding="async" /><span class="nh-text"><span class="nh-meta">${badge(item)}${when(item)}</span><strong>${esc(item.title)}</strong></span></a></li>`;
}

const CSS = `<style>
.nh-carousel{position:relative;margin:10px 0 22px;min-width:0}
.nh-stage{position:relative;min-width:0;border-radius:var(--radius-lg,14px);overflow:hidden;background:#0c1a22}
.nh-track{display:flex;margin:0;padding:0;list-style:none;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.nh-track::-webkit-scrollbar{display:none}
.nh-slide{flex:0 0 100%;scroll-snap-align:start;scroll-snap-stop:always;margin:0}
.nh-slide a{position:relative;display:block;color:#fff;text-decoration:none}
.nh-slide img{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;object-position:50% 0}
.nh-slide-body{position:absolute;inset:auto 0 0;display:grid;gap:6px;padding:48px 14px 12px;background:linear-gradient(180deg,rgba(6,16,13,0),rgba(6,16,13,.82) 44%,rgba(6,16,13,.94))}
.nh-slide strong{font-size:clamp(1.05rem,4.4vw,1.55rem);line-height:1.22;text-wrap:balance}
.nh-slide .nh-meta{color:#dfe9e5}
.nh-picker{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px;margin:8px 0 0;padding:0;list-style:none}
.nh-picker li{margin:0;min-width:0}
.nh-picker a{position:relative;display:grid;place-items:center;min-height:44px;overflow:hidden;border-radius:8px;background:var(--surface-soft,#eaf2ee);color:var(--text,#0e1a16);text-decoration:none;font-weight:700}
.nh-picker span{display:none}
.nh-picker a[aria-current="true"]{background:var(--green-fill,#087a4d);color:#fff}
.nh-running .nh-picker a[aria-current="true"]::after{content:"";position:absolute;left:0;bottom:0;height:4px;width:100%;background:#fff;opacity:.75;transform-origin:0 50%;animation:nh-bar 5s linear both}
.nh-hold .nh-picker a[aria-current="true"]::after{animation-play-state:paused}
@keyframes nh-bar{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.nh-pause{position:absolute;top:8px;right:8px;z-index:2;display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:999px;background:rgba(6,16,13,.55);color:#fff;font:700 .85rem/1 inherit;cursor:pointer}
.nh-pause[hidden]{display:none}
.nh-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:.8125rem;color:var(--muted,#5b6b65)}
.nh-badge{border-radius:999px;padding:3px 9px;font-size:.75rem;font-weight:700;color:#fff;background:#0b7a4c}
.nh-badge[data-status="claim"]{background:#8f5600}.nh-badge[data-status="reported"]{background:#1f5f99}.nh-badge[data-status="column"]{background:#5b3d99}.nh-badge[data-status="match"]{background:#a3263b}
.nh-filters button{min-height:44px;min-width:44px;border:1px solid var(--line-strong,#cfe3da);border-radius:999px;background:var(--surface,#fff);color:var(--text,#0e1a16);font:inherit;font-weight:700;cursor:pointer}
.nh-pause:focus-visible,.nh-picker a:focus-visible,.nh-filters button:focus-visible,.nh-slide a:focus-visible,.nh-card a:focus-visible{outline:3px solid var(--green,#0b8f5a);outline-offset:2px}
.nh-slide a:focus-visible{outline-offset:-5px;outline-color:#fff}
.nh-filters{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 12px;scrollbar-width:none}
.nh-filters[hidden]{display:none}
.nh-filters button{flex:none;padding:0 16px;font-size:.875rem}
.nh-filters button[aria-pressed="true"]{background:var(--green-fill,#087a4d);border-color:transparent;color:#fff}
.nh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:0 22px;margin:0;padding:0;list-style:none}
.nh-card{margin:0;border-top:1px solid var(--line,#e2ece7)}
.nh-card[hidden]{display:none}
.nh-card a{display:grid;grid-template-columns:116px minmax(0,1fr);gap:12px;align-items:center;padding:12px 0;color:inherit;text-decoration:none}
.nh-card img{display:block;width:116px;height:78px;object-fit:cover;object-position:50% 20%;border-radius:var(--radius,8px)}
.nh-text{display:grid;gap:5px;min-width:0}
.nh-card .nh-meta{font-size:.75rem;gap:6px}.nh-card .nh-badge{padding:2px 7px;font-size:.6875rem}
.nh-card strong{font-size:.96875rem;line-height:1.32;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.nh-card a:hover strong,.nh-picker a:hover span{text-decoration:underline}
.nh-archive details{border-top:1px solid var(--line-strong,#cfe3da)}
.nh-archive summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:700}
.nh-archive ul{margin:0 0 14px;padding-left:18px;line-height:1.7}
@media(min-width:860px){.nh-carousel{display:grid;grid-template-columns:minmax(0,1.62fr) minmax(0,1fr);gap:14px}.nh-slide a,.nh-slide img{height:100%}.nh-slide img{aspect-ratio:auto;min-height:372px;max-height:400px}.nh-slide-body{padding:70px 22px 18px}
.nh-picker{grid-auto-flow:row;grid-template-rows:repeat(6,minmax(0,1fr));gap:6px;margin:0}.nh-picker a{grid-template-columns:26px minmax(0,1fr);gap:8px;place-items:center start;height:100%;min-height:56px;padding:6px 12px}.nh-picker b{font-size:1.05rem;opacity:.7}.nh-picker span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:.9375rem;line-height:1.3}}
@media(prefers-reduced-motion:reduce){.nh-running .nh-picker a[aria-current="true"]::after{animation:none}}
</style>`;

/**
 * Manşet 5 saniyede bir kendiliğinden kayar. Elle dokunmak durdurmaz, yalnızca
 * 8 saniye bekletir. Tıklama her zaman haberi açar: telefonda numara ilk
 * dokunuşta o manşeti gösterir, gösterilen manşetin numarası haberi açar.
 */
const SCRIPT = `<script>(function(){[].forEach.call(document.querySelectorAll("[data-news-carousel]"),function(r){var t=r.querySelector(".nh-track"),s=[].slice.call(t.children),k=[].slice.call(r.querySelectorAll("[data-go]")),p=r.querySelector(".nh-pause"),still=matchMedia("(prefers-reduced-motion: reduce)").matches,wide=matchMedia("(min-width:860px)"),off=still,hold=false,seen=true,now=0,left=5000;
function at(){return Math.max(0,Math.min(s.length-1,Math.round(t.scrollLeft/(t.clientWidth||1))))}
function mark(i){now=i;k.forEach(function(e,n){if(n===i)e.setAttribute("aria-current","true");else e.removeAttribute("aria-current")})}
function go(i,wait){i=(i+s.length)%s.length;left=wait||5000;mark(i);t.scrollTo({left:i*t.clientWidth,behavior:still?"auto":"smooth"})}
function state(){r.classList.toggle("nh-running",!off);p.setAttribute("aria-label",off?"Manşetleri oynat":"Manşetleri durdur");p.textContent=off?"\\u25B6":"\\u275A\\u275A"}
function wait(v){hold=v;r.classList.toggle("nh-hold",v)}
p.hidden=false;mark(0);state();var timer;t.addEventListener("scroll",function(){clearTimeout(timer);timer=setTimeout(function(){var i=at();if(i!==now){mark(i);left=8000}},120)},{passive:true});
p.onclick=function(){off=!off;left=5000;state()};
k.forEach(function(e,i){e.addEventListener("mouseenter",function(){if(wide.matches&&i!==now)go(i,8000)});e.addEventListener("click",function(v){if(!wide.matches&&i!==now){v.preventDefault();go(i,8000)}})});
r.addEventListener("mouseenter",function(){wait(true)});r.addEventListener("mouseleave",function(){wait(false)});r.addEventListener("focusin",function(e){if(e.target.matches(":focus-visible"))wait(true)});r.addEventListener("focusout",function(){wait(false)});t.addEventListener("touchstart",function(){left=8000},{passive:true});
if("IntersectionObserver" in window)new IntersectionObserver(function(e){seen=e[0].isIntersecting},{threshold:.4}).observe(t);
addEventListener("resize",function(){t.scrollLeft=now*t.clientWidth});
setInterval(function(){if(off||hold||!seen||document.hidden)return;left-=250;if(left<=0)go(now+1)},250)});
var f=document.querySelector(".nh-filters");if(f){f.hidden=false;var cards=[].slice.call(document.querySelectorAll(".nh-card")),e=document.querySelector(".nh-empty");f.addEventListener("click",function(v){var b=v.target.closest("button");if(!b)return;var k=b.dataset.filter,m=0;[].forEach.call(f.children,function(x){x.setAttribute("aria-pressed",String(x===b))});cards.forEach(function(x){var ok=!k||x.dataset.type===k||x.dataset.clubs.split(" ").indexOf(k)>-1;x.hidden=!ok;if(ok)m++});e.hidden=m>0})}})();</script>`;

/** Kayan manşet: haberler sayfası ve ana sayfa aynı işaretlemeyi kullanır. */
function carouselHtml(slides, labelId, eager) {
  return `<div class="nh-carousel" data-news-carousel role="group" aria-roledescription="kayan manşet" aria-labelledby="${labelId}">
          <div class="nh-stage"><ul class="nh-track">${slides.map((item, i) => slideHtml(item, i, slides.length, eager)).join("")}</ul><button type="button" class="nh-pause" hidden></button></div>
          <ol class="nh-picker" aria-label="Manşetler">${slides.map(pickerHtml).join("")}</ol>
        </div>`;
}

/** Ana sayfa girişi: "Maçlar ve canlı skorlar" bölümünün hemen altında. */
export function homeNewsCarousel({ items, matches = [], root }) {
  const slides = assignCovers(pickSlides(items, matches), root);
  if (!slides.length) return "";
  return `${CSS}<div class="section-head"><div class="section-title"><h2 id="ana-haberler-baslik">Haberler</h2></div><a class="section-link" href="./haberler.html">Tüm haberler</a></div>
        ${carouselHtml(slides, "ana-haberler-baslik", false)}
        ${SCRIPT}`;
}

export function newsHubHtml({ items, matches = [], root }) {
  const slides = assignCovers(pickSlides(items, matches), root);
  const feed = assignCovers(pickFeed(items), root);
  const next = assignCovers(matches.slice(0, 4), root);
  const shown = new Set(feed.map((i) => i.href));
  const months = new Map();
  for (const item of items.filter((i) => i.archive && !shown.has(i.href))) {
    const key = MONTH.format(new Date(item.date));
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(item);
  }
  const filters = [["", "Tümü"], ["haber", "Haber"], ["transfer", "Transfer"], ["kose", "Köşe yazıları"], ...CLUBS];
  const schema = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: feed.map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.title, url: `${DOMAIN}/${item.href.slice(2)}` })) };
  return `${CSS}<style>.subpage-hero.hero{padding-block:14px 4px;min-height:0;gap:4px 24px}.subpage-hero h1{font-size:clamp(1.45rem,5vw,2rem);margin:0}.subpage-hero p{margin:0;font-size:.875rem;line-height:1.45}.subpage-hero .hero-actions{display:none}</style>
      <section class="container" aria-labelledby="manset-baslik"><h2 id="manset-baslik" class="sr-only">Manşetler</h2>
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
