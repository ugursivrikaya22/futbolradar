#!/usr/bin/env node
/**
 * İNGİLİZCE TÜRKİYE KUPASI ANA SAYFASI — /en/turkish-cup.html
 *
 * Türkçe karşılığı: turkiye-kupasi-fikstur.html (generate-keyword-hub-pages.mjs).
 * Çift `services/i18n.js` ROUTES içinde (`turkishCup`); hreflang, dil düğmesi
 * ve site haritası oradan gelir.
 *
 * Veri: data/turkiye-kupasi-tff.json (yalnızca tff.org) + yayın kanalı için
 * data/broadcast-match-overrides.json (doğrulanmış kayıt yoksa kanal
 * sütunu boş kalır, tahmin yazılmaz) + maç sayfası adresleri için
 * data/match-seo-pages.json (adresler değişmez, yalnızca okunur).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { siteFooter, siteHeader } from "./lib/layout.mjs";
import { ROBOTS_INDEX } from "./lib/robots.mjs";

const require = createRequire(import.meta.url);
const { cupWinner, SUPER_LIG_CLUBS_2026 } = (() => {
  const cupTff = require("../services/turkishCupTff.js");
  const tff = require("../services/tffSource.js");
  return { cupWinner: cupTff.cupWinner, SUPER_LIG_CLUBS_2026: tff.SUPER_LIG_CLUBS_2026 };
})();
const { venueLabelFromTff } = require("../services/turkishCupTff.js");
const page = require("../services/turkishCupPage.js");
const { broadcastChannel } = require("../services/broadcastSchedule.js");

const root = process.cwd();
const SITE = "https://www.futbolradar.com";
const OUT = path.join(root, "en", "turkish-cup.html");
const TR_PATH = "turkiye-kupasi-fikstur.html";
const CANONICAL = `${SITE}/en/turkish-cup.html`;
const OG_IMAGE = `${SITE}/assets/og-image.png`;

const esc = (value) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");

function readJson(relative, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
  } catch {
    return fallback;
  }
}

const cup = readJson("data/turkiye-kupasi-tff.json", null);
if (!cup || !Array.isArray(cup.tffRounds) || !cup.tffRounds.length) {
  throw new Error("data/turkiye-kupasi-tff.json has no TFF rounds; run scripts/sync-turkish-cup-tff.mjs --apply first.");
}
const ctx = page.createCupContext(cup);
const registry = readJson("data/match-seo-pages.json", { pages: [] });
const pageByTff = new Map((registry.pages || []).filter((entry) => entry.providerIds && entry.providerIds.tff).map((entry) => [String(entry.providerIds.tff), entry]));

const currentRound = ctx.currentRound;
const roundName = page.roundNameEn(currentRound);
const RoundName = roundName.replace(/^./, (c) => c.toUpperCase());
const matches = ctx.currentRoundMatches().slice().sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)) || a.home.name.localeCompare(b.home.name, "tr"));
const calendar = page.roundCalendarEn(cup);
const currentDates = (calendar.find((row) => row.round.toLowerCase() === roundName.toLowerCase()) || {}).dates || "";
const finalRow = calendar.find((row) => row.round === "Final");
const nextInfo = cup.nextRound || null;
const nextName = page.roundNameEn(currentRound + 1);
const nextDates = (calendar.find((row) => row.round.toLowerCase() === nextName.toLowerCase()) || {}).dates || "";

function matchHref(match) {
  const entry = pageByTff.get(String(match.tffMatchId));
  return entry ? `./match/${entry.enSlug}` : null;
}

function channelFor(match) {
  return broadcastChannel({ homeTeam: match.home.name, awayTeam: match.away.name, kickoff: match.kickoff, providerIds: {} }) || "";
}

const played = matches.filter((match) => match.score);
const winners = played.map((match) => ({ match, side: cupWinner(match.score) })).filter((row) => row.side);
const televised = matches.filter((match) => channelFor(match));

/* ---------------- tables ---------------- */

