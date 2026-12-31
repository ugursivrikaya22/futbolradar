/**
 * RESMÎ PUAN CETVELİ (TFF) → data/league-standings.json KAYDI.
 *
 * Süper Lig, Trendyol 1. Lig ve TFF 2. Lig tablolarının kaynağı TFF'nin
 * herkese açık puan cetveli sayfalarıdır (ücretsiz, anahtar gerektirmez).
 * Bu modül ağ isteği ATMAZ: yalnızca sayfa HTML'ini ayrıştırır, denetler ve
 * sitenin tablo kaydını kurar. İndirme işi scripts/sync-official-standings.mjs
 * içindedir.
 *
 * Denetim (biri bile tutmazsa tablo YAZILMAZ, mevcut kayıt kalır):
 *   - takım sayısı yapılandırmadaki sayı, sıra numaraları 1..N;
 *   - her satırda G+B+M = O ve A−Y = AV;
 *   - P ≤ 3G+B (eksiği yalnızca puan silme cezası olabilir);
 *   - her kulüp data/official-standings-sources.json'da tanımlı
 *     (tanınmayan bir kulüp adını tahminle eşlemek yanlış takım sayfasına
 *     bağlanmak demektir).
 */

const SOURCE = "tff";

function decodeEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

/**
 * TFF puan cetveli tablosunu (grvACetvel) satırlara çevirir. Sütun sırası
 * sayfadaki gibidir: O, G, B, M, A, Y, AV, P.
 * @returns {Array<{rank:number, clubId:string, tffName:string, played:number, won:number, drawn:number, lost:number, goalsFor:number, goalsAgainst:number, goalDifference:number, points:number}>}
 */
function parseTffStandings(html) {
  const text = String(html || "");
  const rows = [];
  const rowRe = /grvACetvel_ctl\d+_lnkTakim"[^>]*?kulupID=(\d+)"[^>]*>\s*(\d+)\.\s*([^<]+?)\s*<\/a>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = rowRe.exec(text))) {
    const [, clubId, rank, name, rest] = match;
    const cells = [...rest.matchAll(/<span[^>]*grvACetvel_ctl\d+_\w+"[^>]*>\s*(-?\d+)\s*<\/span>/gi)].map((cell) => Number(cell[1]));
    if (cells.length < 8) continue;
    const [played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points] = cells;
    rows.push({ rank: Number(rank), clubId, tffName: decodeEntities(name).trim(), played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points });
  }
  return rows;
}

function validateRows(rows, config) {
  const problems = [];
  const expected = Number(config && config.expectedTeams) || null;
  if (!rows.length) problems.push("tablo bulunamadı (sayfa biçimi değişmiş olabilir)");
  if (expected && rows.length !== expected) problems.push(`takım sayısı ${expected} değil: ${rows.length}`);
  const ranks = rows.map((row) => row.rank);
  if (rows.length && (new Set(ranks).size !== rows.length || Math.min(...ranks) !== 1 || Math.max(...ranks) !== rows.length)) {
    problems.push(`sıra numaraları 1..${rows.length} değil`);
  }
  const clubs = (config && config.clubs) || {};
  for (const row of rows) {
    const label = row.tffName || row.clubId;
    if (row.won + row.drawn + row.lost !== row.played) problems.push(`${label}: G+B+M ≠ O`);
    if (row.goalsFor - row.goalsAgainst !== row.goalDifference) problems.push(`${label}: A−Y ≠ AV`);
    if (row.points > row.won * 3 + row.drawn) problems.push(`${label}: P > 3G+B`);
    if (!clubs[row.clubId]) problems.push(`${label} (kulupID ${row.clubId}) data/official-standings-sources.json'da tanımlı değil`);
  }
  return problems;
}

/**
 * Ayrıştırılmış satırlardan league-standings.json kaydını kurar.
 * Arma adresi ve form dizisi önceki kayıttan (aynı takım kimliği) taşınır;
 * form yalnızca oynanan maç sayısı değişmediyse korunur — aksi hâlde eski
 * form yeni tablonun yanında yanlış olurdu.
 */
function buildOfficialEntry(rows, config, previous, fetchedAt) {
  const problems = validateRows(rows, config);
  if (problems.length) return { problems, entry: null };
  const previousById = new Map(((previous && previous.table) || []).map((row) => [String(row.providerId || row.id), row]));
  const table = rows.slice().sort((a, b) => a.rank - b.rank).map((row) => {
    const club = config.clubs[row.clubId];
    const teamId = String(club.teamId);
    const prev = previousById.get(teamId) || {};
    const keepForm = Array.isArray(prev.form) && Number(prev.played) === row.played;
    return {
      id: teamId,
      providerId: teamId,
      rank: row.rank,
      team: club.name,
      name: club.name,
      logo: prev.logo || null,
      league: config.league,
      played: row.played,
      won: row.won,
      drawn: row.drawn,
      lost: row.lost,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      goalDifference: row.goalDifference,
      points: row.points,
      // TFF cetvelinde eksik puan yalnızca puan silme cezası olabilir
      // (validateRows P ≤ 3G+B'yi zaten denetler); tutarlılık denetimi
      // (standingsIntegrity) cezayı bu alandan okur.
      ...(row.won * 3 + row.drawn - row.points > 0 ? { pointDeduction: row.won * 3 + row.drawn - row.points } : {}),
      average: row.goalDifference,
      form: keepForm ? prev.form : [],
      season: (previous && previous.season) || null,
      source: SOURCE,
      sourceClubId: row.clubId,
      fetchedAt,
      dataStatus: "official",
      resource: "standings"
    };
  });
  return {
    problems: [],
    entry: {
      league: config.league,
      season: (previous && previous.season) || null,
      updatedAt: fetchedAt,
      source: SOURCE,
      sourceUrl: config.url,
      table
    }
  };
}

/** Puan sütunları aynı mı? (yalnızca damga değiştiyse "tablo değişmedi") */
function sameTable(a, b) {
  const pick = (entry) => ((entry && entry.table) || []).map((row) => [row.rank, row.providerId || row.id, row.played, row.won, row.drawn, row.lost, row.goalsFor, row.goalsAgainst, row.points].join(":")).join("|");
  return pick(a) === pick(b);
}

module.exports = { SOURCE, buildOfficialEntry, parseTffStandings, sameTable, validateRows };
