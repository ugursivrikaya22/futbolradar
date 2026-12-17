#!/usr/bin/env node
/**
 * İSTATİSTİK MERKEZİ — DERLEME ANINDA GÖMÜLEN İLK GÖRÜNÜM.
 *
 * `/istatistik-merkezi.html` eskiden sunucudan boş geliyordu: ham HTML'de
 * yalnızca "İstatistik merkezi hazırlanıyor" yazısı vardı, liderler
 * JavaScript ile çiziliyordu. Google sayfayı boş görüyordu.
 *
 * Bu betik gol, asist, rating, takım ve son maç listelerini derlemede HTML'e
 * basar. Türkçe sayfanın işaretlemesi istemcinin KENDİ render fonksiyonları
 * (app.js → renderStatisticsHub) ile üretilir: JavaScript açıldığında aynı
 * işaretleme yerinde kalır, istemci yalnızca filtre seçilince yeniden çizer.
 *
 * İngilizce karşılık `/en/stats-hub.html` aynı veriden İngilizce etiketli
 * lider tablolarını alır (`[data-stats-hub-en]` bölümü).
 *
 * Veri yoksa "hazırlanıyor" yazısı kalmaz; kısa bir "Veri yok" basılır.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { isActiveStatsPlayer } = require("../services/playerStatsEligibility.js");

function readJson(relativePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
  } catch (error) {
    console.warn(`[stats-hub] ${relativePath} okunamadı: ${error.message}`);
    return fallback;
  }
}

function asList(value, key) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value[key])) return value[key];
  if (value && Array.isArray(value.data)) return value.data;
  return [];
}

export function loadStatisticsData() {
  return {
    players: asList(readJson("data/players.json", []), "players").filter((player) => isActiveStatsPlayer(player)),
    teams: asList(readJson("data/teams.json", []), "teams"),
    matches: asList(readJson("data/matches.json", []), "matches"),
    transfers: asList(readJson("data/transfers.json", []), "transfers")
  };
}

/* ------------------------------------------------------------------ */
/* Türkçe: istemci fonksiyonlarını app.js'ten alıp aynı HTML'i üret     */
/* ------------------------------------------------------------------ */

const CLIENT_FUNCTIONS = [
  "escapeHtml", "relativeRootPrefix", "siteHref", "playerProfileHref", "clampPercent",
  "displayValue", "playerCurrentTeam", "playerAiScore", "playerMetric", "playerStats",
  "teamPageSlug", "teamProfileHref", "istanbulDayOf", "matchDateValue", "matchDetailHref",
  "isActiveStatsPlayer", "statisticNumber", "statisticMetric", "statisticLeaders",
  "statisticValue", "statisticLeaderList", "statisticPanel", "statisticsSummaryHtml",
  "statisticsMatchOverview", "statisticsRecentResultsHtml", "statisticsNoDataHtml",
  "statisticsCoverageHtml", "renderStatisticsHub"
];
const CLIENT_VARIABLES = ["FALLBACK", "PLAYER_SLUGS", "TEAM_PAGE_SLUGS", "istanbulDayCache", "istanbulDayFormatter"];

function clientSource(app, name, kind) {
  const expression = kind === "function"
    ? new RegExp("\\n  function " + name + "\\([^]*?\\n  \\}\\n")
    : new RegExp("\\n  var " + name + " = (?:[^\\n]*;|\\{[^]*?\\n  \\};)\\n");
  const match = app.match(expression);
  if (!match) throw new Error(`[stats-hub] app.js içinde ${kind} ${name} bulunamadı`);
  return match[0];
}

export function createClientRenderer(pagePath = "/istatistik-merkezi.html") {
  const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
  const context = vm.createContext({
    window: { location: { pathname: pagePath, search: "", href: "https://www.futbolradar.com" + pagePath } },
    // Derleme anında "canlı" maç yoktur; canlı sayaç sayfa açılınca güncellenir.
    LiveGuard: { isLive: () => false },
    URLSearchParams
  });
  for (const name of CLIENT_VARIABLES) vm.runInContext(clientSource(app, name, "var"), context);
  for (const name of CLIENT_FUNCTIONS) vm.runInContext(clientSource(app, name, "function"), context);
  return context;
}

/* ------------------------------------------------------------------ */
/* HTML yardımcıları                                                   */
/* ------------------------------------------------------------------ */

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

/** `attribute` taşıyan ilk `<tag>` öğesinin iç içeriğini dengeli biçimde değiştirir. */
export function replaceElementInner(html, attribute, tag, inner, openTagEdit) {
  const attrIndex = html.indexOf(attribute);
  if (attrIndex === -1) return null;
  const openStart = html.lastIndexOf("<" + tag, attrIndex);
  const openEnd = html.indexOf(">", attrIndex) + 1;
  if (openStart === -1 || openEnd === 0) return null;
  const tagExpression = new RegExp("<(/?)" + tag + "\\b[^>]*>", "g");
  tagExpression.lastIndex = openEnd;
  let depth = 1;
  let match;
  while ((match = tagExpression.exec(html))) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) {
      let openTag = html.slice(openStart, openEnd);
      if (openTagEdit) openTag = openTagEdit(openTag);
      return html.slice(0, openStart) + openTag + inner + html.slice(match.index);
    }
  }
  return null;
}

