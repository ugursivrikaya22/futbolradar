#!/usr/bin/env node
/**
 * TARİHTE BUGÜN — /tarihte-bugun ve /en/on-this-day sayfaları.
 *
 * VERİ (ikisi de depoda, hiçbir API çağrısı yok):
 *  1. data/on-this-day.json — elle doğrulanmış tarihî olaylar. Yalnız
 *     `verified: true` ve `source_url` dolu kayıtlar yayınlanır. Yeni kayıtlar
 *     `sources` dizisinde EN AZ İKİ bağımsız doğrulama bağlantısı taşır.
 *     Doğrulama bağlantıları YALNIZ veri dosyasında durur; sayfaya, JSON-LD'ye
 *     ve türetilmiş günlük özete hiçbir kaynak adı/bağlantısı basılmaz.
 *  2. data/season-archive.json — doğrulanmış maç arşivi. Gün/ay'a denk gelen,
 *     GEÇMİŞ yıllarda oynanmış ve skoru kayıtlı maçlar.
 *
 * ÇIKTILAR:
 *  - /tarihte-bugun (+ /en/on-this-day): bugünün sayfası. Derleme günü ile
 *    okuma günü ayrışırsa (gece yarısından sonra yeni derleme yoksa) sayfadaki
 *    küçük betik o günün kalıcı sayfasını çekip gövdeyi değiştirir.
 *  - /tarihte-bugun/<gün>-<ay> (ör. /tarihte-bugun/8-aralik): yılın 366 günü
 *    için kalıcı sayfa. Eski /tarih/<gün>-<ay> adresleri vercel.json'da 301
 *    ile buraya yönlenir.
 *  - /en/on-this-day/<month>-<day> (ör. /en/on-this-day/december-8). Eski
 *    /en/on-this-day/<day>-<month> adresleri 301 ile buraya yönlenir.
 *  - Kaydı olmayan gün `noindex,follow` olur ve site haritasına girmez.
 *  - data/on-this-day-today.json: bugünün türetilmiş özeti (kaynak alanları
 *    çıkarılmış; elle düzenlenmez).
 * Tarihe bağlı olduğu için son-işlem zincirinde her koşuda yeniden üretilir.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteFooter, siteHeader } from "./lib/layout.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";
import { URL_ENTRY_RE, wrapUrlset } from "./lib/sitemap.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteUrl = "https://www.futbolradar.com";
const TZ = "Europe/Istanbul";
/** Sayfalardaki imza ve JSON-LD yazar/yayıncı adı. */
export const SIGNATURE = "futbolradar";
/** `added_at` taşımayan (yeni adrese taşınan) kayıtların yayın günü. */
export const DEFAULT_ADDED_AT = "2026-12-09";
const esc = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");

const IST_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
function istanbulParts(date) {
  const p = Object.fromEntries(IST_FMT.formatToParts(date).map((x) => [x.type, x.value]));
  return { year: Number(p.year), md: `${p.month}-${p.day}`, iso: `${p.year}-${p.month}-${p.day}` };
}

export function collectEntries(archive, now = new Date(), monthDay = null) {
  const today = istanbulParts(now);
  if (monthDay) today.md = monthDay;
  const out = [];
  for (const season of Object.values(archive?.seasons || {})) {
    for (const m of season.matches || []) {
      if (!m?.kickoff || !m.homeTeam || !m.awayTeam) continue;
      const k = istanbulParts(new Date(m.kickoff));
      if ((today.md !== "*" && k.md !== today.md) || k.year >= today.year) continue;
      if (typeof m.score?.home !== "number" || typeof m.score?.away !== "number") continue;
      if (!m.lastVerifiedAt) continue;
      out.push({ date: k.iso, year: k.year, league: m.league || null, homeTeam: m.homeTeam, awayTeam: m.awayTeam, score: { home: m.score.home, away: m.score.away }, reportPage: m.reportPage || null, lastVerifiedAt: m.lastVerifiedAt });
    }
  }
  out.sort((a, b) => a.year - b.year || String(a.league).localeCompare(String(b.league)));
  return { today: today.iso, monthDay: today.md, entries: out };
}

