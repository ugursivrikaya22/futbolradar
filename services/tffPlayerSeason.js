/**
 * OYUNCUNUN SÜPER LİG SEZONU — TFF MAÇ KÂĞITLARINDAN.
 *
 * Kaynak data/tff-match-details.json: oynanan her maçın ilk 11'i, yedekleri,
 * golleri, kartları ve değişiklikleri. Dosya saatlik TFF senkronuyla
 * güncellenir, ücretli sağlayıcıya istek atılmaz.
 *
 * NE SAYILIR
 *   • Maç: ilk 11'de başlayan ya da oyuna sonradan giren. Yedekte kalan saymaz.
 *   • Dakika: maç 90 dakika kabul edilir; uzatma dakikaları eklenmez. Kırmızı
 *     kart gören o dakikada biter.
 *   • Gol: penaltı dahil, kendi kalesine gol hariç.
 *   • Asist YOKTUR. TFF asist yazmaz; alan hiç üretilmez, sıfır basılmaz.
 *
 * YANLIŞ KİŞİYE YAZMAKTANSA HİÇ YAZMAMAK. Bir ad kulüpte iki ayrı kişiye
 * uyuyorsa, tam ad da ayırmıyorsa o oyuncu için sezon üretilmez.
 */
const { nameKey, namesMatch, normalizeName } = require("./playerMatchLogService.js");
const { clubKey: baseClubKey } = require("./turkishNames.js");

const SOURCE_NAME = "Türkiye Futbol Federasyonu — Süper Lig maç kayıtları";
const SOURCE_URL = "https://www.tff.org/default.aspx?pageID=198";
const LEAGUE = "Süper Lig";

const minuteOf = (time) => {
  const found = /(\d+)/.exec(String(time || ""));
  return found ? Math.min(90, Number(found[1])) : null;
};
/** "A, B" → [A, B]. TFF'de adının içinde virgül olan oyuncular (`commaNames`) bölünmez. */
function splitNames(text, commaNames) {
  let rest = String(text || "");
  const whole = commaNames.filter((name) => rest.includes(name));
  for (const name of whole) rest = rest.replace(name, "");
  return [...whole, ...rest.split(",").map((name) => name.trim()).filter(Boolean)];
}
/** TFF "Amed Sportif Faaliyetler" yazar, kayıtta "Amed"dir; "Gençlerbirliği S.K." de aynı kulüptür. */
const clubKey = (name) => { const key = baseClubKey(name); return key.startsWith("amed") ? "amed" : key.startsWith("genclerbirligi") ? "genclerbirligi" : key; };
const fold = (value) => normalizeName(value).replace(/[^a-z]/g, "");

/** Bir takımın bir maçtaki oyuncu satırları (oyuna girmeyen yedek yok). */
function sideRows(match, side) {
  const team = side === "home" ? match.homeTeam : match.awayTeam;
  const lineup = (match.lineups || []).find((entry) => clubKey(entry.team) === clubKey(team));
  if (!lineup || (lineup.players || []).length !== 11) return [];
  const numbers = new Map([...(lineup.startingDetails || []), ...(lineup.substituteDetails || [])].map((p) => [p.name, p.number]));
  const goalsFor = side === "home" ? match.score.home : match.score.away;
  const goalsAgainst = side === "home" ? match.score.away : match.score.home;
  const rows = new Map();
  const open = (name, started, from) => rows.set(name, {
    name, number: numbers.get(name) ?? null, matchId: match.id, kickoff: match.kickoff, league: LEAGUE, side, team,
    opponent: side === "home" ? match.awayTeam : match.homeTeam, homeTeam: match.homeTeam, awayTeam: match.awayTeam,
    scoreLine: `${match.score.home}-${match.score.away}`,
    result: goalsFor > goalsAgainst ? "win" : goalsFor < goalsAgainst ? "loss" : "draw",
    started, subbedOnAt: started ? null : from, subbedOffAt: null, from, to: 90,
    goals: 0, penalties: 0, assists: 0, yellowCards: 0, redCards: 0
  });
  for (const name of lineup.players) open(name, true, 0);

  const bench = new Set(lineup.substitutes || []);
  const commaNames = [...lineup.players, ...bench].filter((name) => name.includes(","));
  for (const event of match.events || []) {
    const minute = minuteOf(event.time);
    const [primary, second = ""] = String(event.value || "").split("·").map((part) => part.trim());
    if (/^subst/i.test(event.type)) {
      if (clubKey(event.team?.name) !== clubKey(team)) continue;
      // Kimin girip çıktığı sıradan değil kadrodan okunur: sahadaki çıkar, yedekteki girer.
      for (const name of splitNames(`${primary}, ${second.replace(/^asist\s*:/i, "")}`, commaNames)) {
        const playing = rows.get(name);
        if (playing && playing.subbedOffAt === null) { playing.subbedOffAt = minute; playing.to = minute; }
        else if (!playing && bench.has(name)) open(name, false, minute);
      }
      continue;
    }
    const row = rows.get(primary);
    if (/^card/i.test(event.type)) {
      if (!row || clubKey(event.team?.name) !== clubKey(team)) continue;
      if (/red|second/i.test(event.detail)) { row.redCards += 1; row.to = Math.min(row.to, minute); }
      else row.yellowCards += 1;
    } else if (/^goal/i.test(event.type) && !/own goal/i.test(event.detail)) {
      if (!row || clubKey(event.team?.name) !== clubKey(team)) continue;
      row.goals += 1;
      if (/penalty/i.test(event.detail)) row.penalties += 1;
    }
  }
  return [...rows.values()].map(({ from, to, ...row }) => ({ ...row, minutes: Math.max(0, to - from) }));
}