function setAttribute(openTag, name, value) {
  const expression = new RegExp("\\s" + name + "=\"[^\"]*\"");
  return expression.test(openTag)
    ? openTag.replace(expression, ` ${name}="${value}"`)
    : openTag.replace(/>$/, ` ${name}="${value}">`);
}

function hasData({ players, teams, matches }) {
  return Boolean(players.length || teams.length || matches.length);
}

/* ------------------------------------------------------------------ */
/* Türkçe sayfa                                                        */
/* ------------------------------------------------------------------ */

export function renderTurkishHub(data, renderer = createClientRenderer()) {
  const available = hasData(data);
  return {
    available,
    hubHtml: "\n" + renderer.renderStatisticsHub(data.players, data.teams, data.matches, data.transfers, false) + "\n        ",
    countText: available
      ? `${data.players.length} oyuncu · ${data.teams.length} takım · ${data.matches.length} maç`
      : "Veri yok"
  };
}

export function applyTurkishHub(html, rendered) {
  let next = replaceElementInner(html, 'data-api-target="statistics-hub"', "div", rendered.hubHtml,
    (openTag) => setAttribute(openTag, "data-stats-prerendered", rendered.available ? "true" : "false"));
  if (next === null) throw new Error("[stats-hub] istatistik-merkezi.html içinde statistics-hub hedefi yok");
  next = next.replace(/(<span[^>]*data-stat-result-count[^>]*>)[^<]*(<\/span>)/, `$1${esc(rendered.countText)}$2`);
  return next;
}

/* ------------------------------------------------------------------ */
/* İngilizce sayfa                                                     */
/* ------------------------------------------------------------------ */

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function playerValue(player, key) {
  const direct = number(player && player[key]);
  if (direct !== null) return direct;
  return number(player && player.stats && player.stats[key]);
}

function leaders(items, getter, limit = 5) {
  return items
    .map((item) => ({ item, value: number(getter(item)) }))
    .filter((entry) => entry.value !== null)
    .sort((left, right) => right.value - left.value)
    .slice(0, limit);
}

function englishLinks() {
  let playerUrls = null;
  try {
    playerUrls = require("../services/playerUrl.js").createPlayerUrlResolver(readJson("data/player-url-slugs.json", { entries: [], aliases: [] }));
  } catch (error) {
    console.warn(`[stats-hub] oyuncu adres çözücüsü yüklenemedi: ${error.message}`);
  }
  const { slug: teamSlug } = require("../services/superLigTeams.js");
  return {
    player(player) {
      if (!playerUrls || !player || !player.id) return "";
      try {
        const profile = playerUrls.enPlayerPagePath(player.id);
        return fs.existsSync(path.join(root, profile)) ? `./player/${playerUrls.slugFor(player.id)}.html` : "";
      } catch {
        return "";
      }
    },
    team(name) {
      const slug = teamSlug(name || "");
      return slug && fs.existsSync(path.join(root, "en", "team", `${slug}.html`)) ? `./team/${slug}.html` : "";
    }
  };
}

function englishTable(caption, valueLabel, rows) {
  if (!rows.length) {
    return `<article class="stats-panel"><header><div><h3>${esc(caption)}</h3></div></header><p class="muted-copy">No data available.</p></article>`;
  }
  const body = rows.map((row, index) => {
    const name = row.href ? `<a href="${esc(row.href)}">${esc(row.name)}</a>` : esc(row.name);
    return `<tr><td>${index + 1}</td><th scope="row">${name}${row.meta ? `<br><small>${esc(row.meta)}</small>` : ""}</th><td>${esc(row.value)}</td></tr>`;
  }).join("");
  return `<article class="stats-panel">
          <table class="en-table">
            <caption>${esc(caption)}</caption>
            <thead><tr><th scope="col">#</th><th scope="col">Name</th><th scope="col">${esc(valueLabel)}</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </article>`;
}

// Veride yarışma ve milli takım adları Türkçe; İngilizce sayfada karşılıkları gösterilir.
const EN_COMPETITIONS = {
  "UEFA Şampiyonlar Ligi": "UEFA Champions League",
  "Şampiyonlar Ligi": "UEFA Champions League",
  "UEFA Avrupa Ligi": "UEFA Europa League",
  "Avrupa Ligi": "UEFA Europa League",
  "UEFA Konferans Ligi": "UEFA Conference League",
  "Konferans Ligi": "UEFA Conference League",
  "UEFA Uluslar Ligi": "UEFA Nations League",
  "Uluslar Ligi": "UEFA Nations League",
  "Hazırlık Maçı": "Friendly",
  "Türkiye Kupası": "Turkish Cup"
};
const EN_COUNTRIES = {
  "İtalya": "Italy",
  "Belçika": "Belgium",
  "Fransa": "France",
  "Almanya": "Germany",
  "İspanya": "Spain",
  "İngiltere": "England",
  "Hollanda": "Netherlands",
  "Gürcistan": "Georgia",
  "Bulgaristan": "Bulgaria",
  "İsveç": "Sweden",
  "Romanya": "Romania"
};
export const englishCompetition = (value) => EN_COMPETITIONS[value] || value || "";
export const englishTeamName = (value) => EN_COUNTRIES[value] || value || "";

