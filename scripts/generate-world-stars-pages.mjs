#!/usr/bin/env node
/**
 * DÜNYA YILDIZLARI / WORLD STARS — kalıcı oyuncu analiz sayfaları (TR + EN).
 *
 * Çıktılar (kök + public/ aynası):
 *   dunya-yildizlari.html                 merkez sayfa (lig + mevki filtresi)
 *   dunya-yildizlari/<id>.html            oyuncu sayfası
 *   en/world-stars.html                   hub
 *   en/world-stars/<id>.html              player page
 *
 * Liste: config/world-stars.json (aylık: scripts/select-world-stars.mjs).
 * Veri modeli: services/worldStars.js — her bölüm yalnız gerçek veriden;
 * veri yoksa bölüm çizilmez. Veri kaynağının adı sayfada geçmez.
 *
 * Son işlem zincirinde koşar (scripts/lib/postprocessChain.mjs): her tam
 * derlemede ve saatlik güncellemede istatistik, son maçlar ve sıradaki maç
 * yeniden basılır; analiz paragrafı haftalık dondurulmuş kayıttan gelir
 * (data/world-stars-analysis.json, scripts/refresh-world-star-analyses.mjs).
 * Ortak yerleşimden ve hreflang adımından ÖNCE koşar.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { siteFooter, siteHeader } from "./lib/layout.mjs";
import { URL_ENTRY_RE } from "./lib/sitemap.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";

const require = createRequire(import.meta.url);
const { absoluteUrl, hreflangOf, routeMeta, writeDynamicRoutePairs } = require("../services/i18n.js");
const WS = require("../services/worldStars.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://www.futbolradar.com";
const socialImage = `${SITE}/assets/og-image.png`;
const WATCH_TR = "bugun-hangi-mac-hangi-kanalda.html";

const esc = (value) => String(value ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");
const jsonLd = (obj) => JSON.stringify(obj).replaceAll("<", "\\u003c");

const FMT = {
  day: {
    tr: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" }),
    en: new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" })
  },
  short: {
    tr: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "short" }),
    en: new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", day: "numeric", month: "short" })
  },
  kickoffDay: {
    tr: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long", day: "numeric", month: "long" }),
    en: new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", weekday: "long", day: "numeric", month: "long" })
  },
  time: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hour12: false }),
  int: { tr: new Intl.NumberFormat("tr-TR"), en: new Intl.NumberFormat("en-GB") },
  dec: { tr: new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }), en: new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }) }
};
const dateOf = (iso) => new Date(String(iso).length === 10 ? `${iso}T12:00:00+03:00` : iso);
const day = (iso, l) => (iso ? FMT.day[l].format(dateOf(iso)) : "");
const shortDay = (iso, l) => FMT.short[l].format(dateOf(iso));
const n = (v, l) => (v === null || v === undefined ? "—" : FMT.int[l].format(v));
const d2 = (v, l) => (v === null || v === undefined ? "—" : FMT.dec[l].format(v));

const T = {
  tr: {
    home: "Ana Sayfa", hub: "Dünya Yıldızları", crumbLabel: "İçerik yolu",
    title: (name) => `${name} istatistikleri ve analizi ${WS.SEASON_LABEL}`,
    seasonStats: "Bu sezonun istatistikleri", apps: "Maç", goals: "Gol", assists: "Asist", minutes: "Dakika",
    goalRank: (r, L) => `${L} gol krallığında ${r}. sırada`, assistRank: (r, L) => `${L} asist sıralamasında ${r}. sırada`,
    officialRank: (r, g, L) => `Güncel ${L} gol krallığında ${r}. sırada (${g} gol)`,
    statsAsOf: (dt) => `Maç, gol, asist ve dakika ${dt} itibarıyla.`, goalsAsOf: (dt) => `Güncel gol krallığı sırası ${dt} itibarıyla.`,
    recent: (k) => `Son ${k} maç performansı`, date: "Tarih", opponent: "Rakip", competition: "Turnuva", min: "Dk", g: "G", a: "A", rating: "Puan", report: "Rapor",
    homeAway: (home) => (home ? "iç saha" : "deplasman"), readReport: "Maç raporu",
    analysis: "Oyun stili ve rolü", analysisNote: (dt) => `Paragraf yalnız sayısal veriden kurulur ve haftada bir yenilenir (son yenileme: ${dt}).`,
    next: "Bu hafta nerede oynuyor", kickoff: "Başlama", channel: "Kanal", tsi: "TSİ", watchLink: "Hangi maç hangi kanalda?",
    compare: "Bu oyuncu ile karşılaştır", stat: "İstatistik", per90g: "90 dk başına gol", per90ga: "90 dk başına gol katkısı",
    compareIntro: (other) => `Aynı mevkide, gol katkısı en yakın yıldız: ${other}.`, openPage: (name) => `${name} sayfası`,
    readMore: "Bunları da oku", teamPage: (team) => `${team} takım sayfası`, profilePage: (name) => `${name} oyuncu profili`,
    transferRadar: "Transfer radarı", hubLink: "Tüm dünya yıldızları",
    position: "Mevki", league: "Lig", team: "Takım",
    lead: (m, L, P) => `${m.name}${m.team ? `, ${m.team}` : ""} · ${L}${P ? ` · ${P}` : ""}. Sezon istatistikleri, son maçlar, sıradaki maç ve aynı mevkideki bir yıldızla karşılaştırma.`,
    updated: (dt) => `Son güncelleme: ${dt}`,
    desc: (m, L) => {
      const s = m.stats;
      const core = s ? `${(WS.LEAGUES[m.league] || {}).trIn || L} ${s.appearances ?? "—"} maçta ${s.goals ?? 0} gol, ${s.assists ?? 0} asist` : `${L}`;
      return `${m.name} ${WS.SEASON_LABEL} sezon istatistikleri: ${core}. Son maçlar, oyun stili analizi, sıradaki maç saati ve kanalı, aynı mevkideki yıldızla karşılaştırma.`;
    }
  },
  en: {
    home: "Home", hub: "World Stars", crumbLabel: "Breadcrumb",
    title: (name) => `${name} stats and analysis ${WS.SEASON_LABEL}`,
    seasonStats: "This season's stats", apps: "Matches", goals: "Goals", assists: "Assists", minutes: "Minutes",
    goalRank: (r, L) => `${ordinal(r)} in the ${L} scoring chart`, assistRank: (r, L) => `${ordinal(r)} in the ${L} assist chart`,
    officialRank: (r, g, L) => `${ordinal(r)} in the latest ${L} scoring chart (${g} goals)`,
    statsAsOf: (dt) => `Matches, goals, assists and minutes as of ${dt}.`, goalsAsOf: (dt) => `Latest scoring-chart position as of ${dt}.`,
    recent: (k) => `Last ${k} matches`, date: "Date", opponent: "Opponent", competition: "Competition", min: "Min", g: "G", a: "A", rating: "Rating", report: "Report",
    homeAway: (home) => (home ? "home" : "away"), readReport: "Match report",
    analysis: "Playing style and role", analysisNote: (dt) => `Built only from the numbers and refreshed once a week (last refresh: ${dt}).`,
    next: "Where they play this week", kickoff: "Kick-off", channel: "TV channel (Türkiye)", tsi: "Turkey time (GMT+3)", watchLink: "Where to watch (TR)",
    compare: "Compare with another star", stat: "Metric", per90g: "Goals per 90", per90ga: "Goal involvements per 90",
    compareIntro: (other) => `Same position, closest goal involvement: ${other}.`, openPage: (name) => `${name} page`,
    readMore: "Read next", teamPage: (team) => `${team} team page`, profilePage: (name) => `${name} player profile`,
    transferRadar: "Transfer radar", hubLink: "All world stars",
    position: "Position", league: "League", team: "Team",
    lead: (m, L, P) => `${m.name}${m.team ? `, ${m.team}` : ""} · ${L}${P ? ` · ${P}` : ""}. Season soccer stats, recent matches, the next fixture and a side-by-side comparison with a star in the same position.`,
    updated: (dt) => `Updated ${dt}`,
    desc: (m, L) => {
      const s = m.stats;
      const core = s ? `${s.goals ?? 0} goals and ${s.assists ?? 0} assists in ${s.appearances ?? "—"} ${L} matches` : L;
      return `${m.name} soccer stats ${WS.SEASON_LABEL}: ${core}. Recent form, playing-style analysis, next match time and TV channel, plus a same-position comparison.`;
    }
  }
};

/** Dar ekranda sütun başlığı: soyadı ("Mohamed Salah" → "Salah"). */
function surname(name) {
  const parts = String(name || "").trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(-1)[0] : parts[0];
}

