#!/usr/bin/env node
/**
 * DÜNYA YILDIZLARI — AYLIK SEÇİM.
 *
 * Kapsamdaki altı ligin (Premier Lig, La Liga, Serie A, Bundesliga, Ligue 1,
 * Süper Lig) gol ve asist listelerinden en etkili 50 oyuncuyu seçer ve
 * config/world-stars.json'a yazar. Ayda bir koşar
 * (.github/workflows/world-stars.yml), elle de koşturulabilir:
 *
 *   node scripts/select-world-stars.mjs            # kuru koşu, farkı yazar
 *   node scripts/select-world-stars.mjs --apply    # config dosyasını yazar
 *
 * PUAN (yalnız gerçek veri):
 *   gol × 1  +  asist × 0,75
 *   + büyük kulüp yıldızı ise +3 (liste config içinde: criteria.bigClubs)
 *   + Search Console'da adı aranıyorsa gösterim payına göre en fazla +6
 *     (data/search-demand/search-console-report.json; bağlı değilse 0)
 *
 * DENGE: her ligden en az `criteria.minPerLeague` oyuncu; kalan kontenjan
 * puan sırasıyla dolar. Aday havuzu yalnızca lig listelerinde satırı olan
 * oyunculardır: sezon istatistiği olmayan oyuncu için sayfa açılmaz.
 *
 * KORUNAN ALANLAR: elle düzeltilmiş `name`, `aliases`, `position`,
 * `nationality` alanları mevcut kayıttan aynen taşınır (sağlayıcı listesi
 * adı "E. Haaland" gibi kısaltılmış verir). `locked: true` kayıt puanı ne
 * olursa olsun listede kalır.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { CONFIG_PATH, HISTORY_POSITION, LEAGUES, fold, slugify } = require("../services/worldStars.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(root, rel), "utf8")); } catch { return fallback; }
};

const DEFAULT_CRITERIA = {
  size: 50,
  minPerLeague: 6,
  goalWeight: 1,
  assistWeight: 0.75,
  bigClubBonus: 3,
  searchBonusMax: 6,
  bigClubs: [
    "Manchester City", "Liverpool", "Arsenal", "Chelsea", "Manchester United", "Tottenham",
    "Real Madrid", "Barcelona", "Atletico Madrid",
    "Inter", "AC Milan", "Juventus", "Napoli", "AS Roma",
    "Bayern München", "Borussia Dortmund", "Bayer Leverkusen", "RB Leipzig",
    "Paris Saint Germain", "Marseille", "Monaco", "Lyon",
    "Galatasaray", "Fenerbahçe", "Beşiktaş", "Trabzonspor"
  ]
};

const isAbbreviated = (name) => /^[A-ZÇĞİÖŞÜ]\.\s/.test(String(name || "").trim());

/** Sağlayıcı kimliği → oyuncu-maç geçmişindeki ad biçimleri ve mevki sayımı. */
function historyFacts(history) {
  const facts = new Map();
  for (const row of history.rows || []) {
    const id = String(row.providerPlayerId || "");
    if (!id) continue;
    const f = facts.get(id) || { names: new Set(), positions: {}, nations: new Set() };
    if (row.name) f.names.add(String(row.name).replace(/\s+/g, " ").trim());
    const pos = HISTORY_POSITION[row.position];
    if (pos) f.positions[pos] = (f.positions[pos] || 0) + 1;
    facts.set(id, f);
  }
  return facts;
}

/**
 * Kısaltılmış adı ("M. Olise") şut verisindeki tam adla ("Michael Olise")
 * çözer: baş harf + soyadı eşleşmeli ve eşleşme TEK olmalı.
 */
function understatNames(understat) {
  const names = new Set();
  const matches = (understat && understat.matches) || [];
  for (const m of Array.isArray(matches) ? matches : Object.values(matches)) {
    for (const shot of m.shots || []) {
      if (shot.player) names.add(String(shot.player).trim());
      if (shot.assist) names.add(String(shot.assist).trim());
    }
  }
  return [...names];
}

function expandAbbreviated(shortName, pool) {
  const m = String(shortName || "").trim().match(/^([A-ZÇĞİÖŞÜ])\.\s+(.+)$/);
  if (!m) return null;
  const initial = fold(m[1]);
  const surname = fold(m[2]);
  const hits = pool.filter((n) => {
    const f = fold(n);
    return f.startsWith(initial) && (f.endsWith(` ${surname}`)) && !isAbbreviated(n);
  });
  return hits.length === 1 ? hits[0] : null;
}