export function renderEnglishHub(data) {
  const links = englishLinks();
  const teamName = (value) => englishTeamName((value && typeof value === "object" ? value.name || value.shortName : value) || "");
  const playerRows = (entries, decimals) => entries.map(({ item, value }) => ({
    name: item.name || "",
    // Mevki etiketleri veride Türkçe; İngilizce sayfada yalnızca kulüp gösterilir.
    meta: item.currentTeam || item.team || "",
    value: decimals == null ? String(value) : value.toFixed(decimals),
    href: links.player(item)
  }));
  const teamRows = (entries, decimals) => entries.map(({ item, value }) => ({
    name: item.name || item.team || "",
    meta: englishCompetition(item.league),
    value: decimals == null ? String(value) : value.toFixed(decimals),
    href: links.team(item.name || item.team)
  }));
  const rating = (player) => {
    const raw = Number(player.overallRating || player.aiRating || player.rating || 0);
    return raw ? (raw <= 10 ? raw * 10 : raw) : null;
  };
  const results = data.matches
    .filter((match) => String(match.status || "").toUpperCase() === "FINISHED" && number(match.score && match.score.home) !== null && number(match.score && match.score.away) !== null)
    .sort((left, right) => String(right.kickoff || right.date || "").localeCompare(String(left.kickoff || left.date || "")))
    .slice(0, 6)
    .map((match) => ({
      name: `${teamName(match.homeTeam)} – ${teamName(match.awayTeam)}`,
      meta: [englishCompetition(match.league), String(match.kickoff || match.date || "").slice(0, 10)].filter(Boolean).join(" · "),
      value: `${match.score.home} - ${match.score.away}`,
      href: ""
    }));

  if (!hasData(data)) {
    return `
        <h2 class="panel-title" id="en-stats-leaders-title">Statistics leaders</h2>
        <p class="muted-copy">No data available right now.</p>
      `;
  }

  return `
        <h2 class="panel-title" id="en-stats-leaders-title">Statistics leaders</h2>
        <p class="muted-copy">${data.players.length} players · ${data.teams.length} teams · ${data.matches.length} matches in the current data set.</p>
        <div class="stats-panel-grid">
        ${englishTable("Top scorers", "Goals", playerRows(leaders(data.players, (player) => playerValue(player, "goals"))))}
        ${englishTable("Top assists", "Assists", playerRows(leaders(data.players, (player) => playerValue(player, "assists"))))}
        ${englishTable("Highest rated players", "Rating", playerRows(leaders(data.players, rating)))}
        ${englishTable("Points leaders", "Points", teamRows(leaders(data.teams, (team) => team.points)))}
        ${englishTable("Form leaders", "Form", teamRows(leaders(data.teams, (team) => team.formScore), 1))}
        ${englishTable("Latest results", "Score", results)}
        </div>
      `;
}

const EN_DEFAULT_SECTION = `<section class="data-panel" data-stats-hub-en aria-labelledby="en-stats-leaders-title">
        <h2 class="panel-title" id="en-stats-leaders-title">Statistics leaders</h2>
        <p class="muted-copy">No data available right now.</p>
      </section>
      `;

export function applyEnglishHub(html, inner) {
  let source = html;
  if (!source.includes("data-stats-hub-en")) {
    // Sayfa üreticinin eski sürümüyle basıldıysa bölüm "Statistics screens" önüne eklenir.
    const anchor = source.indexOf('<section class="data-panel" aria-labelledby="en-stats-title">');
    if (anchor === -1) throw new Error("[stats-hub] en/stats-hub.html içinde bölüm yeri bulunamadı");
    source = source.slice(0, anchor) + EN_DEFAULT_SECTION + source.slice(anchor);
  }
  const next = replaceElementInner(source, "data-stats-hub-en", "section", inner);
  if (next === null) throw new Error("[stats-hub] en/stats-hub.html içinde data-stats-hub-en bölümü kapanmıyor");
  return next;
}

/* ------------------------------------------------------------------ */

function rewrite(relativePath, transform) {
  for (const file of [relativePath, path.join("public", relativePath)]) {
    const absolute = path.join(root, file);
    if (!fs.existsSync(absolute)) continue;
    const before = fs.readFileSync(absolute, "utf8");
    const after = transform(before);
    if (after !== before) fs.writeFileSync(absolute, after);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const data = loadStatisticsData();
  const tr = renderTurkishHub(data);
  rewrite("istatistik-merkezi.html", (html) => applyTurkishHub(html, tr));
  const en = renderEnglishHub(data);
  rewrite(path.join("en", "stats-hub.html"), (html) => applyEnglishHub(html, en));
  console.log(`[stats-hub] gömüldü: ${tr.countText}`);
}
