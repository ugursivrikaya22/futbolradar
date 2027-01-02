/**
 * RESMÎ MAÇ OLGU DÜZELTMESİ
 *
 * Sağlayıcı takvimi bazen yer tutucu gün/saat (TBD) yazar. LALIGA veya kulüp
 * saati kesinleştirdiğinde `data/official-match-facts.json` kaydı takvim
 * satırının üstüne biner. Derleme ve sayfa üretimi aynı uygulamayı kullanır;
 * saatlik fikstür senkronu yer tutucuyu geri getirse bile sayfa doğru kalır.
 *
 * Hakem ve yayın kanalı bu katmanda YOKTUR: hakem yalnızca resmî atama
 * gelince, kanal yalnızca resmî yayın duyurusuyla değişir.
 */
const fs = require("node:fs");
const path = require("node:path");
const { sameClub } = require("./superLigTeams.js");

const FACTS_PATH = path.join(__dirname, "..", "data", "official-match-facts.json");

function loadFacts(filePath = FACTS_PATH) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(parsed.matches) ? parsed.matches.filter((row) => row && row.homeTeam && row.awayTeam && row.kickoff) : [];
  } catch {
    return [];
  }
}

function sameFixture(match, fact) {
  if (!match || !fact) return false;
  if (fact.competitionId && match.competitionId && String(match.competitionId) !== String(fact.competitionId)) return false;
  if (!sameClub(match.homeTeam, fact.homeTeam) || !sameClub(match.awayTeam, fact.awayTeam)) return false;
  const matchMs = Date.parse(match.kickoff);
  const factMs = Date.parse(fact.kickoff);
  if (!Number.isFinite(matchMs) || !Number.isFinite(factMs)) return false;
  // Aynı sezon eşleşmesi: yer tutucu gün birkaç gün kaymış olabilir.
  // Rövanş (ev-deplasman ters) buraya düşmez.
  return Math.abs(matchMs - factMs) <= 10 * 86400000;
}

function applyFactToMatch(match, fact) {
  if (!match || !fact) return match;
  const status = String(match.status || match.providerStatus || "").toUpperCase();
  if (["FINISHED", "FT", "AET", "PEN", "AWARDED"].includes(status)) return match;
  match.kickoff = fact.kickoff;
  match.time = fact.time || String(fact.kickoff).slice(11, 16);
  match.kickoffConfirmed = fact.kickoffConfirmed !== false;
  if (fact.providerStatus) match.providerStatus = fact.providerStatus;
  if (fact.status) match.status = fact.status;
  if (fact.venue) match.venue = fact.venue;
  if (fact.round !== undefined && fact.round !== null) match.round = fact.round;
  if (fact.verifiedAt) match.fetchedAt = fact.verifiedAt;
  // Hakem yalnızca olgu dosyasında resmen yazılmışsa geçer.
  if (fact.referee) match.referee = fact.referee;
  return match;
}

function findFactForMatch(match, facts = loadFacts()) {
  return facts.find((fact) => sameFixture(match, fact)) || null;
}

function applyOfficialMatchFacts(matches, facts = loadFacts()) {
  if (!Array.isArray(matches) || !facts.length) return { matches, changed: 0 };
  let changed = 0;
  for (const match of matches) {
    const fact = findFactForMatch(match, facts);
    if (!fact) continue;
    const before = JSON.stringify({
      kickoff: match.kickoff,
      time: match.time,
      venue: match.venue,
      kickoffConfirmed: match.kickoffConfirmed,
      providerStatus: match.providerStatus,
      referee: match.referee
    });
    applyFactToMatch(match, fact);
    const after = JSON.stringify({
      kickoff: match.kickoff,
      time: match.time,
      venue: match.venue,
      kickoffConfirmed: match.kickoffConfirmed,
      providerStatus: match.providerStatus,
      referee: match.referee
    });
    if (before !== after) changed += 1;
  }
  return { matches, changed };
}

function applyOfficialMatchFactsToCalendar(calendar, facts = loadFacts()) {
  const matches = Array.isArray(calendar && calendar.matches) ? calendar.matches : [];
  return applyOfficialMatchFacts(matches, facts);
}

module.exports = {
  FACTS_PATH,
  loadFacts,
  sameFixture,
  applyFactToMatch,
  findFactForMatch,
  applyOfficialMatchFacts,
  applyOfficialMatchFactsToCalendar
};
