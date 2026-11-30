"use strict";

const FINAL = new Set(["FT", "AET", "PEN", "FINISHED"]);
const eventText = {
  tr: { goal: "Gol", ownGoal: "Kendi kalesine gol", yellow: "Sarı kart", red: "Kırmızı kart", secondYellow: "İkinci sarı kart", substitution: "Oyuncu değişikliği" },
  en: { goal: "Goal", ownGoal: "Own goal", yellow: "Yellow card", red: "Red card", secondYellow: "Second yellow card", substitution: "Substitution" }
};
const statLabels = {
  "topla oynama": ["Topla oynama", "Possession"], possession: ["Topla oynama", "Possession"],
  "toplam sut": ["Toplam şut", "Total shots"], "total shots": ["Toplam şut", "Total shots"],
  "isabetli sut": ["İsabetli şut", "Shots on target"], "shots on target": ["İsabetli şut", "Shots on target"], "shots on goal": ["İsabetli şut", "Shots on target"],
  korner: ["Korner", "Corners"], corners: ["Korner", "Corners"], "corner kicks": ["Korner", "Corners"],
  faul: ["Faul", "Fouls"], fouls: ["Faul", "Fouls"]
};
function key(value) {
  return String(value || "").trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i");
}
function finalScore(detail) {
  if (!detail || detail.needsReview || !FINAL.has(String(detail.providerStatus || detail.status || "").toUpperCase())) return null;
  const { home, away } = detail.score || {};
  if (![home, away].every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  return { home, away };
}
function classify(event) {
  const type = key(event.type);
  const detail = key(event.detail);
  if (type === "goal" && !/miss|cancel|disallow|shootout/.test(detail + " " + key(event.comments))) return detail === "own goal" ? "ownGoal" : "goal";
  if (type === "card") {
    if (detail === "second yellow card" || detail === "yellow red card") return "secondYellow";
    if (detail === "yellow card") return "yellow";
    if (detail === "red card") return "red";
  }
  return type === "subst" || type === "substitution" ? "substitution" : null;
}
function statValue(value, percent) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim().replace(/%$/, "");
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isSafeInteger(n) || (percent && n > 100)) return null;
  return percent ? n + "%" : n;
}
function buildFinalReport(detail, { verified = false, locale = "tr" } = {}) {
  const score = verified && finalScore(detail);
  if (!score || !detail.homeTeam || !detail.awayTeam) return null;
  const en = locale === "en";
  const teams = { home: detail.homeTeam, away: detail.awayTeam };
  const seenEvents = new Set();
  const events = [];
  for (const event of Array.isArray(detail.events) ? detail.events : []) {
    if (!event) continue;
    const kind = classify(event);
    const minute = String(event.time || "").match(/^(\d{1,3}(?:\+\d{1,2})?)['’′]$/);
    const team = event.team && event.team.name;
    const side = key(team) && Object.keys(teams).find((k) => key(teams[k]) === key(team));
    const player = typeof event.playerName === "string" && event.playerName.trim();
    if (!kind || !minute || !side || !player) continue;
    const other = typeof event.relatedPlayerName === "string" && event.relatedPlayerName.trim();
    const id = JSON.stringify([kind, minute[1], side, player, kind === "substitution" ? other : null]);
    if (seenEvents.has(id)) continue;
    seenEvents.add(id);
    events.push({ side, kind, label: eventText[en ? "en" : "tr"][kind], minute: minute[1], team: teams[side], player, ...(kind === "substitution" && other ? { otherPlayer: other } : {}) });
  }
  function minuteRank(value) {
    const [regular, extra = 0] = value.split("+").map(Number);
    return regular * 100 + extra;
  }
  events.sort((a, b) => minuteRank(a.minute) - minuteRank(b.minute));
  const isGoal = (event) => event.kind === "goal" || event.kind === "ownGoal";
  const credited = { home: 0, away: 0 };
  for (const event of events.filter(isGoal)) {
    credited[event.kind === "ownGoal" ? (event.side === "home" ? "away" : "home") : event.side]++;
  }
  // The official score wins over a lagging or conflicting scorer list.
  const selected = credited.home === score.home && credited.away === score.away
    ? events : events.filter((event) => !isGoal(event));
  const stats = [];
  const seenStats = new Set();
  for (const row of Array.isArray(detail.statistics) ? detail.statistics : []) {
    const labels = row && statLabels[key(row.type)];
    if (!Array.isArray(labels) || seenStats.has(labels[0])) continue;
    const percent = labels[1] === "Possession";
    const home = statValue(row.home, percent);
    const away = statValue(row.away, percent);
    if (home === null || away === null) continue;
    seenStats.add(labels[0]);
    stats.push({ label: labels[en ? 1 : 0], home, away });
  }
  const result = teams.home + " " + score.home + "–" + score.away + " " + teams.away;
  const goals = selected.filter(isGoal);
  const summary = (en ? "Full time: " : "Maç sonucu: ") + result + "." +
    (goals.length ? (" " + (en ? "Recorded goals: " : "Kayda geçen goller: ")) + goals.map((e) => e.player + " (" + e.minute + "′)").join(", ") + "." : "");
  return { summary, events: selected.map(({ side, ...event }) => event), stats };
}
module.exports = { FINAL, finalScore, buildFinalReport };