function ordinal(num) {
  const v = num % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[num % 10] || "th");
  return `${num}${suffix}`;
}

const leagueLabel = (id, l) => (WS.LEAGUES[id] || {})[l] || "";
const positionLabel = (id, l) => (WS.POSITIONS[id] || {})[l] || "";

function hreflangBlock(trFile, enFile) {
  const tr = absoluteUrl(trFile);
  const en = absoluteUrl(enFile);
  return `<!-- hreflang:start -->
<link rel="alternate" hreflang="${hreflangOf("tr")}" href="${tr}" />
<link rel="alternate" hreflang="${hreflangOf("en")}" href="${en}" />
<link rel="alternate" hreflang="x-default" href="${tr}" />
<!-- hreflang:end -->`;
}

function head({ locale, title, description, canonical, trFile, enFile, base, robots, graph, css }) {
  return `<!doctype html>
<html lang="${locale === "en" ? "en" : "tr"}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${robots}" />
    <link rel="canonical" href="${canonical}" />
    ${hreflangBlock(trFile, enFile)}
    <meta property="og:type" content="${graph.ogType || "website"}" />
    <meta property="og:locale" content="${locale === "en" ? "en_US" : "tr_TR"}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${socialImage}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${socialImage}" />
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="${base}page.css" />
    <style>${css}</style>
    <script type="application/ld+json">${jsonLd(graph.ld)}</script>
  </head>`;
}