/**
 * Bütün maçları bir kez tarar: kulüp → TFF adı → satırlar.
 *
 * `leaders` (data/league-leaders.json) ve `aliases` (data/tff-player-aliases.json)
 * TFF kimliğiyle doğrulanmış ad → kayıt eşleşmesi taşır; ad benzerliğinden önce gelir.
 */
function buildTffSeasonIndex(details, { leaders, aliases, departures } = {}) {
  const verified = new Map();
  const scorers = Object.values(leaders || {}).filter(Array.isArray).flat().filter((row) => row && row.officialName && row.slug);
  for (const row of [...scorers.map((r) => [r.slug, r.officialName]), ...Object.values((aliases && aliases.aliases) || {}).map((r) => [r.slug, r.tffName])]) {
    verified.set(row[0], fold(row[1]));
  }
  const matches = Object.values((details && details.matches) || {})
    .filter((match) => match && match.score && Number.isFinite(match.score.home) && Number.isFinite(match.score.away));
  const clubs = new Map();
  /** Kulüp → maç kadrosundaki ad (yedekler dahil) → son görüldüğü maç. */
  const squads = new Map();
  for (const match of matches) {
    for (const lineup of match.lineups || []) {
      const key = clubKey(lineup.team);
      if (!squads.has(key)) squads.set(key, new Map());
      const seen = squads.get(key);
      for (const p of [...(lineup.startingDetails || []), ...(lineup.substituteDetails || [])]) {
        const last = seen.get(p.name);
        if (!last || last.kickoff < match.kickoff) seen.set(p.name, { kickoff: match.kickoff, number: p.number ?? null });
      }
    }
    for (const side of ["home", "away"]) {
      for (const row of sideRows(match, side)) {
        const key = clubKey(row.team);
        if (!clubs.has(key)) clubs.set(key, new Map());
        const names = clubs.get(key);
        if (!names.has(row.name)) names.set(row.name, []);
        names.get(row.name).push(row);
      }
    }
  }
  // Adı iki kaynakta farklı yazılan oyuncular (Fabinho ↔ Fabio Henrique Tavares).
  for (const [id, row] of Object.entries((aliases && aliases.lineupNames) || {})) verified.set(id, fold(row.tffName));
  return { clubs, squads, verified, departures: (departures && departures.departures) || {}, matchCount: matches.length, updatedAt: (details && details.updatedAt) || null };
}

/** Oyuncu kaydının kulübündeki TFF adları; belirsizse boş. */
function tffNamesFor(player, names, verified) {
  const official = verified && verified.get(player.id);
  const byId = official ? [...names.keys()].filter((name) => fold(name) === official) : [];
  if (byId.length) return byId;
  const known = [player.fullName, player.name].filter(Boolean);
  const exact = [...names.keys()].filter((name) => known.some((own) => fold(own) === fold(name)));
  if (exact.length) return exact;
  const key = nameKey(player.fullName && player.fullName.length > String(player.name).length ? player.fullName : player.name);
  const loose = [...names.keys()].filter((name) => namesMatch(nameKey(name), key));
  if (loose.length) return loose.length === 1 ? loose : [];
  // "Gift Orban" ↔ "Gift Emmanuel Orban": kısa adın bütün sözcükleri uzun adda geçer.
  const words = (value) => normalizeName(value).split(/[\s-]+/).filter(Boolean);
  const inside = (short, long) => short.length > 1 && short[0].length > 1 && short.every((word) => long.includes(word));
  const own = words(player.fullName || player.name);
  const subset = [...names.keys()].filter((name) => inside(own, words(name)) || inside(words(name), own));
  return subset.length === 1 ? subset : [];
}

