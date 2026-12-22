/**
 * LİG SAYFALARI (/lig/<slug>.html).
 *
 * data/competitions.json'daki "bucket" alanı dolu HER kayıt (hazırlık
 * maçı hariç) için bir sayfa üretilir. Sayfa üç bölümden oluşur ve HER
 * BÖLÜM AYRI AYRI KOŞULLU:
 *
 *   1. Bugün/yaklaşan maçlar — data/fixture-calendar.json + data/matches.json
 *      birleşiminden (curatedMatches), competitionId'ye göre süzülür. Faz B
 *      sayesinde bu alan artık fixture.league.id'den doğrulanmış geliyor.
 *   2. Son sonuçlar — yalnızca DOĞRULANMIŞ (isVerifiedFinalMatch) sonuçlar.
 *   3. Puan durumu — data/league-standings.json'da kayıt varsa. YOKSA BÖLÜM
 *      HİÇ BASILMAZ; coverage'ı desteklemeyen ya da henüz senkronlanmamış
 *      bir ligde uydurma tablo gösterilmez.
 *
 * Kimliği HENÜZ ÇÖZÜLMEMİŞ ligler (providers.apiFootball: null) de sayfa
 * alır — dürüst bir "veri bekleniyor" görünümüyle. Sayfa var olması, veri
 * uydurulduğu anlamına gelmiyor: liste boşsa boş durum yazılır.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { siteHeader, siteFooter } from "./lib/layout.mjs";
import { fixtureCard as sharedFixtureCard } from "./lib/matchCards.mjs";
import { createFreshnessTracker } from "./lib/sitemapFreshness.mjs";
import { STANDINGS_LEAGUES } from "./lib/standingsCatalog.mjs";
import { escapeHtml as escapeTeam, importanceNavHtml, standingsTeamHref } from "./lib/standingsTeamLinks.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";

const root = process.cwd();
const require = createRequire(import.meta.url);
const retryBuffer = new Int32Array(new SharedArrayBuffer(4));

const { competitions } = require("../services/competitionCatalog.js");
const { standingsStampHtml } = require("../services/standingsStamp.js");
const { curatedMatches } = require("../services/providers/mockProvider.js");
const { matchDetailPath } = require("../services/matchProgram.js");
const { cardBroadcastLabel } = require("../services/broadcastSchedule.js");
const { istanbulDay } = require("../services/matchStatus.js");

const DOMAIN = "https://www.futbolradar.com";
const OUT_DIR = path.join(root, "lig");
const STANDINGS_PATH = path.join(root, "data", "league-standings.json");

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function writeGeneratedFile(file, contents) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      fs.writeFileSync(file, contents, "utf8");
      return;
    } catch (error) {
      const retryable = ["UNKNOWN", "EBUSY", "EPERM"].includes(error && error.code);
      if (!retryable || attempt === 11) throw error;
      Atomics.wait(retryBuffer, 0, 0, 75 * (attempt + 1));
    }
  }
}

function writeBoth(relativePath, html) {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeGeneratedFile(target, html);

  const publicTarget = path.join(root, "public", relativePath);
  fs.mkdirSync(path.dirname(publicTarget), { recursive: true });
  writeGeneratedFile(publicTarget, html);
}

function readStandings() {
  try {
    return JSON.parse(fs.readFileSync(STANDINGS_PATH, "utf8"));
  } catch {
    return {};
  }
}

function hasCompleteScore(match) {
  const score = match && match.score;
  return Boolean(score) && Number.isFinite(Number(score.home)) && Number.isFinite(Number(score.away));
}

function isVerifiedFinalMatch(match) {
  const status = String(match && match.status || "").toUpperCase();
  return status === "FINISHED" &&
    hasCompleteScore(match) &&
    String(match.dataStatus || "").toLowerCase() === "verified" &&
    String(match.publishState || "").toLowerCase() === "complete";
}

function leaguePageCard(match) {
  const status = String(match.status || "SCHEDULED").toUpperCase();
  const finalScore = isVerifiedFinalMatch(match) ? `${match.score.home}-${match.score.away}` : null;
  return sharedFixtureCard({
    id: match.id,
    league: match.league,
    stateLabel: finalScore || match.time || "",
    stateClass: status === "FINISHED" ? "is-final" : "",
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    homeScore: finalScore ? match.score.home : null,
    awayScore: finalScore ? match.score.away : null,
    actionHref: `../${matchDetailPath(match).replace(/^\.\//, "")}`,
    broadcast: cardBroadcastLabel(match, "tr"),
    withMatchClick: true,
    locale: "tr"
  });
}

function upcomingSectionHtml(matches) {
  if (!matches.length) {
    return '<article class="data-empty" data-card="empty-state"><strong>Bu ligde yaklaşan maç bulunmuyor</strong><span>Takvim güncellendiğinde bu bölüm otomatik dolar.</span></article>';
  }
  return `<div class="matches-grid">${matches.map(leaguePageCard).join("")}</div>`;
}

function resultsSectionHtml(matches) {
  if (!matches.length) return "";
  return `<section class="league-page-section">
      <h2>Son sonuçlar</h2>
      <div class="matches-grid">${matches.map(leaguePageCard).join("")}</div>
    </section>`;
}

function standingsSectionHtml(standingsEntry, competition) {
  if (!standingsEntry || !Array.isArray(standingsEntry.table) || !standingsEntry.table.length) return "";
  const groups = [...new Set(standingsEntry.table.map(row => row.group).filter(Boolean))];
  if (groups.length > 1) return groups.map(group => '<h2>' + escapeHtml(group) + '</h2>' + standingsSectionHtml({...standingsEntry, table:standingsEntry.table.filter(row=>row.group===group).map(row=>({...row,group:null}))}, competition)).join('');
  const rows = standingsEntry.table.map((row) => {
    const href = standingsTeamHref(row, { locale: "tr", from: "lig" });
    const name = href
      ? `<a class="standings-team-link" href="${escapeTeam(href)}" style="display:inline-flex;align-items:center;min-height:32px">${escapeHtml(row.team)}</a>`
      : escapeHtml(row.team);
    return `<tr>
      <td>${escapeHtml(row.rank ?? "")}</td>
      <td>${name}</td>
      <td>${escapeHtml(row.played ?? "")}</td>
      <td>${escapeHtml(row.won ?? "")}</td>
      <td>${escapeHtml(row.drawn ?? "")}</td>
      <td>${escapeHtml(row.lost ?? "")}</td>
      <td>${escapeHtml(row.goalDifference ?? "")}</td>
      <td><strong>${escapeHtml(row.points ?? "")}</strong></td>
    </tr>`;
  }).join("");

  // Katalogda kayıtlı yarışmalar (bkz. scripts/lib/standingsCatalog.mjs) ayrıca
  // kendi SEO'lu puan durumu sayfasına sahip (ör. `/premier-lig-puan-durumu`);
  // Süper Lig için bu sayfa zaten var (`super-lig-puan-durumu.html`).
  const catalogEntry = STANDINGS_LEAGUES[competition.id];
  const dedicatedLink = catalogEntry
    ? `<p class="league-page-standings-link"><a href="../${catalogEntry.slugTr}">${escapeHtml(catalogEntry.nameTr)} puan durumunun tüm ayrıntılarını gör</a></p>`
    : "";

  return `<section class="league-page-section">
      <h2>Puan durumu</h2>
      <div class="table-scroll">
        <table class="standings-table">
          <thead><tr><th>#</th><th>Takım</th><th>O</th><th>G</th><th>B</th><th>M</th><th>Av</th><th>P</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${standingsStampHtml(standingsEntry.updatedAt, "tr", standingsEntry.source)}
      ${dedicatedLink}
      ${importanceNavHtml(competition.id, { locale: "tr", from: "lig" })}
    </section>`;
}

// İnce sayfa koruması: yaklaşan maç, doğrulanmış sonuç ve puan tablosu
// üçü birden yoksa sayfa yalnızca boş durum metni taşır (~15 kelime).
// Uydurma içerikle doldurmak yerine noindex,follow verilir ve site
// haritasından çıkarılır; veri gelince sonraki derlemede kendiliğinden döner.
function isThinLeague({ upcoming, results, standingsEntry }) {
  return !upcoming.length && !results.length && !standingsEntry;
}

// Kalıcı sayfa transfer-radari.html. Lig sayfası o ligin bölümüne gider.
const TRANSFER_RADAR_TABS = Object.freeze({
  "super-lig": "super-lig",
  "premier-league": "premier-league",
  "la-liga": "la-liga",
  "serie-a": "serie-a",
  bundesliga: "bundesliga",
  "ligue-1": "ligue-1"
});

function transferRadarLinkHtml(competition) {
  const tab = TRANSFER_RADAR_TABS[competition.id];
  if (!tab) return "";
  return `<p><a class="section-link" href="../transfer-radari.html#${tab}">${escapeHtml(competition.name)} transferleri: Transfer Radarı</a></p>`;
}

/**
 * Görünüme özgü meta açıklama.
 *
 * Hub, fikstür, canlı skor ve puan durumu aynı cümleyi paylaşınca
 * `test-seo-integrity` dört sayfayı tek yinelenen açıklama sayıyor.
 * Cümle sayfanın ne gösterdiğini anlatır; skor, sıra veya puan uydurmaz.
 * İngilizce hub cümlesi `generate-en-league-pages.mjs` içindedir; bu
 * yüzeylerin İngilizce alt sayfası yok.
 */
