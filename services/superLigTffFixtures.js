/**
 * SÜPER LİG FİKSTÜRÜ VE MAÇ SONUÇLARI — TFF KAYDINI DOSYAYA İŞLEYEN SAF KATMAN.
 *
 * Girdi: services/tffSource.js ayrıştırıcılarının çıktısı + mevcut
 * data/super-lig-fixtures.json. Çıktı: yeni belge YA DA "yazma" kararı.
 * Ağ çağrısı ve dosya yazımı yok (scripts/sync-super-lig-fixtures-tff.mjs yapar).
 *
 * KURALLAR
 *   1. HİÇBİR ŞEY TAHMİN EDİLMEZ. Bilinmeyen kulüp kimliği, eksik hafta,
 *      dosyadaki eşleşmeyle tutmayan maç → hiçbir şey yazılmaz.
 *   2. CANLI MAÇ KORUMASI. TFF sayfası maç sürerken ANLIK skoru gösteriyor.
 *      Başlama saatinin üzerinden LIVE_WINDOW_MS geçmeden skor "bitti" diye
 *      yazılmaz. Başlama saati bilinmeyen skorlu maç da yazılmaz.
 *   3. RESMÎ CETVEL DENETİMİ. Yazılacak sonuçlardan puan tablosu yeniden
 *      hesaplanır ve TFF'nin kendi cetveliyle (O/G/B/M/A/Y) karşılaştırılır.
 *      Tutmuyorsa yazılmaz. (Canlı maçı olan takımlar bu karşılaştırmanın
 *      dışında tutulur; cetvelde anlık skor vardır.)
 *   4. İKİNCİ KAYNAK. Depodaki bağımsız kayıtlarla (elle doğrulanmış maçlar,
 *      eski takvim kaydı) skorlar karşılaştırılır. Fark varsa RESMÎ KAYNAK
 *      (TFF) esas alınır ve fark rapora yazılır.
 */
const { SUPER_LIG_CLUBS_2026, matchDetailUrl, superLigPageUrl } = require("./tffSource.js");

const LIVE_WINDOW_MS = 150 * 60 * 1000;
const VALID_FOR_MS = 24 * 60 * 60 * 1000;
const KICKOFF_DRIFT_MS = 30 * 60 * 1000;
const EXPECTED_ROUNDS = 34;
const MATCHES_PER_ROUND = 9;
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

function teamKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** İkinci kaynakların yazımı → dosyadaki kanonik ad. */
const SECOND_SOURCE_ALIASES = new Map([
  ["genclerbirligi-s-k", "Gençlerbirliği"],
  ["istanbul-basaksehir", "Başakşehir"],
  ["rizespor", "Çaykur Rizespor"],
  ["corum", "Çorum FK"],
  ["amed", "Amed Sportif Faaliyetler"],
  ["amed-sf", "Amed Sportif Faaliyetler"],
  ["erzurumspor", "Erzurumspor FK"],
  ["gaziantep", "Gaziantep FK"]
]);

function canonicalKey(value) {
  const key = teamKey(value);
  const alias = SECOND_SOURCE_ALIASES.get(key);
  return alias ? teamKey(alias) : key;
}

function pairKey(home, away) {
  return `${canonicalKey(home)}|${canonicalKey(away)}`;
}

function istanbulParts(value) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    }).formatToParts(parsed).map((part) => [part.type, part.value])
  );
  if (parts.hour === "24") parts.hour = "00";
  return parts;
}

/** `+03:00` ofsetli ISO — scripts/refresh-freshness-ledger.mjs ile aynı biçim. */
function istanbulIso(value) {
  const parts = istanbulParts(value);
  return parts ? `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+03:00` : null;
}