export const CATEGORIES = Object.freeze(["mac", "gol", "transfer", "rekor", "dogum", "olum"]);
export const CATEGORY_LABELS = Object.freeze({ mac: "Maç", gol: "Gol", transfer: "Transfer", rekor: "Rekor / İlk", dogum: "Doğum", olum: "Vefat" });
export const MONTHS_TR = Object.freeze(["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]);
export const MONTH_SLUGS = Object.freeze(["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"]);
/** Bulunma eki: "8 Aralık'ta", "26 Ekim'de", "1 Nisan'da". */
export const MONTH_LOCATIVE_TR = Object.freeze(["'ta", "'ta", "'ta", "'da", "'ta", "'da", "'da", "'ta", "'de", "'de", "'da", "'ta"]);
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Yılın 366 günü (29 Şubat dahil), sırayla. */
export function allDays() {
  const out = [];
  DAYS_IN_MONTH.forEach((count, i) => { for (let d = 1; d <= count; d += 1) out.push({ month: i + 1, day: d }); });
  return out;
}

export function daySlug(month, day) { return `${day}-${MONTH_SLUGS[month - 1]}`; }
export function dayLabel(month, day) { return `${day} ${MONTHS_TR[month - 1]}`; }
export function dayLabelLocative(month, day) { return `${dayLabel(month, day)}${MONTH_LOCATIVE_TR[month - 1]}`; }
/** Kalıcı TR gün sayfasının kökten yolu (uzantısız, kanonik). */
export function dayPath(month, day) { return `tarihte-bugun/${daySlug(month, day)}`; }
/** Eski (301 ile yönlenen) TR yolu. */
export function legacyDayPath(month, day) { return `tarih/${daySlug(month, day)}`; }
const mdKey = (month, day) => `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Yayınlanabilir olay: doğrulanmış, kaynak bağlantılı, alanları geçerli. Diğerleri SESSİZCE DEĞİL, hata listesiyle elenir. */
export function validateEvent(e) {
  const errors = [];
  if (!e || typeof e !== "object") return ["kayıt nesne değil"];
  if (!Number.isInteger(e.month) || e.month < 1 || e.month > 12) errors.push("month");
  if (!Number.isInteger(e.day) || e.day < 1 || e.day > (DAYS_IN_MONTH[e.month - 1] || 0)) errors.push("day");
  if (!Number.isInteger(e.year) || e.year < 1800) errors.push("year");
  if (!CATEGORIES.includes(e.category)) errors.push("category");
  if (!String(e.title_tr || "").trim()) errors.push("title_tr");
  if (!/^https:\/\/\S+$/.test(String(e.source_url || ""))) errors.push("source_url");
  if (e.verified !== true) errors.push("verified");
  // `sources` varsa (yeni kayıtlar): en az iki, hepsi https, birbirinden farklı
  // alan adlarından. Tek kaynaklı yeni kayıt yayına çıkmaz.
  if (e.sources !== undefined) {
    const list = Array.isArray(e.sources) ? e.sources : [];
    const okUrls = list.filter((u) => /^https:\/\/\S+$/.test(String(u || "")));
    const hosts = new Set(okUrls.map((u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } }).filter(Boolean));
    if (okUrls.length !== list.length || hosts.size < 2) errors.push("sources");
  }
  if (e.added_at !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(e.added_at))) errors.push("added_at");
  return errors;
}

export function loadEvents(doc) {
  const list = Array.isArray(doc?.events) ? doc.events : [];
  return list.filter((e) => validateEvent(e).length === 0);
}

export function eventsFor(events, month, day) {
  return events.filter((e) => e.month === month && e.day === day).sort((a, b) => a.year - b.year || String(a.id).localeCompare(String(b.id)));
}

/** Kaynak/doğrulama alanları çıkarılmış, yayına uygun kopya. */
export function publicEvent(e) {
  const { source_url: _s, source_name: _n, sources: _l, verified: _v, ...rest } = e;
  return rest;
}

// ── İÇ BAĞLANTILAR ──────────────────────────────────────────────────────────
// Olayın `teams` adları sitedeki takım/millî takım sayfasına çözülür; sayfa
// diskte YOKSA bağlantı çizilmez (kırık bağlantı üretilmez).
const slugify = (s) => String(s || "").toLocaleLowerCase("tr-TR")
  .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const TEAM_ALIASES = Object.freeze({
  "istanbul-basaksehir": "basaksehir", "basaksehir-fk": "basaksehir", "rams-basaksehir": "basaksehir",
  "bayern-munih": "bayern-munchen", "bayern-munich": "bayern-munchen", "fc-bayern": "bayern-munchen",
  "psg": "paris-saint-germain", "paris-saint-germain-fc": "paris-saint-germain", "milan": "ac-milan",
  "internazionale": "inter", "inter-milan": "inter", "man-utd": "manchester-united", "man-city": "manchester-city",
  "atletico": "atletico-madrid", "dortmund": "borussia-dortmund", "tottenham-hotspur": "tottenham", "spurs": "tottenham"
});
const NATIONAL = new Set(["turkiye", "turkey", "a-milli-takim", "turkiye-milli-takimi"]);
/** İngilizce sayfada Türkçe ad görünmesin: Türkçe yazılmış takım adlarının İngilizcesi. */
const EN_LABELS = Object.freeze({ "bayern-munchen": "Bayern Munich", "ac-milan": "AC Milan", "inter": "Inter", "turkiye": "Türkiye" });

export function createLinkResolver(exists = (rel) => fs.existsSync(path.join(root, rel))) {
  return function resolve(name, locale = "tr") {
    const raw = slugify(name);
    const slug = TEAM_ALIASES[raw] || raw;
    if (!slug) return null;
    const candidates = NATIONAL.has(slug)
      ? [locale === "en" ? "en/turkey-national-team.html" : "milli-takim.html"]
      : (locale === "en" ? [`en/team/${slug}.html`, `en/club/${slug}.html`] : [`takimlar/${slug}.html`]);
    const hit = candidates.find((rel) => exists(rel));
    const label = locale === "en" ? (EN_LABELS[NATIONAL.has(slug) ? "turkiye" : slug] || String(name)) : String(name);
    return hit ? { href: hit, label } : null;
  };
}

function eventLinks(e, resolve, locale) {
  const seen = new Set();
  const out = [];
  for (const name of Array.isArray(e.teams) ? e.teams : []) {
    const link = resolve(name, locale);
    if (link && !seen.has(link.href)) { seen.add(link.href); out.push(link); }
  }
  return out;
}

/** Günün yayın/güncelleme tarihleri (kararlı: derleme gününe bağlı değil). */
export function dayDates(events) {
  const days = events.map((e) => String(e.added_at || DEFAULT_ADDED_AT)).sort();
  return days.length ? { published: days[0], modified: days[days.length - 1] } : { published: DEFAULT_ADDED_AT, modified: DEFAULT_ADDED_AT };
}

// Türk futbolu öncelikli: meta açıklamanın ilk sırası Türk takımı/millî
// takım içeren olaylara verilir (sayfadaki sıra kronolojik kalır).
const TURKISH_TEAMS = new Set(["galatasaray", "fenerbahce", "besiktas", "trabzonspor", "basaksehir", "turkiye", "turkey", "bursaspor", "goztepe", "altay", "ankaragucu", "sivasspor", "konyaspor", "kayserispor", "antalyaspor", "kocaelispor", "samsunspor", "eskisehirspor", "genclerbirligi", "kasimpasa", "rizespor", "alanyaspor", "gaziantep-fk", "adana-demirspor", "denizlispor", "malatyaspor"]);
export function isTurkishEvent(e) { return (Array.isArray(e.teams) ? e.teams : []).some((t) => TURKISH_TEAMS.has(slugify(t))); }
const leadOrder = (events) => [...events.filter(isTurkishEvent), ...events.filter((e) => !isTurkishEvent(e))];

function truncate(text, max) {
  const s = String(text).replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length).replace(/[;,:\s]+$/, "")}…`;
}

function dayStyle() {
  return `<style>
      .otd-list{list-style:none;margin:0;padding:0;display:grid;gap:12px}
      .otd-item{border:1px solid var(--line,rgba(127,127,127,.25));border-radius:12px;padding:12px 14px}
      .otd-item h2{margin:4px 0 6px;font-size:1.05rem;line-height:1.35}
      .otd-item p{margin:0 0 8px;line-height:1.5}
      .otd-meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:.85rem}
      .otd-year{font-weight:700}
      .otd-tag{border-radius:999px;padding:2px 10px;border:1px solid currentColor;opacity:.8}
      .otd-byline{font-size:.85rem;opacity:.8;margin:6px 0 0}
      .otd-links{font-size:.9rem}
      .breadcrumb a,.otd-item a,.otd-days a,.otd-cal a{display:inline-flex;align-items:center;min-height:44px;min-width:44px}
      .otd-days{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-top:16px}
      .otd-cal{margin-top:24px}
      .otd-cal h2{font-size:1.1rem}
      .otd-cal h3{font-size:.95rem;margin:12px 0 4px}
      .otd-cal p{display:flex;flex-wrap:wrap;gap:4px 10px;margin:0}
    </style>`;
}

const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replaceAll("<", "\\u003c")}</script>`;

function breadcrumbJsonLd(trail) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: t.url })) };
}

/** Article: imza futbolradar; yalnız sayfada görünen bilgiler. */
export function articleJsonLd({ headline, description, url, lang, dates, section }) {
  const org = { "@type": "Organization", name: SIGNATURE, url: `${siteUrl}/` };
  return {
    "@context": "https://schema.org", "@type": "Article",
    headline: truncate(headline, 110), description, inLanguage: lang, url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    datePublished: dates.published, dateModified: dates.modified,
    author: org,
    publisher: { ...org, logo: { "@type": "ImageObject", url: `${siteUrl}/favicon-192x192.png` } },
    image: [`${siteUrl}/assets/og-image.png`],
    articleSection: section
  };
}

/** ItemList: yalnız sayfa içi çapalar — dış kaynak URL'si yok. */
export function itemListJsonLd({ name, url, events, matches, locale = "tr" }) {
  const en = locale === "en";
  const items = [
    ...events.map((e) => ({ name: `${e.year}: ${en ? e.title_en : e.title_tr}`, ...((en ? e.description_en : e.description_tr) ? { description: en ? e.description_en : e.description_tr } : {}), url: `${url}#${e.id}` })),
    ...matches.map((m) => ({ name: `${m.year}: ${m.homeTeam} ${m.score.home}-${m.score.away} ${m.awayTeam}` }))
  ];
  return { "@context": "https://schema.org", "@type": "ItemList", name, url, numberOfItems: items.length, itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, ...it })) };
}