function bestFullName(candidates) {
  const full = [...candidates].filter((n) => n && !isAbbreviated(n));
  full.sort((a, b) => b.length - a.length || a.localeCompare(b));
  return full[0] || null;
}

function topPosition(counts) {
  const entries = Object.entries(counts || {});
  if (!entries.length) return null;
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}

/** Search Console sorgularında adı geçen oyuncuya gösterim payı. */
function searchShare(report) {
  const rows = [
    ...((report && report.topImpressionQueries) || []),
    ...((report && report.topClickQueries) || [])
  ];
  const byQuery = new Map();
  for (const r of rows) byQuery.set(r.query, Math.max(byQuery.get(r.query) || 0, Number(r.impressions) || 0));
  const total = [...byQuery.values()].reduce((s, v) => s + v, 0);
  return { byQuery, total };
}

function searchImpressions(names, share) {
  if (!share.total) return 0;
  const needles = names.map(fold).filter((n) => n.length >= 5);
  let sum = 0;
  for (const [query, imp] of share.byQuery) {
    const q = fold(query);
    if (needles.some((n) => q.includes(n))) sum += imp;
  }
  return sum;
}

export function selectWorldStars({
  leaders = readJson("data/competition-leaders.json", { cache: {} }),
  history = readJson("data/player-match-history.json", { rows: [] }),
  players = readJson("data/players.json", []),
  searchReport = readJson("data/search-demand/search-console-report.json", null),
  understat = readJson("data/understat-shots.json", { matches: [] }),
  previous = readJson(path.relative(root, CONFIG_PATH), null),
  now = new Date()
} = {}) {
  const criteria = { ...DEFAULT_CRITERIA, ...((previous && previous.criteria) || {}) };
  const bigClubs = new Set(criteria.bigClubs.map(fold));
  const facts = historyFacts(history);
  const share = searchShare(searchReport);
  const shotNames = understatNames(understat);
  const nameOverrides = (previous && previous.nameOverrides) || {};
  const positionOverrides = (previous && previous.positionOverrides) || {};
  const prevById = new Map(((previous && previous.players) || []).map((p) => [String(p.providerId), p]));

  // Aday havuzu: altı ligin gol + asist listeleri.
  const pool = new Map();
  for (const [leagueId, league] of Object.entries(LEAGUES)) {
    for (const kind of ["topscorers", "assists"]) {
      const entry = (leaders.cache || {})[`${kind}:${league.providerId}:2026`];
      for (const row of (entry && entry.rows) || []) {
        const id = String(row.providerId || "");
        if (!id) continue;
        const c = pool.get(id) || { providerId: id, league: leagueId, shortName: row.name, team: row.team, goals: 0, assists: 0, goalRank: null, assistRank: null };
        c.goals = Math.max(c.goals, Number(row.goals) || 0);
        c.assists = Math.max(c.assists, Number(row.assists) || 0);
        if (kind === "topscorers") c.goalRank = row.rank; else c.assistRank = row.rank;
        pool.set(id, c);
      }
    }
  }

  const candidates = [...pool.values()].map((c) => {
    const prev = prevById.get(c.providerId) || null;
    const f = facts.get(c.providerId) || { names: new Set(), positions: {} };
    const record = players.find((p) => String(p.providerId || "") === c.providerId);
    const fullName = nameOverrides[c.providerId]
      || (prev && prev.name)
      || bestFullName([...f.names, record && record.fullName, record && record.name, c.shortName].filter(Boolean))
      || expandAbbreviated(c.shortName, shotNames)
      || c.shortName;
    const position = positionOverrides[c.providerId] || (prev && prev.position) || topPosition(f.positions);
    const impressions = searchImpressions([fullName, c.shortName], share);
    const searchBonus = share.total ? Math.min(criteria.searchBonusMax, (impressions / share.total) * 100) : 0;
    const bigClub = bigClubs.has(fold(c.team));
    const score = c.goals * criteria.goalWeight + c.assists * criteria.assistWeight + (bigClub ? criteria.bigClubBonus : 0) + searchBonus;
    return {
      ...c,
      name: fullName,
      position,
      bigClub,
      searchImpressions: impressions,
      score: Math.round(score * 100) / 100,
      locked: Boolean(prev && prev.locked),
      prev
    };
  })
    // Tam adı çözülemeyen (yalnızca "X. Soyad") ve mevkii bilinmeyen oyuncu
    // sayfa başlığı ve filtre için yetersiz: config'te elle düzeltilmedikçe alınmaz.
    .filter((c) => !isAbbreviated(c.name) && c.position);

  candidates.sort((a, b) => b.score - a.score || (a.goalRank || 99) - (b.goalRank || 99) || a.name.localeCompare(b.name));

  const chosen = new Map();
  for (const c of candidates.filter((x) => x.locked)) chosen.set(c.providerId, c);
  for (const leagueId of Object.keys(LEAGUES)) {
    const inLeague = candidates.filter((c) => c.league === leagueId);
    for (const c of inLeague) {
      if ([...chosen.values()].filter((x) => x.league === leagueId).length >= criteria.minPerLeague) break;
      chosen.set(c.providerId, c);
    }
  }
  for (const c of candidates) {
    if (chosen.size >= criteria.size) break;
    chosen.set(c.providerId, c);
  }

  const usedIds = new Set();
  const list = [...chosen.values()]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, criteria.size)
    .map((c) => {
      let id = (c.prev && c.prev.id) || slugify(c.name);
      if (usedIds.has(id)) id = `${id}-${slugify(c.team)}`;
      usedIds.add(id);
      const aliases = (c.prev && Array.isArray(c.prev.aliases)) ? c.prev.aliases : defaultAliases(c.name, c.shortName);
      return {
        id,
        name: c.name,
        shortName: c.shortName,
        aliases,
        providerId: c.providerId,
        league: c.league,
        team: c.team,
        position: c.position,
        ...(c.prev && c.prev.nationality ? { nationality: c.prev.nationality } : {}),
        ...(c.locked ? { locked: true } : {}),
        selection: {
          score: c.score,
          goals: c.goals,
          assists: c.assists,
          goalRank: c.goalRank,
          assistRank: c.assistRank,
          bigClub: c.bigClub,
          searchImpressions: c.searchImpressions
        }
      };
    });

  // KALICI ADRES: listeden düşen oyuncunun sayfası silinmez; `alumni`ye
  // taşınır, sayfası üretilmeye devam eder (merkez sayfada görünmez).
  const activeIds = new Set(list.map((p) => p.id));
  const alumniById = new Map();
  for (const p of [...((previous && previous.alumni) || []), ...((previous && previous.players) || [])]) {
    if (p && p.id && !activeIds.has(p.id)) {
      const { selection, ...rest } = p;
      alumniById.set(p.id, rest);
    }
  }

  const nextReview = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return {
    _comment: "Dünya Yıldızları listesi. scripts/select-world-stars.mjs ayda bir yeniden yazar (bkz. docs/world-stars.md). name/aliases/position/nationality elle düzeltilebilir ve korunur; locked:true kayıt listeden düşmez.",
    season: "2026-27",
    selectedAt: now.toISOString(),
    nextReviewAt: nextReview.toISOString().slice(0, 10),
    criteria: { ...criteria, searchConsole: share.total ? "connected" : "not-connected" },
    nameOverrides,
    positionOverrides,
    players: list,
    alumni: [...alumniById.values()]
  };
}