/**
 * @returns {null | {rows: object[], totals: object, shirtNumber: number|null, updatedAt: string|null}}
 */
function tffSeasonFor(player, index) {
  if (!player || !index || !index.clubs) return null;
  const names = index.clubs.get(clubKey(player.currentTeam || player.team));
  if (!names) return null;
  const found = tffNamesFor(player, names, index.verified);
  const current = found.flatMap((name) => names.get(name));
  const firstHere = current.map((row) => row.kickoff).sort()[0] || "";
  // Sezon içinde lig içinden gelen oyuncunun eski kulübündeki maçları da sezonuna girer.
  const earlier = [...index.clubs.values()].filter((other) => other !== names)
    .flatMap((other) => found.flatMap((name) => other.get(name) || []));
  const rows = (earlier.every((row) => row.kickoff < firstHere) ? [...current, ...earlier] : current)
    .sort((a, b) => String(b.kickoff).localeCompare(String(a.kickoff)));
  if (!rows.length || new Set(rows.map((row) => row.matchId)).size !== rows.length) return null;
  const sum = (field) => rows.reduce((total, row) => total + row[field], 0);
  return {
    rows,
    totals: {
      appearances: rows.length, starts: rows.filter((row) => row.started).length, minutes: sum("minutes"),
      goals: sum("goals"), penalties: sum("penalties"), yellowCards: sum("yellowCards"), redCards: sum("redCards")
    },
    shirtNumber: rows.find((row) => row.number)?.number ?? null,
    updatedAt: index.updatedAt
  };
}

/** Yer tutucu kimlikli kayıttan geçebilen alanlar; ölçüm ve puan yok. */
const IDENTITY_FIELDS = ["id", "slug", "name", "fullName", "aliases", "currentTeam", "team", "currentTeamId", "currentTeamLogo", "league",
  "position", "primaryPosition", "secondaryPosition", "positionGroup", "number", "nationality", "birthDate", "birthDateSource",
  "birthDateVerifiedAt", "height", "heightCm", "weight", "preferredFoot", "formerTeams", "transferHistory", "parentClub", "loanClub",
  "photoStatus", "squadStatus", "isCurrentSuperLigPlayer", "officialTransferVerified", "dataStatus", "ratingStatus", "lastVerifiedAt",
  "duplicateOf", "canonicalId", "isDuplicate"];

/**
 * KULÜP KANITI. Oyuncu, kaydındaki kulübün resmî maç kadrosunda yer aldıysa o
 * maçın tarihi `officialMatchSeenAt` olarak kayda eklenir. Sağlayıcı senkronu
 * durduğunda kulüp adı 45 gün sonra gizleniyordu; TFF kadrosu daha yeni ve
 * daha güçlü bir kanıttır. Kadroda geçmeyen ya da ayrılığı açıklanan
 * (data/player-departures.json) oyuncuya damga yazılmaz; ayrılanın eski
 * sağlayıcı damgası da kulübü göstermeye yetmez.
 */
function withOfficialSquadEvidence(player, index) {
  if (player && index && index.departures && index.departures[player.id]) return { ...player, leftClubAt: index.departures[player.id].date };
  const names = player && index && index.squads && index.squads.get(clubKey(player.currentTeam || player.team));
  if (!names) return player;
  const found = tffNamesFor(player, names, index.verified);
  if (found.length !== 1) return player;
  const { kickoff, number } = names.get(found[0]);
  const evidence = { officialMatchSeenAt: kickoff, officialMatchNumber: number };
  if (!/^mock[-_]/i.test(String(player.providerId || player.provider_id || ""))) return { ...player, ...evidence };
  // Yer tutucu kimlikli kayıt: kulübü TFF kadrosu kanıtlar ama kayıttaki gol,
  // puan ve benzeri sayıların kaynağı yoktur. Yalnızca künye alanları geçer.
  const identity = {};
  for (const key of IDENTITY_FIELDS) if (player[key] !== undefined) identity[key] = player[key];
  if (player.marketValueSource) for (const key of ["marketValue", "marketValueEur", "marketValueAsOf", "marketValueSource"]) identity[key] = player[key];
  const born = Date.parse(player.birthDate || "");
  if (Number.isFinite(born)) identity.age = Math.floor((Date.now() - born) / (365.2425 * 86400000));
  return { ...identity, sourceUrl: player.sourceUrl || SOURCE_URL, officialIdentity: true, ...evidence };
}

module.exports = { withOfficialSquadEvidence, LEAGUE, SOURCE_NAME, SOURCE_URL, buildTffSeasonIndex, tffSeasonFor };