function table(headers, rows, caption) {
  return `<div class="evergreen-table-wrap"><table class="evergreen-table"><caption>${esc(caption)}</caption><thead><tr>${headers.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

const calendarRows = calendar.map((row) => {
  const isCurrent = row.round.toLowerCase() === roundName.toLowerCase();
  return `<tr><th scope="row">${esc(row.round)}${isCurrent ? " (current round)" : ""}</th><td>${esc(row.dates)}</td><td>${esc(/Semi-finals/.test(row.round) ? "Two legs" : "Single match")}</td></tr>`;
});

const days = new Map();
for (const match of matches) {
  const day = page.istanbulDay(match.kickoff);
  if (!days.has(day)) days.set(day, []);
  days.get(day).push(match);
}

const daySections = [...days.entries()].map(([day, list]) => {
  const label = page.kickoffDateEn(`${day}T12:00:00+03:00`);
  const rows = list.map((match) => {
    const href = matchHref(match);
    const name = `${match.home.name} vs ${match.away.name}`;
    const detail = ctx.details[match.tffMatchId] || null;
    const venue = detail && detail.venueRaw ? venueLabelFromTff(detail.venueRaw) : null;
    const channel = channelFor(match);
    const result = match.score ? ctx.scoreLine(match) : "—";
    return `<tr><td>${esc(page.kickoffTime(match.kickoff))}</td><th scope="row">${href ? `<a href="${esc(href)}">${esc(name)}</a>` : esc(name)}</th><td>${esc(result)}</td><td>${esc(channel || "—")}</td><td>${esc(venue ? `${venue.name}${venue.city ? `, ${venue.city}` : ""}` : "—")}</td></tr>`;
  });
  return `<h3>${esc(label)}</h3>${table(["Kick-off (TRT)", "Match", "Result", "TV", "Venue"], rows, `Turkish Cup ${roundName}, ${label}`)}`;
}).join("");

/* ---------------- through / out ---------------- */

const throughList = winners.map(({ match, side }) => {
  const winner = side === "home" ? match.home.name : match.away.name;
  const loser = side === "home" ? match.away.name : match.home.name;
  const href = matchHref(match);
  const label = `${winner} (beat ${loser} ${page.scoreLine({ score: side === "home" ? match.score : flip(match.score) }, ctx.details[match.tffMatchId])})`;
  return `<li>${href ? `<a href="${esc(href)}">${esc(label)}</a>` : esc(label)}</li>`;
});
const outList = winners.map(({ match, side }) => {
  const loser = side === "home" ? match.away.name : match.home.name;
  return `<li>${esc(loser)}</li>`;
});
const pendingList = matches.filter((match) => !match.score).map((match) => {
  const href = matchHref(match);
  const label = `${match.home.name} vs ${match.away.name} — ${page.kickoffDateEn(match.kickoff, { weekday: false })}, ${page.kickoffTime(match.kickoff)}`;
  return `<li>${href ? `<a href="${esc(href)}">${esc(label)}</a>` : esc(label)}</li>`;
});

function flip(score) {
  if (!score) return score;
  const swap = (pair) => (pair ? { home: pair.away, away: pair.home } : null);
  return { home: score.away, away: score.home, extraTime: swap(score.extraTime), penalties: swap(score.penalties) };
}

/* ---------------- Süper Lig entry ---------------- */

const superLigIds = Object.keys(SUPER_LIG_CLUBS_2026);
const clubsInRound = (round, ids) => {
  const found = new Set();
  for (const r of ctx.rounds.filter((item) => item.round === round)) {
    for (const match of r.matches) for (const club of [match.home, match.away]) if (ids.includes(club.clubId)) found.add(club.clubId);
  }
  return [...found];
};
const firstRoundOf = new Map();
for (const r of ctx.rounds.slice().sort((a, b) => a.round - b.round)) {
  for (const match of r.matches) for (const club of [match.home, match.away]) if (!firstRoundOf.has(club.clubId)) firstRoundOf.set(club.clubId, r.round);
}
const slInRound = clubsInRound(currentRound, superLigIds).map((id) => SUPER_LIG_CLUBS_2026[id]).sort((a, b) => a.localeCompare(b, "tr"));
const slEarlier = superLigIds.filter((id) => firstRoundOf.has(id) && firstRoundOf.get(id) < currentRound).map((id) => `${SUPER_LIG_CLUBS_2026[id]} (${page.roundNameEn(firstRoundOf.get(id))})`);
const slNotYet = superLigIds.filter((id) => !firstRoundOf.has(id)).map((id) => SUPER_LIG_CLUBS_2026[id]).sort((a, b) => a.localeCompare(b, "tr"));

const superLigText = [
  `${slInRound.length} of the 18 Süper Lig clubs made their first appearance in this season's cup in the ${roundName} (${currentDates}): ${slInRound.join(", ")}.`,
  slEarlier.length ? `Süper Lig clubs that started earlier: ${slEarlier.join(", ")}.` : "",
  slNotYet.length && nextInfo ? `${slNotYet.length === nextInfo.entrants ? `The other ${slNotYet.length} — ${slNotYet.join(", ")} — have not played in the competition yet.` : `Süper Lig clubs yet to play: ${slNotYet.join(", ")}.`} The TFF has confirmed that ${nextInfo.entrants} clubs join the competition in the ${nextName}, whose draw is on ${page.kickoffDateEn(nextInfo.drawDate)} at ${page.kickoffTime(nextInfo.drawDate)} Türkiye time, with ties played ${nextDates}.` : ""
].filter(Boolean);

