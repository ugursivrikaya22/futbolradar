/**
 * KONU KÜMESİ İÇ BAĞLANTILARI — köşe yazısı ↔ maç sayfası ↔ puan durumu.
 *
 * Tek kaynak: üç üretici (generate-column-pages, generate-match-seo-pages,
 * generate-team-standings-pages) aynı eşleştirmeyi buradan okur ki bir
 * yönde verilen bağlantının karşı yönü de aynı kurala dayansın.
 *
 * KURALLAR
 *   • Yalnızca diskte VAR OLAN sayfaya bağlanılır (404'e bağlantı yok).
 *   • Eşleştirme veriden gelir: köşe yazısının `tags` alanındaki takım adı,
 *     fikstürdeki ev/deplasman adı (`sameClub`), maç adresi
 *     `services/matchSeoPages.js#slugForMatch` sicilinden. Tahmin yok.
 *   • Bağlantı metni açıklayıcıdır ("Trabzonspor puan durumu", yazı başlığı,
 *     "Ev - Deplasman maçı (tarih)"); "tıkla/buraya" yok.
 *   • Yeni API isteği yok: yalnızca repodaki data/*.json dosyaları okunur.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { sameClub } = require("../../services/superLigTeams.js");
const { superLigTeamPages } = require("../../services/superLigTeamPages.js");
const { publishedColumns } = require("../../services/columnService.js");
const { slugForMatch, slugify, canonicalTeamName } = require("../../services/matchSeoPages.js");
const { applyOfficialMatchFacts } = require("../../services/officialMatchFacts.js");

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const exists = (relative) => fs.existsSync(path.join(root, relative));
const readJson = (relative, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8")); } catch { return fallback; }
};

let cache = null;
let cacheEn = null;
function load() {
  if (cache) return cache;
  const teams = superLigTeamPages({ root }).map(({ slug, name }) => ({ slug, name }));
  const { columns } = publishedColumns(readJson("data/columns.json", { columns: [] }), { locale: "tr" });
  const calendar = readJson("data/fixture-calendar.json", { matches: [] });
  const fixtures = (Array.isArray(calendar.matches) ? calendar.matches : [])
    .filter((row) => row && row.homeTeam && row.awayTeam && row.kickoff);
  applyOfficialMatchFacts(fixtures);
  const registry = readJson("data/match-seo-pages.json", { pages: [] });
  const pages = Array.isArray(registry.pages) ? registry.pages : [];
  cache = { teams, columns, fixtures, pages, slugMemo: new Map() };
  return cache;
}

/** Ingilizce yuzeyler icin: yalnizca Ingilizce cevirisi olan yazilar (path: en/columns/...). */
function loadEn() {
  if (cacheEn) return cacheEn;
  const { columns } = publishedColumns(readJson("data/columns.json", { columns: [] }), { locale: "en" });
  cacheEn = { columns };
  return cacheEn;
}

function matchSlug(row) {
  const { slugMemo, pages } = load();
  const key = `${row.id || ""}|${row.providerId || ""}|${row.kickoff}|${row.homeTeam}|${row.awayTeam}`;
  if (!slugMemo.has(key)) {
    let slug = null;
    try {
      slug = slugForMatch({
        homeTeam: row.homeTeam,
        awayTeam: row.awayTeam,
        kickoff: row.kickoff,
        providerIds: row.providerId ? { apiFootball: row.providerId } : (row.providerIds || {})
      });
    } catch { slug = null; }
    if (!slug) {
      const day = String(row.kickoff || "").slice(0, 10);
      const hit = pages.find((page) => page && page.slug && String(page.kickoff || "").slice(0, 10) === day
        && sameClub(page.homeTeam, row.homeTeam) && sameClub(page.awayTeam, row.awayTeam));
      slug = hit ? hit.slug : null;
    }
    slugMemo.set(key, slug && exists(`mac/${slug}.html`) ? slug : null);
  }
  return slugMemo.get(key);
}

function canonicalRel(relativePath) {
  return String(relativePath || "").replace(/\.html$/i, "");
}

