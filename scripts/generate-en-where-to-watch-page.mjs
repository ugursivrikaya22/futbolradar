#!/usr/bin/env node
/**
 * İNGİLİZCE "WHERE TO WATCH" SAYFASI — /en/where-to-watch.html
 *
 * Bugün ve önümüzdeki 7 günün maçları (Süper Lig, Premier League, LaLiga,
 * Serie A, Bundesliga, Ligue 1, Şampiyonlar Ligi, Avrupa Ligi, Konferans
 * Ligi): her maçın yanında ABD, İngiltere ve Türkiye kanalı ile ET / PT /
 * UK / Türkiye saati.
 *
 * Kanal kuralı: maç bazında resmî programdan doğrulanmış kayıt → yoksa lig
 * düzeyi hak sahibi "Available on X (check local listings)" → yoksa satır
 * gizli. Kaynak adresleri sayfada görünmez (data/broadcast-rights-intl.json).
 *
 * Adres sabit, içerik her derlemede yenilenir; sayfa site haritasına
 * (sitemap.xml + sitemaps/sitemap-en.xml) eklenir.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { siteFooter, siteHeader } from "./lib/layout.mjs";
import { URL_ENTRY_RE } from "./lib/sitemap.mjs";
import { ROBOTS_INDEX } from "./lib/robots.mjs";
import {
  COMPETITION_NAMES_EN,
  WATCH_PAGE,
  collectWatchMatches,
  escapeHtml as esc,
  matchAnchor,
  tvRows
} from "./lib/whereToWatch.mjs";

const require = createRequire(import.meta.url);
const { kickoffTimes, leagueRights, WATCH_COMPETITION_IDS } = require("../services/intlBroadcast.js");

const root = process.cwd();
const SITE = "https://www.futbolradar.com";
const CANONICAL = `${SITE}/${WATCH_PAGE}`;
const OG_IMAGE = `${SITE}/assets/og-image.png`;

export const TITLE = "Where to Watch Soccer Today: TV Channel, Live Stream & Kick-off Time (ET/UK) | FutbolRadar";
export const H1 = "Where to Watch Today's Matches: TV Channels & Kick-off Times";

function dayHeading(day) {
  const date = new Date(`${day}T12:00:00+03:00`);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
}

function teamHtml(row) {
  const name = `${row.match.homeTeam} vs ${row.match.awayTeam}`;
  return row.enSlug ? `<a href="./match/${esc(row.enSlug)}">${esc(name)}</a>` : esc(name);
}

function matchCard(row) {
  const times = kickoffTimes(row.match.kickoff);
  const tv = tvRows(row.match);
  const competition = COMPETITION_NAMES_EN[row.competitionId] || row.competitionId;
  return `<article class="wtw-card" id="${esc(matchAnchor(row.match))}" data-wtw-match>
    <p class="wtw-card-comp">${esc(competition)}</p>
    <h3 class="wtw-card-teams">${teamHtml(row)}</h3>
    ${times ? `<p class="wtw-times"><b>${esc(times.et)}</b> · ${esc(times.pt)} · <b>${esc(times.uk)}</b> · ${esc(times.tr)}</p>` : ""}
    ${tv.length ? `<dl class="wtw-tv-rows">${tv.map((item) => `<div class="wtw-tv-row is-${item.region}"><dt>${esc(item.label)}</dt><dd>${esc(item.text)}</dd></div>`).join("")}</dl>` : ""}
  </article>`;
}

function rightsTable(now) {
  const rows = WATCH_COMPETITION_IDS.map((id) => {
    const us = leagueRights(id, "us", { now });
    const uk = leagueRights(id, "uk", { now });
    if (!us && !uk) return "";
    return `<tr><th scope="row">${esc(COMPETITION_NAMES_EN[id])}</th><td>${esc(us ? us.channels.join(" / ") : "—")}</td><td>${esc(uk ? uk.channels.join(" / ") : "—")}</td></tr>`;
  }).filter(Boolean);
  if (!rows.length) return "";
  return `<section class="evergreen-section" aria-labelledby="wtw-rights"><h2 id="wtw-rights">2026-27 TV channels by competition (US &amp; UK)</h2><p>Which broadcaster has live rights in the United States and the United Kingdom this season. Individual matches may be on a specific channel or app — the match list above shows it when the broadcaster has published its schedule.</p><div class="evergreen-table-wrap"><table class="evergreen-table"><caption>Live soccer TV rights 2026-27</caption><thead><tr><th scope="col">Competition</th><th scope="col">US TV / live stream</th><th scope="col">UK TV / live stream</th></tr></thead><tbody>${rows.join("")}</tbody></table></div><p class="evergreen-note">A dash means no live broadcaster has been confirmed for that country, so none is listed.</p></section>`;
}

/** FAQ cevapları hak tablosundan türetilir — tablo değişince metin de değişir. */
function regionFaq(now) {
  const sentence = (region) => {
    const groups = new Map();
    for (const id of WATCH_COMPETITION_IDS) {
      const rights = leagueRights(id, region, { now });
      if (!rights) continue;
      const list = rights.channels;
      const key = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(COMPETITION_NAMES_EN[id]);
    }
    return [...groups.entries()].map(([channels, comps]) => `${comps.join(", ")}: ${channels}`).join("; ");
  };
  const us = sentence("us");
  const uk = sentence("uk");
  return [
    us ? { q: "What channel is soccer on today in the US?", a: `Each match above lists its US TV channel or live stream. 2026-27 rights holders — ${us}.` } : null,
    uk ? { q: "Where can I watch football on TV in the UK?", a: `Each match above lists its UK TV channel. 2026-27 live rights holders — ${uk}.` } : null
  ].filter(Boolean);
}

