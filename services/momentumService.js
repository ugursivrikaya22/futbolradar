function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return min;
  }

  return Math.max(min, Math.min(max, number));
}

function normalizeFormResult(result) {
  const value = String(result && (result.result || result.label || result) || "").toLowerCase();
  if (["w", "win", "g", "galibiyet"].includes(value)) {
    return "W";
  }
  if (["d", "draw", "b", "beraberlik"].includes(value)) {
    return "D";
  }
  if (["l", "loss", "m", "maglubiyet", "mağlubiyet"].includes(value)) {
    return "L";
  }
  return "D";
}

function formPoints(form) {
  return form.reduce((sum, result) => {
    if (result === "W") {
      return sum + 3;
    }
    if (result === "D") {
      return sum + 1;
    }
    return sum;
  }, 0);
}

function numericAverage(value) {
  if (typeof value === "number") {
    return value;
  }

  const number = Number(String(value || "").replace("+", ""));
  return Number.isFinite(number) ? number : 0;
}

function inferTrend(form) {
  const early = form.slice(0, 2);
  const recent = form.slice(-2);
  const earlyPoints = formPoints(early);
  const recentPoints = formPoints(recent);
  if (recentPoints > earlyPoints) {
    return "up";
  }
  if (recentPoints < earlyPoints) {
    return "down";
  }
  return "stable";
}

function buildMomentumExplanation(momentum) {
  const parts = [`Son ${momentum.form.length} macta ${momentum.formPoints} puan`];
  if (momentum.goalDifference !== null) parts.push(`averaj ${momentum.goalDifference > 0 ? "+" : ""}${momentum.goalDifference}`);
  if (momentum.attackScore !== null) parts.push(`hucum skoru ${momentum.attackScore}`);
  if (momentum.defenseScore !== null) parts.push(`savunma skoru ${momentum.defenseScore}`);
  return `${parts.join(", ")}.`;
}

function measuredNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Maç kayıtlarından hücum/savunma etkisi — YALNIZCA ölçülmüş alanlarla.
 *
 * Eskiden alan yoksa `|| 0` ile sıfır sayılıyordu: momentum alanı taşımayan
 * maçlarda takım "hücum 0, savunma 100" alıyor ve bu uydurma değer skora
 * 15 puan ekliyordu. Artık hem kendi hem rakip değeri ölçülmüş maç yoksa
 * etki hiç hesaplanmaz (null) ve skora katılmaz.
 */
function teamMatchImpact(teamName, matches) {
  const measured = (Array.isArray(matches) ? matches : [])
    .filter((match) => match.homeTeam === teamName || match.awayTeam === teamName)
    .map((match) => {
      const isHome = match.homeTeam === teamName;
      const own = measuredNumber(isHome ? (match.homeMomentum ?? match.homeForm) : (match.awayMomentum ?? match.awayForm));
      const rival = measuredNumber(isHome ? (match.awayMomentum ?? match.awayForm) : (match.homeMomentum ?? match.homeForm));
      return own === null || rival === null ? null : { own, rival, isHome };
    })
    .filter(Boolean);

  if (!measured.length) {
    return { attack: null, defense: null, modifier: 0 };
  }

  const attack = measured.reduce((sum, item) => sum + item.own, 0) / measured.length;
  const defense = measured.reduce((sum, item) => sum + item.rival, 0) / measured.length;

  return {
    attack: clamp(Math.round(attack), 0, 100),
    defense: clamp(Math.round(100 - defense / 2), 0, 100),
    modifier: measured.some((item) => item.isHome) ? 6 : 0
  };
}

function measuredForm(team) {
  return (Array.isArray(team && team.form) ? team.form : [])
    .filter((item) => item !== null && item !== undefined && item !== "")
    .map(normalizeFormResult)
    .slice(-5);
}

