"use strict";

/**
 * HABER DETAY İÇ BAĞLANTILARI — futbolcu, köşe yazısı, takım/lig.
 *
 * Haber sayfasındaki "İlgili bağlantılar" bloğu üç kaynaktan kurulur:
 *   1. Kayıttaki mevcut takım/lig iç bağlantıları (en fazla 3)
 *   2. Metinde TAM ADI geçen, diskte duran, indekslenebilir futbolcu profilleri
 *      (en fazla 3)
 *   3. Takım / oyuncu / konu eşleşen yayımlanmış köşe yazıları (en fazla 2)
 *   4. Kayıttaki takım, etiket, başlık ve slug'ın işaret ettiği, diskte duran
 *      indekslenebilir maç sayfası (en fazla 2). İki takım adı ve maç tarihi
 *      birlikte yoksa bağlanmaz; yalnızca takım adı yetmez.
 *
 * Aynı dil kuralı: Türkçe haber yalnızca Türkçe hedeflere, İngilizce haber
 * yalnızca `en/` altındaki hedeflere bağlanır. Her hedef diskte dosya olarak
 * durmalı ve `noindex` taşımamalıdır. Kısa ad (`A. Yılmaz`) ve alt dize
 * eşleşmesi (`Ali` ⊂ `Alisson`) kabul edilmez.
 */

const fs = require("node:fs");
const path = require("node:path");
const { publishedColumns } = require("./columnService.js");
const { internalHref } = require("./siteLinks.js");

const MAX_PLAYERS = 3;
const MAX_COLUMNS = 2;
const MAX_TEAM_LEAGUE = 3;
const MAX_MATCHES = 2;

const GENERIC_TAGS = new Set([
  "futbol",
  "football",
  "haber",
  "news",
  "iddia",
  "claim",
  "kose yazisi",
  "köşe yazısı",
  "opinion",
  "column",
  "gundem",
  "gündem",
  "agenda",
  "transfer",
  "super lig",
  "süper lig"
]);

const TURKISH_PATH_MARKERS = [
  "haber/",
  "takimlar/",
  "kose-yazilari/",
  "futbolcu/",
  "oyuncular/",
  "haberler.html",
  "canli-skor",
  "puan-durumu",
  "maclari.html",
  "takim-detay"
];