function registryPageFor(homeTeam, awayTeam, aroundIso) {
  const { pages } = load();
  const target = new Date(aroundIso).getTime();
  if (!Number.isFinite(target)) return null;
  const rows = pages
    .filter((page) => page && page.slug && page.homeTeam && page.awayTeam && page.kickoff)
    .filter((page) => (sameClub(page.homeTeam, homeTeam) && sameClub(page.awayTeam, awayTeam))
      || (sameClub(page.homeTeam, awayTeam) && sameClub(page.awayTeam, homeTeam)))
    .map((page) => ({ page, gap: Math.abs(new Date(page.kickoff).getTime() - target) }))
    .filter((item) => item.gap <= 4 * 86400000)
    .sort((a, b) => a.gap - b.gap);
  for (const { page } of rows) {
    if (exists(`mac/${page.slug}.html`)) return page;
  }
  return null;
}

const trDate = (iso) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

/** Takım profil sayfası: /takimlar/<slug> diskte varsa. */
export function teamPageLink(teamName) {
  const slug = slugify(canonicalTeamName(teamName) || teamName);
  if (!slug || !exists(`takimlar/${slug}.html`)) return null;
  return { path: `takimlar/${slug}`, team: teamName, title: `${teamName} takım sayfası` };
}

/** Köşe etiketlerinden, profil sayfası gerçekten duran takımlar. */
export function columnTeamPages(column) {
  const tags = Array.isArray(column && column.tags) ? column.tags : [];
  const found = [];
  for (const tag of tags) {
    const link = teamPageLink(tag);
    if (link && !found.some((row) => row.path === link.path)) found.push(link);
  }
  return found;
}

/** Takım adının Süper Lig takım puan durumu sayfası (varsa). */
export function teamStandingsLink(teamName) {
  const team = load().teams.find((row) => sameClub(row.name, teamName));
  if (!team || !exists(`${team.slug}-puan-durumu.html`)) return null;
  return { path: `${team.slug}-puan-durumu`, team: team.name, title: `${team.name} puan durumu` };
}

/** Bir köşe yazısının etiketlerinden Süper Lig takımları. */
export function columnTeams(column) {
  const { teams } = load();
  const tags = Array.isArray(column && column.tags) ? column.tags : [];
  const found = [];
  for (const tag of tags) {
    const team = teams.find((row) => sameClub(row.name, tag));
    if (team && !found.some((row) => row.slug === team.slug)) found.push(team);
  }
  return found;
}

/** Takım(lar)ı etiketleyen yayımlanmış köşe yazıları (yeniden eskiye). */
export function columnsForTeams(teamNames, { excludeId = null, limit = 3, locale = "tr" } = {}) {
  const names = (Array.isArray(teamNames) ? teamNames : [teamNames]).filter(Boolean);
  return (locale === "en" ? loadEn() : load()).columns
    .filter((column) => column.id !== excludeId && column.path)
    .filter((column) => (column.tags || []).some((tag) => names.some((name) => sameClub(tag, name))))
    .slice(0, limit)
    .map((column) => ({ path: column.path, title: column.title, date: column.date, id: column.id, matchId: column.generated && column.generated.matchId }));
}

/**
 * BU MAÇA BAĞLI yayımlanmış köşe yazıları: editoryal dosyada adı geçen
 * slug'lar, üreticinin maç kimliğiyle işaretlediği yazılar ya da
 * `sportsEvent`i aynı gün aynı iki takımı gösteren yazılar. Takım etiketi
 * tek başına yetmez; o genel küme bağlantısıdır (columnsForTeams).
 */
function columnMentionsBothTeams(column, homeTeam, awayTeam) {
  const tags = Array.isArray(column && column.tags) ? column.tags : [];
  const hasHome = tags.some((tag) => sameClub(tag, homeTeam));
  const hasAway = tags.some((tag) => sameClub(tag, awayTeam));
  if (hasHome && hasAway) return true;
  const event = column && column.sportsEvent;
  return Boolean(event && ((sameClub(event.home, homeTeam) && sameClub(event.away, awayTeam))
    || (sameClub(event.home, awayTeam) && sameClub(event.away, homeTeam))));
}

function columnMatchDay(column) {
  const eventDay = column && column.sportsEvent && String(column.sportsEvent.startDate || "").slice(0, 10);
  if (eventDay) return eventDay;
  return String(column && column.date || "").slice(0, 10);
}