function eventItem(e, base, resolve) {
  const links = eventLinks(e, resolve, "tr");
  const related = links.length ? `<p class="otd-links">İlgili: ${links.map((l) => `<a href="${base}${esc(l.href)}">${esc(l.label)}</a>`).join(" · ")}</p>` : "";
  return `<li class="otd-item" id="${esc(e.id)}" data-category="${esc(e.category)}"><div class="otd-meta"><span class="otd-year">${e.year}</span><span class="otd-tag">${esc(CATEGORY_LABELS[e.category])}</span></div><h2>${esc(e.title_tr)}</h2>${e.description_tr ? `<p>${esc(e.description_tr)}</p>` : ""}${related}</li>`;
}

function matchItem(m, base) {
  return `<li class="otd-item" data-category="mac"><div class="otd-meta"><span class="otd-year">${m.year}</span><span class="otd-tag">Maç arşivi</span>${m.league ? `<small>${esc(m.league)}</small>` : ""}</div><h2>${esc(m.homeTeam)} ${m.score.home}-${m.score.away} ${esc(m.awayTeam)}</h2>${m.reportPage ? `<a href="${base}${esc(m.reportPage)}">Maç raporu</a>` : ""}</li>`;
}

const IST_DATE_TR = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const IST_DATE_EN = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const fmtDate = (iso, en) => (en ? IST_DATE_EN : IST_DATE_TR).format(new Date(`${iso}T00:00:00Z`));

