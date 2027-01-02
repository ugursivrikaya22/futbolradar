/**
 * ZİRAAT TÜRKİYE KUPASI — SAYFA KATMANI (maç sayfaları + EN kupa ana sayfası).
 *
 * Tek veri kaynağı `data/turkiye-kupasi-tff.json` (scripts/sync-turkish-cup-tff.mjs,
 * yalnızca tff.org). Bu modül o kaydı:
 *   - maç sicili için adaya (registryRecords),
 *   - zaman çizelgesi için sağlayıcı biçimli olaylara (eventsFor),
 *   - İngilizce sayfa bölümlerine (cupMatchSectionsHtml, roundCalendarEn …)
 * çevirir. Uydurma yok: alan veride yoksa satır/bölüm basılmaz.
 */
const { afterExtraTimeFromGoals, cupWinner, venueLabelFromTff, CUP_CLUB_NAMES } = require("./turkishCupTff.js");
const { kickoffTimes: intlKickoffTimes } = require("./intlBroadcast.js");

const DOMAIN = "https://www.futbolradar.com";
const TZ = "Europe/Istanbul";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* ------------------------------------------------------------------ */
/* TUR ADLARI VE TARİHLER                                               */
/* ------------------------------------------------------------------ */

const ORDINAL = { 1: "1st", 2: "2nd", 3: "3rd" };
function ordinal(n) {
  return ORDINAL[n] || `${n}th`;
}

// 5. eleme turundan sonrası adıyla anılır; "6. eleme turu" diye bir tur yok.
const LATE_ROUNDS = { 6: ["Son 16 Turu", "round of 16"], 7: ["Çeyrek Final", "quarter-finals"], 8: ["Yarı Final", "semi-finals"], 9: ["Final", "final"] };

function roundNameEn(round) {
  if (LATE_ROUNDS[round]) return LATE_ROUNDS[round][1];
  return round ? `${ordinal(round)} qualifying round` : "";
}

function roundNameTr(round) {
  if (LATE_ROUNDS[round]) return LATE_ROUNDS[round][0];
  return round ? `${round}. Eleme Turu` : "";
}

const TR_MONTHS_EN = {
  ocak: "January", şubat: "February", mart: "March", nisan: "April", mayıs: "May", haziran: "June",
  temmuz: "July", ağustos: "August", eylül: "September", ekim: "October", kasım: "November", aralık: "December"
};

/** "15-17 Eylül 2026" → "15–17 September 2026". */
function trDatesToEn(text) {
  return String(text || "")
    .replace(/(\d)\s*-\s*(\d)/g, "$1–$2")
    .replace(/\p{L}+/gu, (word) => TR_MONTHS_EN[word.toLocaleLowerCase("tr-TR")] || word);
}

const ROUND_NAMES_EN = {
  "1. eleme turu": "1st qualifying round",
  "2. eleme turu": "2nd qualifying round",
  "3. eleme turu": "3rd qualifying round",
  "4. eleme turu": "4th qualifying round",
  "5. eleme turu": "5th qualifying round",
  "son 16 turu": "Round of 16",
  "çeyrek final": "Quarter-finals",
  "yarı final 1. maçlar": "Semi-finals, first legs",
  "yarı final 2. maçlar": "Semi-finals, second legs",
  "final": "Final"
};

function roundCalendarEn(cup) {
  return ((cup && cup.roundCalendar) || []).map((row) => ({
    round: ROUND_NAMES_EN[String(row.round || "").toLocaleLowerCase("tr-TR")] || row.round,
    dates: trDatesToEn(row.dates),
    trRound: row.round
  }));
}

function partsOf(iso) {
  const date = new Date(String(iso || ""));
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function kickoffDateEn(iso, options = {}) {
  const date = partsOf(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: options.weekday === false ? undefined : "long", day: "numeric", month: "long", year: "numeric" }).format(date);
}