export function columnsForMatch({ slugs = [], matchId = null, homeTeam, awayTeam, date, locale = "tr" } = {}) {
  const wanted = new Set(slugs.filter(Boolean));
  const columns = locale === "en" ? loadEn().columns : load().columns;
  return columns
    .filter((column) => column.path)
    .filter((column) => {
      if (wanted.has(column.slug) || wanted.has(column.id)) return true;
      if (matchId && column.generated && column.generated.matchId === matchId) return true;
      const event = column.sportsEvent;
      if (event && date && String(event.startDate || "").slice(0, 10) === date
        && ((sameClub(event.home, homeTeam) && sameClub(event.away, awayTeam)) || (sameClub(event.home, awayTeam) && sameClub(event.away, homeTeam)))) {
        return true;
      }
      // Etiket + tarih: iki takım da yazıda geçmeli ve gün maç gününe denk gelmeli.
      // Tek takım etiketi genel küme bağlantısıdır, bu maçın yazısı sayılmaz.
      if (!date || !columnMentionsBothTeams(column, homeTeam, awayTeam)) return false;
      const day = columnMatchDay(column);
      if (!day) return false;
      const gap = Math.abs(Date.parse(`${day}T12:00:00+03:00`) - Date.parse(`${date}T12:00:00+03:00`));
      return Number.isFinite(gap) && gap <= 86400000;
    })
    .map((column) => ({ path: canonicalRel(column.path), title: column.title, id: column.id }));
}

/** İki takımın verilen tarihe en yakın (±4 gün) maç sayfası. */
export function matchPageFor(homeOrA, awayOrB, aroundIso) {
  const registryHit = registryPageFor(homeOrA, awayOrB, aroundIso);
  if (registryHit) {
    return {
      path: canonicalRel(`mac/${registryHit.slug}`),
      previewPath: exists(`mac-onu-analiz/${registryHit.slug}.html`) ? canonicalRel(`mac-onu-analiz/${registryHit.slug}`) : null,
      enPath: registryHit.enSlug && exists(`en/match/${registryHit.enSlug}.html`) ? canonicalRel(`en/match/${registryHit.enSlug}`) : null,
      enPreviewPath: registryHit.enSlug && exists(`en/match-preview/${registryHit.enSlug}.html`) ? canonicalRel(`en/match-preview/${registryHit.enSlug}`) : null,
      slug: registryHit.slug,
      title: `${registryHit.homeTeam} - ${registryHit.awayTeam} maçı (${trDate(registryHit.kickoff)})`
    };
  }
  const target = new Date(aroundIso).getTime();
  if (!Number.isFinite(target)) return null;
  const rows = load().fixtures
    .filter((row) => (sameClub(row.homeTeam, homeOrA) && sameClub(row.awayTeam, awayOrB)) || (sameClub(row.homeTeam, awayOrB) && sameClub(row.awayTeam, homeOrA)))
    .map((row) => ({ row, gap: Math.abs(new Date(row.kickoff).getTime() - target) }))
    .filter((item) => item.gap <= 4 * 86400000)
    .sort((a, b) => a.gap - b.gap);
  for (const { row } of rows) {
    const slug = matchSlug(row);
    if (slug) {
      return {
        path: canonicalRel(`mac/${slug}`),
        previewPath: exists(`mac-onu-analiz/${slug}.html`) ? canonicalRel(`mac-onu-analiz/${slug}`) : null,
        slug,
        title: `${row.homeTeam} - ${row.awayTeam} maçı (${trDate(row.kickoff)})`
      };
    }
  }
  return null;
}

/** Takımın son oynanmış ve sıradaki maç sayfaları (varsa). */
export function teamMatchPages(teamName, now = Date.now()) {
  const rows = load().fixtures
    .filter((row) => sameClub(row.homeTeam, teamName) || sameClub(row.awayTeam, teamName))
    .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  const past = rows.filter((row) => new Date(row.kickoff).getTime() <= now).reverse();
  const next = rows.filter((row) => new Date(row.kickoff).getTime() > now);
  const pick = (list, label) => {
    for (const row of list.slice(0, 6)) {
      const slug = matchSlug(row);
      if (slug) return { path: canonicalRel(`mac/${slug}`), kicker: label, title: `${row.homeTeam} - ${row.awayTeam} (${trDate(row.kickoff)})` };
    }
    return null;
  };
  return [pick(past, "Son maç"), pick(next, "Sıradaki maç")].filter(Boolean);
}