/**
 * Bugün sayfasının kendini güncelleyen betiği. Sayfa derlendiği günden farklı
 * bir İstanbul gününde açılırsa o günün kalıcı sayfasını çeker ve gövdeyi
 * değiştirir. Ağ hatasında sessizce derlenmiş içerik kalır.
 */
function todayRefreshScript({ locale, base, dayBase }) {
  const en = locale === "en";
  const months = en ? MONTHS_EN.map((m) => m.toLowerCase()) : MONTH_SLUGS;
  const prefix = en ? "en/on-this-day/" : "tarihte-bugun/";
  const slugExpr = en ? "M[m-1]+'-'+d" : "d+'-'+M[m-1]";
  return `<script>(function(){try{var main=document.querySelector('main[data-on-this-day]');if(!main||!window.fetch||!window.DOMParser)return;var p={};new Intl.DateTimeFormat('en-CA',{timeZone:'${TZ}',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).forEach(function(x){p[x.type]=x.value});var key=p.month+'-'+p.day;if(main.getAttribute('data-on-this-day')===key)return;var m=+p.month,d=+p.day,M=${JSON.stringify(months)};fetch('${base}${prefix}'+${slugExpr},{credentials:'same-origin'}).then(function(r){return r.ok?r.text():null}).then(function(t){if(!t)return;var doc=new DOMParser().parseFromString(t,'text/html');var src=doc.querySelector('[data-otd-body]'),dst=main.querySelector('[data-otd-body]'),h=doc.querySelector('main h1'),hp=doc.querySelector('main .trend-hero p');if(!src||!dst)return;src.querySelectorAll('a[href]').forEach(function(a){var v=a.getAttribute('href');if(v.indexOf('${dayBase}')===0)a.setAttribute('href','${base}'+v.slice(${dayBase.length}))});dst.innerHTML=src.innerHTML;var mh=main.querySelector('h1'),mp=main.querySelector('.trend-hero p');if(h&&mh)mh.textContent=h.textContent;if(hp&&mp)mp.textContent=hp.textContent;main.setAttribute('data-on-this-day',key)}).catch(function(){})}catch(e){}})();</script>`;
}

/** Bugün sayfasındaki takvim: dolu günlerin bağlantıları, aylara göre. */
function calendarNav({ filled, base, locale }) {
  const en = locale === "en";
  const rows = [];
  for (let m = 1; m <= 12; m += 1) {
    const days = allDays().filter((d) => d.month === m && filled.has(mdKey(d.month, d.day)));
    if (!days.length) continue;
    const links = days.map((d) => en
      ? `<a href="${base}en/on-this-day/${daySlugEn(d.month, d.day)}">${esc(dayLabelEn(d.month, d.day))}</a>`
      : `<a href="${base}${dayPath(d.month, d.day)}">${esc(dayLabel(d.month, d.day))}</a>`).join("");
    rows.push(`<h3>${esc(en ? MONTHS_EN[m - 1] : MONTHS_TR[m - 1])}</h3><p>${links}</p>`);
  }
  if (!rows.length) return "";
  return `<nav class="otd-cal" aria-label="${en ? "All days" : "Tüm günler"}"><h2>${en ? "Browse football history by day" : "Futbol tarihini güne göre gezin"}</h2>${rows.join("")}</nav>`;
}