/** Otomatik bağlantı için güvenli ad biçimleri: tam ad + (kısaltma değilse) listedeki ad. */
function defaultAliases(name, shortName) {
  const out = [name];
  if (shortName && shortName !== name && !isAbbreviated(shortName) && shortName.length >= 6) out.push(shortName);
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const apply = process.argv.includes("--apply");
  const next = selectWorldStars();
  const prev = readJson(path.relative(root, CONFIG_PATH), { players: [] });
  const before = new Set((prev.players || []).map((p) => p.id));
  const after = new Set(next.players.map((p) => p.id));
  const added = [...after].filter((id) => !before.has(id));
  const removed = [...before].filter((id) => !after.has(id));
  const perLeague = Object.keys(LEAGUES).map((l) => `${l}:${next.players.filter((p) => p.league === l).length}`).join(" ");
  console.log(`[world-stars] ${next.players.length} oyuncu (${perLeague}); +${added.length} -${removed.length}; Search Console: ${next.criteria.searchConsole}`);
  if (added.length) console.log(`  eklenen: ${added.join(", ")}`);
  if (removed.length) console.log(`  çıkan: ${removed.join(", ")}`);
  if (apply) {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    console.log(`[world-stars] yazıldı: ${path.relative(root, CONFIG_PATH)}`);
  } else {
    console.log("[world-stars] kuru koşu (--apply ile yazılır)");
  }
}