function text(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function foldName(value) {
  return text(value)
    .replace(/\u0131/g, "i")
    .replace(/\u0130/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Tam ad + kelime sınırı. `\\b` ASCII dışını kelime saymadığı için sınır
 * Unicode harf/rakam olumsuz bakışıyla kurulur. Kısa ad ve alt dize elenir.
 */
function hasFullNameMatch(haystack, fullName) {
  const needle = foldName(fullName);
  if (!needle || needle.length < 5 || !needle.includes(" ")) return false;
  const foldedHay = foldName(haystack);
  if (!foldedHay) return false;
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(needle)}(?:$|[^a-z0-9])`);
  return pattern.test(foldedHay);
}

function articleSearchText(article) {
  if (!article || typeof article !== "object") return "";
  return [
    article.title,
    article.spot,
    article.summary,
    article.team,
    article.person,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.body) ? article.body : [])
  ].map(text).filter(Boolean).join("\n");
}

function robotsContent(html) {
  const match = /<meta\s+name=["']robots["']\s+content=["']([^"']*)["']/i.exec(String(html || ""));
  return match ? match[1] : "";
}

function isNoindexHtml(html) {
  return /\bnoindex\b/i.test(robotsContent(html));
}

function hrefToRootPath(pageFile, href) {
  const clean = text(href).split("#")[0].split("?")[0];
  if (!clean || /^https?:\/\//i.test(clean) || /^javascript:/i.test(clean)) return "";
  if (clean.startsWith("/")) return clean.replace(/^\/+/, "");
  const fromDir = path.posix.dirname(String(pageFile || "index.html").replace(/\\/g, "/"));
  const joined = path.posix.normalize(path.posix.join(fromDir === "." ? "" : fromDir, clean));
  return joined.replace(/^\/+/, "");
}

function resolveTargetFile(root, pageFile, href) {
  const rootPath = hrefToRootPath(pageFile, href);
  if (!rootPath || rootPath.startsWith("..")) return "";
  const candidates = [];
  if (rootPath.endsWith(".html")) candidates.push(rootPath);
  else {
    candidates.push(`${rootPath}.html`);
    candidates.push(rootPath);
    candidates.push(path.posix.join(rootPath, "index.html"));
  }
  for (const rel of candidates) {
    const abs = path.join(root, rel);
    try {
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return rel.replace(/\\/g, "/");
    } catch {
      /* yok say */
    }
  }
  return "";
}

function readTargetHtml(root, relFile, cache) {
  if (cache && cache.has(relFile)) return cache.get(relFile);
  let html = "";
  try {
    html = fs.readFileSync(path.join(root, relFile), "utf8");
  } catch {
    html = "";
  }
  if (cache) cache.set(relFile, html);
  return html;
}

function isSameLanguageTarget(locale, rootPath) {
  const value = String(rootPath || "").replace(/\\/g, "/");
  const english = value === "en" || value.startsWith("en/");
  if (locale === "en") return english;
  return !english;
}

function looksTurkishHref(href) {
  const value = text(href).toLowerCase();
  return TURKISH_PATH_MARKERS.some((marker) => value.includes(marker));
}

function isTeamOrLeagueHub(rootPath) {
  const value = String(rootPath || "").toLowerCase();
  return (
    /(^|\/)takimlar\//.test(value) ||
    /(^|\/)en\/team\//.test(value) ||
    /puan-durumu/.test(value) ||
    /standings/.test(value) ||
    /form-durumu/.test(value) ||
    /(^|\/)lig\//.test(value) ||
    /(^|\/)(?:en\/)?league\//.test(value) ||
    /-maclari(?:\.html)?$/.test(value) ||
    /super-lig-/.test(value) ||
    /(premier-league|la-liga|serie-a|bundesliga|ligue-1|champions-league|europa-league|conference-league)/.test(value)
  );
}

function pageFileFor(article, locale) {
  const slug = text(article && (article.slug || article.id));
  return locale === "en" ? `en/news/${slug}.html` : `haber/${slug}.html`;
}

function safeHref(targetPath, pageFile) {
  return internalHref(targetPath, { from: pageFile });
}

function verifyLink(link, { root, pageFile, locale, cache }) {
  if (!link || !text(link.label) || !text(link.href)) return null;
  if (/^https?:\/\//i.test(link.href) || /^javascript:/i.test(link.href)) return null;
  if (locale === "en" && looksTurkishHref(link.href) && !hrefToRootPath(pageFile, link.href).startsWith("en/")) {
    return null;
  }
  const file = resolveTargetFile(root, pageFile, link.href);
  if (!file) return null;
  if (!isSameLanguageTarget(locale, file)) return null;
  const html = readTargetHtml(root, file, cache);
  if (!html || isNoindexHtml(html)) return null;
  return { label: text(link.label), href: text(link.href), file, kind: link.kind || "existing" };
}

function loadPlayerIndex(root, locale) {
  const tablePath = path.join(root, "data", "player-url-slugs.json");
  let table = { entries: [] };
  try {
    table = JSON.parse(fs.readFileSync(tablePath, "utf8"));
  } catch {
    table = { entries: [] };
  }
  const byFolded = new Map();
  const ambiguous = new Set();
  for (const entry of Array.isArray(table.entries) ? table.entries : []) {
    const fullName = text(entry && entry.fullName);
    const slug = text(entry && entry.slug);
    if (!fullName || !slug) continue;
    if (!fullName.includes(" ")) continue;
    const folded = foldName(fullName);
    if (!folded || !folded.includes(" ")) continue;
    if (byFolded.has(folded) && byFolded.get(folded).slug !== slug) {
      ambiguous.add(folded);
      continue;
    }
    const target = locale === "en" ? `en/player/${slug}.html` : `futbolcu/${slug}.html`;
    byFolded.set(folded, { fullName, slug, folded, target });
  }
  for (const key of ambiguous) byFolded.delete(key);
  return [...byFolded.values()].sort((a, b) => b.folded.length - a.folded.length || a.fullName.localeCompare(b.fullName, "tr"));
}

function matchPlayers(article, { root, locale, pageFile, cache, players }) {
  const haystack = articleSearchText(article);
  const foldedHay = foldName(haystack);
  const occupied = [];
  const hits = [];

  function overlaps(start, end) {
    return occupied.some(([from, to]) => start < to && end > from);
  }

  for (const player of players) {
    if (hits.length >= MAX_PLAYERS) break;
    const pattern = new RegExp(`(?:^|[^a-z0-9])(${escapeRegex(player.folded)})(?:$|[^a-z0-9])`, "g");
    let match;
    let foundAt = -1;
    while ((match = pattern.exec(foldedHay))) {
      const start = match.index + (match[0].startsWith(player.folded) ? 0 : 1);
      const end = start + player.folded.length;
      if (!overlaps(start, end)) {
        foundAt = start;
        occupied.push([start, end]);
        break;
      }
    }
    if (foundAt < 0) continue;
    const verified = verifyLink(
      {
        label: player.fullName,
        href: safeHref(player.target, pageFile),
        kind: "player"
      },
      { root, pageFile, locale, cache }
    );
    if (verified) hits.push({ ...verified, at: foundAt, fullName: player.fullName });
  }

  return hits.sort((a, b) => a.at - b.at).slice(0, MAX_PLAYERS);
}

function columnSearchText(column) {
  // Gövde taranmaz: başka bir maçın köşe yazısında geçen takım/oyuncu adı
  // yanlış iç bağlantı üretmesin. Eşleşme başlık, etiket, özet ve anahtar
  // sözcük üzerinden yapılır.
  return [
    column.title,
    column.excerpt,
    column.spot,
    column.category,
    column.categoryLabel,
    ...(Array.isArray(column.tags) ? column.tags : []),
    ...(Array.isArray(column.keywords) ? column.keywords : [])
  ].map(text).filter(Boolean).join("\n");
}

function meaningfulTags(article) {
  return (Array.isArray(article.tags) ? article.tags : [])
    .map(text)
    .filter((tag) => tag && !GENERIC_TAGS.has(foldName(tag)));
}

function hasBoundedPhrase(haystack, phrase) {
  const needle = foldName(phrase);
  if (!needle || needle.length < 4) return false;
  const foldedHay = foldName(haystack);
  if (!foldedHay) return false;
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(needle)}(?:$|[^a-z0-9])`);
  return pattern.test(foldedHay);
}

function scoreColumn(column, article, players) {
  const hay = columnSearchText(column);
  let score = 0;
  const team = text(article.team);
  if (team && hasBoundedPhrase(hay, team)) score += 3;
  for (const player of players) {
    if (hasFullNameMatch(hay, player.fullName || player.label)) score += 5;
  }
  const columnTags = new Set((Array.isArray(column.tags) ? column.tags : []).map(foldName));
  for (const tag of meaningfulTags(article)) {
    const folded = foldName(tag);
    if (columnTags.has(folded) || hasBoundedPhrase(column.title || "", tag)) score += 3;
  }
  return score;
}

function matchColumns(article, { root, locale, pageFile, cache, players, columns }) {
  const ranked = [];
  for (const column of columns) {
    const score = scoreColumn(column, article, players);
    if (score < 3) continue;
    const target = text(column.path);
    if (!target) continue;
    const verified = verifyLink(
      {
        label: text(column.title),
        href: safeHref(target, pageFile),
        kind: "column"
      },
      { root, pageFile, locale, cache }
    );
    if (!verified) continue;
    ranked.push({ ...verified, score, date: text(column.date) });
  }
  ranked.sort((a, b) => b.score - a.score || String(b.date).localeCompare(String(a.date)));
  return ranked.slice(0, MAX_COLUMNS);
}

function normalizeExistingLinks(article, locale, pageFile) {
  const raw = Array.isArray(article && article.internalLinks) ? article.internalLinks : [];
  return raw
    .filter((link) => link && link.label && typeof link.href === "string")
    .map((link) => {
      let href = text(link.href);
      if (href.startsWith("../") && locale !== "en") {
        href = internalHref(href.slice(3), { from: pageFile });
      }
      return { label: text(link.label), href, kind: "existing" };
    });
}

function slugifyTeam(value) {
  return foldName(value).replace(/\s+/g, "-");
}

function derivedEnglishHubs(article, pageFile) {
  const team = text(article && article.team);
  const slug = slugifyTeam(team);
  if (!team || !slug) return [];
  return [
    { label: `${team} team page`, href: safeHref(`en/team/${slug}.html`, pageFile), kind: "hub" },
    { label: `${team} standings`, href: safeHref(`en/${slug}-standings.html`, pageFile), kind: "hub" }
  ];
}

const TR_MONTHS = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];
const EN_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function loadMatchRegistry(root) {
  try {
    const payload = JSON.parse(fs.readFileSync(path.join(root, "data", "match-seo-pages.json"), "utf8"));
    return Array.isArray(payload.pages) ? payload.pages : [];
  } catch {
    return [];
  }
}