/** /tarihte-bugun/<gün>-<ay> ve /tarihte-bugun (TR) için ortak gövde. */
export function renderDayPage({ month, day, events, matches, canonicalPath, base, isToday = false, resolve = createLinkResolver(), filled = null }) {
  const label = dayLabel(month, day);
  const loc = dayLabelLocative(month, day);
  const canonical = `${siteUrl}/${canonicalPath}`;
  // "Bugün" sayfası ile kalıcı gün sayfası aynı içeriği taşır; başlık ve
  // açıklama ayrışmazsa arama dizininde iki sayfa aynı başlıkla görünür.
  const h1 = isToday ? `Tarihte Bugün: ${label}` : `${loc} Futbol Tarihinde Bugün`;
  const title = isToday ? `Tarihte Bugün: Futbolda ${label} | ${SIGNATURE}` : `${loc} Futbol Tarihinde Bugün | ${SIGNATURE}`;
  const count = events.length + matches.length;
  const lead = [...leadOrder(events).map((e) => e.title_tr), ...matches.map((m) => `${m.homeTeam} ${m.score.home}-${m.score.away} ${m.awayTeam}`)].slice(0, 3).join("; ");
  const desc = count
    ? truncate(`${isToday ? `Tarihte bugün (${label})` : `${loc} futbol tarihinde neler oldu?`} ${count} olay: ${lead}.`, 158)
    : `${label} için henüz doğrulanmış bir futbol tarihi kaydı yok. ${SIGNATURE} emin olunmayan tarih ve skor yayımlamaz.`;
  const robots = count ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW;
  const days = allDays();
  const idx = days.findIndex((d) => d.month === month && d.day === day);
  const prev = days[(idx + days.length - 1) % days.length];
  const next = days[(idx + 1) % days.length];
  const trail = [{ name: "Ana sayfa", url: `${siteUrl}/` }, { name: "Tarihte Bugün", url: `${siteUrl}/tarihte-bugun` }];
  if (!isToday) trail.push({ name: label, url: canonical });
  const dates = dayDates(events);
  const list = count
    ? `<ul class="otd-list">${events.map((e) => eventItem(e, base, resolve)).join("")}${matches.map((m) => matchItem(m, base)).join("")}</ul>`
    : `<p class="otd-empty">Bu tarih için henüz doğrulanmış bir kayıt yok. ${SIGNATURE} uydurma kayıt yayımlamaz; birden fazla kayıtla doğrulanan olaylar eklendikçe bu sayfa dolar.</p>`;
  const enAlt = isToday ? "en/on-this-day" : `en/on-this-day/${daySlugEn(month, day)}`;
  const permalink = isToday ? `<p class="otd-permalink">Kalıcı bağlantı: <a href="${base}${dayPath(month, day)}">${esc(loc)} futbol tarihi</a></p>` : "";
  return `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}" />
    <meta name="robots" content="${robots}" />
    <link rel="canonical" href="${canonical}" />
    <meta name="author" content="${SIGNATURE}" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="tr_TR" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${siteUrl}/assets/og-image.png" />
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="${base}page.css" />
    ${dayStyle()}
    ${ld(breadcrumbJsonLd(trail))}
    ${count ? ld(articleJsonLd({ headline: h1, description: desc, url: canonical, lang: "tr-TR", dates, section: "Tarihte Bugün" })) : ""}
    ${count ? ld(itemListJsonLd({ name: `${label} futbol tarihi`, url: canonical, events, matches })) : ""}
  </head>
  <body>
    <div class="site-shell">
      ${siteHeader({ base, altHref: enAlt })}
      <main class="container" id="tarihte-bugun" data-on-this-day="${mdKey(month, day)}">
        <nav class="breadcrumb" aria-label="Sayfa yolu"><a href="${base}index.html">Ana sayfa</a> › <a href="${base}tarihte-bugun">Tarihte Bugün</a>${isToday ? "" : ` › <span>${esc(label)}</span>`}</nav>
        <header class="trend-hero"><div><span class="eyebrow">Futbol tarihi · ${SIGNATURE}</span><h1>${esc(h1)}</h1><p>${esc(desc)}</p><p class="otd-byline">Hazırlayan: <strong>${SIGNATURE}</strong>${count ? ` · Güncelleme: <time datetime="${dates.modified}">${esc(fmtDate(dates.modified, false))}</time>` : ""}</p></div></header>
        <section class="trend-section"><div data-otd-body>${list}
          ${permalink}
          <nav class="otd-days" aria-label="Diğer günler"><a href="${base}${dayPath(prev.month, prev.day)}">‹ ${esc(dayLabel(prev.month, prev.day))}</a><a href="${base}${dayPath(next.month, next.day)}">${esc(dayLabel(next.month, next.day))} ›</a></nav></div>
          <p class="trend-source">Her olay, ${SIGNATURE} editörlüğünce birden fazla bağımsız kayıtla karşılaştırılarak yayımlanır; emin olunmayan tarih ve skorlar eklenmez.</p>
          ${isToday && filled ? calendarNav({ filled, base, locale: "tr" }) : ""}
        </section>
      </main>
      ${siteFooter({ base })}
    </div>
    ${isToday ? todayRefreshScript({ locale: "tr", base, dayBase: "../" }) : ""}
    <script src="${base}site.js" defer></script>
  </body>
</html>\n`;
}