const CSS = `.ws-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:8px 0 6px}.ws-card{padding:12px 14px;min-width:0;min-height:0;height:auto;aspect-ratio:auto}.ws-card strong{display:block;font-size:1.6rem;line-height:1.15;margin-top:2px}.ws-ranks{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0;padding:0;list-style:none}.ws-ranks li{font-size:.85rem;font-weight:600;padding:3px 10px;border-radius:999px;background:rgba(127,127,127,.14)}.ws-note{font-size:.85rem;opacity:.8}.ws-table td,.ws-table th{white-space:nowrap}.ws-table td.ws-wrap,.ws-table th.ws-wrap{white-space:normal}.ws-next{padding:14px 16px}.ws-next p{margin:4px 0}.ws-next .ws-teams{font-size:1.15rem;font-weight:700}.ws-links a,.ws-table a,.ws-next a,.ws-grid a{display:inline-block;min-height:24px;line-height:24px}.ws-compare th[scope=col]{text-align:right}.ws-compare th[scope=col]:first-child{text-align:left}.ws-compare td{text-align:right;font-variant-numeric:tabular-nums}.ws-compare .ws-better{font-weight:700}.ws-filters{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin:6px 0 14px}.ws-filters label{display:flex;flex-direction:column;gap:4px;font-size:.85rem;font-weight:600}.ws-filters select{min-height:40px;min-width:150px;padding:6px 10px;border-radius:10px;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;font:inherit}.ws-filters select option{color:#111}.ws-count{font-size:.9rem;opacity:.85;margin:0 0 8px}.ws-grid{display:grid;grid-template-columns:1fr;gap:10px;list-style:none;margin:0;padding:0}.ws-grid li{min-width:0}.ws-grid a.ws-player{display:block;padding:12px 14px;border-radius:14px;border:1px solid rgba(127,127,127,.25);text-decoration:none;color:inherit;line-height:1.35;height:100%}.ws-grid a.ws-player:hover,.ws-grid a.ws-player:focus-visible{border-color:currentColor}.ws-player b{display:block;font-size:1.05rem}.ws-player span{display:block;font-size:.85rem;opacity:.8}.ws-player em{display:block;font-style:normal;font-size:.9rem;margin-top:4px;font-variant-numeric:tabular-nums}.ws-grid li[hidden]{display:none}.ws-intro-list{margin:6px 0 0;padding-left:18px}@media(min-width:600px){.ws-cards{grid-template-columns:repeat(4,minmax(0,1fr))}.ws-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(min-width:1000px){.ws-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:599px){.ws-table .ws-hide-sm{display:none}.ws-table,.ws-compare{font-size:.88rem}.ws-table td,.ws-table th,.ws-compare td,.ws-compare th{padding-left:5px;padding-right:5px}.ws-compare th[scope=row]{white-space:normal}}.ws-table,.ws-compare{width:100%}`;

// ── oyuncu sayfası ────────────────────────────────────────────────────────
function statsSection(m, l) {
  const s = m.stats;
  if (!s) return "";
  const t = T[l];
  const L = leagueLabel(m.league, l);
  const cards = [
    [t.apps, s.appearances], [t.goals, s.goals], [t.assists, s.assists], [t.minutes, s.minutes]
  ].filter(([, v]) => v !== null && v !== undefined)
    .map(([label, v]) => `<article class="glass-card ws-card"><span class="card-kicker">${esc(label)}</span><strong>${esc(n(v, l))}</strong></article>`).join("");
  const ranks = [];
  if (s.official) ranks.push(`<li>${esc(t.officialRank(s.official.rank, s.official.goals, L))}</li>`);
  else if (s.goalRank) ranks.push(`<li>${esc(t.goalRank(s.goalRank, L))}</li>`);
  if (s.assistRank) ranks.push(`<li>${esc(t.assistRank(s.assistRank, L))}</li>`);
  const notes = [t.statsAsOf(day(s.asOf, l))];
  if (s.official) notes.push(t.goalsAsOf(day(s.official.asOf, l)));
  return `<section class="evergreen-section" aria-labelledby="ws-sezon">
            <h2 id="ws-sezon">${esc(t.seasonStats)} · ${esc(L)}</h2>
            <div class="ws-cards">${cards}</div>
            ${ranks.length ? `<ul class="ws-ranks">${ranks.join("")}</ul>` : ""}
            <p class="ws-note">${esc(notes.join(" "))}</p>
          </section>`;
}

/** 250000000 → "250 milyon €" / "€250m". */
function eur(value, l) {
  const m = Number(value) / 1e6;
  if (!Number.isFinite(m) || m <= 0) return "";
  const v = new Intl.NumberFormat(l === "en" ? "en-GB" : "tr-TR", { maximumFractionDigits: 1 }).format(m);
  return l === "en" ? `€${v}m` : `${v} milyon €`;
}