function matchDateNeedles(kickoff) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(kickoff || ""));
  if (!match) return [];
  const year = match[1];
  const month = Number(match[2]);
  const day = String(Number(match[3]));
  const needles = [`${day} ${TR_MONTHS[month - 1]} ${year}`, `${TR_MONTHS[month - 1]} ${day} ${year}`, `${EN_MONTHS[month - 1]} ${day} ${year}`, `${day} ${EN_MONTHS[month - 1]} ${year}`];
  return needles.map(foldName).filter(Boolean);
}

function matchMatches(article, { root, locale, pageFile, cache, matches }) {
  const haystack = `${articleSearchText(article)}\n${text(article && article.slug)}`;
  const foldedHay = foldName(haystack);
  const slugHay = foldName(text(article && (article.slug || article.id))).replace(/\s+/g, "-");
  const ranked = [];
  for (const match of matches) {
    const home = text(match && match.homeTeam);
    const away = text(match && match.awayTeam);
    const slug = locale === "en" ? text(match && match.enSlug) : text(match && match.slug);
    if (!home || !away || !slug) continue;
    const slugHit = slugHay.includes(foldName(slug).replace(/\s+/g, "-")) || (Array.isArray(article.tags) && article.tags.some((tag) => foldName(tag).replace(/\s+/g, "-") === foldName(slug).replace(/\s+/g, "-")));
    const teamsHit = hasBoundedPhrase(haystack, home) && hasBoundedPhrase(haystack, away);
    const dateHit = matchDateNeedles(match.kickoff).some((needle) => foldedHay.includes(needle));
    if (!slugHit && !(teamsHit && dateHit)) continue;
    const target = locale === "en" ? `en/match/${slug}.html` : `mac/${slug}.html`;
    const verified = verifyLink(
      {
        label: locale === "en" ? `${home} - ${away}` : `${home} - ${away} maçı`,
        href: safeHref(target, pageFile),
        kind: "match"
      },
      { root, pageFile, locale, cache }
    );
    if (!verified) continue;
    ranked.push({ ...verified, kickoff: text(match.kickoff) });
  }
  ranked.sort((a, b) => String(b.kickoff).localeCompare(String(a.kickoff)));
  return ranked.slice(0, MAX_MATCHES);
}