// ── İNGİLİZCE GÜN SAYFALARI ─────────────────────────────────────────────────
//
// /en/on-this-day/<month>-<day> (ör. /en/on-this-day/december-8): Türkçe gün
// sayfasının İngilizce eşi. Olay metni ÇEVRİLEREK üretilmez: kayıt
// `title_en` taşıyorsa basılır, taşımıyorsa o olay İngilizce sayfada yer
// almaz (yarım çeviri yok). Arşiv maçları dilden bağımsız olduğu için aynen
// listelenir. İngilizce yüzeyde "football" kullanılır.
export const MONTHS_EN = Object.freeze(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]);
export const MONTH_SLUGS_EN = Object.freeze(MONTHS_EN.map((name) => name.toLowerCase()));
export const CATEGORY_LABELS_EN = Object.freeze({ mac: "Match", gol: "Goal", transfer: "Transfer", rekor: "Record / First", dogum: "Birth", olum: "Death" });
export function daySlugEn(month, day) { return `${MONTH_SLUGS_EN[month - 1]}-${day}`; }
/** Eski (301 ile yönlenen) İngilizce slug: 8-december. */
export function legacyDaySlugEn(month, day) { return `${day}-${MONTH_SLUGS_EN[month - 1]}`; }
export function dayLabelEn(month, day) { return `${MONTHS_EN[month - 1]} ${day}`; }
/** İngilizce metni olan olaylar. */
export function englishEvents(events) { return events.filter((e) => String(e.title_en || "").trim()); }

function eventItemEn(e, base, resolve) {
  const links = eventLinks(e, resolve, "en");
  const related = links.length ? `<p class="otd-links">Related: ${links.map((l) => `<a href="${base}${esc(l.href)}">${esc(l.label)}</a>`).join(" · ")}</p>` : "";
  return `<li class="otd-item" id="${esc(e.id)}" data-category="${esc(e.category)}"><div class="otd-meta"><span class="otd-year">${e.year}</span><span class="otd-tag">${esc(CATEGORY_LABELS_EN[e.category])}</span></div><h2>${esc(e.title_en)}</h2>${e.description_en ? `<p>${esc(e.description_en)}</p>` : ""}${related}</li>`;
}

function matchItemEn(m, base, hasEnReport) {
  const report = m.reportPage && hasEnReport(m.reportPage)
    ? `<a href="${base}en/match-report/${esc(path.basename(m.reportPage))}">Match report</a>`
    : "";
  return `<li class="otd-item" data-category="mac"><div class="otd-meta"><span class="otd-year">${m.year}</span><span class="otd-tag">Match archive</span></div><h2>${esc(m.homeTeam)} ${m.score.home}-${m.score.away} ${esc(m.awayTeam)}</h2>${report}</li>`;
}

