/**
 * SÜPER LİG GOL KRALLIĞI — TFF LİSTESİNİ data/league-leaders.json'A İŞLEYEN SAF KATMAN.
 *
 * TFF gol krallığı sayfası (services/tffSource.js → parseTopScorers) yalnızca
 * GOL yayımlar. Bu yüzden:
 *   • `topScorers` TFF'den yazılır; satırlarda asist/maç/dakika alanı YOKTUR
 *     (eski sağlayıcıdan kalan değerler taze golün yanında gösterilmez).
 *   • `topAssists` için ücretsiz ve kullanım koşulu uygun bir kaynak yok.
 *     Liste olduğu gibi korunur ama `assistsStatus` ile "güncellenmiyor"
 *     olarak işaretlenir; sayfalar "güncelleniyor" notunu ve listenin son
 *     güncellendiği zamanı gösterir. Asist TAHMİN EDİLMEZ.
 *
 * KURALLAR
 *   1. Tanınmayan kulüp, boş/kısa liste ya da azalan sırada olmayan gol
 *      sayıları → hiçbir şey yazılmaz.
 *   2. İKİNCİ KAYNAK (aynı resmî kurumun bağımsız kaydı): takım başına
 *      golcülerin toplamı, maç sonuçlarından (data/super-lig-fixtures.json)
 *      hesaplanan "attığı gol" sayısını AŞAMAZ (fark, rakibin kendi kalesine
 *      attığı gollerdir). Aşıyorsa liste ile sonuçlar çelişiyordur: yazılmaz.
 *      Ayrıca önceki kayıtla oyuncu bazında fark raporlanır; TFF esas alınır.
 *   3. Oyuncu eşleme tahmin değildir: aynı takımda TEK ve açık ad eşleşmesi
 *      varsa oyuncunun sitedeki kaydına bağlanır; yoksa satır bağlantısız,
 *      TFF'deki adıyla yayımlanır.
 */
const { SUPER_LIG_CLUBS_2026, superLigTopScorersUrl } = require("./tffSource.js");
const { compareNames, sameTeam } = require("./playerNameMatching.js");
const { istanbulIso, VALID_FOR_MS } = require("./superLigTffFixtures.js");

/** Sitedeki oyuncu/lider kayıtlarının kullandığı takım adı (data/teams.json). */
const SITE_TEAM_NAME = Object.freeze({
  "Gençlerbirliği": "Gençlerbirliği S.K.",
  "Çaykur Rizespor": "Rizespor",
  "Amed Sportif Faaliyetler": "Amed"
});

const MIN_ROWS = 20;
/** Listede en az bu kadar satır; son sıradakiyle aynı gol sayısındakiler de alınır. */
const BASE_ROWS = 20;
const MAX_ROWS = 40;

function siteTeamName(clubId) {
  const canonical = SUPER_LIG_CLUBS_2026[clubId];
  return canonical ? (SITE_TEAM_NAME[canonical] || canonical) : null;
}

function numericId(value) {
  return /^\d+$/.test(String(value || "")) ? String(value) : null;
}

/** Aynı takımda tek ve en güçlü ad eşleşmesi; belirsizse null. */
function uniqueMatch(name, team, pool, nameOf, teamOf) {
  const candidates = [];
  for (const item of pool) {
    if (!sameTeam(teamOf(item), team)) continue;
    const verdict = compareNames(name, nameOf(item));
    if (verdict) candidates.push({ item, strength: verdict.strength });
  }
  if (!candidates.length) return null;
  const top = Math.max(...candidates.map((entry) => entry.strength));
  const best = candidates.filter((entry) => entry.strength === top);
  return best.length === 1 ? best[0].item : null;
}

function goalsForByTeam(fixtures) {
  const totals = new Map();
  for (const round of (fixtures && fixtures.rounds) || []) {
    for (const match of round.matches || []) {
      if (String(match.status).toUpperCase() !== "FINISHED" || !match.score) continue;
      totals.set(match.homeTeam, (totals.get(match.homeTeam) || 0) + Number(match.score.home));
      totals.set(match.awayTeam, (totals.get(match.awayTeam) || 0) + Number(match.score.away));
    }
  }
  return totals;
}

