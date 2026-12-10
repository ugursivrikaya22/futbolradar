"use strict";

const TYPES = Object.freeze(["goal", "red-card", "lineup", "kickoff", "fulltime"]);
// Older clients keep their previous selection; explicit [] means no events.
function normalizeTypes(value) {
  if (value === undefined || value === null) return TYPES.slice();
  if (!Array.isArray(value)) return [];
  return TYPES.filter(type => value.includes(type));
}
// İlk yarı sonu ayrı bir tercih değil, "maç sonu" seçimiyle birlikte gelir
// (istemcide "Devre arası ve maç sonu"). Ayrı bir tür eklemek veritabanı
// kısıtını (push_notification_types_allowed) değiştirmeyi gerektirirdi.
// Penaltı (verilen/kaçan) da ayrı tür değil: "Gol" seçimiyle gelir — aynı
// veritabanı kısıtı nedeniyle.
const TYPE_ALIASES = Object.freeze({ halftime: "fulltime", penalty: "goal", "penalty-missed": "goal" });
function accepts(subscriber, type) {
  return normalizeTypes(subscriber.notification_types).includes(TYPE_ALIASES[type] || type);
}
function confirmedLineupTeams(match) {
  return (Array.isArray(match.lineups) ? match.lineups : []).filter(lineup =>
    !lineup.predicted && !lineup.probable && lineup.status !== "predicted" &&
    (lineup.startingDetails || lineup.players || lineup.startXI || []).length === 11
  ).map(lineup => String(lineup.team?.name || lineup.team || lineup.teamId || "")).filter(Boolean).sort();
}
module.exports = { TYPES, normalizeTypes, accepts, confirmedLineupTeams };