/** /en/on-this-day/<month>-<day> ve /en/on-this-day (bugün) için ortak gövde. */
export function renderDayPageEn({ month, day, events, matches, canonicalPath, base, isToday = false, hasEnReport = () => false, resolve = createLinkResolver(), filled = null }) {
  const shown = englishEvents(events);
  const label = dayLabelEn(month, day);
  const canonical = `${siteUrl}/${canonicalPath}`;
  const h1 = isToday ? `Today in Football History: ${label}` : `${label}: On This Day in Football History`;
  const title = isToday ? `Today in Football History: ${label} | ${SIGNATURE}` : `On This Day in Football History: ${label} | ${SIGNATURE}`;
  const count = shown.length + matches.length;
  const lead = [...leadOrder(shown).map((e) => e.title_en), ...matches.map((m) => `${m.homeTeam} ${m.score.home}-${m.score.away} ${m.awayTeam}`)].slice(0, 3).join("; ");
  const desc = count
    ? truncate(`${isToday ? `Today in football history (${label})` : `What happened in football on ${label}?`} ${count} ${count === 1 ? "moment" : "moments"}: ${lead}.`, 158)
    : `No verified football history entry for ${label} yet. ${SIGNATURE} never publishes unconfirmed dates or scores.`;
  const robots = count ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW;
  const days = allDays();
  const idx = days.findIndex((d) => d.month === month && d.day === day);
  const prev = days[(idx + days.length - 1) % days.length];
  const next = days[(idx + 1) % days.length];
  const trail = [{ name: "Home", url: `${siteUrl}/en` }, { name: "On This Day", url: `${siteUrl}/en/on-this-day` }];
  if (!isToday) trail.push({ name: label, url: canonical });
  const dates = dayDates(shown);
  const list = count
    ? `<ul class="otd-list">${shown.map((e) => eventItemEn(e, base, resolve)).join("")}${matches.map((m) => matchItemEn(m, base, hasEnReport)).join("")}</ul>`
    : `<p class="otd-empty">There is no verified entry for this date yet. ${SIGNATURE} never publishes invented records; this page fills as events confirmed by more than one record are added.</p>`;
  const trAlt = isToday ? "tarihte-bugun" : dayPath(month, day);
  const permalink = isToday ? `<p class="otd-permalink">Permanent link: <a href="${base}en/on-this-day/${daySlugEn(month, day)}">${esc(label)} in football history</a></p>` : "";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}" />
    <meta name="robots" content="${robots}" />
    <link rel="canonical" href="${canonical}" />
    <meta name="author" content="${SIGNATURE}" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${siteUrl}/assets/og-image.png" />
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="${base}page.css" />
    ${dayStyle()}
    ${ld(breadcrumbJsonLd(trail))}
    ${count ? ld(articleJsonLd({ headline: h1, description: desc, url: canonical, lang: "en", dates, section: "On This Day" })) : ""}
    ${count ? ld(itemListJsonLd({ name: `${label} in football history`, url: canonical, events: shown, matches, locale: "en" })) : ""}
  </head>
  <body>
    <div class="site-shell">
      ${siteHeader({ base, locale: "en", altHref: trAlt })}
      <main class="container" id="on-this-day" data-on-this-day="${mdKey(month, day)}">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="${base}en/index.html">Home</a> › <a href="${base}en/on-this-day">On This Day</a>${isToday ? "" : ` › <span>${esc(label)}</span>`}</nav>
        <header class="trend-hero"><div><span class="eyebrow">Football history · ${SIGNATURE}</span><h1>${esc(h1)}</h1><p>${esc(desc)}</p><p class="otd-byline">By <strong>${SIGNATURE}</strong>${count ? ` · Updated <time datetime="${dates.modified}">${esc(fmtDate(dates.modified, true))}</time>` : ""}</p></div></header>
        <section class="trend-section"><div data-otd-body>${list}
          ${permalink}
          <nav class="otd-days" aria-label="Other days"><a href="${base}en/on-this-day/${daySlugEn(prev.month, prev.day)}">‹ ${esc(dayLabelEn(prev.month, prev.day))}</a><a href="${base}en/on-this-day/${daySlugEn(next.month, next.day)}">${esc(dayLabelEn(next.month, next.day))} ›</a></nav></div>
          <p class="trend-source">Every entry is checked by ${SIGNATURE} against more than one independent record before it is published; unconfirmed dates and scores are left out.</p>
          ${isToday && filled ? calendarNav({ filled, base, locale: "en" }) : ""}
        </section>
      </main>
      ${siteFooter({ base, locale: "en" })}
    </div>
    ${isToday ? todayRefreshScript({ locale: "en", base, dayBase: "../../" }) : ""}
    <script src="${base}site.js" defer></script>
  </body>
</html>\n`;
}

function updateSitemap(file, urls, lastmod) {
  if (!fs.existsSync(file)) return;
  const xml = fs.readFileSync(file, "utf8");
  const owned = (loc) => loc === `${siteUrl}/tarihte-bugun` || loc.startsWith(`${siteUrl}/tarihte-bugun/`) || loc.startsWith(`${siteUrl}/tarih/`)
    || loc === `${siteUrl}/en/on-this-day` || loc.startsWith(`${siteUrl}/en/on-this-day/`);
  const existing = (xml.match(URL_ENTRY_RE) || []).filter((entry) => { const m = entry.match(/<loc>([^<]+)<\/loc>/); return !(m && owned(m[1])); });
  const fresh = urls.map((u) => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod || lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`);
  const next = wrapUrlset([...existing, ...fresh]);
  if (next !== xml) fs.writeFileSync(file, next, "utf8");
}