function marketValueSection(m, l) {
  const mv = m.marketValue;
  if (!mv) return "";
  const heading = l === "en" ? "Market value" : "Piyasa değeri";
  const note = l === "en"
    ? `Transfermarkt estimate as of ${day(mv.asOf, l)}.`
    : `Transfermarkt tahmini, ${day(mv.asOf, l)} itibarıyla.`;
  const host = String(mv.source.url).replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  return `<section class="evergreen-section" aria-labelledby="ws-piyasa" data-ws-market-value="${esc(mv.valueEur)}">
            <h2 id="ws-piyasa">${esc(heading)}</h2>
            <div class="ws-cards"><article class="glass-card ws-card"><span class="card-kicker">${esc(heading)}</span><strong>${esc(eur(mv.valueEur, l))}</strong></article></div>
            <p class="ws-note">${esc(note)} ${esc(l === "en" ? "Source" : "Kaynak")}: <a href="${esc(mv.source.url)}" rel="nofollow noopener noreferrer" target="_blank">${esc(host)}</a></p>
          </section>`;
}

function recentSection(m, l, base) {
  const rows = m.recent || [];
  if (!rows.length) return "";
  const t = T[l];
  const hasRating = rows.some((r) => r.rating !== null);
  const hasReport = rows.some((r) => (l === "en" ? r.reportEn : r.reportTr));
  const body = rows.map((r) => {
    const report = l === "en" ? r.reportEn : r.reportTr;
    return `<tr><td>${esc(shortDay(r.date, l))}</td><th scope="row" class="ws-wrap">${esc(r.opponent)} <span class="ws-note">(${esc(t.homeAway(r.home))})</span></th><td class="ws-hide-sm ws-wrap">${esc(WS.competitionName(r.competition, l))}</td><td>${esc(n(r.minutes, l))}</td><td>${esc(n(r.goals ?? 0, l))}</td><td>${esc(n(r.assists ?? 0, l))}</td>${hasRating ? `<td>${esc(r.rating !== null ? d2(r.rating, l) : "—")}</td>` : ""}${hasReport ? `<td class="ws-hide-sm">${report ? `<a href="${base}${esc(report)}">${esc(t.report)}</a>` : "—"}</td>` : ""}</tr>`;
  }).join("");
  return `<section class="evergreen-section" aria-labelledby="ws-son-maclar">
            <h2 id="ws-son-maclar">${esc(t.recent(rows.length))}</h2>
            <div class="evergreen-table-wrap"><table class="evergreen-table ws-table"><thead><tr><th scope="col">${esc(t.date)}</th><th scope="col">${esc(t.opponent)}</th><th scope="col" class="ws-hide-sm">${esc(t.competition)}</th><th scope="col">${esc(t.min)}</th><th scope="col">${esc(t.g)}</th><th scope="col">${esc(t.a)}</th>${hasRating ? `<th scope="col">${esc(t.rating)}</th>` : ""}${hasReport ? `<th scope="col" class="ws-hide-sm">${esc(t.report)}</th>` : ""}</tr></thead><tbody>${body}</tbody></table></div>
          </section>`;
}

function analysisSection(m, l) {
  const a = m.analysis;
  const text = a && a[l];
  if (!text) return "";
  const t = T[l];
  return `<section class="evergreen-section" aria-labelledby="ws-analiz">
            <h2 id="ws-analiz">${esc(t.analysis)}</h2>
            <p>${esc(text)}</p>
            <p class="ws-note">${esc(t.analysisNote(day(a.generatedAt, l)))}</p>
          </section>`;
}

function nextSection(m, l, base) {
  const x = m.next;
  if (!x) return "";
  const t = T[l];
  const when = `${FMT.kickoffDay[l].format(new Date(x.kickoff))}, ${FMT.time.format(new Date(x.kickoff))} ${t.tsi}`;
  const watch = l === "en"
    ? `<a href="${base}${WATCH_TR}" hreflang="tr">${esc(t.watchLink)}</a>`
    : `<a href="${base}${WATCH_TR}">${esc(t.watchLink)}</a>`;
  // Maç başlayınca kutu tarayıcıda kendiliğinden gizlenir; bir sonraki
  // derleme sıradaki maçı yazar.
  return `<section class="evergreen-section" aria-labelledby="ws-sirada" data-ws-kickoff="${esc(x.kickoff)}">
            <h2 id="ws-sirada">${esc(t.next)}</h2>
            <div class="glass-card ws-next">
              <p class="ws-teams">${esc(x.homeTeam)} – ${esc(x.awayTeam)}</p>
              <p>${esc(t.kickoff)}: <time datetime="${esc(x.kickoff)}">${esc(when)}</time>${x.competition ? ` · ${esc(WS.competitionName(x.competition, l))}` : ""}</p>
              ${x.channel ? `<p>${esc(t.channel)}: <strong>${esc(x.channel)}</strong></p>` : ""}
              <p>${watch}</p>
            </div>
            <script>(function(){var s=document.currentScript.closest("[data-ws-kickoff]");var k=Date.parse(s.getAttribute("data-ws-kickoff"));if(k&&Date.now()>k+2*36e5)s.hidden=true;})();</script>
          </section>`;
}