/* ---------------- FAQ ---------------- */

const faq = [
  finalRow ? { q: "When is the Turkish Cup final?", a: `The 2026-27 Ziraat Turkish Cup final is scheduled for ${finalRow.dates}, according to the calendar published by the Turkish Football Federation (TFF).` } : null,
  nextInfo && nextInfo.drawn ? { q: `Who plays in the Turkish Cup ${nextName}?`, a: `The draw was made on ${page.kickoffDateEn(nextInfo.drawDate, { weekday: false })}: ${nextInfo.pairings.map(([home, away]) => `${home} vs ${away}`).join(", ")}. The ties are played ${nextDates}, one match each.` } : null,
  nextInfo && !nextInfo.drawn ? { q: `When is the Turkish Cup ${nextName} draw?`, a: `The ${nextName} draw is on ${page.kickoffDateEn(nextInfo.drawDate)} at ${page.kickoffTime(nextInfo.drawDate)} Türkiye time at the TFF Hasan Doğan National Teams Camp and Training Facilities. ${nextInfo.teams} teams go into the draw: the ${nextInfo.qualifiersFromCurrentRound} winners of the ${roundName} and ${nextInfo.entrants} clubs entering in that round.` } : null,
  nextDates ? { q: `When are the Turkish Cup ${nextName} matches?`, a: `The ${nextName} is played ${nextDates}. ${currentRound + 1 < 6 ? `The Round of 16 follows on ${(calendar.find((row) => row.round === "Round of 16") || {}).dates || "dates set by the TFF"}.` : `The quarter-finals follow on ${(calendar.find((row) => /^Quarter/.test(row.round)) || {}).dates || "dates set by the TFF"}.`}` } : null,
  televised.length ? { q: "Which channel shows the Turkish Cup?", a: `A Spor shows ${televised.length} of the ${matches.length} ${roundName} matches live and free-to-air in Türkiye. For the other ${matches.length - televised.length} matches no broadcaster has been announced, so no channel is listed for them on this page.` } : null,
  { q: "Are Turkish Cup ties played over one or two legs?", a: "Every round of the 2026-27 Turkish Cup is a single knockout match except the semi-finals, which are played over two legs." },
  { q: "What happens if a Turkish Cup match ends in a draw?", a: "If a single-match tie is level after 90 minutes, 30 minutes of extra time are played. If it is still level, the winner is decided by a penalty shoot-out." },
  slNotYet.length && nextInfo ? { q: `When do ${slNotYet.slice(0, 3).join(", ")} play in the Turkish Cup?`, a: `${slNotYet.join(", ")} have not played in this season's Turkish Cup yet. ${nextInfo.entrants} clubs enter in the ${nextName}; its draw is on ${page.kickoffDateEn(nextInfo.drawDate, { weekday: false })} and the ties are played ${nextDates}.` } : null,
  { q: `What time do Turkish Cup ${roundName} matches kick off?`, a: `${RoundName} kick-off times range from ${page.kickoffTime(matches[0].kickoff)} to ${[...matches].map((m) => page.kickoffTime(m.kickoff)).sort().pop()} Türkiye time (GMT+3) across ${currentDates}. Every match and its kick-off time is listed above.` }
].filter(Boolean);