function writeBoth(rel, html) {
  for (const outRoot of [root, path.join(root, "public")]) {
    const target = path.join(outRoot, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const prev = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    if (prev !== html) fs.writeFileSync(target, html, "utf8");
  }
}

/** Eski adreslerin dosyaları: artık 301 ile yönleniyor; diskte bayat kopya kalmasın. */
function removeLegacy(rel) {
  for (const outRoot of [root, path.join(root, "public")]) {
    const target = path.join(outRoot, rel);
    if (fs.existsSync(target)) fs.rmSync(target);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const archivePath = path.join(root, "data", "season-archive.json");
  const archive = fs.existsSync(archivePath) ? JSON.parse(fs.readFileSync(archivePath, "utf8")) : { seasons: {} };
  const eventsPath = path.join(root, "data", "on-this-day.json");
  const events = loadEvents(fs.existsSync(eventsPath) ? JSON.parse(fs.readFileSync(eventsPath, "utf8")) : {});
  const resolve = createLinkResolver();
  const now = new Date();
  const result = collectEntries(archive, now);
  // Arşivi bir kez tara, gün/ay'a göre grupla (366 ayrı tarama yerine).
  const all = collectEntries(archive, now, "*").entries;
  const byDay = new Map();
  for (const m of all) { const k = m.date.slice(5); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(m); }
  const filled = new Set();
  const filledEn = new Set();
  for (const { month, day } of allDays()) {
    const dayEvents = eventsFor(events, month, day);
    const matches = byDay.get(mdKey(month, day)) || [];
    if (dayEvents.length + matches.length) filled.add(mdKey(month, day));
    if (englishEvents(dayEvents).length + matches.length) filledEn.add(mdKey(month, day));
  }
  const [tm, td] = result.monthDay.split("-").map(Number);
  const todayEvents = eventsFor(events, tm, td);
  const json = { _comment: "Türetilmiş dosya — scripts/generate-on-this-day-pages.mjs üretir; elle düzenlenmez.", today: result.today, monthDay: result.monthDay, path: `/${dayPath(tm, td)}`, count: todayEvents.length + result.entries.length, events: todayEvents.map(publicEvent), entries: result.entries };
  fs.writeFileSync(path.join(root, "data", "on-this-day-today.json"), JSON.stringify(json, null, 2) + "\n", "utf8");
  // Yıl değişince (1 Ocak) geçen yılın maçları da listeye girer; rapor sayfası
  // depoda olmayan maça bağlantı yazılmaz (EN tarafındaki hasEnReport ile aynı kural).
  const withTrReport = (list) => list.map((m) => (m.reportPage && !fs.existsSync(path.join(root, m.reportPage)) ? { ...m, reportPage: null } : m));
  writeBoth("tarihte-bugun.html", renderDayPage({ month: tm, day: td, events: todayEvents, matches: withTrReport(result.entries), canonicalPath: "tarihte-bugun", base: "./", isToday: true, resolve, filled }));
  const hasEnReport = (reportPage) => fs.existsSync(path.join(root, "en", "match-report", path.basename(reportPage)));
  writeBoth("en/on-this-day.html", renderDayPageEn({ month: tm, day: td, events: todayEvents, matches: result.entries, canonicalPath: "en/on-this-day", base: "../", isToday: true, hasEnReport, resolve, filled: filledEn }));
  const sitemapUrls = [];
  if (todayEvents.length + result.entries.length) sitemapUrls.push({ loc: `${siteUrl}/tarihte-bugun`, changefreq: "daily", priority: "0.6", lastmod: result.today });
  if (englishEvents(todayEvents).length + result.entries.length) sitemapUrls.push({ loc: `${siteUrl}/en/on-this-day`, changefreq: "daily", priority: "0.5", lastmod: result.today });
  let indexed = 0;
  let indexedEn = 0;
  const routePairs = [];
  for (const { month, day } of allDays()) {
    const dayEvents = eventsFor(events, month, day);
    const matches = byDay.get(mdKey(month, day)) || [];
    writeBoth(`${dayPath(month, day)}.html`, renderDayPage({ month, day, events: dayEvents, matches: withTrReport(matches), canonicalPath: dayPath(month, day), base: "../", resolve }));
    removeLegacy(`${legacyDayPath(month, day)}.html`);
    if (dayEvents.length + matches.length) {
      indexed += 1;
      sitemapUrls.push({ loc: `${siteUrl}/${dayPath(month, day)}`, changefreq: "monthly", priority: "0.5", lastmod: dayDates(dayEvents).modified });
    }
    writeBoth(`en/on-this-day/${daySlugEn(month, day)}.html`, renderDayPageEn({ month, day, events: dayEvents, matches, canonicalPath: `en/on-this-day/${daySlugEn(month, day)}`, base: "../../", hasEnReport, resolve }));
    removeLegacy(`en/on-this-day/${legacyDaySlugEn(month, day)}.html`);
    routePairs.push({
      tr: `${dayPath(month, day)}.html`, en: `en/on-this-day/${daySlugEn(month, day)}.html`,
      trUrl: `${siteUrl}/${dayPath(month, day)}`, enUrl: `${siteUrl}/en/on-this-day/${daySlugEn(month, day)}`
    });
    if (englishEvents(dayEvents).length + matches.length) {
      indexedEn += 1;
      sitemapUrls.push({ loc: `${siteUrl}/en/on-this-day/${daySlugEn(month, day)}`, changefreq: "monthly", priority: "0.4", lastmod: dayDates(englishEvents(dayEvents)).modified });
    }
  }
  for (const dir of ["tarih", path.join("public", "tarih")]) {
    const abs = path.join(root, dir);
    if (fs.existsSync(abs) && !fs.readdirSync(abs).length) fs.rmdirSync(abs);
  }
  routePairs.push({
    tr: "tarihte-bugun.html", en: "en/on-this-day.html",
    trUrl: `${siteUrl}/tarihte-bugun`, enUrl: `${siteUrl}/en/on-this-day`
  });
  const { createRequire } = await import("node:module");
  createRequire(import.meta.url)("../services/i18n.js").writeDynamicRoutePairs("on-this-day", routePairs);
  for (const sm of [path.join(root, "sitemap.xml"), path.join(root, "public", "sitemap.xml")]) updateSitemap(sm, sitemapUrls, result.today);
  console.log(`[on-this-day] ${result.today}: ${todayEvents.length} olay + ${result.entries.length} maç; /tarihte-bugun: 366 gün, ${indexed} indekslenebilir; /en/on-this-day: 366 gün, ${indexedEn} indekslenebilir`);
}