function compareSection(m, l, base, dir) {
  const o = m.compare;
  if (!o || !m.stats) return "";
  const t = T[l];
  const a = m.stats;
  const b = o.stats;
  const rows = [
    [t.apps, a.appearances, b.appearances, false],
    [t.goals, a.goals, b.goals, true],
    [t.assists, a.assists, b.assists, true],
    [t.minutes, a.minutes, b.minutes, false],
    [t.per90g, a.goalsPer90, b.goalsPer90, true, true],
    [t.per90ga, a.involvementPer90, b.involvementPer90, true, true]
  ].filter(([, x, y]) => x !== null && x !== undefined && y !== null && y !== undefined)
    .map(([label, x, y, better, dec]) => {
      const fx = dec ? d2(x, l) : n(x, l);
      const fy = dec ? d2(y, l) : n(y, l);
      const bx = better && x > y ? ' class="ws-better"' : "";
      const by = better && y > x ? ' class="ws-better"' : "";
      return `<tr><th scope="row">${esc(label)}</th><td${bx}>${esc(fx)}</td><td${by}>${esc(fy)}</td></tr>`;
    }).join("");
  if (!rows) return "";
  const otherHref = `${dir}${o.id}.html`;
  const otherLabel = `${o.name}${o.team ? ` (${o.team})` : ""}`;
  return `<section class="evergreen-section" aria-labelledby="ws-karsilastir">
            <h2 id="ws-karsilastir">${esc(t.compare)}</h2>
            <p>${esc(t.compareIntro(otherLabel))} <a href="${esc(otherHref)}">${esc(t.openPage(o.name))}</a></p>
            <div class="evergreen-table-wrap"><table class="evergreen-table ws-compare"><thead><tr><th scope="col">${esc(t.stat)}</th><th scope="col">${esc(surname(m.name))}</th><th scope="col">${esc(surname(o.name))}</th></tr></thead><tbody>${rows}</tbody></table></div>
          </section>`;
}

function readMoreSection(m, l, base, hubHref) {
  const t = T[l];
  const links = [];
  const team = l === "en" ? m.teamLinks.en : m.teamLinks.tr;
  if (team && m.team) links.push(`<a href="${base}${esc(team)}">${esc(t.teamPage(m.team))}</a>`);
  const profile = l === "en" ? m.profile.en : m.profile.tr;
  if (profile) links.push(`<a href="${base}${esc(profile)}">${esc(t.profilePage(m.name))}</a>`);
  const reports = [];
  for (const r of m.recent || []) {
    const href = l === "en" ? r.reportEn : r.reportTr;
    if (!href || reports.length >= 3) continue;
    const label = r.home ? `${r.team} – ${r.opponent}` : `${r.opponent} – ${r.team}`;
    reports.push(`<a href="${base}${esc(href)}">${esc(t.readReport)}: ${esc(label)} (${esc(shortDay(r.date, l))})</a>`);
  }
  links.push(...reports);
  const radarFile = l === "en" ? "en/transfer-radari.html" : "transfer-radari.html";
  for (const item of (m.transfers || []).slice(0, 2)) {
    const headline = l === "en" ? item.headlineEn : item.headlineTr;
    if (!headline) continue;
    links.push(`<a href="${base}${radarFile}#${esc(item.league)}">${esc(t.transferRadar)}: ${esc(headline)}</a>`);
  }
  links.push(`<a href="${esc(hubHref)}">${esc(t.hubLink)}</a>`);
  return `<aside class="evergreen-related ws-links" aria-labelledby="ws-oku">
            <h2 id="ws-oku">${esc(t.readMore)}</h2>
            <div class="evergreen-link-grid">${links.join("")}</div>
          </aside>`;
}

export function isIndexable(m) {
  return Boolean(m.stats || (m.recent && m.recent.length));
}