function loadPublishedColumns(root, locale) {
  const file = path.join(root, "data", "columns.json");
  try {
    const store = JSON.parse(fs.readFileSync(file, "utf8"));
    return publishedColumns(store, { locale }).columns;
  } catch {
    return [];
  }
}

/**
 * @param {object} article
 * @param {{locale?: string, root?: string, pageFile?: string, cache?: Map, players?: any[], columns?: any[]}} [options]
 */
function buildNewsInternalLinks(article, options = {}) {
  const locale = options.locale === "en" ? "en" : "tr";
  const root = options.root || process.cwd();
  const pageFile = options.pageFile || pageFileFor(article, locale);
  const cache = options.cache || new Map();
  const players = options.players || loadPlayerIndex(root, locale);
  const columns = options.columns || loadPublishedColumns(root, locale);
  const matches = options.matches || loadMatchRegistry(root);

  const existing = [];
  for (const link of normalizeExistingLinks(article, locale, pageFile)) {
    const verified = verifyLink(link, { root, pageFile, locale, cache });
    if (verified) existing.push(verified);
  }

  const hubs = [];
  const others = [];
  for (const link of existing) {
    if (isTeamOrLeagueHub(link.file)) {
      if (hubs.length < MAX_TEAM_LEAGUE) hubs.push({ ...link, kind: "hub" });
    } else {
      others.push(link);
    }
  }

  if (locale === "en" && hubs.length === 0) {
    for (const candidate of derivedEnglishHubs(article, pageFile)) {
      if (hubs.length >= MAX_TEAM_LEAGUE) break;
      const verified = verifyLink(candidate, { root, pageFile, locale, cache });
      if (verified) hubs.push({ ...verified, kind: "hub" });
    }
  }

  const playerLinks = matchPlayers(article, { root, locale, pageFile, cache, players });
  const columnLinks = matchColumns(article, {
    root,
    locale,
    pageFile,
    cache,
    players: playerLinks,
    columns
  });
  const matchLinks = matchMatches(article, { root, locale, pageFile, cache, matches });

  const seen = new Set();
  const out = [];
  for (const link of [...hubs, ...playerLinks, ...matchLinks, ...columnLinks, ...others]) {
    const key = link.file || link.href;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: link.label, href: link.href, kind: link.kind, file: link.file });
  }
  return out;
}

function renderNewsInternalLinksHtml(links, { heading, escapeHtml }) {
  if (!Array.isArray(links) || !links.length) return "";
  const items = links.map((link) => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`).join("");
  return `<section class="article-sources news-internal-links" aria-labelledby="article-internal-links-title"><h2 id="article-internal-links-title">${escapeHtml(heading)}</h2><ul>${items}</ul></section>`;
}

module.exports = {
  MAX_COLUMNS,
  MAX_MATCHES,
  MAX_PLAYERS,
  MAX_TEAM_LEAGUE,
  articleSearchText,
  buildNewsInternalLinks,
  foldName,
  hasFullNameMatch,
  hrefToRootPath,
  isNoindexHtml,
  isSameLanguageTarget,
  isTeamOrLeagueHub,
  loadPlayerIndex,
  renderNewsInternalLinksHtml,
  resolveTargetFile,
  verifyLink
};
