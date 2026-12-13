/**
 * LİG SİMÜLATÖRÜ — LİG KAYITLARI VE VERİ OKUYUCULARI.
 *
 * Simülatör yalnızca depoda zaten bulunan dosyalardan beslenir; hiçbir
 * ağ isteği atmaz, yeni veri çekmez. Her lig bir kayıttır: sayfa adresi,
 * eşitlik kural seti, bölgeler ve `load(root)` okuyucusu. Yeni lig eklemek =
 * buraya yeni bir kayıt + o ligin tam sezon fikstürünü okuyan bir `load`.
 *
 * Süper Lig okuyucusu:
 *   • Fikstür, oynanmış maç skorları: data/super-lig-fixtures.json (TFF;
 *     resmî fikstür ve sonuç listesi, official-data iş akışı tazeler).
 *   • Takım adı/sayfa adresi ve puan silme cezası: data/teams.json.
 *   Çift devreli lig bütünlüğü (her ikili tam iki kez, ev/deplasman) ve
 *   skor geçerliliği doğrulanır; tutmazsa simülasyon basılmaz.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { sameClub } = require("../../services/superLigTeams.js");
const { superLigTeamPages } = require("../../services/superLigTeamPages.js");
const core = require("../../services/leagueSimulator.js");

function readJson(root, file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  } catch {
    return fallback;
  }
}

const isGoal = (n) => Number.isInteger(n) && n >= 0 && n <= 30;

/** Görünen kısa adlar (sitedeki takım sayfası etiketleriyle aynı). */
const SUPER_LIG_DISPLAY = { genclerbirligi: "Gençlerbirliği", erzurumspor: "Erzurumspor" };

export function loadSuperLig(root) {
  const file = readJson(root, "data/super-lig-fixtures.json", null);
  if (!file || !Array.isArray(file.rounds) || !file.rounds.length) return { ok: false, reason: "fikstür kaydı yok" };
  const allTeams = readJson(root, "data/teams.json", []).filter((team) => team.isCurrentSuperLigTeam);
  if (allTeams.length < 4) return { ok: false, reason: "takım kaydı yok" };
  const slugs = new Map(superLigTeamPages({ root, teams: allTeams }).map((entry) => [String(entry.id), entry.slug]));

  const cache = new Map();
  const teamOf = (name) => {
    if (!cache.has(name)) {
      const hits = allTeams.filter((team) => sameClub(team.name, name));
      cache.set(name, hits.length === 1 ? hits[0] : null);
    }
    return cache.get(name);
  };

  const matches = [];
  for (const round of file.rounds) {
    for (const match of round.matches || []) {
      const home = teamOf(match.homeTeam);
      const away = teamOf(match.awayTeam);
      if (!home || !away || home === away) return { ok: false, reason: `takım eşleşmedi: ${match.homeTeam} - ${match.awayTeam}` };
      const score = match.score || {};
      const finished = match.status === "FINISHED";
      if (finished && !(isGoal(score.home) && isGoal(score.away))) return { ok: false, reason: `skor eksik: ${match.id}` };
      matches.push({
        id: String(match.id),
        round: Number(round.round),
        home: String(home.id),
        away: String(away.id),
        kickoff: match.fixtureStatus === "confirmed-date" && match.kickoff ? match.kickoff : null,
        finished,
        homeGoals: finished ? score.home : null,
        awayGoals: finished ? score.away : null
      });
    }
  }

  const teamIds = [...new Set(matches.flatMap((m) => [m.home, m.away]))];
  const n = teamIds.length;
  if (matches.length !== n * (n - 1)) return { ok: false, reason: `maç sayısı ${matches.length}, beklenen ${n * (n - 1)}` };
  const pairs = new Set(matches.map((m) => `${m.home}>${m.away}`));
  if (pairs.size !== matches.length) return { ok: false, reason: "aynı eşleşme iki kez var" };

  // Sezonun sabit sırası: hafta, sonra maç kimliği. Paylaşım linki bu sıraya dayanır.
  matches.sort((a, b) => a.round - b.round || a.id.localeCompare(b.id));
  matches.forEach((m, g) => { m.g = g; });

  // Resmî tablo (data/teams.json) ile TFF sonuçlarından hesaplanan tablo
  // aynı maç sayısındaysa puan silme cezası ve resmî sıra oradan okunur.
  const computed = core.rankTable(
    teamIds.map((id) => ({ id, name: id })),
    matches.filter((m) => m.finished),
    { tiebreak: "tff", legs: 2 }
  );
  const byId = new Map(allTeams.map((team) => [String(team.id), team]));
  const teams = teamIds.map((id) => {
    const record = byId.get(id);
    const calc = computed.find((row) => row.id === id);
    const aligned = record && Number(record.played) === calc.played && Number(record.won) === calc.won && Number(record.drawn) === calc.drawn;
    const deduction = aligned ? Math.max(0, calc.won * 3 + calc.drawn - Number(record.points)) : 0;
    const slug = slugs.get(id) || id;
    return {
      key: id,
      id: slug,
      name: SUPER_LIG_DISPLAY[slug] || record?.name || id,
      officialRank: aligned && Number(record.rank) > 0 ? Number(record.rank) : calc.rank,
      deduction,
      aligned: Boolean(aligned)
    };
  });
  teams.sort((a, b) => a.officialRank - b.officialRank);
  const order = new Map(teams.map((team, i) => [team.key, i]));

  const rounds = file.rounds.map((round) => ({ round: Number(round.round), label: round.label || `${round.round}. Hafta`, dates: round.dateRange || "" }));
  const verifiedAt = file.freshness?.verifiedAt || file.lastVerifiedAt || null;
  return {
    ok: true,
    data: {
      season: file.season || null,
      verifiedAt,
      aligned: teams.every((team) => team.aligned),
      teams: teams.map(({ id, name, officialRank, deduction }) => ({ id, name, officialRank, deduction })),
      rounds,
      played: matches.filter((m) => m.finished).map((m) => [order.get(m.home), order.get(m.away), m.homeGoals, m.awayGoals]),
      fixtures: matches.filter((m) => !m.finished).map((m) => ({ id: m.id, g: m.g, round: m.round, home: order.get(m.home), away: order.get(m.away), kickoff: m.kickoff }))
    }
  };
}

export const SIMULATOR_LEAGUES = [
  {
    id: "super-lig",
    name: "Süper Lig",
    file: "super-lig-puan-durumu-simulatoru.html",
    standingsPage: "super-lig-puan-durumu.html",
    fixturePage: "super-lig-fikstur.html",
    tiebreak: "tff",
    legs: 2,
    zones: [
      { key: "champion", from: 1, to: 1, label: "Şampiyonluk" },
      { key: "europe", from: 2, to: 4, label: "Avrupa kupaları" },
      { key: "relegation", from: -3, to: -1, label: "Küme düşme" }
    ],
    load: loadSuperLig
  }
];
