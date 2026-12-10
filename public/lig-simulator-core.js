/* ÜRETİLMİŞ DOSYA — kaynak: services/leagueSimulator.js. Elle düzenlemeyin;
   `node scripts/generate-league-simulator-pages.mjs` ile yeniden üretilir. */
/**
 * LİG SİMÜLATÖRÜ ÇEKİRDEĞİ — tablo hesabı, eşitlik kuralları, tahmin kodlama.
 *
 * Tarayıcıda ve Node'da aynı dosya çalışır (UMD). Tarayıcı kopyası
 * `scripts/generate-league-simulator-pages.mjs` ile `lig-simulator-core.js`
 * olarak üretilir; elle düzenlenmez.
 *
 * Lig bağımsızdır: her lig kendi kural setini (`tiebreak`) ve bölgelerini
 * (`zones`) yükte taşır. Şimdilik iki kural seti var:
 *
 *  "tff"      Futbol Müsabaka Talimatı md. 9 (Süper Lig statüsü ayrı sıra
 *             yazmadığı için yürürlükte):
 *               1. puan
 *               2. eşit puanlı takımlar arasındaki maçların puan cetveli
 *                  (puan → averaj → atılan gol). İki takımda bu, ikili
 *                  averajın kendisidir. Üç ve daha fazla takımda cetvel bir
 *                  kez kurulur; cetvelde yine eşit kalanlar için maçlara
 *                  TEKRAR bakılmaz. Deplasman golü üstünlük sağlamaz.
 *                  TFF puan cetveli bu ölçütü, eşit takımların birbiriyle
 *                  oynayacağı maçların HEPSİ tamamlandıktan sonra uygular;
 *                  tamamlanmadıysa doğrudan 3. adıma geçilir.
 *               3. genel averaj
 *               4. genel atılan gol
 *               5. (hükmen yenilgi / eleme maçı veriyle üretilemez) resmî
 *                  tablodaki mevcut sıra, sonra ad.
 *  "standard" puan → genel averaj → atılan gol → resmî sıra (sonraki ligler
 *             kendi kurallarıyla eklenene kadar genel geçer düzen).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FutbolRadarLeagueSimulator = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /** Hızlı seçimde sayılan skorlar: 1 → 1-0, X → 0-0, 2 → 0-1. */
  var QUICK_SCORES = { H: [1, 0], D: [0, 0], A: [0, 1] };
  var MAX_GOALS = 30;

  function toGoal(value) {
    if (value === null || value === undefined || value === "") return null;
    var n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= MAX_GOALS ? n : null;
  }

  /**
   * Seçim biçimleri: "H" | "D" | "A" (hızlı) ya da [ev, deplasman] (skor).
   * Dönüş: {home, away, result, exact} ya da geçersizse null.
   */
  function normalizePick(pick) {
    if (pick == null) return null;
    if (typeof pick === "string") {
      var preset = QUICK_SCORES[pick];
      return preset ? { home: preset[0], away: preset[1], result: pick, exact: false } : null;
    }
    if (Array.isArray(pick) && pick.length === 2) {
      var home = toGoal(pick[0]);
      var away = toGoal(pick[1]);
      if (home === null || away === null) return null;
      return { home: home, away: away, result: home > away ? "H" : home === away ? "D" : "A", exact: true };
    }
    return null;
  }

  function emptyRow(team) {
    return {
      id: String(team.id),
      name: team.name,
      officialRank: team.officialRank == null ? null : Number(team.officialRank),
      deduction: Number(team.deduction) || 0,
      played: 0, won: 0, drawn: 0, lost: 0,
      goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0,
      remaining: 0
    };
  }

  function addResult(row, scored, conceded) {
    row.played += 1;
    row.goalsFor += scored;
    row.goalsAgainst += conceded;
    if (scored > conceded) row.won += 1;
    else if (scored === conceded) row.drawn += 1;
    else row.lost += 1;
  }

  function finish(row) {
    row.goalDifference = row.goalsFor - row.goalsAgainst;
    row.points = row.won * 3 + row.drawn - row.deduction;
  }

  function nameCompare(a, b) {
    return String(a.name).localeCompare(String(b.name), "tr");
  }

  function fallbackCompare(a, b) {
    var ra = a.officialRank == null ? Infinity : a.officialRank;
    var rb = b.officialRank == null ? Infinity : b.officialRank;
    if (ra !== rb) return ra - rb;
    return nameCompare(a, b);
  }

  /** Grup içindeki maçlardan mini cetvel: id → {points, gd, gf, games}. */
  function miniTable(group, results) {
    var ids = {};
    group.forEach(function (row) { ids[row.id] = { points: 0, gd: 0, gf: 0, games: 0 }; });
    results.forEach(function (m) {
      var h = ids[m.home];
      var a = ids[m.away];
      if (!h || !a) return;
      h.games += 1; a.games += 1;
      h.gf += m.homeGoals; a.gf += m.awayGoals;
      h.gd += m.homeGoals - m.awayGoals; a.gd += m.awayGoals - m.homeGoals;
      if (m.homeGoals > m.awayGoals) h.points += 3;
      else if (m.homeGoals < m.awayGoals) a.points += 3;
      else { h.points += 1; a.points += 1; }
    });
    return ids;
  }

  /** Grubun birbiriyle oynayacağı maçların hepsi oynandı mı? */
  function mutualComplete(mini, groupSize, legs) {
    var need = (groupSize - 1) * legs;
    return Object.keys(mini).every(function (id) { return mini[id].games >= need; });
  }

  function overallKey(row) { return [row.goalDifference, row.goalsFor]; }

  function compareKeys(a, b) {
    for (var i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return b[i] - a[i];
    return 0;
  }

  /**
   * Eşit puanlı grubu sıralar. Her satıra `tiebreak` yazar:
   * "h2h" (kendi aralarındaki maçlar ayırdı), "overall" (genel averaj/gol),
   * "unresolved" (veriyle ayrılamadı; resmî sıra korunur).
   */
  function rankGroup(group, results, rule, legs) {
    if (group.length < 2) return group;
    var useH2H = false;
    var mini = null;
    if (rule === "tff") {
      mini = miniTable(group, results);
      useH2H = mutualComplete(mini, group.length, legs);
    }
    var keyOf = function (row) {
      var key = useH2H ? [mini[row.id].points, mini[row.id].gd, mini[row.id].gf] : [];
      return key.concat(overallKey(row));
    };
    var keys = {};
    group.forEach(function (row) { keys[row.id] = keyOf(row); });
    var sorted = group.slice().sort(function (a, b) { return compareKeys(keys[a.id], keys[b.id]) || fallbackCompare(a, b); });
    var h2hLen = useH2H ? 3 : 0;
    // Satırı komşularından ayıran en erken ölçüt etiket olur; tam eşi varsa
    // (sıralı dizide tam eş hep komşudur) "unresolved".
    var firstDiff = function (ka, kb) {
      var j = 0;
      while (j < ka.length && ka[j] === kb[j]) j += 1;
      return j === ka.length ? -1 : j;
    };
    sorted.forEach(function (row, i) {
      var levels = [sorted[i - 1], sorted[i + 1]].filter(Boolean).map(function (other) { return firstDiff(keys[row.id], keys[other.id]); });
      var level = levels.indexOf(-1) !== -1 ? -1 : Math.min.apply(null, levels);
      row.tiebreak = level === -1 ? "unresolved" : level < h2hLen ? "h2h" : "overall";
    });
    return sorted;
  }

  /**
   * Tablo: takımlar + oynanmış (gerçek ya da tahmini) maç sonuçları.
   * @param {Array} teams  [{id, name, officialRank, deduction}]
   * @param {Array} results [{home, away, homeGoals, awayGoals}]
   * @param {Object} options {tiebreak: "tff"|"standard", legs: 2}
   */
  function rankTable(teams, results, options) {
    var opts = options || {};
    var rule = opts.tiebreak === "tff" ? "tff" : "standard";
    var legs = Number(opts.legs) || 2;
    var byId = {};
    var rows = (teams || []).map(function (team) {
      var row = emptyRow(team);
      byId[row.id] = row;
      return row;
    });
    var valid = [];
    (results || []).forEach(function (m) {
      var home = byId[String(m.home)];
      var away = byId[String(m.away)];
      if (!home || !away || home === away) return;
      var hg = toGoal(m.homeGoals);
      var ag = toGoal(m.awayGoals);
      if (hg === null || ag === null) return;
      addResult(home, hg, ag);
      addResult(away, ag, hg);
      valid.push({ home: home.id, away: away.id, homeGoals: hg, awayGoals: ag });
    });
    rows.forEach(finish);
    var byPoints = {};
    rows.forEach(function (row) { (byPoints[row.points] = byPoints[row.points] || []).push(row); });
    var ordered = [];
    Object.keys(byPoints).map(Number).sort(function (a, b) { return b - a; }).forEach(function (points) {
      var group = byPoints[points];
      group.forEach(function (row) { row.tiebreak = null; row.tiedWith = group.length; });
      ordered = ordered.concat(rankGroup(group, valid, rule, legs));
    });
    ordered.forEach(function (row, i) { row.rank = i + 1; });
    return ordered;
  }

  /** Sıradan bölge anahtarı; bölgeler [{key, from, to}] (to negatifse sondan). */
  function zoneFor(rank, total, zones) {
    var list = zones || [];
    for (var i = 0; i < list.length; i += 1) {
      var z = list[i];
      var from = z.from < 0 ? total + z.from + 1 : z.from;
      var to = z.to < 0 ? total + z.to + 1 : z.to;
      if (rank >= from && rank <= to) return z.key;
    }
    return "";
  }

  /**
   * Yükle + seçimlerle simülasyon.
   * payload: {teams, played: [[homeIdx, awayIdx, hg, ag]], fixtures: [{id, home, away, ...}], tiebreak, legs, zones}
   *   (teams dizisinde home/away dizin; fixtures içinde de dizin)
   */
  function simulate(payload, picks) {
    var teams = payload.teams;
    var idAt = function (i) { return String(teams[i].id); };
    var results = (payload.played || []).map(function (m) {
      return { home: idAt(m[0]), away: idAt(m[1]), homeGoals: m[2], awayGoals: m[3] };
    });
    var applied = 0;
    var remaining = {};
    (payload.fixtures || []).forEach(function (f) {
      var pick = normalizePick(picks && picks[f.id]);
      if (!pick) {
        remaining[idAt(f.home)] = (remaining[idAt(f.home)] || 0) + 1;
        remaining[idAt(f.away)] = (remaining[idAt(f.away)] || 0) + 1;
        return;
      }
      applied += 1;
      results.push({ home: idAt(f.home), away: idAt(f.away), homeGoals: pick.home, awayGoals: pick.away });
    });
    var rows = rankTable(teams, results, { tiebreak: payload.tiebreak, legs: payload.legs });
    var total = rows.length;
    rows.forEach(function (row) {
      row.remaining = remaining[row.id] || 0;
      row.zone = zoneFor(row.rank, total, payload.zones);
      row.rankChange = row.officialRank == null ? 0 : row.officialRank - row.rank;
    });
    return { rows: rows, applied: applied, open: (payload.fixtures || []).length - applied };
  }

  /** Eşit puanlı grupları ve onları ayıran ölçütü okunur notlara çevirir. */
  function tieNotes(rows) {
    var notes = [];
    var i = 0;
    while (i < rows.length) {
      var j = i;
      while (j + 1 < rows.length && rows[j + 1].points === rows[i].points) j += 1;
      if (j > i) {
        var group = rows.slice(i, j + 1);
        var kinds = {};
        group.forEach(function (row) { kinds[row.tiebreak] = true; });
        notes.push({ points: rows[i].points, names: group.map(function (r) { return r.name; }), h2h: !!kinds.h2h, overall: !!kinds.overall, unresolved: !!kinds.unresolved });
      }
      i = j + 1;
    }
    return notes;
  }

  /* ---------------- Paylaşım linki kodlaması ----------------
   * Sezonun TÜM maçları sabit bir sıraya dizilir (hafta, sonra maç kimliği);
   * her kalan maçın bu sıradaki yeri `g`dir. Link, ilk kodlanan yerden
   * itibaren maç başına bir simge taşır:
   *   0 boş · 1 ev kazanır · 2 beraberlik · 3 deplasman kazanır
   *   4 + ev*7 + dep  (iki skor da 0-6 arasında)
   *   "." + iki simge (7-30 arası gol içeren skor)
   * Sonradan oynanan maçların simgesi açılışta yok sayılır, yani eski link
   * de gerçek sonuçlarla birlikte açılır. */
  var ALPHA = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-";
  var QUICK_CODES = { H: 1, D: 2, A: 3 };
  var QUICK_FROM = { 1: "H", 2: "D", 3: "A" };

  function symbolFor(pick) {
    var n = normalizePick(pick);
    if (!n) return ALPHA[0];
    if (!n.exact) return ALPHA[QUICK_CODES[n.result]];
    if (n.home <= 6 && n.away <= 6) return ALPHA[4 + n.home * 7 + n.away];
    return "." + ALPHA[n.home] + ALPHA[n.away];
  }

  /** fixtures: [{id, g}] — dönüş: "<başlangıç g, 36 tabanı>.<simgeler>" ya da "". */
  function encodePicks(fixtures, picks) {
    var list = (fixtures || []).slice().sort(function (a, b) { return a.g - b.g; });
    var picked = list.filter(function (f) { return normalizePick(picks && picks[f.id]); });
    if (!picked.length) return "";
    var start = picked[0].g;
    var end = picked[picked.length - 1].g;
    var byG = {};
    list.forEach(function (f) { byG[f.g] = f; });
    var out = "";
    for (var g = start; g <= end; g += 1) {
      var f = byG[g];
      out += f ? symbolFor(picks[f.id]) : ALPHA[0];
    }
    return start.toString(36) + "~" + out;
  }

  function decodePicks(fixtures, code) {
    var picks = {};
    var text = String(code || "");
    var sep = text.indexOf("~");
    if (sep < 1) return picks;
    var start = parseInt(text.slice(0, sep), 36);
    if (!(start >= 0)) return picks;
    var byG = {};
    (fixtures || []).forEach(function (f) { byG[f.g] = f; });
    var body = text.slice(sep + 1);
    var g = start;
    for (var i = 0; i < body.length; i += 1, g += 1) {
      var pick = null;
      if (body[i] === ".") {
        var h = ALPHA.indexOf(body[i + 1]);
        var a = ALPHA.indexOf(body[i + 2]);
        i += 2;
        if (h >= 0 && a >= 0) pick = normalizePick([h, a]) ? [h, a] : null;
      } else {
        var v = ALPHA.indexOf(body[i]);
        if (v >= 1 && v <= 3) pick = QUICK_FROM[v];
        else if (v >= 4 && v <= 52) pick = [Math.floor((v - 4) / 7), (v - 4) % 7];
      }
      if (pick && byG[g]) picks[byG[g].id] = pick;
    }
    return picks;
  }

  /* ---------------- Rastgele doldurma ----------------
   * Takımın bu sezonki maç başı attığı/yediği gole dayanan basit Poisson
   * örneklemi; olasılık tahmini değil, okunabilir "rastgele" skor üretir. */
  function poisson(lambda, rand) {
    var limit = Math.exp(-lambda);
    var k = 0;
    var p = rand();
    while (p > limit && k < 9) { k += 1; p *= rand(); }
    return Math.min(k, 6);
  }

  function randomScore(home, away, rand) {
    var r = rand || Math.random;
    var rate = function (row, key) { return row && row.played ? row[key] / row.played : 1.3; };
    var clamp = function (x) { return Math.max(0.35, Math.min(3.2, x)); };
    var lh = clamp(((rate(home, "goalsFor") + rate(away, "goalsAgainst")) / 2) * 1.12);
    var la = clamp(((rate(away, "goalsFor") + rate(home, "goalsAgainst")) / 2) * 0.9);
    return [poisson(lh, r), poisson(la, r)];
  }

  /* ---------------- Görünüm (sunucu ve tarayıcı aynı işaretlemeyi basar) ---------------- */
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; });
  }

  function kickoffLabel(iso) {
    if (!iso) return "Saat açıklanmadı";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  }

  /** Tek maç satırı. `f`: {id, home, away, kickoff}; names: dizin → ad. */
  function matchItemHtml(f, names, pick) {
    var res = normalizePick(pick);
    var exact = Array.isArray(pick) && res;
    var hn = esc(names[f.home]);
    var an = esc(names[f.away]);
    var btn = function (val, label, aria) {
      return '<button type="button" class="ls-pick" data-pick="' + val + '" aria-pressed="' + (res && res.result === val ? "true" : "false") + '" aria-label="' + aria + '">' + label + "</button>";
    };
    var input = function (side, name, value, placeholder) {
      return '<input class="ls-goal" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" data-goal="' + side + '" aria-label="' + name + ' golü" value="' + (value == null ? "" : value) + '" placeholder="' + placeholder + '">';
    };
    return '<li class="ls-match' + (res ? " is-set" : "") + '" data-id="' + esc(f.id) + '">' +
      '<span class="ls-team is-home">' + hn + "</span>" +
      '<span class="ls-score">' + input("home", hn, exact ? res.home : null, res ? res.home : "–") + '<span aria-hidden="true">:</span>' + input("away", an, exact ? res.away : null, res ? res.away : "–") + "</span>" +
      '<span class="ls-team is-away">' + an + "</span>" +
      '<span class="ls-picks" role="group" aria-label="' + hn + " – " + an + ' sonucu">' + btn("H", "1", hn + " kazanır") + btn("D", "X", "Beraberlik") + btn("A", "2", an + " kazanır") + "</span>" +
      '<small class="ls-kickoff">' + esc(kickoffLabel(f.kickoff)) + "</small></li>";
  }

  var ZONE_CLASS = { champion: " z-champion", europe: " z-europe", relegation: " z-relegation" };

  function signed(n) { return n > 0 ? "+" + n : String(n); }

  /** Tablo gövdesi satırları (simulate().rows). */
  function tableRowsHtml(rows) {
    return rows.map(function (r) {
      var move = r.rankChange > 0 ? '<i class="ls-up" title="' + r.rankChange + ' sıra yukarı">▲' + r.rankChange + "</i>"
        : r.rankChange < 0 ? '<i class="ls-down" title="' + (-r.rankChange) + ' sıra aşağı">▼' + (-r.rankChange) + "</i>" : "";
      return '<tr class="ls-row' + (ZONE_CLASS[r.zone] || "") + '"><td class="c-rank">' + r.rank + "</td>" +
        '<th scope="row" class="c-team"><span>' + esc(r.name) + "</span>" + move + "</th>" +
        "<td>" + r.played + '</td><td class="c-x">' + r.won + '</td><td class="c-x">' + r.drawn + '</td><td class="c-x">' + r.lost + "</td>" +
        "<td>" + r.goalsFor + '</td><td class="c-x">' + r.goalsAgainst + "</td><td>" + signed(r.goalDifference) + '</td><td class="c-pts">' + r.points + "</td></tr>";
    }).join("");
  }

  function tieNotesHtml(rows) {
    return tieNotes(rows).map(function (n) {
      var how = n.h2h && n.overall ? "önce kendi aralarındaki maçlar, sonra genel averaj"
        : n.h2h ? "kendi aralarındaki maçlar (ikili averaj)"
        : "genel averaj ve atılan gol";
      var text = esc(n.names.join(", ")) + " " + n.points + " puanda eşit; sıra " + how + " ile belirlendi";
      if (n.unresolved) text += ". Tamamen eşit kalanlarda güncel resmî sıra korundu (TFF bu durumda ek ölçüt ya da eleme maçı uygular)";
      return "<li>" + text + ".</li>";
    }).join("");
  }

  return {
    kickoffLabel: kickoffLabel,
    matchItemHtml: matchItemHtml,
    tableRowsHtml: tableRowsHtml,
    tieNotesHtml: tieNotesHtml,
    ALPHA: ALPHA,
    QUICK_SCORES: QUICK_SCORES,
    decodePicks: decodePicks,
    encodePicks: encodePicks,
    normalizePick: normalizePick,
    randomScore: randomScore,
    rankTable: rankTable,
    simulate: simulate,
    tieNotes: tieNotes,
    zoneFor: zoneFor
  };
});