export function renderPlayerPage(m, l, { now = new Date() } = {}) {
  const t = T[l];
  const trFile = m.trPath;
  const enFile = m.enPath;
  const file = l === "en" ? enFile : trFile;
  const base = l === "en" ? "../../" : "../";
  const canonical = absoluteUrl(file);
  const hubFile = l === "en" ? WS.EN_HUB : WS.TR_HUB;
  const hubHref = `${base}${hubFile}`;
  const L = leagueLabel(m.league, l);
  const P = positionLabel(m.position, l);
  const title = t.title(m.name);
  const description = t.desc(m, L);
  const updated = now.toISOString();
  const homeHref = l === "en" ? `${base}en/index.html` : base;
  const person = {
    "@type": "Person",
    "@id": `${canonical}#person`,
    name: m.name,
    url: canonical,
    ...(m.team ? { affiliation: { "@type": "SportsTeam", name: m.team, sport: l === "en" ? "Soccer" : "Futbol" } } : {}),
    ...(P ? { jobTitle: l === "en" ? `Soccer player (${P})` : `Futbolcu (${P})` } : {})
  };
  const graph = {
    ogType: "profile",
    ld: {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "ProfilePage", "@id": `${canonical}#page`, url: canonical, name: title, description, inLanguage: l === "en" ? "en" : "tr-TR", dateModified: updated, mainEntity: { "@id": `${canonical}#person` }, isPartOf: { "@type": "WebSite", name: "FutbolRadar", url: `${SITE}/` } },
        person,
        { "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: t.home, item: l === "en" ? `${SITE}/en` : `${SITE}/` },
          { "@type": "ListItem", position: 2, name: t.hub, item: absoluteUrl(hubFile) },
          { "@type": "ListItem", position: 3, name: m.name, item: canonical }
        ] }
      ]
    }
  };
  const dir = "./";
  const sections = [
    statsSection(m, l),
    marketValueSection(m, l),
    recentSection(m, l, base),
    analysisSection(m, l),
    nextSection(m, l, base),
    compareSection(m, l, base, dir),
    readMoreSection(m, l, base, hubHref)
  ].filter(Boolean);

  return `${head({ locale: l, title, description, canonical, trFile, enFile, base, robots: isIndexable(m) ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW, graph, css: CSS })}
  <body>
    <div class="site-shell">
      ${siteHeader({ base, locale: l, altHref: l === "en" ? trFile : enFile })}
      <main class="evergreen-page" id="world-star" data-page="world-star" data-ws-id="${esc(m.id)}">
        <div class="container">
          <nav class="evergreen-breadcrumb" aria-label="${esc(t.crumbLabel)}"><a href="${esc(homeHref)}">${esc(t.home)}</a><span aria-hidden="true">/</span><a href="${esc(hubHref)}">${esc(t.hub)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(m.name)}</span></nav>
          <header class="evergreen-hero">
            <span class="section-kicker">${esc([L, P].filter(Boolean).join(" · "))}</span>
            <h1>${esc(title)}</h1>
            <p>${esc(t.lead(m, L, P))}</p>
            <p class="ws-note">${esc(t.updated(day(updated, l)))}</p>
          </header>
          ${sections.join("\n          ")}
        </div>
      </main>
      ${siteFooter({ base, locale: l })}
    </div>
    <script src="${base}site.js" defer></script>
  </body>
</html>\n`;
}