/** "14 Ağustos 2026 Cuma 21:30" — scripts/sync-super-lig-fixture-dates.mjs ile aynı biçim. */
function dateLabelFor(kickoff) {
  const parts = istanbulParts(kickoff);
  if (!parts) return null;
  const weekday = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long" }).format(new Date(kickoff));
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year} ${weekday} ${parts.hour}:${parts.minute}`;
}

/** "27-30 Kasım 2026" / "30 Ekim - 2 Kasım 2026" / "20 Eylül 2026". */
function dateRangeFor(kickoffs) {
  const days = kickoffs.map(istanbulParts).filter(Boolean)
    .map((parts) => ({ key: `${parts.year}-${parts.month}-${parts.day}`, day: Number(parts.day), month: Number(parts.month), year: parts.year }))
    .sort((a, b) => a.key.localeCompare(b.key));
  if (!days.length) return null;
  const first = days[0];
  const last = days[days.length - 1];
  if (first.key === last.key) return `${first.day} ${MONTHS[first.month - 1]} ${first.year}`;
  if (first.month === last.month && first.year === last.year) return `${first.day}-${last.day} ${MONTHS[first.month - 1]} ${first.year}`;
  if (first.year === last.year) return `${first.day} ${MONTHS[first.month - 1]} - ${last.day} ${MONTHS[last.month - 1]} ${last.year}`;
  return `${first.day} ${MONTHS[first.month - 1]} ${first.year} - ${last.day} ${MONTHS[last.month - 1]} ${last.year}`;
}

function sameScore(a, b) {
  return Boolean(a) && Boolean(b) && Number(a.home) === Number(b.home) && Number(a.away) === Number(b.away);
}

function hasScore(score) {
  return Boolean(score) && Number.isFinite(Number(score.home)) && Number.isFinite(Number(score.away)) &&
    score.home !== null && score.away !== null;
}

/** Bitmiş maçlardan O/G/B/M/A/Y tablosu (kanonik ada göre). */
function tableFromResults(results) {
  const table = new Map();
  const row = (name) => {
    if (!table.has(name)) table.set(name, { played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 });
    return table.get(name);
  };
  for (const result of results) {
    const home = row(result.homeTeam);
    const away = row(result.awayTeam);
    home.played += 1; away.played += 1;
    home.goalsFor += result.score.home; home.goalsAgainst += result.score.away;
    away.goalsFor += result.score.away; away.goalsAgainst += result.score.home;
    if (result.score.home > result.score.away) { home.won += 1; away.lost += 1; }
    else if (result.score.home < result.score.away) { away.won += 1; home.lost += 1; }
    else { home.drawn += 1; away.drawn += 1; }
  }
  return table;
}

/**
 * Hangi haftaların haftalık sayfası (tarih/saat) istenmeli?
 * Skoru olup başlama saati bilinmeyen haftalar (sonuç yazabilmek için ŞART),
 * ardından ilk oynanmamış haftadan başlayarak yakın haftalar (TFF saat
 * atamalarını birkaç hafta önceden açıklıyor). `limit` üst sınırdır.
 */
function weeksToFetch({ fixtures, seasonList, knownWeeks = [], limit = 6 }) {
  const known = new Set(knownWeeks.map(Number));
  const existing = existingIndex(fixtures);
  const byRound = new Map();
  for (const match of seasonList) {
    if (!byRound.has(match.round)) byRound.set(match.round, []);
    byRound.get(match.round).push(match);
  }
  const rounds = [...byRound.keys()].sort((a, b) => a - b);
  const kickoffOf = (match) => {
    const home = SUPER_LIG_CLUBS_2026[match.homeClubId];
    const away = SUPER_LIG_CLUBS_2026[match.awayClubId];
    const found = existing.get(`${match.round}|${pairKey(home, away)}`);
    return found && found.kickoff;
  };
  const must = rounds.filter((round) => !known.has(round) && byRound.get(round).some((match) => match.score && !kickoffOf(match)));
  const firstOpen = rounds.find((round) => byRound.get(round).some((match) => !match.score)) || null;
  const near = firstOpen === null ? [] : rounds.filter((round) => round >= firstOpen - 1 && round <= firstOpen + 3 && !known.has(round));
  const backlog = rounds.filter((round) => firstOpen !== null && round < firstOpen && !known.has(round) && byRound.get(round).some((match) => !kickoffOf(match)));
  return [...new Set([...must, ...near, ...backlog])].slice(0, limit);
}

function existingIndex(fixtures) {
  const index = new Map();
  for (const round of (fixtures && fixtures.rounds) || []) {
    for (const match of round.matches || []) {
      index.set(`${round.round}|${pairKey(match.homeTeam, match.awayTeam)}`, match);
    }
  }
  return index;
}

/**
 * @param {Object} input
 * @param {Object} input.fixtures      Mevcut data/super-lig-fixtures.json
 * @param {Array}  input.seasonList    parseSeasonFixtureList çıktısı
 * @param {Array}  input.weekRows      parseWeekFixtures çıktılarının birleşimi
 * @param {Array}  input.standings     parseStandings çıktısı
 * @param {Array}  [input.secondSource] [{homeTeam, awayTeam, score, source}]
 * @param {number} [input.now]
 * @returns {{ok:boolean, problems:string[], doc:Object|null, summary:Object}}
 */
function buildFixtureUpdate({ fixtures, seasonList, weekRows = [], standings = [], secondSource = [], now = Date.now() }) {
  const problems = [];
  const summary = {
    tffMatches: seasonList.length, finished: 0, resultsWritten: 0, resultsCorrected: [], datesWritten: 0,
    kickoffChanges: [], liveWindow: [], scoreWithoutKickoff: [], crossCheck: null, standingsCheck: null
  };

  if (!fixtures || !Array.isArray(fixtures.rounds)) problems.push("mevcut fikstür dosyası okunamadı");
  const roundCounts = new Map();
  for (const match of seasonList) roundCounts.set(match.round, (roundCounts.get(match.round) || 0) + 1);
  if (roundCounts.size !== EXPECTED_ROUNDS) problems.push(`TFF listesinde ${roundCounts.size} hafta var, beklenen ${EXPECTED_ROUNDS}`);
  for (const [round, count] of roundCounts) {
    if (count !== MATCHES_PER_ROUND) problems.push(`${round}. haftada ${count} maç var, beklenen ${MATCHES_PER_ROUND}`);
  }
  const unknownClubs = [...new Set(seasonList.flatMap((match) => [match.homeClubId, match.awayClubId]))].filter((id) => !SUPER_LIG_CLUBS_2026[id]);
  if (unknownClubs.length) problems.push(`tanınmayan TFF kulüp kimliği: ${unknownClubs.join(", ")}`);
  if (standings.length !== Object.keys(SUPER_LIG_CLUBS_2026).length) problems.push(`TFF cetvelinde ${standings.length} satır var, beklenen 18`);
  if (problems.length) return { ok: false, problems, doc: null, summary };

  const weekById = new Map(weekRows.map((row) => [String(row.tffMatchId), row]));
  const existing = existingIndex(fixtures);
  const nowIso = new Date(now).toISOString();
  const updates = new Map();
  const finishedResults = [];
  const liveTeams = new Set();

  for (const tff of seasonList) {
    const homeTeam = SUPER_LIG_CLUBS_2026[tff.homeClubId];
    const awayTeam = SUPER_LIG_CLUBS_2026[tff.awayClubId];
    const key = `${tff.round}|${pairKey(homeTeam, awayTeam)}`;
    const current = existing.get(key);
    if (!current) {
      problems.push(`${tff.round}. hafta ${homeTeam} - ${awayTeam} dosyadaki eşleşmelerde yok`);
      continue;
    }
    const week = weekById.get(String(tff.tffMatchId));
    const next = { ...current, tffMatchId: String(tff.tffMatchId), sourceUrl: matchDetailUrl(tff.tffMatchId) };

    // Oynanmış bir maçta TFF bazen FİİLÎ başlama dakikasını gösteriyor
    // (21:30 yerine 21:33). Bu bir program değişikliği değil; yayımlanmış
    // başlama saati (sayfadaki tarih, yapısal veri) korunur.
    const startedLate = Boolean(week && week.kickoff && current.kickoff) &&
      Date.parse(current.kickoff) < now &&
      Math.abs(Date.parse(current.kickoff) - Date.parse(week.kickoff)) <= KICKOFF_DRIFT_MS;
    if (week && week.kickoff && !startedLate) {
      if (current.kickoff && Date.parse(current.kickoff) !== Date.parse(week.kickoff)) {
        summary.kickoffChanges.push({ match: `${homeTeam} - ${awayTeam}`, round: tff.round, from: current.kickoff, to: week.kickoff });
      }
      if (!current.kickoff || Date.parse(current.kickoff) !== Date.parse(week.kickoff)) summary.datesWritten += 1;
      next.kickoff = week.kickoff;
      next.dateLabel = dateLabelFor(week.kickoff);
      next.fixtureStatus = "confirmed-date";
    }

    // Haftalık görünüm ile sezon listesi aynı maç için farklı skor veriyorsa
    // (sayfanın iki modülü farklı anda üretilmiş) maç bu koşuda yazılmaz.
    const score = tff.score;
    if (week && week.score && score && !sameScore(week.score, score)) {
      problems.push(`${homeTeam} - ${awayTeam}: TFF haftalık görünüm (${week.score.home}-${week.score.away}) ile fikstür listesi (${score.home}-${score.away}) tutmuyor`);
      continue;
    }

    if (score) {
      const kickoffMs = next.kickoff ? Date.parse(next.kickoff) : NaN;
      if (!Number.isFinite(kickoffMs)) {
        summary.scoreWithoutKickoff.push(`${tff.round}. hafta ${homeTeam} - ${awayTeam}`);
        liveTeams.add(homeTeam); liveTeams.add(awayTeam);
      } else if (now < kickoffMs + LIVE_WINDOW_MS) {
        summary.liveWindow.push(`${homeTeam} - ${awayTeam}`);
        liveTeams.add(homeTeam); liveTeams.add(awayTeam);
      } else {
        const hadResult = String(current.status || "").toUpperCase() === "FINISHED" && hasScore(current.score);
        if (hadResult && !sameScore(current.score, score)) {
          summary.resultsCorrected.push({ match: `${homeTeam} - ${awayTeam}`, round: tff.round, from: `${current.score.home}-${current.score.away}`, to: `${score.home}-${score.away}` });
        }
        if (!hadResult || !sameScore(current.score, score)) {
          summary.resultsWritten += 1;
          next.resultVerifiedAt = nowIso;
        }
        next.status = "FINISHED";
        next.score = { home: score.home, away: score.away };
        next.resultSource = "TFF";
        finishedResults.push({ round: tff.round, homeTeam, awayTeam, score: next.score });
      }
    } else if (String(current.status || "").toUpperCase() === "FINISHED" && hasScore(current.score)) {
      // TFF'de skor yok ama dosyada "bitti" yazıyor: resmî kayıt esas, ama
      // boş hücre bir "sonuç" değildir. Kayıt korunur ve denetime girer.
      finishedResults.push({ round: tff.round, homeTeam, awayTeam, score: current.score });
    }
    updates.set(key, next);
  }
  summary.finished = finishedResults.length;
  if (problems.length) return { ok: false, problems, doc: null, summary };

  // 3. Resmî cetvel denetimi.
  const computed = tableFromResults(finishedResults);
  const mismatches = [];
  let comparedTeams = 0;
  for (const official of standings) {
    const name = SUPER_LIG_CLUBS_2026[official.clubId];
    if (!name) { mismatches.push(`cetvelde tanınmayan kulüp: ${official.name}`); continue; }
    if (liveTeams.has(name)) continue;
    comparedTeams += 1;
    const mine = computed.get(name) || { played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 };
    for (const field of ["played", "won", "drawn", "lost", "goalsFor", "goalsAgainst"]) {
      if (mine[field] !== official[field]) mismatches.push(`${name}: ${field} hesaplanan ${mine[field]} ≠ TFF cetveli ${official[field]}`);
    }
  }
  summary.standingsCheck = { comparedTeams, skippedLiveTeams: liveTeams.size, mismatches };
  if (mismatches.length) {
    return { ok: false, problems: [`TFF sonuçları TFF puan cetveliyle tutmuyor: ${mismatches.slice(0, 4).join(" | ")}`], doc: null, summary };
  }

  // 4. İkinci kaynak karşılaştırması (TFF esas alınır; fark yalnızca raporlanır).
  const tffByPair = new Map(finishedResults.map((result) => [pairKey(result.homeTeam, result.awayTeam), result]));
  const crossMismatches = [];
  const seenPairs = new Set();
  let agreed = 0;
  for (const other of secondSource) {
    if (!other || !hasScore(other.score)) continue;
    const key = pairKey(other.homeTeam, other.awayTeam);
    const mine = tffByPair.get(key);
    if (!mine) continue;
    seenPairs.add(key);
    if (sameScore(mine.score, other.score)) agreed += 1;
    else crossMismatches.push({ match: `${mine.homeTeam} - ${mine.awayTeam}`, round: mine.round, tff: `${mine.score.home}-${mine.score.away}`, other: `${other.score.home}-${other.score.away}`, otherSource: other.source || "ikinci kaynak", used: "TFF" });
  }
  summary.crossCheck = {
    checkedAt: nowIso,
    secondSource: "Depodaki bağımsız kayıtlar (elle doğrulanmış maçlar ve önceki takvim kaydı)",
    compared: agreed + crossMismatches.length,
    agreed,
    notCovered: finishedResults.length - seenPairs.size,
    mismatches: crossMismatches,
    officialSourceWins: true
  };

  const rounds = fixtures.rounds.map((round) => {
    const matches = (round.matches || []).map((match) => updates.get(`${round.round}|${pairKey(match.homeTeam, match.awayTeam)}`) || match);
    const kickoffs = matches.map((match) => match.kickoff).filter(Boolean);
    const dateRange = kickoffs.length === matches.length && matches.length ? dateRangeFor(kickoffs) : round.dateRange;
    return { ...round, dateRange: dateRange || round.dateRange, matches };
  });

  const datedRounds = rounds.filter((round) => round.matches.length && round.matches.every((match) => match.kickoff)).map((round) => round.round);
  const lastDatedRound = datedRounds.length ? Math.max(...datedRounds) : 0;
  const playedRounds = rounds.filter((round) => round.matches.length && round.matches.every((match) => match.status === "FINISHED")).length;
  const stamp = istanbulIso(now);
  const sourceUrl = superLigPageUrl();
  const doc = {
    ...fixtures,
    lastVerifiedAt: nowIso,
    fixtureStatus: lastDatedRound >= EXPECTED_ROUNDS ? "confirmed" : "partially-confirmed",
    freshness: {
      source: "Türkiye Futbol Federasyonu — Süper Lig fikstür ve sonuç listesi",
      provider: "TFF",
      sourceUrl,
      fetchedAt: stamp,
      verifiedAt: stamp,
      validUntil: istanbulIso(now + VALID_FOR_MS),
      status: "verified",
      confidence: "high",
      isFallback: false
    },
    resultsSummary: { finishedMatches: finishedResults.length, playedRounds, lastDatedRound },
    crossCheck: summary.crossCheck,
    rounds,
    watchList: (fixtures.watchList || []).map((item) => {
      if (item.label === "Onaylı eşleşmeler") return { ...item, value: `${rounds.length} hafta` };
      if (item.label === "Tarih ve saat") return { ...item, value: lastDatedRound ? `${lastDatedRound}. haftaya kadar açıklandı` : "TFF ataması bekleniyor" };
      return item;
    })
  };
  return { ok: true, problems: [], doc, summary };
}

module.exports = {
  LIVE_WINDOW_MS,
  VALID_FOR_MS,
  buildFixtureUpdate,
  canonicalKey,
  dateLabelFor,
  dateRangeFor,
  istanbulIso,
  pairKey,
  tableFromResults,
  weeksToFetch
};