export function leagueMetaDescription(competition, view = "overview", standingsEntry) {
  const name = competition.name;
  if (view === "canli-skor") {
    return `${name} canlı skor: süren maçların dakikası ve skoru. FutbolRadar.`;
  }
  if (view === "fikstur") {
    return `${name} fikstürü: yaklaşan maçlar ve doğrulanmış sonuçlar. FutbolRadar.`;
  }
  if (view === "puan-durumu") {
    return `${name} puan durumu: sıra, oynanan maç, galibiyet, beraberlik, mağlubiyet, averaj ve puan. FutbolRadar.`;
  }
  return `${name} güncel fikstür, maç sonuçları${standingsEntry ? " ve puan durumu" : ""}. Doğrulanmış veriler FutbolRadar'da.`;
}

export function leaguePageHtml(competition, { upcoming, results, standingsEntry, view = "overview" }) {
  const url = view === "overview" ? `${DOMAIN}/lig/${competition.id}.html` : `${DOMAIN}/lig/${competition.id}/${view}.html`;
  const label = {fikstur:"Fikstür", "canli-skor":"Canlı Skor", "puan-durumu":"Puan Durumu"}[view] || "Fikstür, Sonuçlar ve Puan Durumu";
  const title = `${competition.name} — ${label} | FutbolRadar`;
  const description = leagueMetaDescription(competition, view, standingsEntry);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsOrganization",
    name: competition.name,
    sport: "Football",
    url
  };

  const html = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(url)}" />
    <meta name="robots" content="${isThinLeague({ upcoming, results, standingsEntry }) ? ROBOTS_NOINDEX_FOLLOW : ROBOTS_INDEX}" />
    <meta name="theme-color" content="#0b8f5a" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="tr_TR" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:url" content="${escapeHtml(url)}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <link rel="icon" href="../favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="../site.webmanifest" />
    <link rel="stylesheet" href="../page.css" />
    <style>.league-page .table-scroll{max-width:100%;overflow-x:auto}.league-page .standings-table{width:100%;min-width:520px;border-collapse:collapse;text-align:left}.league-page .standings-table th,.league-page .standings-table td{padding:12px 10px;border-bottom:1px solid #dceae5}.league-page [data-league-table] h2{margin-top:28px}</style>
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  </head>
  <body class="subpage league-page">
    ${siteHeader({ base: "../" })}
    <main class="container">
      <nav class="breadcrumb" aria-label="Sayfa yolu"><a href="../index.html">Ana Sayfa</a><span>/</span><a href="../bugunun-maclari.html">Bugünün Maçları</a><span>/</span><span>${escapeHtml(competition.name)}</span></nav>

      <header class="hero league-page-hero">
        <span class="eyebrow">${escapeHtml(competition.country)}</span>
        <h1>${escapeHtml(competition.name)}${view === "overview" ? "" : " · " + label}</h1>
        ${["1-lig","tff-2-lig","premier-league","la-liga","serie-a","bundesliga","ligue-1"].includes(competition.id) ? `<nav class="favourite-team__links" aria-label="Lig sayfaları">${["fikstur","canli-skor","puan-durumu"].map(v => `<a href="/lig/${competition.id}/${v}.html" ${v===view?'aria-current="page"':""}>${({fikstur:"Fikstür","canli-skor":"Canlı skor","puan-durumu":"Puan durumu"})[v]}</a>`).join("")}</nav>` : ""}
        <p><a class="section-link" href="../bugunun-maclari.html?league=${escapeHtml(competition.id)}">Tüm ${escapeHtml(competition.name)} maçlarını gör</a></p>
        ${transferRadarLinkHtml(competition)}
      </header>

      ${view === "puan-durumu" ? "" : `<section class="league-page-section">
        <h2>${view === "canli-skor" ? "Canlı maçlar" : "Bugün ve yaklaşan maçlar"}</h2>
        <div ${view === "canli-skor" ? `data-league-live="${competition.id}" data-provider-league="${competition.providers.apiFootball}"` : ""}>${upcomingSectionHtml(upcoming)}</div>
      </section>`}

      ${view === "overview" || view === "fikstur" ? resultsSectionHtml(results) : ""}
      ${view === "overview" ? standingsSectionHtml(standingsEntry, competition) : view === "puan-durumu" ? `<div data-league-table="${competition.id}">${standingsSectionHtml(standingsEntry, competition) || "<p>Puan durumu yükleniyor…</p>"}</div>` : ""}
    </main>
    ${siteFooter({ base: "../" })}
    <script src="../site.js" defer></script>
    ${view === "canli-skor" || view === "puan-durumu" ? '<script src="/league-live.js" defer></script>' : ""}
  </body>
</html>
`;
  return view === "overview" ? html : html.replaceAll('="../', '="../../');
}

function sitemapEntry(competition, freshness) {
  const file = `lig/${competition.id}.html`;
  const lastmod = freshness.lastmodForFile(file, path.join(root, file));
  return `  <url>
    <loc>${DOMAIN}/${file}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>${competition.priority <= 12 ? "0.8" : "0.6"}</priority>
  </url>`;
}

function updateSitemap(pageCompetitions) {
  const freshness = createFreshnessTracker(root);
  const entries = pageCompetitions.map((competition) => sitemapEntry(competition, freshness));
  freshness.save();
  for (const sitemapPath of [path.join(root, "sitemap.xml"), path.join(root, "public", "sitemap.xml")]) {
    if (!fs.existsSync(sitemapPath)) continue;
    let xml = fs.readFileSync(sitemapPath, "utf8");
    xml = xml.replace(/  <url>\n    <loc>https:\/\/www\.futbolradar\.com\/lig\/[^<]+<\/loc>[\s\S]*?  <\/url>\n?/g, "");
    xml = xml.replace("</urlset>", `${entries.join("\n")}\n</urlset>`);
    writeGeneratedFile(sitemapPath, xml);
  }
}

export function generateLeaguePages() {
  const targets = competitions.filter((competition) => competition.bucket);
  const today = istanbulDay(new Date().toISOString());
  const all = curatedMatches();
  const standings = readStandings();

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const indexable = [];
  for (const competition of targets) {
    const leagueMatches = all.filter((match) => match.competitionId === competition.id);
    const upcoming = leagueMatches
      .filter((match) => !isVerifiedFinalMatch(match))
      .filter((match) => istanbulDay(match.kickoff) >= today)
      .sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)))
      .slice(0, 12);
    const results = leagueMatches
      .filter(isVerifiedFinalMatch)
      .sort((left, right) => String(right.kickoff).localeCompare(String(left.kickoff)))
      .slice(0, 8);

    if (!isThinLeague({ upcoming, results, standingsEntry: standings[competition.id] })) indexable.push(competition);
    else console.log(`[league-pages] veri yok, noindex + site haritası dışı: lig/${competition.id}.html`);
    writeBoth(`lig/${competition.id}.html`, leaguePageHtml(competition, {
      upcoming,
      results,
      standingsEntry: standings[competition.id]
    }));
  }

  const expected = new Set(targets.map((competition) => `${competition.id}.html`));
  for (const file of fs.existsSync(OUT_DIR) ? fs.readdirSync(OUT_DIR) : []) {
    if (!file.endsWith(".html") || expected.has(file)) continue;
    fs.unlinkSync(path.join(OUT_DIR, file));
    const publicCopy = path.join(root, "public", "lig", file);
    if (fs.existsSync(publicCopy)) fs.unlinkSync(publicCopy);
    console.log(`[league-pages] kataloğa artık bağlı olmayan sayfa silindi: ${file}`);
  }

  updateSitemap(indexable);

  console.log(`[league-pages] ${targets.length} lig sayfası üretildi.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  generateLeaguePages();
}