// ── merkez sayfa ──────────────────────────────────────────────────────────
export function renderHub(models, l, { now = new Date() } = {}) {
  const t = T[l];
  const meta = routeMeta("worldStars", l) || { title: t.hub, description: "" };
  const file = l === "en" ? WS.EN_HUB : WS.TR_HUB;
  const base = l === "en" ? "../" : "./";
  const canonical = absoluteUrl(file);
  const dir = l === "en" ? "world-stars/" : "dunya-yildizlari/";
  const homeHref = l === "en" ? `${base}en/index.html` : base;
  const sorted = [...models].sort((a, b) =>
    (WS.LEAGUES[a.league].order - WS.LEAGUES[b.league].order)
    || ((b.stats ? (b.stats.goals || 0) + (b.stats.assists || 0) : -1) - (a.stats ? (a.stats.goals || 0) + (a.stats.assists || 0) : -1))
    || a.name.localeCompare(b.name));
  const leagues = Object.entries(WS.LEAGUES).filter(([id]) => models.some((m) => m.league === id)).sort((a, b) => a[1].order - b[1].order);
  const positions = Object.entries(WS.POSITIONS).filter(([id]) => models.some((m) => m.position === id)).sort((a, b) => a[1].order - b[1].order);
  const allLabel = l === "en" ? "All" : "Tümü";
  const cards = sorted.map((m) => {
    const s = m.stats;
    const line = s
      ? (l === "en" ? `${n(s.goals ?? 0, l)} G · ${n(s.assists ?? 0, l)} A · ${n(s.appearances, l)} matches` : `${n(s.goals ?? 0, l)} gol · ${n(s.assists ?? 0, l)} asist · ${n(s.appearances, l)} maç`)
      : "";
    const value = m.marketValue ? `${l === "en" ? "Market value" : "Piyasa değeri"} ${eur(m.marketValue.valueEur, l)}` : "";
    return `<li data-league="${esc(m.league)}" data-position="${esc(m.position || "")}"><a class="ws-player" href="${dir}${esc(m.id)}.html"><b>${esc(m.name)}</b><span>${esc([m.team, leagueLabel(m.league, l), positionLabel(m.position, l)].filter(Boolean).join(" · "))}</span>${line ? `<em>${esc(line)}</em>` : ""}${value ? `<em class="ws-value">${esc(value)}</em>` : ""}</a></li>`;
  }).join("");
  const h1 = l === "en" ? `World Stars: soccer stats and analysis ${WS.SEASON_LABEL}` : `Dünya Yıldızları: istatistik ve analiz ${WS.SEASON_LABEL}`;
  const intro = l === "en"
    ? `${models.length} of the most influential players in the Premier League, La Liga, Serie A, Bundesliga, Ligue 1 and Süper Lig. Each page carries season soccer stats, the last five matches, a numbers-only analysis, the next fixture with kick-off time and channel, and a comparison with a star in the same position.`
    : `Premier Lig, La Liga, Serie A, Bundesliga, Ligue 1 ve Süper Lig'in en etkili ${models.length} oyuncusu. Her sayfada sezon istatistikleri, son 5 maç, yalnız veriye dayalı analiz, sıradaki maçın saati ve kanalı ile aynı mevkideki bir yıldızla karşılaştırma var.`;
  const method = l === "en"
    ? "How the list is picked: goal and assist rankings in the six leagues, stars of the big clubs and search interest. The list is reviewed every month; stats refresh after every match and the analysis paragraph once a week."
    : "Liste nasıl seçiliyor: altı ligin gol ve asist sıralamaları, büyük kulüplerin yıldızları ve arama ilgisi. Liste her ay gözden geçirilir; istatistikler her maçtan sonra, analiz paragrafı haftada bir yenilenir.";
  const countText = (k) => (l === "en" ? `${k} players shown` : `${k} oyuncu gösteriliyor`);
  const filterScript = `<script>(function(){var f=document.getElementById("ws-filter");if(!f)return;var items=[].slice.call(document.querySelectorAll("#ws-list li"));var out=document.getElementById("ws-count");var tpl=out.getAttribute("data-tpl");function apply(){var lg=f.league.value,ps=f.position.value,k=0;items.forEach(function(li){var ok=(!lg||li.getAttribute("data-league")===lg)&&(!ps||li.getAttribute("data-position")===ps);li.hidden=!ok;if(ok)k++;});out.textContent=tpl.replace("{n}",k);}f.addEventListener("change",apply);f.addEventListener("submit",function(e){e.preventDefault();apply();});var q=new URLSearchParams(location.search);if(q.get("lig"))f.league.value=q.get("lig");if(q.get("mevki"))f.position.value=q.get("mevki");apply();})();</script>`;
  const graph = {
    ld: {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "CollectionPage", "@id": `${canonical}#page`, url: canonical, name: meta.title, description: meta.description, inLanguage: l === "en" ? "en" : "tr-TR", dateModified: now.toISOString(), isPartOf: { "@type": "WebSite", name: "FutbolRadar", url: `${SITE}/` } },
        { "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: t.home, item: l === "en" ? `${SITE}/en` : `${SITE}/` },
          { "@type": "ListItem", position: 2, name: t.hub, item: canonical }
        ] },
        { "@type": "ItemList", numberOfItems: sorted.length, itemListElement: sorted.map((m, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(l === "en" ? m.enPath : m.trPath), name: m.name })) }
      ]
    }
  };
  return `${head({ locale: l, title: meta.title, description: meta.description, canonical, trFile: WS.TR_HUB, enFile: WS.EN_HUB, base, robots: models.length ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW, graph, css: CSS })}
  <body>
    <div class="site-shell">
      ${siteHeader({ base, locale: l, altHref: l === "en" ? WS.TR_HUB : WS.EN_HUB })}
      <main class="evergreen-page" id="world-stars" data-page="world-stars">
        <div class="container">
          <nav class="evergreen-breadcrumb" aria-label="${esc(t.crumbLabel)}"><a href="${esc(homeHref)}">${esc(t.home)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(t.hub)}</span></nav>
          <header class="evergreen-hero">
            <span class="section-kicker">${esc(l === "en" ? "Players · Six leagues" : "Oyuncular · Altı lig")}</span>
            <h1>${esc(h1)}</h1>
            <p>${esc(intro)}</p>
            <p class="ws-note">${esc(t.updated(day(now.toISOString(), l)))}</p>
          </header>
          <section class="evergreen-section" aria-labelledby="ws-liste">
            <h2 id="ws-liste">${esc(l === "en" ? "Filter by league and position" : "Lig ve mevkiye göre filtrele")}</h2>
            <form class="ws-filters" id="ws-filter" action="#ws-liste">
              <label>${esc(t.league)}<select name="league"><option value="">${esc(allLabel)}</option>${leagues.map(([id, v]) => `<option value="${esc(id)}">${esc(v[l])}</option>`).join("")}</select></label>
              <label>${esc(t.position)}<select name="position"><option value="">${esc(allLabel)}</option>${positions.map(([id, v]) => `<option value="${esc(id)}">${esc(v[l])}</option>`).join("")}</select></label>
            </form>
            <p class="ws-count" id="ws-count" aria-live="polite" data-tpl="${esc(countText("{n}"))}">${esc(countText(sorted.length))}</p>
            <ul class="ws-grid" id="ws-list">${cards}</ul>
          </section>
          <section class="evergreen-section" aria-labelledby="ws-yontem">
            <h2 id="ws-yontem">${esc(l === "en" ? "About this list" : "Bu liste hakkında")}</h2>
            <p>${esc(method)}</p>
          </section>
        </div>
      </main>
      ${siteFooter({ base, locale: l })}
    </div>
    <script src="${base}site.js" defer></script>
    ${filterScript}
  </body>
</html>\n`;
}