function kickoffTime(iso) {
  const date = partsOf(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function kickoffTimeUtc(iso) {
  const date = partsOf(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function istanbulDay(iso) {
  const date = partsOf(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/* ------------------------------------------------------------------ */
/* BAĞLAM                                                               */
/* ------------------------------------------------------------------ */

function createCupContext(cup) {
  const rounds = (cup && Array.isArray(cup.tffRounds)) ? cup.tffRounds : [];
  const details = (cup && cup.details) || {};
  const currentRound = (cup && cup.currentRound) || (rounds.length ? Math.max(...rounds.map((round) => round.round)) : null);
  const byId = new Map();
  for (const round of rounds) {
    for (const match of round.matches || []) byId.set(String(match.tffMatchId), { round: round.round, match, detail: details[match.tffMatchId] || null });
  }

  /**
   * Tabela skoru: uzatmalı maçta uzatma sonu; penaltılı maçta uzatma sonu
   * (maç kâğıdındaki gollerden) — bilinmiyorsa null (uydurulmaz).
   */
  function finalScore(match) {
    if (!match || !match.score) return null;
    if (match.score.extraTime) return match.score.extraTime;
    if (match.score.penalties) {
      const detail = details[match.tffMatchId];
      return afterExtraTimeFromGoals(match.score, detail && detail.goals);
    }
    return { home: match.score.home, away: match.score.away };
  }

  function registryRecords() {
    const records = [];
    for (const round of rounds) {
      for (const match of round.matches || []) {
        if (!match.kickoff) continue;
        const detail = details[match.tffMatchId] || null;
        const venue = detail && detail.venueRaw ? venueLabelFromTff(detail.venueRaw) : null;
        const final = finalScore(match);
        const played = Boolean(match.score);
        records.push({
          homeTeam: match.home.name,
          awayTeam: match.away.name,
          kickoff: match.kickoff,
          league: "Türkiye Kupası",
          competitionId: "turkiye-kupasi",
          venue: venue ? venue.nameTr : null,
          referee: (detail && detail.officials && detail.officials.referee) || null,
          status: played ? "FINISHED" : "SCHEDULED",
          providerStatus: played ? (match.score.penalties ? "PEN" : match.score.extraTime ? "AET" : "FT") : "NS",
          score: final ? { home: final.home, away: final.away } : null,
          providerIds: { tff: String(match.tffMatchId) },
          fetchedAt: (cup && cup.retrievedAtIso) || null,
          cupRound: round.round,
          createIfMissing: round.round === currentRound,
          curatedNames: { home: Boolean(CUP_CLUB_NAMES[match.home.clubId]), away: Boolean(CUP_CLUB_NAMES[match.away.clubId]) }
        });
      }
    }
    return records;
  }

  function forEntry(entry) {
    const id = entry && entry.providerIds && entry.providerIds.tff;
    return id ? byId.get(String(id)) || null : null;
  }

  /** TFF gol/kart kayıtları → zaman çizelgesinin okuduğu sağlayıcı biçimi. */
  function eventsFor(entry, homeTeam, awayTeam) {
    const info = forEntry(entry);
    if (!info || !info.detail) return [];
    const team = (side) => ({ name: side === "home" ? homeTeam : awayTeam });
    const goalDetail = { F: "Normal Goal", H: "Normal Goal", P: "Penalty", K: "Own Goal" };
    const cardDetail = { yellow: "Yellow Card", red: "Red Card", "second-yellow": "Red Card" };
    const goals = (info.detail.goals || [])
      .filter((goal) => goal.type !== "S")
      .map((goal) => ({ time: `${goal.minute}'`, team: team(goal.side), type: "Goal", detail: goalDetail[goal.type] || "Normal Goal", value: `${goal.player} · ${goalDetail[goal.type] || "Normal Goal"}`, comments: "" }));
    const cards = (info.detail.cards || [])
      .filter((card) => card.minute !== null && cardDetail[card.card])
      .map((card) => ({ time: `${card.minute}'`, team: team(card.side), type: "Card", detail: cardDetail[card.card], value: `${card.player} · ${cardDetail[card.card]}`, comments: "" }));
    return goals.concat(cards).sort((a, b) => parseInt(a.time, 10) - parseInt(b.time, 10));
  }

  /** Kulübün bu sezonki kupa yolu (önceki turlar), TFF kulüp kimliğiyle. */
  function cupPathFor(clubId, beforeRound) {
    const rows = [];
    for (const round of rounds.slice().sort((a, b) => a.round - b.round)) {
      if (round.round >= beforeRound) continue;
      for (const match of round.matches || []) {
        const side = match.home.clubId === clubId ? "home" : match.away.clubId === clubId ? "away" : null;
        if (!side || !match.score) continue;
        rows.push({ round: round.round, match, side });
      }
    }
    return rows;
  }

  function leagueRowFor(clubId) {
    for (const [key, table] of Object.entries((cup && cup.leagueTables) || {})) {
      const row = (table.rows || []).find((item) => String(item.clubId) === String(clubId));
      if (row) return { key, table, row };
    }
    return null;
  }

  function currentRoundMatches() {
    const round = rounds.find((item) => item.round === currentRound);
    return round ? round.matches : [];
  }

  return { cup, currentRound, rounds, details, byId, registryRecords, forEntry, eventsFor, cupPathFor, leagueRowFor, currentRoundMatches, finalScore, scoreLine: (match) => scoreLine(match, details[match.tffMatchId]) };
}

/* ------------------------------------------------------------------ */
/* İNGİLİZCE METİN                                                      */
/* ------------------------------------------------------------------ */

const LEAGUE_NAMES_EN = {
  "super-lig": "Süper Lig",
  "1-lig": "1. Lig (second tier)",
  "2-lig-kirmizi": "2. Lig Red Group (third tier)",
  "2-lig-beyaz": "2. Lig White Group (third tier)"
};

/**
 * Penaltılı maçta uzatma sonu skoru: önce TFF maç kâğıdındaki goller; yoksa
 * sicildeki skor, ANCAK beraberlikse ve 90 dakika skorunun altında değilse
 * (sayfanın skor tablosuyla çelişmemek için). Hiçbiri yoksa null.
 */
function knownAet(score, detail, entryScore) {
  const fromGoals = afterExtraTimeFromGoals(score, detail && detail.goals);
  if (fromGoals || !score || !score.penalties || score.extraTime) return fromGoals;
  const e = entryScore;
  if (e && Number.isFinite(e.home) && Number.isFinite(e.away) && e.home === e.away && e.home >= score.home && e.away >= score.away) return { home: e.home, away: e.away };
  return null;
}

/** Sicil skoru yalnızca sağlayıcı/editoryal kaynaklıysa; TFF listesinden gelen 90 dk skoru uzatma sonu sayılmaz. */
function entryScoreOf(entry) {
  return entry && entry.resultSource !== "tff" ? entry.score : null;
}

function scoreLine(match, detail, entryScore) {
  const score = match && match.score;
  if (!score) return "";
  if (score.extraTime) return `${score.extraTime.home}-${score.extraTime.away} a.e.t. (90 min: ${score.home}-${score.away})`;
  if (score.penalties) {
    const aet = knownAet(score, detail, entryScore);
    const pens = `${score.penalties.home}-${score.penalties.away} on penalties`;
    return aet ? `${aet.home}-${aet.away} a.e.t., ${pens}` : `level after extra time, ${pens} (90 min: ${score.home}-${score.away})`;
  }
  return `${score.home}-${score.away}`;
}

function minuteText(minute) {
  return `${minute}'`;
}

/**
 * Kısa maç özeti — YALNIZCA TFF maç kâğıdındaki olgulardan: skor, stat,
 * golcüler, kartlar, hakem. Yorum ya da uydurma istatistik yok.
 */
function matchSummaryEn(info, names, venueName, entryScore) {
  const { match, detail } = info;
  if (!match.score) return [];
  const score = match.score;
  const winnerSide = cupWinner(score);
  const final = score.extraTime || score;
  const winner = winnerSide === "home" ? names.home : winnerSide === "away" ? names.away : null;
  const loser = winnerSide === "home" ? names.away : winnerSide === "away" ? names.home : null;
  const sentences = [];
  const where = venueName ? ` at ${venueName}` : "";
  if (score.penalties && winner) {
    const aet = knownAet(score, detail, entryScore);
    const level = aet ? `drew ${aet.home}-${aet.away} after extra time` : `were level after extra time (${score.home}-${score.away} after 90 minutes)`;
    sentences.push(`${names.home} and ${names.away} ${level}${where}, and ${winner} won the shoot-out ${Math.max(score.penalties.home, score.penalties.away)}-${Math.min(score.penalties.home, score.penalties.away)} to reach the next round.`);
  } else if (score.extraTime && winner) {
    sentences.push(`${winner} beat ${loser} ${Math.max(final.home, final.away)}-${Math.min(final.home, final.away)} after extra time${where}; it was ${score.home}-${score.away} after 90 minutes.`);
  } else if (winner) {
    const big = Math.max(final.home, final.away);
    const small = Math.min(final.home, final.away);
    sentences.push(winnerSide === "home"
      ? `${winner} beat ${loser} ${big}-${small}${where} and go through to the next round.`
      : `${winner} won ${big}-${small} away to ${loser}${where} and go through to the next round.`);
  }
  const goals = ((detail && detail.goals) || []).filter((goal) => goal.type !== "S");
  if (goals.length) {
    const bySide = (side) => goals.filter((goal) => goal.side === side).map((goal) => `${goal.player} ${minuteText(goal.minute)}${goal.type === "P" ? " (pen.)" : goal.type === "K" ? " (o.g.)" : ""}`);
    const parts = [];
    const home = bySide("home");
    const away = bySide("away");
    if (home.length) parts.push(`${names.home}: ${home.join(", ")}`);
    if (away.length) parts.push(`${names.away}: ${away.join(", ")}`);
    sentences.push(`Goals — ${parts.join("; ")}.`);
  }
  const cards = (detail && detail.cards) || [];
  const yellows = cards.filter((card) => card.card === "yellow").length;
  const reds = cards.filter((card) => card.card === "red" || card.card === "second-yellow");
  const referee = detail && detail.officials && detail.officials.referee;
  if (referee || cards.length) {
    const cardText = [
      yellows ? `${yellows} yellow card${yellows === 1 ? "" : "s"}` : "",
      reds.length ? `${reds.length} red card${reds.length === 1 ? "" : "s"} (${reds.map((card) => `${card.player}, ${card.side === "home" ? names.home : names.away}, ${minuteText(card.minute)}${card.card === "second-yellow" ? ", second yellow" : ""}`).join("; ")})` : ""
    ].filter(Boolean).join(" and ");
    if (referee && cardText) sentences.push(`Referee ${referee} showed ${cardText}.`);
    else if (referee) sentences.push(`Referee ${referee} did not show a card.`);
  }
  return sentences;
}

function leagueLineEn(leagueInfo, name) {
  if (!leagueInfo) return "";
  const { key, row, table } = leagueInfo;
  const league = LEAGUE_NAMES_EN[key] || table.name;
  const asOf = table.retrievedAt ? kickoffDateEn(table.retrievedAt, { weekday: false }) : "";
  return `${name} are ${ordinal(row.rank)} in the ${league} with ${row.points} points from ${row.played} matches (W${row.won} D${row.drawn} L${row.lost}, goals ${row.goalsFor}-${row.goalsAgainst})${asOf ? ` — TFF table as of ${asOf}` : ""}.`;
}

function cupPathLineEn(pathRows, name, nameFor) {
  if (!pathRows.length) return "";
  const parts = pathRows.map(({ round, match, side }) => {
    const opponent = side === "home" ? nameFor(match.away) : nameFor(match.home);
    const venue = side === "home" ? "home" : "away";
    const final = match.score.extraTime || match.score;
    const own = side === "home" ? final.home : final.away;
    const other = side === "home" ? final.away : final.home;
    let text = `${ordinal(round)} round: ${own}-${other} ${venue} vs ${opponent}`;
    if (match.score.extraTime) text += " (a.e.t.)";
    if (match.score.penalties) {
      const pOwn = side === "home" ? match.score.penalties.home : match.score.penalties.away;
      const pOther = side === "home" ? match.score.penalties.away : match.score.penalties.home;
      text += ` (${pOwn}-${pOther} pens)`;
    }
    return text;
  });
  return `${name}'s road to this round: ${parts.join("; ")}.`;
}

/* ------------------------------------------------------------------ */
/* EN MAÇ SAYFASI BÖLÜMLERİ                                             */
/* ------------------------------------------------------------------ */

function section(id, title, body) {
  return `<section class="msp-section" id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title" class="msp-section-title">${escapeHtml(title)}</h2>${body}</section>`;
}

function dl(rows) {
  const items = rows.filter((row) => row && row[1]).map(([term, value]) => `<dt>${escapeHtml(term)}</dt><dd>${value}</dd>`).join("");
  return items ? `<dl class="msp-match-info">${items}</dl>` : "";
}

/**
 * @param {object} args
 *   entry, info (forEntry sonucu), ctx: { homeTeam, awayTeam, channel, base, homeHref, awayHref, hrefForTff(id) }
 */
function cupMatchSectionsHtml(cupContext, args) {
  const { entry, info, names, channel, base, homeHref, awayHref, hrefForTffMatch, state } = args;
  if (!info) return [];
  const { match, detail, round } = info;
  const venue = detail && detail.venueRaw ? venueLabelFromTff(detail.venueRaw) : null;
  const officials = (detail && detail.officials) || {};
  const played = Boolean(match.score);
  const winnerSide = cupWinner(match.score);
  const nextRound = round + 1;
  const nextInfo = cupContext.cup && cupContext.cup.nextRound;
  const calendar = roundCalendarEn(cupContext.cup);
  const thisRoundDates = (calendar.find((row) => row.round === roundNameEn(round)) || {}).dates || "";
  const nextRoundDates = (calendar.find((row) => row.round === roundNameEn(nextRound)) || {}).dates || "";

  const facts = dl([
    ["Competition", "Ziraat Turkish Cup 2026-27"],
    ["Round", escapeHtml(`${roundNameEn(round)} — single match${thisRoundDates ? `, played ${thisRoundDates}` : ""}`)],
    ["Kick-off", escapeHtml(`${kickoffDateEn(match.kickoff)}, ${kickoffTime(match.kickoff)} Türkiye time (${kickoffTimeUtc(match.kickoff)} GMT)`)],
    ["Venue", venue ? escapeHtml(`${venue.name}${venue.city ? `, ${venue.city}` : ""}`) : ""],
    ["Referee", officials.referee ? escapeHtml(officials.referee) : ""],
    ["Assistant referees", [officials.assistant1, officials.assistant2].filter(Boolean).map(escapeHtml).join(", ")],
    ["Fourth official", officials.fourth ? escapeHtml(officials.fourth) : ""],
    ["TV channel", channel ? escapeHtml(`${channel} (live in Türkiye)`) : ""],
    ["Result", played ? escapeHtml(resultRowText(match, detail, entry, names)) : ""],
    ["Through to the next round", played && winnerSide ? escapeHtml(winnerSide === "home" ? names.home : names.away) : ""]
  ]);
  const sections = [];
  sections.push(section("cup-match-facts", `${names.home} vs ${names.away}: Turkish Cup match facts`,
    `${facts}<p class="muted-copy">Kick-off time, venue and match officials as published by the Turkish Football Federation (TFF).${channel ? " Broadcaster as announced by the channel." : " No broadcaster has been confirmed for this match, so no TV channel is listed."}</p>`));

  if (played) {
    const summary = matchSummaryEn(info, names, venue && venue.name, entryScoreOf(entry));
    if (summary.length) sections.push(section("cup-match-report", "Match report", `<p>${summary.map(escapeHtml).join(" ")}</p><p class="muted-copy">Compiled from the official TFF match sheet.</p>`));
  }

  const nameFor = (club) => club.name;
  const formItems = [["home", match.home, names.home, homeHref], ["away", match.away, names.away, awayHref]].map(([side, club, name, href]) => {
    const league = leagueLineEn(cupContext.leagueRowFor(club.clubId), name);
    const pathLine = cupPathLineEn(cupContext.cupPathFor(club.clubId, round), name, nameFor);
    const lines = [league, pathLine].filter(Boolean);
    if (!lines.length) return "";
    const heading = href ? `<a href="${escapeHtml(href)}">${escapeHtml(name)}</a>` : escapeHtml(name);
    return `<article class="card"><h3>${heading}</h3>${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}</article>`;
  }).filter(Boolean);
  if (formItems.length) sections.push(section("cup-team-form", "League position and cup run this season", `<div class="msp-two-col">${formItems.join("")}</div>`));

  const nextText = nextInfo && nextInfo.round === nextRound
    ? `The ${roundNameEn(nextRound)} draw takes place on ${kickoffDateEn(nextInfo.drawDate)} at ${kickoffTime(nextInfo.drawDate)} Türkiye time. ${nextInfo.teams} teams go into the draw: the ${nextInfo.qualifiersFromCurrentRound} winners of the ${roundNameEn(round)} and ${nextInfo.entrants} clubs that enter the competition in this round. ${roundNameEn(nextRound).replace(/^./, (c) => c.toUpperCase())} ties are played ${nextRoundDates || "on the dates set by the TFF"}.`
    : "";
  const winnerText = played && winnerSide
    ? `${winnerSide === "home" ? names.home : names.away} are through; their ${roundNameEn(nextRound)} opponent is decided by the draw.`
    : `The winner goes into the ${roundNameEn(nextRound)} draw; the opponent is not known until the draw is made.`;
  sections.push(section("cup-format", "How this tie is decided and what comes next",
    `<ul><li>One match, no second leg: every round of the 2026-27 Turkish Cup except the semi-finals is a single knockout game.</li><li>If the score is level after 90 minutes, 30 minutes of extra time are played; if it is still level, the tie goes to a penalty shoot-out.</li><li>${escapeHtml(winnerText)}</li>${nextText ? `<li>${escapeHtml(nextText)}</li>` : ""}</ul>`));

  const others = cupContext.currentRoundMatches().filter((item) => item.tffMatchId !== match.tffMatchId);
  if (round === cupContext.currentRound && others.length && hrefForTffMatch) {
    const items = others.map((item) => {
      const href = hrefForTffMatch(item.tffMatchId);
      const label = `${item.home.name} vs ${item.away.name}${item.score ? ` ${cupContext.scoreLine(item)}` : ` — ${kickoffDateEn(item.kickoff, { weekday: false })}, ${kickoffTime(item.kickoff)}`}`;
      return href ? `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>` : `<li>${escapeHtml(label)}</li>`;
    }).join("");
    sections.push(section("cup-other-ties", `Other ${roundNameEn(round)} ties`, `<ul class="msp-link-list">${items}</ul><p><a class="detail-link" href="${base}en/turkish-cup.html">Turkish Cup 2026-27: all fixtures, results and TV channels</a></p>`));
  }
  return sections;
}

/** Sonuç satırı. Uzatma sonu skoru bilinmeyen penaltılı maçta "A x-y B" kalıbı kurulmaz. */
function resultRowText(match, detail, entry, names) {
  const score = match.score;
  const aet = score && score.penalties && !score.extraTime ? knownAet(score, detail, entryScoreOf(entry)) : null;
  if (score && score.penalties && !score.extraTime && !aet) {
    const winner = cupWinner(score) === "home" ? names.home : names.away;
    return `Level after extra time (${score.home}-${score.away} after 90 minutes); ${winner} won ${Math.max(score.penalties.home, score.penalties.away)}-${Math.min(score.penalties.home, score.penalties.away)} on penalties`;
  }
  return `${names.home} ${scoreLine(match, detail, entryScoreOf(entry))} ${names.away}`;
}

function cupTitlesEn(entry, state, names, info) {
  const home = names.home;
  const away = names.away;
  const hasResult = state === "post" && info && info.match && info.match.score;
  if (hasResult) {
    const aet = knownAet(info.match.score, info.detail, entryScoreOf(entry));
    const final = info.match.score.extraTime || aet || info.match.score;
    const pens = info.match.score.penalties ? ` (${info.match.score.penalties.home}-${info.match.score.penalties.away} pens)` : "";
    const head = `${home} ${final.home}-${final.away} ${away}${pens} Result | Turkish Cup`;
    return { title: head, h1: head };
  }
  if (state === "live") {
    const head = `${home} vs ${away}: Live Score | Turkish Cup`;
    return { title: head, h1: head };
  }
  // İngilizce okur "where to watch X vs Y" diye arıyor; başlık bu ifadeyi taşır.
  const head = `${home} vs ${away}: Where to Watch & Kick-off Time | Turkish Cup`;
  return { title: head, h1: head };
}

function cupDescriptionEn(entry, state, names, info, channel) {
  const round = info ? roundNameEn(info.round) : "";
  const detail = info && info.detail;
  const venue = detail && detail.venueRaw ? venueLabelFromTff(detail.venueRaw) : null;
  const referee = detail && detail.officials && detail.officials.referee;
  if (state === "post" && info && info.match.score) {
    return `${names.home} vs ${names.away}: ${scoreLine(info.match, info.detail, entryScoreOf(entry))} in the Turkish Cup ${round} (${kickoffDateEn(info.match.kickoff, { weekday: false })}): goals, cards, referee${referee ? ` ${referee}` : ""} and who the winner meets next.`;
  }
  const when = `${kickoffDateEn(entry.kickoff)}, ${kickoffTime(entry.kickoff)} Türkiye time`;
  // ABD/İngiltere okuru için saat ET / PT / UK olarak da yazılır (kanal tahmin edilmez).
  const intl = intlKickoffTimes(entry.kickoff);
  const intlWhen = intl ? ` (${intl.et} / ${intl.pt} / ${intl.uk})` : "";
  return `Where to watch ${names.home} vs ${names.away}, Turkish Cup ${round}: ${when}${intlWhen}${venue ? ` at ${venue.name}` : ""}${channel ? `, live on ${channel} in Türkiye` : ""}.${referee ? ` Referee: ${referee}.` : ""} Format, form and what's next.`;
}

module.exports = {
  DOMAIN,
  createCupContext,
  cupDescriptionEn,
  cupMatchSectionsHtml,
  cupTitlesEn,
  kickoffDateEn,
  kickoffTime,
  kickoffTimeUtc,
  istanbulDay,
  leagueLineEn,
  matchSummaryEn,
  ordinal,
  roundCalendarEn,
  roundNameEn,
  roundNameTr,
  scoreLine,
  trDatesToEn
};
