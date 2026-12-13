/**
 * EDİTORYAL SONUÇLAR — YAYINLANMIŞ MAÇ SONU KÖŞE YAZILARINDAN SKOR.
 *
 * Ücretli sağlayıcı kapalıyken (services/externalSources.js) Avrupa kupası ve
 * yabancı lig maçlarının sonucu sitede yalnızca editoryal kayıtta durur:
 * kaynak gösterilerek yayımlanmış maç sonu köşe yazısında
 * (data/columns.json). Bu modül o kaydı maç kaydına çevirir; YENİ bir iddia
 * kurmaz, sitenin zaten yayımladığı skoru yapılandırır.
 *
 * İKİ YOL
 *   1. Açık kayıt: köşe yazısı `match` alanı taşıyorsa
 *      ({ homeTeam, awayTeam, kickoff, league, score: { home, away } })
 *      doğrudan kullanılır. Maç sonu yazısı yayımlanırken doldurulması önerilir.
 *   2. Başlık eşleşmesi: başlıkta TEK bir skor ("Lille 2-4 Galatasaray") ve
 *      bilinen bir fikstürün İKİ takım adı birlikte geçiyorsa, fikstür yazının
 *      yayımından önceki 4 gün içindeyse sonuç o fikstüre bağlanır. Birden çok
 *      fikstür eşleşirse (belirsiz) hiçbiri bağlanmaz.
 *
 * Maç önü yazıları skor taşımaz ve eşleşmez. Skor kipi (ev-deplasman sırası)
 * başlıktaki ad sırasından okunur; ters sırada yazılmışsa çevrilir.
 */
const { normalizeText } = require("../api/_utils");
const { sameClub } = require("./superLigTeams.js");

/** Alt yaş / kadın takımı: köşe yazısı A takımı maçını anlatır. */
const NON_SENIOR_RE = /\b(u1[5-9]|u2[0-3]|women|kad[ıi]n|w)\b/i;

const WINDOW_BEFORE_MS = 4 * 24 * 60 * 60 * 1000;
const WINDOW_AFTER_MS = 3 * 60 * 60 * 1000;
const GENERIC_TOKENS = new Set(["fc", "fk", "sk", "cf", "ac", "as", "sc", "kv", "cp", "jk", "afc", "ssc", "spor", "kulubu", "sportif", "faaliyetler", "a", "s", "k", "de", "club", "calcio"]);
const SCORE_RE = /(?:^|[^\d])(\d{1,2})\s*[-–]\s*(\d{1,2})(?![\d])/g;

function norm(value) {
  return ` ${normalizeText(value).replace(/[^a-z0-9]+/g, " ").trim()} `;
}

/** Bir takımın başlıkta aranacak yazımları (uzundan kısaya). */
function teamKeys(name) {
  const full = normalizeText(name).replace(/[^a-z0-9]+/g, " ").trim();
  if (!full) return [];
  const tokens = full.split(" ");
  const meaningful = tokens.filter((token) => !GENERIC_TOKENS.has(token) && !/^\d+$/.test(token));
  const keys = new Set([full]);
  if (meaningful.length) keys.add(meaningful.join(" "));
  if (meaningful.length && meaningful[0].length >= 4) keys.add(meaningful[0]);
  return [...keys].sort((left, right) => right.length - left.length);
}

/** Takım adının başlıktaki ilk konumu; yoksa -1. */
function teamPosition(title, name) {
  for (const key of teamKeys(name)) {
    const index = title.indexOf(` ${key} `);
    if (index >= 0) return index;
  }
  return -1;
}

function singleScore(text) {
  const found = [];
  let match;
  SCORE_RE.lastIndex = 0;
  while ((match = SCORE_RE.exec(text))) found.push({ a: Number(match[1]), b: Number(match[2]), index: match.index });
  const distinct = new Set(found.map((row) => `${row.a}-${row.b}`));
  return distinct.size === 1 ? found[0] : null;
}

function columnDateMs(column) {
  const ms = Date.parse(column && column.date);
  return Number.isFinite(ms) ? ms : null;
}

function columnPath(column) {
  return `kose-yazilari/${column.slug}.html`;
}