/**
 * @param {Object} input
 * @param {Array}  input.rows       parseTopScorers çıktısı
 * @param {Object} input.previous   mevcut data/league-leaders.json
 * @param {Array}  input.players    data/players.json
 * @param {Object} [input.fixtures] data/super-lig-fixtures.json (ikinci kaynak denetimi)
 * @param {Object} [input.aliases]  data/tff-player-aliases.json → aliases (elle doğrulanmış eşlemeler)
 * @param {number} [input.now]
 */
function buildLeagueLeaders({ rows, previous = {}, players = [], fixtures = null, aliases = {}, now = Date.now() }) {
  const problems = [];
  const list = Array.isArray(rows) ? rows : [];
  if (list.length < MIN_ROWS) problems.push(`TFF gol krallığı listesinde ${list.length} satır var; en az ${MIN_ROWS} bekleniyor`);
  const unknown = [...new Set(list.map((row) => row.clubId))].filter((id) => !SUPER_LIG_CLUBS_2026[id]);
  if (unknown.length) problems.push(`tanınmayan TFF kulüp kimliği: ${unknown.join(", ")}`);
  list.forEach((row, index) => {
    if (!Number.isInteger(row.goals) || row.goals < 1) problems.push(`${row.name}: gol sayısı geçersiz`);
    if (index > 0 && row.goals > list[index - 1].goals) problems.push(`${row.name}: liste gol sayısına göre azalan sırada değil`);
  });
  if (problems.length) return { ok: false, problems, doc: null, summary: null };

  // 2. Maç sonuçlarıyla tutarlılık (takım başına golcü toplamı ≤ atılan gol).
  const consistency = { checked: false, teams: 0, ownGoalsImplied: 0, violations: [] };
  const fixtureTotals = fixtures ? goalsForByTeam(fixtures) : new Map();
  const fixturesFresh = fixtures && fixtures.freshness && fixtures.freshness.provider === "TFF" &&
    now - Date.parse(fixtures.lastVerifiedAt || "") < VALID_FOR_MS;
  if (fixturesFresh && fixtureTotals.size) {
    consistency.checked = true;
    const scorerTotals = new Map();
    for (const row of list) {
      const canonical = SUPER_LIG_CLUBS_2026[row.clubId];
      scorerTotals.set(canonical, (scorerTotals.get(canonical) || 0) + row.goals);
    }
    for (const [team, scored] of scorerTotals) {
      const goalsFor = fixtureTotals.get(team) || 0;
      consistency.teams += 1;
      if (scored > goalsFor) consistency.violations.push(`${team}: golcü toplamı ${scored} > maç sonuçlarındaki ${goalsFor}`);
      else consistency.ownGoalsImplied += goalsFor - scored;
    }
    if (consistency.violations.length) {
      return { ok: false, problems: [`TFF gol krallığı, TFF maç sonuçlarıyla tutmuyor: ${consistency.violations.slice(0, 4).join(" | ")}`], doc: null, summary: { consistency } };
    }
  }

  // Aynı oyuncu iki listede de olabilir; tek aday sayılması için tekilleştirilir.
  const seenPrevious = new Set();
  const previousRows = [].concat(previous.topScorers || [], previous.topAssists || []).filter((row) => {
    const key = String(row.providerId || row.slug || `${row.name}|${row.team}`);
    if (seenPrevious.has(key)) return false;
    seenPrevious.add(key);
    return true;
  });
  const differences = [];
  let linked = 0;
  // İlk 20 + 20. sıradakiyle aynı gol sayısına sahip olanlar: eşit gollü
  // oyuncular arasında alfabetik sıraya göre kesmek, eşitleri dışarıda bırakırdı.
  const cutoffGoals = list[Math.min(BASE_ROWS, list.length) - 1].goals;
  const selected = list.filter((row, index) => index < BASE_ROWS || row.goals === cutoffGoals).slice(0, MAX_ROWS);
  let comparedWithPrevious = 0;
  const topScorers = selected.map((row, index) => {
    const team = siteTeamName(row.clubId);
    // Sıra: elle doğrulanmış eşleme → önceki lider satırı (sitedeki kimliğe
    // zaten bağlanmış) → oyuncu deposu. Yer tutucu ("mock-") kayıtlar aday değildir.
    const alias = aliases[row.tffPlayerId] || null;
    const aliasPlayer = alias ? players.find((player) => player.id === alias.slug) : null;
    const before = (aliasPlayer && previousRows.find((item) => item.slug === aliasPlayer.id)) ||
      uniqueMatch(row.name, team, previousRows, (item) => item.name, (item) => item.team);
    const local = aliasPlayer ||
      (before && before.slug && players.find((player) => player.id === before.slug)) ||
      uniqueMatch(row.name, team, players.filter((player) => !/^mock-/.test(String(player.providerId || ""))), (item) => item.name, (item) => item.currentTeam || item.team);
    if (local) linked += 1;
    const beforeScorer = (local && (previous.topScorers || []).find((item) => item.slug && item.slug === local.id)) ||
      uniqueMatch(row.name, team, previous.topScorers || [], (item) => item.name, (item) => item.team);
    if (beforeScorer) comparedWithPrevious += 1;
    if (beforeScorer && Number(beforeScorer.goals) !== row.goals) {
      differences.push({ player: local ? local.name : row.name, team, tff: row.goals, previous: Number(beforeScorer.goals), used: "TFF" });
    }
    return {
      rank: index + 1,
      tffPlayerId: row.tffPlayerId,
      providerId: numericId(local && local.providerId) || numericId(before && before.providerId),
      slug: local ? local.id : null,
      // Bağlanamayan oyuncuda ad TFF'nin yazdığı gibi (büyük harf) kalır:
      // "I" harfinin i/ı karşılığını seçmek tahmin olurdu.
      name: local ? local.name : row.name,
      officialName: row.name,
      photo: (before && before.photo) || (local && local.photo) || null,
      team,
      teamLogo: (before && before.teamLogo) || null,
      goals: row.goals,
      source: "tff"
    };
  });

  const nowIso = new Date(now).toISOString();
  const stamp = istanbulIso(now);
  const hadAssistsStatus = previous.assistsStatus && previous.assistsStatus.updatedAt;
  const doc = {
    league: previous.league || { id: "203", name: "Süper Lig" },
    season: previous.season || "2026",
    generatedAt: nowIso,
    updatedAt: nowIso,
    source: "tff",
    sourceName: "TFF",
    sourceUrl: superLigTopScorersUrl(),
    freshness: {
      source: "Türkiye Futbol Federasyonu — Süper Lig gol krallığı",
      provider: "TFF",
      sourceUrl: superLigTopScorersUrl(),
      fetchedAt: stamp,
      verifiedAt: stamp,
      validUntil: istanbulIso(now + VALID_FOR_MS),
      status: "verified",
      confidence: "high",
      isFallback: false
    },
    topScorers,
    // Asist: kaynak yok. Liste dokunulmadan korunur, son güncellendiği an
    // (ilk geçişte: önceki dosyanın zaman damgası) kaybolmaz.
    topAssists: previous.topAssists || [],
    assistsStatus: {
      state: "no-source",
      updatedAt: hadAssistsStatus ? previous.assistsStatus.updatedAt : (previous.updatedAt || previous.generatedAt || null),
      note: "TFF asist yayımlamıyor; asist krallığı için ücretsiz ve kullanım koşulu uygun bir kaynak yok."
    },
    crossCheck: {
      checkedAt: nowIso,
      resultsConsistency: consistency,
      previousRecord: { compared: comparedWithPrevious, differences },
      officialSourceWins: true
    }
  };
  return { ok: true, problems: [], doc, summary: { rows: topScorers.length, linked, unlinked: topScorers.length - linked, differences, consistency } };
}

/** Zaman damgaları dışında liste değişti mi? */
function leadersMateriallyDifferent(previous, next) {
  const view = (doc) => JSON.stringify({
    source: doc && doc.source,
    scorers: ((doc && doc.topScorers) || []).map((row) => [row.tffPlayerId || row.providerId, row.slug, row.name, row.team, row.goals]),
    assists: ((doc && doc.topAssists) || []).map((row) => [row.providerId, row.name, row.assists]),
    assistsStatus: doc && doc.assistsStatus ? [doc.assistsStatus.state, doc.assistsStatus.updatedAt] : null
  });
  return view(previous) !== view(next);
}

module.exports = { BASE_ROWS, MAX_ROWS, MIN_ROWS, buildLeagueLeaders, goalsForByTeam, leadersMateriallyDifferent, siteTeamName };