/* ---------------- page ---------------- */

const updated = cup.retrievedAtIso || `${cup.retrievedAt}T12:00:00Z`;
const updatedLabel = page.kickoffDateEn(updated, { weekday: false });
const { routeMeta } = require("../services/i18n.js");
// Başlık rota metadata'sından (services/i18n.js → turkishCup): test-i18n aynı kaynağı okur.
const title = routeMeta("turkishCup", "en").title;
const description = `Ziraat Turkish Cup 2026-27 ${roundName}: all ${matches.length} matches with kick-off times (Türkiye time), TV channel and results, who went through, round dates and when the final is.`;
const intro = `The ${roundName} of the 2026-27 Ziraat Turkish Cup is played ${currentDates}: ${matches.length} single-match ties, ${played.length} played so far. Kick-off times, venues and referees are taken from the Turkish Football Federation (TFF); TV channels are listed only where the broadcaster has confirmed them.`;

const schema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      "@id": `${CANONICAL}#page`,
      url: CANONICAL,
      name: "Turkish Cup 2026-27",
      description,
      inLanguage: "en",
      dateModified: updated,
      about: { "@type": "SportsOrganization", name: "Ziraat Turkish Cup" },
      mainEntity: {
        "@type": "ItemList",
        name: `Turkish Cup ${roundName}`,
        itemListElement: matches.map((match, index) => {
          const href = matchHref(match);
          return {
            "@type": "ListItem",
            position: index + 1,
            item: {
              "@type": "SportsEvent",
              name: `${match.home.name} vs ${match.away.name}`,
              startDate: match.kickoff,
              eventStatus: "https://schema.org/EventScheduled",
              sport: "Football",
              homeTeam: { "@type": "SportsTeam", name: match.home.name },
              awayTeam: { "@type": "SportsTeam", name: match.away.name },
              ...(href ? { url: `${SITE}/en/match/${pageByTff.get(String(match.tffMatchId)).enSlug}` } : {})
            }
          };
        })
      }
    },
    {
      "@type": "FAQPage",
      mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } }))
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/en` },
        { "@type": "ListItem", position: 2, name: "Turkish Cup", item: CANONICAL }
      ]
    }
  ]
};

const sources = [
  cup.sources && cup.sources.fixture,
  cup.sources && cup.sources.calendar,
  cup.sources && cup.sources.draw,
  cup.sources && cup.sources.program,
  cup.sources && cup.sources.broadcast
].filter(Boolean);
const sourceNames = {
  "https://www.tff.org/default.aspx?pageID=598": "TFF — Turkish Cup fixtures and results",
  "https://www.tff.org/default.aspx?ftxtID=51082&pageID=267": "TFF — 2026-27 Turkish Cup dates (5 August 2026)",
  "https://aa.com.tr/tr/spor/ziraat-turkiye-kupasinda-son-16-turu-kura-cekimi-yapildi/4170978": "Anadolu Agency — Turkish Cup round of 16 draw (25 December 2026)",
  "https://www.tff.org/default.aspx?pageID=267&ftxtID=52061": "TFF — 5th qualifying round draw announcement (27 November 2026)",
  "https://www.tff.org/default.aspx?pageID=267&ftxtID=51933": "TFF — 4th qualifying round schedule (13 November 2026)",
  "https://www.aspor.com.tr/turkiye-kupasi/2026/12/01/ziraat-turkiye-kupasinda-4-tur-heyecani-basliyor": "A Spor — 4th round broadcast schedule (1 December 2026)"
};
const sourcesHtml = sources.map((source) => `<li><a href="${esc(source.url)}" rel="nofollow noopener noreferrer" target="_blank">${esc(sourceNames[source.url] || source.url)}</a></li>`).join("");

const content = `
<section class="evergreen-section" aria-labelledby="cup-rounds"><h2 id="cup-rounds">2026-27 round structure and dates</h2>${table(["Round", "Dates", "Format"], calendarRows, "Turkish Cup 2026-27 round dates (TFF)")}<p class="evergreen-note">Dates as published by the TFF${nextInfo ? (nextInfo.drawn ? `; the ${nextName} draw was made on ${page.kickoffDateEn(nextInfo.drawDate, { weekday: false })}` : `; the ${nextName} dates were confirmed on 27 November 2026`) : ""}.</p></section>
<section class="evergreen-section" aria-labelledby="cup-current"><h2 id="cup-current">${esc(RoundName)}: all ${matches.length} matches, kick-off times and TV</h2><p>All times are Türkiye time (TRT, GMT+3). A dash in the TV column means no broadcaster has been confirmed for that match.</p>${daySections}</section>
<section class="evergreen-section" aria-labelledby="cup-through"><h2 id="cup-through">Who went through and who went out</h2>${throughList.length ? `<h3>Through to the ${esc(nextName)} (${throughList.length})</h3><ul>${throughList.join("")}</ul><h3>Knocked out (${outList.length})</h3><ul>${outList.join("")}</ul>` : "<p>No match in this round has been played yet.</p>"}${pendingList.length ? `<h3>Still to play (${pendingList.length})</h3><ul>${pendingList.join("")}</ul>` : ""}</section>
<section class="evergreen-section" aria-labelledby="cup-superlig"><h2 id="cup-superlig">When do Süper Lig clubs enter the Turkish Cup?</h2>${superLigText.map((line) => `<p>${esc(line)}</p>`).join("")}</section>
<section class="evergreen-section" aria-labelledby="cup-faq"><h2 id="cup-faq">Turkish Cup FAQ</h2>${faq.map((item) => `<h3>${esc(item.q)}</h3><p>${esc(item.a)}</p>`).join("")}</section>
<section class="evergreen-section" aria-labelledby="cup-links"><h2 id="cup-links">More Turkish football</h2><ul><li><a href="./todays-matches.html">Today's matches</a></li><li><a href="./fixtures.html">Süper Lig fixtures</a></li><li><a href="./standings.html">Süper Lig standings</a></li><li><a href="./matches.html">Match calendar</a></li><li><a href="./league/turkish-cup.html">Turkish Cup: competition page</a></li></ul></section>
<section class="evergreen-section" aria-labelledby="cup-sources"><h2 id="cup-sources">Sources</h2><ul class="evergreen-sources">${sourcesHtml}</ul></section>`;

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${ROBOTS_INDEX}" />
    <link rel="canonical" href="${CANONICAL}" />
    <link rel="alternate" hreflang="en" href="${CANONICAL}" />
    <link rel="alternate" hreflang="tr-TR" href="${SITE}/${TR_PATH}" />
    <link rel="alternate" hreflang="x-default" href="${SITE}/${TR_PATH}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${CANONICAL}" />
    <meta property="og:image" content="${OG_IMAGE}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${OG_IMAGE}" />
    <link rel="icon" href="../favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="../page.css" />
    <script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>
  </head>
  <body>
    <div class="site-shell">
      ${siteHeader({ base: "../", locale: "en", altHref: TR_PATH })}
      <main class="evergreen-page">
        <div class="container">
          <nav class="evergreen-breadcrumb" aria-label="Breadcrumb"><a href="./index.html">Home</a><span aria-hidden="true">/</span><span aria-current="page">Turkish Cup</span></nav>
          <header class="evergreen-hero">
            <span class="section-kicker">Ziraat Turkish Cup</span>
            <h1>Turkish Cup 2026-27: fixtures, results and TV channels</h1>
            <p>${esc(intro)}</p>
            <p class="evergreen-freshness"><time datetime="${esc(updated)}">Updated ${esc(updatedLabel)}</time> · Source: TFF official cup fixtures.</p>
          </header>
          ${content}
        </div>
      </main>
      ${siteFooter({ base: "../", locale: "en" })}
    </div>
    <script src="../site.js" defer></script>
  </body>
</html>
`;

const previous = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : null;
if (previous !== html) fs.writeFileSync(OUT, html, "utf8");
console.log(`[en-turkish-cup] ${previous === html ? "unchanged" : "written"}: en/turkish-cup.html (${matches.length} matches, ${played.length} played, ${televised.length} with a confirmed channel).`);