/**
 * Momentum hesaplanabilir mi?
 *
 * Momentum artık YALNIZCA oynanmış maç sonuçlarından (son 5 maç formu)
 * türetilir. Sezon öncesi `momentum`/`formScore`/`attack`/`defense` alanları
 * ölçüm değildir; tek başlarına bir takımı tabloya sokamaz. Form yoksa
 * momentum üretilmez ve arayüz "Veri bekleniyor" gösterir.
 */
function hasMomentumInputs(team) {
  return measuredForm(team).length > 0;
}

/**
 * Takım momentumu (0-100), yalnızca ölçülmüş bileşenlerden:
 *   - Form (40): son en fazla 5 maçın puanı / oynanan maç × 3
 *   - Averaj (20): puan tablosundaki gol farkı (takım maç oynamışsa)
 *   - Hücum/savunma (15+15) ve iç saha (6): yalnızca maç kayıtlarında
 *     ölçülmüş momentum alanları varsa
 * Ölçülmemiş bileşen skora katılmaz; toplam, ölçülen bileşenlerin azami
 * değerine bölünerek 0-100'e ölçeklenir. Eksik maçlar "beraberlik" diye
 * doldurulmaz, eksik hücum/savunma 55 ya da sezon öncesi değer sayılmaz.
 */
function computeTeamMomentum(team, matches, standings) {
  const form = measuredForm(team);
  if (!form.length) return null;

  const points = formPoints(form);
  const maxPoints = form.length * 3;
  const standing = (Array.isArray(standings) ? standings : []).find((item) => {
    return (item.team || item.name) === (team.name || team.team);
  }) || team;
  const matchImpact = teamMatchImpact(team.name || team.team, matches);

  const played = measuredNumber(standing.played);
  const goalDifference = played && played > 0
    ? measuredNumber(standing.goalDifference ?? numericAverage(standing.average))
    : null;

  let total = 0;
  let max = 0;
  const formComponent = Math.round((points / maxPoints) * 40);
  total += formComponent;
  max += 40;
  if (goalDifference !== null) {
    total += clamp(Math.round((goalDifference + 15) / 30 * 20), 0, 20);
    max += 20;
  }
  const attackScore = matchImpact.attack;
  const defenseScore = matchImpact.defense;
  if (attackScore !== null && defenseScore !== null) {
    total += Math.round((attackScore / 100) * 15) + Math.round((defenseScore / 100) * 15) + matchImpact.modifier;
    max += 36;
  }
  const momentum = clamp(Math.round((total / max) * 100), 0, 100);

  const result = {
    id: team.id || team.name,
    rank: team.rank,
    team: team.name || team.team,
    momentum,
    score: momentum,
    trend: inferTrend(form),
    form,
    formScore: Number(((points / maxPoints) * 10).toFixed(1)),
    formPoints: points,
    formMatches: form.length,
    goalDifference,
    attackScore,
    defenseScore,
    goalSignal: attackScore === null ? null : attackScore >= 76 ? "Yuksek" : attackScore >= 62 ? "Orta" : "Dusuk",
    risk: defenseScore === null ? null : defenseScore < 60 ? "Yuksek" : defenseScore < 72 ? "Orta" : "Dusuk",
    homeAwayModifier: attackScore === null ? 0 : matchImpact.modifier,
    source: "computed"
  };

  return {
    ...result,
    explanation: buildMomentumExplanation(result)
  };
}

function computeLeagueMomentum(teams, matches, standings) {
  // Ölçümü olmayan takım momentum tablosuna girmez: uydurulmuş bir satır,
  // boş bir satırdan daha yanıltıcıdır.
  return (Array.isArray(teams) ? teams : [])
    .filter(hasMomentumInputs)
    .map((team) => computeTeamMomentum(team, matches, standings))
    .filter(Boolean)
    .sort((a, b) => Number(b.momentum || 0) - Number(a.momentum || 0))
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

module.exports = {
  buildMomentumExplanation,
  computeLeagueMomentum,
  hasMomentumInputs,
  computeTeamMomentum,
  normalizeFormResult
};