export function renderPage({ now = new Date(), matches = null, registry = null } = {}) {
  const { days, rows } = collectWatchMatches({ root, now, matches, registry });
  const byDay = days.map((day) => ({ day, rows: rows.filter((row) => row.day === day) }));
  const firstLabel = dayHeading(days[0]);
  const description = `Where to watch soccer today and this week: TV channel, live stream and kick-off time (ET, PT, UK and Türkiye) for the Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Süper Lig, Turkish Cup, Champions League, Europa League and Conference League.`;

  const daySections = byDay.map(({ day, rows: list }, index) => {
    const heading = index === 0 ? `Today — ${dayHeading(day)}` : index === 1 ? `Tomorrow — ${dayHeading(day)}` : dayHeading(day);
    const body = list.length
      ? `<div class="wtw-grid">${list.map(matchCard).join("")}</div>`
      : `<p class="wtw-empty">No matches in the covered competitions on this day.</p>`;
    return `<section class="wtw-day" aria-labelledby="wtw-day-${esc(day)}"><h2 id="wtw-day-${esc(day)}">${esc(heading)}</h2>${body}</section>`;
  }).join("");

  const faq = [
    ...regionFaq(now),
    { q: "What does \"check local listings\" mean?", a: "When the broadcaster has not yet published which of its channels shows a match, the page names the competition's rights holder in that country. The exact channel appears once the broadcaster's schedule lists the match." },
    { q: "Which time zones are shown?", a: "Kick-off times are given in US Eastern (ET), US Pacific (PT), UK time and Türkiye time (TRT)." }
  ];

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${CANONICAL}#page`,
        url: CANONICAL,
        name: H1,
        description,
        inLanguage: "en",
        dateModified: now.toISOString(),
        mainEntity: {
          "@type": "ItemList",
          name: "Soccer matches with TV channels",
          itemListElement: rows.slice(0, 100).map((row, index) => ({
            "@type": "ListItem",
            position: index + 1,
            item: {
              "@type": "SportsEvent",
              name: `${row.match.homeTeam} vs ${row.match.awayTeam}`,
              startDate: row.match.kickoff,
              sport: "Soccer",
              homeTeam: { "@type": "SportsTeam", name: row.match.homeTeam },
              awayTeam: { "@type": "SportsTeam", name: row.match.awayTeam },
              url: row.enSlug ? `${SITE}/en/match/${row.enSlug}` : `${CANONICAL}#${matchAnchor(row.match)}`
            }
          }))
        }
      },
      { "@type": "FAQPage", mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/en` },
          { "@type": "ListItem", position: 2, name: "Where to Watch", item: CANONICAL }
        ]
      }
    ]
  };

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(TITLE)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${ROBOTS_INDEX}" />
    <link rel="canonical" href="${CANONICAL}" />
    <link rel="alternate" hreflang="en" href="${CANONICAL}" />
    <link rel="alternate" hreflang="x-default" href="${CANONICAL}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${esc(TITLE)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${CANONICAL}" />
    <meta property="og:image" content="${OG_IMAGE}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(TITLE)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${OG_IMAGE}" />
    <link rel="icon" href="../favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="../page.css" />
    <script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>
  </head>
  <body>
    <div class="site-shell">
      ${siteHeader({ base: "../", locale: "en" })}
      <main class="evergreen-page wtw-page">
        <div class="container">
          <nav class="evergreen-breadcrumb" aria-label="Breadcrumb"><a href="./index.html">Home</a><span aria-hidden="true">/</span><span aria-current="page">Where to Watch</span></nav>
          <header class="evergreen-hero">
            <span class="section-kicker">Where to Watch</span>
            <h1>${esc(H1)}</h1>
            <p>Where to watch soccer today and over the next seven days: the TV channel and live stream in the US and the UK, the Türkiye broadcaster, and the kick-off time in ET, PT, UK time and Türkiye time — Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Süper Lig, Champions League, Europa League and Conference League.</p>
            <p class="evergreen-freshness"><time datetime="${esc(now.toISOString())}">Updated ${esc(firstLabel)}</time></p>
          </header>
          ${daySections}
          ${rightsTable(now)}
          <section class="evergreen-section" aria-labelledby="wtw-faq"><h2 id="wtw-faq">Where to watch: FAQ</h2>${faq.map((item) => `<h3>${esc(item.q)}</h3><p>${esc(item.a)}</p>`).join("")}</section>
          <section class="evergreen-section" aria-labelledby="wtw-links"><h2 id="wtw-links">More</h2><ul><li><a href="./todays-matches.html">Today's matches</a></li><li><a href="./live-football-scores.html">Live scores</a></li><li><a href="./matches.html">Match calendar</a></li><li><a href="./match-centre.html">Match centre</a></li></ul></section>
        </div>
      </main>
      ${siteFooter({ base: "../", locale: "en" })}
    </div>
    <script src="../site.js" defer></script>
  </body>
</html>
`;
  return { html, matchCount: rows.length };
}