// ── yazma + site haritası ─────────────────────────────────────────────────
function writeBoth(relativePath, html) {
  for (const outputRoot of [root, path.join(root, "public")]) {
    const target = path.join(outputRoot, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const previous = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    if (previous !== html) fs.writeFileSync(target, html, "utf8");
  }
}

function urlBlock(loc, trLoc, enLoc, lastmod, priority) {
  return `  <url>
    <loc>${loc}</loc>
    <xhtml:link rel="alternate" hreflang="${hreflangOf("tr")}" href="${trLoc}"/>
    <xhtml:link rel="alternate" hreflang="${hreflangOf("en")}" href="${enLoc}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${trLoc}"/>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

const WS_LOC_RE = /<loc>https:\/\/www\.futbolradar\.com\/(?:dunya-yildizlari|en\/world-stars)[^<]*<\/loc>/;

/** Dünya yıldızı kayıtlarını baştan yazar: eskiler düşer, güncel set eklenir. */
export function rewriteSitemap(xml, blocks) {
  if (!xml.includes("</urlset>")) return xml;
  const kept = xml.replace(URL_ENTRY_RE, (entry) => (WS_LOC_RE.test(entry) ? "" : entry)).replace(/\n{2,}(?=\s*<url>|\s*<\/urlset>)/g, "\n");
  return blocks.length ? kept.replace("</urlset>", `${blocks.join("\n")}\n</urlset>`) : kept;
}

function updateSitemaps(entries, lastmod) {
  const all = [];
  const tr = [];
  const en = [];
  for (const e of entries) {
    const trLoc = absoluteUrl(e.tr);
    const enLoc = absoluteUrl(e.en);
    const trBlock = urlBlock(trLoc, trLoc, enLoc, lastmod, e.priority);
    const enBlock = urlBlock(enLoc, trLoc, enLoc, lastmod, e.priority);
    all.push(trBlock, enBlock);
    tr.push(trBlock);
    en.push(enBlock);
  }
  const targets = [
    ["sitemap.xml", all],
    ["sitemaps/sitemap-players.xml", tr],
    ["sitemaps/sitemap-en.xml", en]
  ];
  for (const [rel, blocks] of targets) {
    for (const outputRoot of [root, path.join(root, "public")]) {
      const file = path.join(outputRoot, rel);
      if (!fs.existsSync(file)) continue;
      const xml = fs.readFileSync(file, "utf8");
      const next = rewriteSitemap(xml, blocks);
      if (next !== xml) fs.writeFileSync(file, next, "utf8");
    }
  }
}

export function generateWorldStars({ now = new Date() } = {}) {
  const config = WS.loadConfig();
  const alumni = (Array.isArray(config.alumni) ? config.alumni : []).filter((p) => p && p.id && p.name && WS.LEAGUES[p.league]);
  const all = WS.buildWorldStars({ config: { ...config, players: [...config.players, ...alumni] }, now });
  const activeIds = new Set(config.players.map((p) => p.id));
  const active = all.filter((m) => activeIds.has(m.id));

  // Menü `preferredHref` dosyanın diskte olmasını bekler.
  writeBoth(WS.TR_HUB, renderHub(active, "tr", { now }));
  writeBoth(WS.EN_HUB, renderHub(active, "en", { now }));
  for (const m of all) {
    writeBoth(m.trPath, renderPlayerPage(m, "tr", { now }));
    writeBoth(m.enPath, renderPlayerPage(m, "en", { now }));
  }
  writeDynamicRoutePairs("world-stars", all.map((m) => ({ tr: m.trPath, en: m.enPath })));
  const lastmod = now.toISOString().slice(0, 10);
  const sitemapEntries = [
    ...(active.length ? [{ tr: WS.TR_HUB, en: WS.EN_HUB, priority: "0.8" }] : []),
    ...all.filter(isIndexable).map((m) => ({ tr: m.trPath, en: m.enPath, priority: "0.7" }))
  ];
  updateSitemaps(sitemapEntries, lastmod);
  return { all, active, indexed: sitemapEntries.length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = generateWorldStars();
  const withNext = result.all.filter((m) => m.next).length;
  const withRecent = result.all.filter((m) => m.recent.length).length;
  const withStats = result.all.filter((m) => m.stats).length;
  console.log(`[world-stars] ${result.all.length} oyuncu × 2 dil + merkez; istatistik ${withStats}, son maç ${withRecent}, sıradaki maç ${withNext}; site haritası ${result.indexed} çift`);
}
