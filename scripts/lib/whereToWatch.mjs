/**
 * "WHERE TO WATCH" ORTAK PARÇALARI — sayfa üreticisi, arama dizini ve İngilizce
 * maç sayfaları aynı maç listesini ve aynı TV satırını buradan alır; kural
 * tek yerde kalır (ABD/İngiltere: services/intlBroadcast.js, Türkiye:
 * services/broadcastSchedule.js).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { intlBroadcasts, kickoffTimes, watchCompetitionId, WATCH_COMPETITION_IDS } = require("../../services/intlBroadcast.js");
const { broadcastChannel } = require("../../services/broadcastSchedule.js");
const { istanbulDay, canonicalStatus, PLAYED_STATES } = require("../../services/matchStatus.js");
const { sameClub } = require("../../services/superLigTeams.js");

export const WATCH_PAGE = "en/where-to-watch.html";
export const WATCH_DAYS = 8; // bugün + önümüzdeki 7 gün

/** İngilizce görünen turnuva adları. */
export const COMPETITION_NAMES_EN = Object.freeze({
  "super-lig": "Süper Lig",
  "premier-league": "Premier League",
  "la-liga": "LaLiga",
  "serie-a": "Serie A",
  "bundesliga": "Bundesliga",
  "ligue-1": "Ligue 1",
  "sampiyonlar-ligi": "Champions League",
  "avrupa-ligi": "Europa League",
  "konferans-ligi": "Conference League",
  "turkiye-kupasi": "Turkish Cup"
});

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function slugify(value) {
  return String(value || "")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function istanbulDayOffset(offset, now = new Date()) {
  return istanbulDay(new Date(now.getTime() + offset * 86400000).toISOString());
}

/** Maçın sayfa içi çapası — arama sonucu doğrudan satıra iner. */
export function matchAnchor(match) {
  return `m-${slugify(match.homeTeam)}-${slugify(match.awayTeam)}-${istanbulDay(match.kickoff)}`;
}

/** Türkiye kanalı + ABD/İngiltere satırları; olmayan bölge listede yok. */
export function tvRows(match, options = {}) {
  const rows = intlBroadcasts(match, options).map((row) => ({
    region: row.region,
    label: row.region === "us" ? "US" : "UK",
    text: row.text,
    state: row.state
  }));
  const tr = broadcastChannel(match);
  if (tr) rows.push({ region: "tr", label: "Türkiye", text: tr, state: "match" });
  return rows;
}

function readJson(root, relative, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
  } catch {
    return fallback;
  }
}

/**
 * Bugün + 7 günün kapsamdaki maçları. Kaynak: sitenin maç listesi
 * (curatedMatches) ve maç sayfası sicili (data/match-seo-pages.json);
 * aynı maç iki kaynakta varsa bir kez yazılır. Oynanmış maç listeye girmez.
 */
export function collectWatchMatches({ root = process.cwd(), now = new Date(), matches = null, registry = null } = {}) {
  const days = Array.from({ length: WATCH_DAYS }, (_, index) => istanbulDayOffset(index, now));
  const daySet = new Set(days);
  let source = matches;
  if (!source) {
    try {
      source = require("../../services/providers/mockProvider.js").curatedMatches();
    } catch {
      source = [];
    }
  }
  const pages = registry || (readJson(root, "data/match-seo-pages.json", { pages: [] }).pages || []);
  const pool = [...source, ...pages.map((page) => ({ ...page, fromRegistry: true }))];
  const out = [];
  for (const match of pool) {
    if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff) continue;
    const day = istanbulDay(match.kickoff);
    if (!daySet.has(day)) continue;
    if (PLAYED_STATES.has(canonicalStatus(match.status))) continue;
    const competitionId = watchCompetitionId(match);
    if (!competitionId) continue;
    const existing = out.find((row) => row.day === day && sameClub(row.match.homeTeam, match.homeTeam) && sameClub(row.match.awayTeam, match.awayTeam));
    if (existing) {
      if (match.fromRegistry && match.enSlug && !existing.enSlug) existing.enSlug = match.enSlug;
      continue;
    }
    out.push({ day, competitionId, match, enSlug: match.fromRegistry ? match.enSlug || null : null });
  }
  // Sicilde enSlug'ı olan eşleşme, maç listesinden gelen kayda da bağlanır.
  for (const row of out) {
    if (row.enSlug) continue;
    const page = pages.find((p) => istanbulDay(p.kickoff) === row.day && sameClub(p.homeTeam, row.match.homeTeam) && sameClub(p.awayTeam, row.match.awayTeam));
    if (page && page.enSlug) row.enSlug = page.enSlug;
  }
  out.sort((a, b) => Date.parse(a.match.kickoff) - Date.parse(b.match.kickoff)
    || WATCH_COMPETITION_IDS.indexOf(a.competitionId) - WATCH_COMPETITION_IDS.indexOf(b.competitionId));
  return { days, rows: out };
}

/** Maç sayfasının başındaki "TV channel" bloğu (İngilizce). Satır yoksa boş. */
export function matchTvChannelHtml(match, options = {}) {
  const rows = tvRows(match, options);
  if (!rows.length) return "";
  const times = kickoffTimes(match.kickoff);
  const base = options.base || "../../";
  const timeLine = times
    ? `<p class="wtw-times"><span>Kick-off time (ET/UK)</span><b>${escapeHtml(times.et)}</b> · ${escapeHtml(times.pt)} · <b>${escapeHtml(times.uk)}</b> · ${escapeHtml(times.tr)}</p>`
    : "";
  return `<section class="wtw-match-tv" data-wtw-match-tv aria-label="TV channel">` +
    `<p class="wtw-match-tv-title">TV channel</p>` +
    `<dl class="wtw-tv-rows">${rows.map((row) => `<div class="wtw-tv-row is-${row.region}"><dt>${escapeHtml(row.label)}</dt><dd>${escapeHtml(row.text)}</dd></div>`).join("")}</dl>` +
    timeLine +
    `<p class="wtw-match-tv-more"><a href="${escapeHtml(base)}${WATCH_PAGE}">Where to watch today's matches →</a></p>` +
    `</section>`;
}

/** Ana sayfa ve maç sayfalarının en üstündeki şerit. */
export function whereToWatchStripHtml(base = "../") {
  return `<div class="wtw-strip" data-wtw-strip><div class="container-wide wtw-strip-inner"><span class="wtw-strip-icon" aria-hidden="true">📺</span><a href="${escapeHtml(base)}${WATCH_PAGE}">Where to watch today's matches →</a><span class="wtw-strip-note">TV channel &amp; kick-off times for the US, UK and Türkiye</span></div></div>`;
}