function urlBlock(loc, lastmod) {
  return `  <url>
    <loc>${loc}</loc>
    <xhtml:link rel="alternate" hreflang="en" href="${loc}"/>
    <lastmod>${lastmod}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>0.9</priority>
  </url>`;
}

function upsertSitemap(file, loc, lastmod) {
  if (!fs.existsSync(file)) return;
  const original = fs.readFileSync(file, "utf8");
  let xml = original;
  const block = urlBlock(loc, lastmod);
  const existing = (xml.match(URL_ENTRY_RE) || []).find((entry) => entry.includes(`<loc>${loc}</loc>`));
  if (existing) {
    // Yalnızca lastmod değiştiyse yeniden yazılır; günde bir kez yeterli.
    if (existing.includes(`<lastmod>${lastmod}</lastmod>`)) return;
    xml = xml.replace(existing, block);
  } else {
    xml = xml.replace("</urlset>", `${block}\n</urlset>`);
  }
  if (xml !== original) fs.writeFileSync(file, xml, "utf8");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const now = new Date();
  const { html, matchCount } = renderPage({ now });
  for (const outputRoot of [root, path.join(root, "public")]) {
    const target = path.join(outputRoot, WATCH_PAGE);
    if (!fs.existsSync(path.dirname(target))) continue;
    const previous = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    if (previous !== html) fs.writeFileSync(target, html, "utf8");
  }
  const lastmod = now.toISOString().slice(0, 10);
  for (const file of ["sitemap.xml", "public/sitemap.xml", "sitemaps/sitemap-en.xml", "public/sitemaps/sitemap-en.xml"]) {
    upsertSitemap(path.join(root, file), CANONICAL, lastmod);
  }
  console.log(`[en-where-to-watch] ${WATCH_PAGE} (${matchCount} matches)`);
}