function explicitRecord(column) {
  const match = column && column.match;
  if (!match || !match.homeTeam || !match.awayTeam || !match.kickoff || !match.score) return null;
  const home = Number(match.score.home);
  const away = Number(match.score.away);
  if (!Number.isInteger(home) || !Number.isInteger(away)) return null;
  return {
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    kickoff: match.kickoff,
    league: match.league || match.competition || "",
    competitionId: match.competitionId || null,
    status: "FINISHED",
    score: { home, away, halftimeHome: null, halftimeAway: null },
    source: "column",
    columnSlug: column.slug,
    columnPath: columnPath(column),
    fetchedAt: column.date || null
  };
}

/**
 * @param {Array} columns   data/columns.json → columns
 * @param {Array} fixtures  bilinen fikstürler ({ homeTeam, awayTeam, kickoff, league })
 * @returns {Array} FINISHED maç kayıtları (kaynak: köşe yazısı)
 */
function columnResults(columns, fixtures) {
  const out = [];
  const pool = (Array.isArray(fixtures) ? fixtures : []).filter((row) => row && row.homeTeam && row.awayTeam &&
    Number.isFinite(Date.parse(row.kickoff)) && !NON_SENIOR_RE.test(`${row.homeTeam} ${row.awayTeam}`));
  for (const column of Array.isArray(columns) ? columns : []) {
    if (!column || column.status !== "published" || !column.slug) continue;
    const explicit = explicitRecord(column);
    if (explicit) {
      out.push(explicit);
      continue;
    }
    const published = columnDateMs(column);
    if (published === null) continue;
    // Başlık ve SEO başlığı ayrı ayrı denenir; ikisinde de TEK skor aranır.
    for (const raw of [column.seoTitle, column.title]) {
      if (!raw) continue;
      const title = norm(raw);
      const score = singleScore(normalizeText(raw));
      if (!score) continue;
      const hits = [];
      for (const fixture of pool) {
        const kickoff = Date.parse(fixture.kickoff);
        if (kickoff > published + WINDOW_AFTER_MS || kickoff < published - WINDOW_BEFORE_MS) continue;
        const homeAt = teamPosition(title, fixture.homeTeam);
        const awayAt = teamPosition(title, fixture.awayTeam);
        if (homeAt < 0 || awayAt < 0 || homeAt === awayAt) continue;
        hits.push({ fixture, homeAt, awayAt });
      }
      // Aynı maç birden çok kaynakta (sicil, takvim, TFF) farklı yazımla
      // bulunabilir: aynı gün + aynı iki kulüp tek aday sayılır.
      const unique = [];
      for (const hit of hits) {
        const day = String(hit.fixture.kickoff).slice(0, 10);
        const same = unique.some((other) => String(other.fixture.kickoff).slice(0, 10) === day &&
          sameClub(other.fixture.homeTeam, hit.fixture.homeTeam) && sameClub(other.fixture.awayTeam, hit.fixture.awayTeam));
        if (!same) unique.push(hit);
      }
      if (unique.length !== 1) continue;
      const { fixture, homeAt, awayAt } = unique[0];
      // Skor, başlıkta önce yazılan takımın skoruyla başlar — ama yalnızca
      // skor İKİ AD ARASINDAYSA ("Lille 2-4 Galatasaray"). Adlardan sonra
      // gelen skor ("Trabzonspor Göztepe maçı … (0-1)") ev-deplasman
      // sırasıyla da yazılmış olabilir; yön belirsizdir, yalnızca
      // beraberlikte kabul edilir.
      const scoreAt = title.indexOf(` ${score.a} ${score.b} `);
      const between = scoreAt > Math.min(homeAt, awayAt) && scoreAt < Math.max(homeAt, awayAt);
      if (!between && score.a !== score.b) continue;
      const homeFirst = homeAt < awayAt;
      out.push({
        homeTeam: fixture.homeTeam,
        awayTeam: fixture.awayTeam,
        kickoff: fixture.kickoff,
        league: fixture.league || fixture.competition || "",
        competitionId: fixture.competitionId || null,
        status: "FINISHED",
        score: { home: homeFirst ? score.a : score.b, away: homeFirst ? score.b : score.a, halftimeHome: null, halftimeAway: null },
        source: "column",
        columnSlug: column.slug,
        columnPath: columnPath(column),
        fetchedAt: column.date || null
      });
      break;
    }
  }
  return out;
}

module.exports = { columnResults, teamKeys };
