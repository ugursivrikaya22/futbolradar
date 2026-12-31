/**
 * MAÇ ÖNÜ ANALİZİ — /mac-onu-analiz/<slug> (TR), /en/match-preview/<enSlug> (EN)
 *
 * KURAL: kapsamdaki HER maçın maç önü analizi yayında olur. Kapsam:
 * Süper Lig, Premier Lig, La Liga, Serie A, Bundesliga, Ligue 1, Şampiyonlar
 * Ligi, Avrupa Ligi, Konferans Ligi (`PREVIEW_COMPETITIONS`).
 *
 * Sayfa, kalıcı maç sicilindeki (data/match-seo-pages.json) slug'ı kullanır;
 * maç sayfası ile analiz aynı slug'ı paylaşır ve birbirine bağlanır.
 *
 * VERİ EKSİKSE SAYFA YİNE YAYINLANIR. Her bölüm yalnızca verisi varsa
 * basılır; boş bölüm "açıklanmadı" yazısıyla değil, hiç çizilmeyerek
 * gizlenir. Uydurma bilgi yok: saat, stat, kanal, puan, form, sakat-cezalı
 * ve muhtemel 11 yalnızca kayıtlardan gelir. Yorum paragrafı da yalnızca
 * sayfadaki doğrulanmış sayılardan kurulur.
 *
 * VERİ KAYNAĞI HİÇBİR YERDE GÖRÜNMEZ: sayfada sağlayıcı/kaynak adı yazılmaz.
 *
 * Bu modül SAF: dosya okumaz/yazmaz. Veri `scripts/generate-match-seo-pages.mjs`
 * içinde toplanır (maç sayfasıyla aynı yardımcılar) ve buraya model olarak
 * verilir. Saatlik denetim (`scripts/audit-match-previews.mjs`) aynı
 * kapsam/aşama kurallarını buradan okur.
 */

export const PREVIEW_COMPETITIONS = Object.freeze([
  "super-lig",
  "premier-league",
  "la-liga",
  "serie-a",
  "bundesliga",
  "ligue-1",
  "sampiyonlar-ligi",
  "avrupa-ligi",
  "konferans-ligi"
]);

/** UEFA lig aşaması (36 takım): ilk 8 son 16'ya, 9-24 play-off'a. */
export const UEFA_LEAGUE_PHASE = new Set(["sampiyonlar-ligi", "avrupa-ligi", "konferans-ligi"]);

/** Yorum cümlesindeki "...'de" eki yarışma adına göre sabit (ek üretimi tahmin edilmez). */
const COMPETITION_LOCATIVE_TR = Object.freeze({
  "super-lig": "Süper Lig'de",
  "premier-league": "Premier Lig'de",
  "la-liga": "La Liga'da",
  "serie-a": "Serie A'da",
  "bundesliga": "Bundesliga'da",
  "ligue-1": "Ligue 1'de",
  "sampiyonlar-ligi": "Şampiyonlar Ligi'nde",
  "avrupa-ligi": "Avrupa Ligi'nde",
  "konferans-ligi": "Konferans Ligi'nde"
});

export const PREVIEW_DIR_TR = "mac-onu-analiz";
export const PREVIEW_DIR_EN = "en/match-preview";
export const DOMAIN = "https://www.futbolradar.com";

/** Maça bu kadar kala analiz "son durum" aşamasına geçer (sakat-cezalı, muhtemel 11). */
export const FINAL_UPDATE_MS = 3 * 60 * 60 * 1000;
/** Saatlik denetimin taradığı pencere. */
export const AUDIT_WINDOW_MS = 48 * 60 * 60 * 1000;

export function isPreviewCompetition(competitionId) {
  return PREVIEW_COMPETITIONS.includes(String(competitionId || ""));
}

export function isPreviewEntry(entry) {
  return Boolean(entry && entry.slug && entry.enSlug && entry.homeTeam && entry.awayTeam && entry.kickoff && isPreviewCompetition(entry.competitionId));
}

export const previewPathTr = (slug) => `${PREVIEW_DIR_TR}/${slug}.html`;
export const previewPathEn = (enSlug) => `${PREVIEW_DIR_EN}/${enSlug}.html`;
export const previewUrlTr = (slug) => `${DOMAIN}/${PREVIEW_DIR_TR}/${slug}`;
export const previewUrlEn = (enSlug) => `${DOMAIN}/${PREVIEW_DIR_EN}/${enSlug}`;

/**
 * AŞAMA — sayfa hangi bilgiyle yayında olmalı?
 *
 *   early   maça 3 saatten fazla var (saat, puan durumu, form, ikili rekabet)
 *   final   maça 3 saat ya da daha az kaldı; sakat-cezalı ve muhtemel 11 ile
 *           yeniden üretilir
 *   frozen  maç başladı/bitti/ertelendi: son maç öncesi hâli korunur
 */
export function previewPhase(entry, state, nowMs) {
  if (state !== "pre" && state !== "tbd") return "frozen";
  // Saat kesinleşmedi: kayıttaki saat yer tutucu, "3 saat kala" sayılamaz.
  if (state === "tbd") return "early";
  const kickoff = Date.parse(entry && entry.kickoff);
  if (!Number.isFinite(kickoff)) return "early";
  return kickoff - nowMs <= FINAL_UPDATE_MS ? "final" : "early";
}

/** Sayfadaki aşama damgası (denetim bunu okur). */
export function readPhaseFromHtml(html) {
  const found = String(html || "").match(/data-preview-phase="([a-z]+)"/);
  return found ? found[1] : null;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function fmt(value, locale, options) {
  const parsed = new Date(String(value || ""));
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "tr-TR", { timeZone: "Europe/Istanbul", ...options }).format(parsed);
}
const longDate = (value, locale) => fmt(value, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDate = (value, locale) => fmt(value, locale, { day: "numeric", month: "long", year: "numeric" });
const clock = (value) => fmt(value, "tr", { hour: "2-digit", minute: "2-digit", hour12: false });
/** Saat yalnızca kesinleşmişse basılır (`timeConfirmed: false` → yer tutucu). */
const hasTime = (model) => Boolean(model.kickoff) && model.timeConfirmed !== false;

/* ------------------------------------------------------------------ */
/* BAŞLIKLAR                                                            */
/* ------------------------------------------------------------------ */

export function previewTitles(model, locale, disambiguate = false) {
  const home = model.names[locale].home;
  const away = model.names[locale].away;
  const suffix = disambiguate ? ` (${shortDate(model.kickoff, locale)})` : "";
  if (locale === "en") {
    const title = `${home} vs ${away} preview: kick-off time, where to watch${suffix}`;
    const when = model.kickoff ? `${longDate(model.kickoff, "en")}${hasTime(model) ? `, ${clock(model.kickoff)} Turkey time` : ""}` : "";
    const description = [
      `${home} vs ${away} preview${model.competitionName.en ? ` (${model.competitionName.en})` : ""}.`,
      when ? `Kick-off: ${when}${model.channel ? `, live on ${model.channel}` : ""}.` : "",
      (model.prediction ? "Prediction, standings" : "Standings") + ", last five matches, home and away form, goal trends, head-to-head" + (model.absences ? ", injuries and suspensions" : "") + (model.lineups ? ", probable line-ups" : "") + "."
    ].filter(Boolean).join(" ");
    return { title, h1: `${home} vs ${away} preview`, description };
  }
  const title = `${home} – ${away} maç önü analizi: saat kaçta, hangi kanalda?${suffix}`;
  const when = model.kickoff ? `${longDate(model.kickoff, "tr")}${hasTime(model) ? `, saat ${clock(model.kickoff).replace(":", ".")} (TSİ)` : ""}` : "";
  const description = [
    `${home} – ${away} maç önü analizi${model.competitionName.tr ? ` (${model.competitionName.tr})` : ""}.`,
    when ? `Maç ${when}${model.channel ? `, yayın: ${model.channel}` : ""}.` : "",
    (model.prediction ? "Tahmin, puan durumu" : "Puan durumu") + ", son 5 maç formu, iç saha-deplasman formu, gol eğilimleri, aralarındaki son maçlar" + (model.absences ? ", sakat ve cezalılar" : "") + (model.lineups ? ", muhtemel 11'ler" : "") + "."
  ].filter(Boolean).join(" ");
  return { title, h1: `${home} – ${away} maç önü analizi`, description };
}

/* ------------------------------------------------------------------ */
/* BÖLÜMLER                                                             */
/* ------------------------------------------------------------------ */

const T = {
  tr: {
    home: "Ana Sayfa", calendar: "Maç takvimi", info: "Maç bilgileri", kickoff: "Maç saati (TSİ)",
    date: "Tarih", venue: "Stadyum", referee: "Hakem", channel: "Yayın kanalı", competition: "Organizasyon",
    standings: "Puan durumundaki yerleri", standingsImpact: "Maçın sıralamaya etkisi",
    rank: "Sıra", played: "O", points: "P", gd: "AV", form: "Son 5 maç formu", scored: "Attığı gol", conceded: "Yediği gol",
    h2h: "Aralarındaki son maçlar", absences: "Sakat ve cezalı oyuncular", lineups: "Muhtemel 11'ler",
    officialLineups: "İlk 11'ler", injured: "Sakat", suspended: "Cezalı", doubtful: "Şüpheli",
    story: "Maçın hikâyesi", matchPage: "Maç sayfası: canlı skor, kadrolar ve sonuç", matchPageShort: "Maç sayfası",
    phaseFinal: "Bu analiz maça 3 saat kala sakat-cezalı ve muhtemel 11 bilgileriyle güncellendi.",
    phaseEarly: "Sakat-cezalı ve muhtemel 11 bilgileri maça 3 saat kala güncellenir.",
    phaseFrozen: "Maç başladı; aşağıdaki bilgiler maç öncesi hâlidir. Canlı skor ve sonuç maç sayfasında.",
    noneListed: "Bildirilmiş eksik yok", related: "İlgili sayfalar", fullTable: "Puan durumunun tamamı",
    W: "G", D: "B", L: "M", formationLabel: "Diziliş", out: "Kadroda yok",
    keyPoints: "Maçın öne çıkan başlıkları",
    venueForm: "İç saha ve deplasman formu", atHome: (name) => `${name} · iç sahada son maçlar`, onRoad: (name) => `${name} · deplasmanda son maçlar`,
    trends: "Gol eğilimleri (son 5 maç)", trendRows: { gf: "Maç başı attığı gol", ga: "Maç başı yediği gol", over25: "2,5 üst biten maç", btts: "Karşılıklı gol olan maç", cleanSheets: "Gol yemeden bitirdiği maç" },
    trendsNote: "Sayılar takımların son 5 resmî maçının skorlarından hesaplandı; geçmiş sıklıktır, tahmin değildir.",
    scorers: "Takımların golcüleri", scorersNote: (league) => `Sayılar bu sezonun ${league} gol ve asistleridir.`, goals: "gol", assists: "asist",
    prediction: "FutbolRadar tahmini", draw: "Beraberlik", xg: "Model beklenen gol", over25: "2,5 üst ihtimali", btts: "Karşılıklı gol ihtimali",
    predictionNote: "Yüzdeler FutbolRadar modelinin form, iç saha-deplasman performansı, gol ortalamaları ve geçmiş karşılaşmalardan yaptığı maç öncesi hesabıdır; kesin sonuç ya da bahis önerisi değildir."
  },
  en: {
    home: "Home", calendar: "Match calendar", info: "Match information", kickoff: "Kick-off (Turkey time)",
    date: "Date", venue: "Stadium", referee: "Referee", channel: "TV channel (Turkey)", competition: "Competition",
    standings: "League positions", standingsImpact: "What is at stake in the table",
    rank: "Pos", played: "P", points: "Pts", gd: "GD", form: "Last five matches", scored: "Goals scored", conceded: "Goals conceded",
    h2h: "Recent head-to-head", absences: "Injuries and suspensions", lineups: "Probable line-ups",
    officialLineups: "Starting line-ups", injured: "Injured", suspended: "Suspended", doubtful: "Doubtful",
    story: "The story of the match", matchPage: "Match page: live score, line-ups and result", matchPageShort: "Match page",
    phaseFinal: "This preview was updated three hours before kick-off with injuries, suspensions and probable line-ups.",
    phaseEarly: "Injuries, suspensions and probable line-ups are updated three hours before kick-off.",
    phaseFrozen: "The match has started; the information below is the pre-match picture. Live score and result are on the match page.",
    noneListed: "No reported absences", related: "Related pages", fullTable: "Full standings",
    W: "W", D: "D", L: "L", formationLabel: "Formation", out: "Not in squad",
    keyPoints: "Key talking points",
    venueForm: "Home and away form", atHome: (name) => `${name} · recent home matches`, onRoad: (name) => `${name} · recent away matches`,
    trends: "Goal trends (last five matches)", trendRows: { gf: "Goals scored per match", ga: "Goals conceded per match", over25: "Matches with over 2.5 goals", btts: "Matches where both teams scored", cleanSheets: "Clean sheets" },
    trendsNote: "Calculated from the scores of each side's last five competitive matches; these are historical frequencies, not predictions.",
    scorers: "Top scorers", scorersNote: (league) => `Goals and assists in this season's ${league}.`, goals: "goals", assists: "assists",
    prediction: "FutbolRadar prediction", draw: "Draw", xg: "Model expected goals", over25: "Chance of over 2.5 goals", btts: "Chance both teams score",
    predictionNote: "The percentages are FutbolRadar's pre-match model estimate from form, home and away performance, scoring averages and previous meetings; they are not a certain outcome or betting advice."
  }
};

function infoSection(model, locale) {
  const t = T[locale];
  const rows = [
    model.kickoff ? [t.date, longDate(model.kickoff, locale)] : null,
    hasTime(model) ? [t.kickoff, clock(model.kickoff)] : null,
    model.competitionName[locale] ? [t.competition, model.competitionName[locale] + (model.roundLabel[locale] ? ` · ${model.roundLabel[locale]}` : "")] : null,
    model.venue[locale] ? [t.venue, model.venue[locale]] : null,
    model.referee ? [t.referee, model.referee] : null
  ].filter(Boolean);
  const channelBox = model.channel
    ? `<article class="card mpa-channel" data-preview-channel><span class="eyebrow">${escapeHtml(t.channel)}</span><strong>${escapeHtml(model.channel)}</strong></article>`
    : "";
  return `<section class="msp-section mpa-info" id="mac-bilgileri"><h2 class="msp-section-title">${escapeHtml(t.info)}</h2><div class="mpa-info-grid"><article class="card"><dl class="mpa-dl">${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl></article>${channelBox}</div></section>`;
}

function standingsRow(row, name) {
  return `<tr><td>${escapeHtml(row.rank)}</td><th scope="row">${escapeHtml(name)}</th><td>${escapeHtml(row.played)}</td><td>${escapeHtml(row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference)}</td><td><b>${escapeHtml(row.points)}</b></td></tr>`;
}

/**
 * Sıralamaya etki: yalnızca tablodaki sayılardan. "En iyi ihtimalle" ifadesi
 * bilinçli: eşit puanda averaj ve diğer maçlar sırayı belirler.
 */
export function standingsImpactLines(model, locale) {
  const s = model.standings;
  if (!s || !s.home || !s.away) return [];
  const names = model.names[locale];
  const lines = [];
  const gap = s.home.points - s.away.points;
  const others = (teamRow) => s.table.filter((row) => row !== teamRow.raw);
  const bestRankAfter = (teamRow, gained) => {
    const newPoints = teamRow.points + gained;
    return 1 + others(teamRow).filter((row) => Number(row.points) > newPoints).length;
  };
  if (locale === "en") {
    if (gap === 0) lines.push(`Both sides are level on ${s.home.points} points.`);
    else lines.push(`${gap > 0 ? names.home : names.away} lead by ${Math.abs(gap)} point${Math.abs(gap) === 1 ? "" : "s"} (${s.home.rank}. vs ${s.away.rank}.).`);
  } else if (gap === 0) lines.push(`İki takım da ${s.home.points} puanda, eşit durumda.`);
  else lines.push(`${gap > 0 ? names.home : names.away}, rakibinin ${Math.abs(gap)} puan önünde (${s.home.rank}. ve ${s.away.rank}. sıra).`);
  for (const side of ["home", "away"]) {
    const row = s[side];
    const name = names[side];
    const best = bestRankAfter(row, 3);
    const newPoints = row.points + 3;
    if (locale === "en") {
      lines.push(best < row.rank
        ? `A ${name} win takes them to ${newPoints} points and, at best, up to ${best}. place.`
        : `A ${name} win takes them to ${newPoints} points${row.rank === 1 ? " and strengthens their lead at the top" : ""}.`);
    } else {
      lines.push(best < row.rank
        ? `${name} kazanırsa ${newPoints} puana yükselir ve en iyi ihtimalle ${best}. sıraya çıkabilir.`
        : `${name} kazanırsa ${newPoints} puana yükselir${row.rank === 1 ? " ve liderliğini sağlamlaştırır" : ""}.`);
    }
  }
  if (s.uefaLeaguePhase) {
    lines.push(locale === "en"
      ? "League phase: the top eight go straight to the round of 16; 9th to 24th enter the knockout play-offs."
      : "Lig aşamasında ilk 8 doğrudan son 16'ya kalır; 9-24. sıradakiler play-off oynar.");
  }
  return lines;
}

function standingsSection(model, locale) {
  const s = model.standings;
  if (!s || (!s.home && !s.away)) return "";
  const t = T[locale];
  const names = model.names[locale];
  const rows = [s.home ? { row: s.home, name: names.home } : null, s.away ? { row: s.away, name: names.away } : null]
    .filter(Boolean).sort((a, b) => a.row.rank - b.row.rank);
  const impact = standingsImpactLines(model, locale);
  return `<section class="msp-section mpa-standings" id="puan-durumu"><h2 class="msp-section-title">${escapeHtml(t.standings)}</h2><article class="card"><table class="mpa-table"><thead><tr><th scope="col">${t.rank}</th><th scope="col"></th><th scope="col">${t.played}</th><th scope="col">${t.gd}</th><th scope="col">${t.points}</th></tr></thead><tbody>${rows.map((r) => standingsRow(r.row, r.name)).join("")}</tbody></table>${model.links.standings ? `<p class="mpa-more"><a href="${escapeHtml(model.links.standings)}">${escapeHtml(t.fullTable)}</a></p>` : ""}</article>${impact.length ? `<article class="card"><h3>${escapeHtml(t.standingsImpact)}</h3><ul class="mpa-list">${impact.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul></article>` : ""}</section>`;
}

export function formTotals(rows) {
  return rows.reduce((acc, row) => {
    acc[row.result] = (acc[row.result] || 0) + 1;
    acc.gf += Number(row.goalsFor) || 0;
    acc.ga += Number(row.goalsAgainst) || 0;
    return acc;
  }, { W: 0, D: 0, L: 0, gf: 0, ga: 0 });
}

function formCard(rows, name, locale) {
  const t = T[locale];
  if (!rows || !rows.length) return "";
  const totals = formTotals(rows);
  const cls = { W: "win", D: "draw", L: "loss" };
  return `<article class="card mpa-form"><h3>${escapeHtml(name)}</h3><div class="form-dots msp-form-dots">${rows.map((row) => `<span class="${cls[row.result]}">${t[row.result]}</span>`).join("")}</div><ul class="mpa-list">${rows.map((row) => `<li><time datetime="${escapeHtml(String(row.date || "").slice(0, 10))}">${escapeHtml(shortDate(row.date, locale))}</time> ${escapeHtml(row.label)}</li>`).join("")}</ul><dl class="mpa-dl"><dt>${escapeHtml(t.scored)}</dt><dd>${totals.gf}</dd><dt>${escapeHtml(t.conceded)}</dt><dd>${totals.ga}</dd></dl></article>`;
}

function formSection(model, locale) {
  const f = model.forms;
  if (!f || (!f.home.length && !f.away.length)) return "";
  const names = model.names[locale];
  return `<section class="msp-section mpa-forms" id="form"><h2 class="msp-section-title">${escapeHtml(T[locale].form)}</h2><div class="msp-two-col">${formCard(f.home, names.home, locale)}${formCard(f.away, names.away, locale)}</div></section>`;
}

function h2hSection(model, locale) {
  if (!model.h2h || !model.h2h.length) return "";
  return `<section class="msp-section mpa-h2h" id="aralarindaki-maclar"><h2 class="msp-section-title">${escapeHtml(T[locale].h2h)}</h2><article class="card"><ul class="mpa-list">${model.h2h.map((row) => `<li><time datetime="${escapeHtml(String(row.date || "").slice(0, 10))}">${escapeHtml(shortDate(row.date, locale))}</time> ${escapeHtml(row.homeTeam)} <b>${escapeHtml(row.homeGoals)}-${escapeHtml(row.awayGoals)}</b> ${escapeHtml(row.awayTeam)}${row.competition ? ` <span class="muted-copy">· ${escapeHtml(row.competition)}</span>` : ""}</li>`).join("")}</ul></article></section>`;
}

function absencesSection(model, locale) {
  const a = model.absences;
  if (!a) return "";
  const t = T[locale];
  const names = model.names[locale];
  const card = (list, name) => {
    if (!list) return "";
    return `<article class="card"><h3>${escapeHtml(name)}</h3>${list.length ? `<ul class="mpa-list">${list.map((p) => `<li>${escapeHtml(p.name)} <span class="muted-copy">· ${escapeHtml((typeof t[p.status] === "string" && t[p.status]) || t.injured)}</span></li>`).join("")}</ul>` : `<p class="muted-copy">${escapeHtml(t.noneListed)}</p>`}</article>`;
  };
  return `<section class="msp-section mpa-absences" id="sakat-cezali"><h2 class="msp-section-title">${escapeHtml(t.absences)}</h2><div class="msp-two-col">${card(a.home, names.home)}${card(a.away, names.away)}</div></section>`;
}

function lineupsSection(model, locale) {
  const l = model.lineups;
  if (!l) return "";
  const t = T[locale];
  const names = model.names[locale];
  const official = (l.home && l.home.status === "official") || (l.away && l.away.status === "official");
  const card = (side, name) => {
    if (!side || !side.players.length) return "";
    return `<article class="card"><h3>${escapeHtml(name)}</h3>${side.formation ? `<p class="muted-copy">${escapeHtml(t.formationLabel)}: ${escapeHtml(side.formation)}</p>` : ""}<ol class="mpa-list">${side.players.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ol></article>`;
  };
  return `<section class="msp-section mpa-lineups" id="muhtemel-11"><h2 class="msp-section-title">${escapeHtml(official ? t.officialLineups : t.lineups)}</h2><div class="msp-two-col">${card(l.home, names.home)}${card(l.away, names.away)}</div></section>`;
}

/** Ondalık: TR virgül, EN nokta. */
function dec(value, locale, digits = 1) {
  const fixed = Number(value).toFixed(digits);
  return locale === "en" ? fixed : fixed.replace(".", ",");
}
const pct = (value, locale) => (locale === "en" ? `${value}%` : `%${value}`);

function venueFormSection(model, locale) {
  const v = model.venueForms;
  if (!v) return "";
  const names = model.names[locale];
  const t = T[locale];
  const home = v.home && v.home.length >= 3 ? formCard(v.home, t.atHome(names.home), locale) : "";
  const away = v.away && v.away.length >= 3 ? formCard(v.away, t.onRoad(names.away), locale) : "";
  if (!home && !away) return "";
  return `<section class="msp-section mpa-venue-form" id="ic-saha-deplasman"><h2 class="msp-section-title">${escapeHtml(t.venueForm)}</h2><div class="msp-two-col">${home}${away}</div></section>`;
}

/** Son 5 maçtan gol eğilimleri; en az 3 maç yoksa taraf hesaplanmaz. */
export function goalTrends(rows) {
  if (!rows || rows.length < 3) return null;
  const n = rows.length;
  const gf = rows.reduce((sum, row) => sum + (Number(row.goalsFor) || 0), 0);
  const ga = rows.reduce((sum, row) => sum + (Number(row.goalsAgainst) || 0), 0);
  return {
    played: n,
    gfAvg: gf / n,
    gaAvg: ga / n,
    over25: rows.filter((row) => Number(row.goalsFor) + Number(row.goalsAgainst) > 2.5).length,
    btts: rows.filter((row) => Number(row.goalsFor) > 0 && Number(row.goalsAgainst) > 0).length,
    cleanSheets: rows.filter((row) => Number(row.goalsAgainst) === 0).length
  };
}

function trendsSection(model, locale) {
  const f = model.forms;
  if (!f) return "";
  const home = goalTrends(f.home);
  const away = goalTrends(f.away);
  if (!home || !away) return "";
  const t = T[locale];
  const names = model.names[locale];
  const cell = (trend, key) => (key === "gf" ? dec(trend.gfAvg, locale) : key === "ga" ? dec(trend.gaAvg, locale) : `${trend[key]}/${trend.played}`);
  const rows = ["gf", "ga", "over25", "btts", "cleanSheets"];
  return `<section class="msp-section mpa-trends" id="gol-egilimleri"><h2 class="msp-section-title">${escapeHtml(t.trends)}</h2><article class="card"><table class="mpa-table"><thead><tr><th scope="col"></th><th scope="col">${escapeHtml(names.home)}</th><th scope="col">${escapeHtml(names.away)}</th></tr></thead><tbody>${rows.map((key) => `<tr><th scope="row">${escapeHtml(t.trendRows[key])}</th><td>${escapeHtml(cell(home, key))}</td><td>${escapeHtml(cell(away, key))}</td></tr>`).join("")}</tbody></table><p class="muted-copy">${escapeHtml(t.trendsNote)}</p></article></section>`;
}

function scorersSection(model, locale) {
  const sc = model.scorers;
  if (!sc || (!sc.home.length && !sc.away.length)) return "";
  const t = T[locale];
  const names = model.names[locale];
  const card = (rows, name) => (rows.length
    ? `<article class="card"><h3>${escapeHtml(name)}</h3><ol class="mpa-list">${rows.map((row) => `<li>${escapeHtml(row.name)} <span class="muted-copy">· ${[row.goals > 0 ? `${row.goals} ${t.goals}` : "", row.assists > 0 ? `${row.assists} ${t.assists}` : ""].filter(Boolean).map(escapeHtml).join(" · ")}</span></li>`).join("")}</ol></article>`
    : "");
  return `<section class="msp-section mpa-scorers" id="golculer"><h2 class="msp-section-title">${escapeHtml(t.scorers)}</h2><div class="msp-two-col">${card(sc.home, names.home)}${card(sc.away, names.away)}</div>${sc.leagueName && sc.leagueName[locale] ? `<p class="muted-copy">${escapeHtml(t.scorersNote(sc.leagueName[locale]))}</p>` : ""}</section>`;
}

function predictionSection(model, locale) {
  const p = model.prediction;
  if (!p) return "";
  const t = T[locale];
  const names = model.names[locale];
  const rows = [[names.home, p.home], [t.draw, p.draw], [names.away, p.away]];
  const meta = [
    p.expectedGoals ? [t.xg, `${names.home} ${dec(p.expectedGoals.home, locale, 2)} · ${names.away} ${dec(p.expectedGoals.away, locale, 2)}`] : null,
    Number.isFinite(p.over25) ? [t.over25, pct(p.over25, locale)] : null,
    Number.isFinite(p.btts) ? [t.btts, pct(p.btts, locale)] : null
  ].filter(Boolean);
  return `<section class="msp-section mpa-prediction" id="tahmin"><h2 class="msp-section-title">${escapeHtml(t.prediction)}</h2><article class="card"><ul class="mpa-list mpa-prediction-rows">${rows.map(([label, value]) => `<li><span>${escapeHtml(label)}</span> <b>${escapeHtml(pct(value, locale))}</b></li>`).join("")}</ul>${meta.length ? `<dl class="mpa-dl">${meta.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl>` : ""}<p class="muted-copy">${escapeHtml(t.predictionNote)}</p></article></section>`;
}

/** Yenilmezlik serisi (G ya da B), en yeni maçtan geriye. */
function unbeatenRun(rows) {
  let count = 0;
  for (const row of rows || []) { if (row.result === "L") break; count += 1; }
  return count;
}

/**
 * ÖNE ÇIKAN BAŞLIKLAR — yalnızca sayfadaki doğrulanmış sayılardan, kural
 * tabanlı. Hikâye paragrafının söylediğini tekrar etmez; seri, savunma/hücum
 * uç değerleri, iç saha-deplasman karnesi ve golcüleri öne çıkarır.
 */
export function keyPointLines(model, locale) {
  const names = model.names[locale];
  const lines = [];
  const en = locale === "en";
  const f = model.forms || {};
  for (const side of ["home", "away"]) {
    const rows = f[side];
    if (!rows || rows.length < 5) continue;
    const name = names[side];
    const totals = formTotals(rows);
    const unbeaten = unbeatenRun(rows);
    if (totals.W === rows.length) lines.push(en ? `${name} have won all of their last ${rows.length} matches.` : `${name} son ${rows.length} maçının hepsini kazandı.`);
    else if (unbeaten >= 5) lines.push(en ? `${name} are unbeaten in their last ${unbeaten} matches.` : `${name} son ${unbeaten} maçında yenilmedi.`);
    else if (totals.L >= 3) lines.push(en ? `${name} have lost ${totals.L} of their last ${rows.length} matches.` : `${name} son ${rows.length} maçının ${totals.L} tanesini kaybetti.`);
    // Gol sayıları hikâye paragrafında zaten var; burada eğilim uçları.
    const trend = goalTrends(rows);
    if (trend.over25 >= 4) lines.push(trend.over25 === rows.length
      ? (en ? `All of ${name}'s last ${rows.length} matches finished with over 2.5 goals.` : `${name} son ${rows.length} maçının hepsi 2,5 üst bitti.`)
      : (en ? `${trend.over25} of ${name}'s last ${rows.length} matches finished with over 2.5 goals.` : `${name} son ${rows.length} maçından ${trend.over25} tanesi 2,5 üst bitti.`));
    else if (trend.over25 <= 1) lines.push(en ? `Only ${trend.over25} of ${name}'s last ${rows.length} matches finished with over 2.5 goals.` : `${name} son ${rows.length} maçından yalnızca ${trend.over25} tanesi 2,5 üst bitti.`);
    if (trend.cleanSheets >= 3) lines.push(en ? `${name} kept a clean sheet in ${trend.cleanSheets} of their last ${rows.length} matches.` : `${name} son ${rows.length} maçından ${trend.cleanSheets} tanesinde gol yemedi.`);
    else if (trend.btts >= 4) lines.push(en ? `Both teams scored in ${trend.btts} of ${name}'s last ${rows.length} matches.` : `${name} son ${rows.length} maçından ${trend.btts} tanesinde iki takım da gol attı.`);
  }
  const v = model.venueForms || {};
  if (v.home && v.home.length >= 3) {
    const tt = formTotals(v.home);
    if (tt.W === v.home.length) lines.push(en ? `${names.home} have won all of their last ${v.home.length} home matches.` : `${names.home} iç sahadaki son ${v.home.length} maçının hepsini kazandı.`);
    else lines.push(en ? `At home, ${names.home} have ${tt.W} win${tt.W === 1 ? "" : "s"}, ${tt.D} draw${tt.D === 1 ? "" : "s"} and ${tt.L} defeat${tt.L === 1 ? "" : "s"} in their last ${v.home.length}.` : `${names.home} iç sahadaki son ${v.home.length} maçında ${tt.W} galibiyet, ${tt.D} beraberlik, ${tt.L} yenilgi aldı.`);
  }
  if (v.away && v.away.length >= 3) {
    const tt = formTotals(v.away);
    if (tt.W === v.away.length) lines.push(en ? `${names.away} have won all of their last ${v.away.length} away matches.` : `${names.away} deplasmandaki son ${v.away.length} maçının hepsini kazandı.`);
    else lines.push(en ? `Away from home, ${names.away} have ${tt.W} win${tt.W === 1 ? "" : "s"}, ${tt.D} draw${tt.D === 1 ? "" : "s"} and ${tt.L} defeat${tt.L === 1 ? "" : "s"} in their last ${v.away.length}.` : `${names.away} deplasmandaki son ${v.away.length} maçında ${tt.W} galibiyet, ${tt.D} beraberlik, ${tt.L} yenilgi aldı.`);
  }
  const sc = model.scorers;
  if (sc) {
    for (const side of ["home", "away"]) {
      const top = sc[side] && sc[side][0];
      if (!top || !(top.goals > 0)) continue;
      const league = sc.leagueName && sc.leagueName[locale];
      lines.push(en
        ? `${top.name} is ${names[side]}'s top scorer${league ? ` in the ${league}` : ""} with ${top.goals} goal${top.goals === 1 ? "" : "s"}.`
        : `${COMPETITION_LOCATIVE_TR[model.competitionId] || "Bu sezon"} ${names[side]} formasıyla en çok golü ${top.name} attı (${top.goals} gol${top.assists > 0 ? `, ${top.assists} asist` : ""}).`);
    }
  }
  return lines.slice(0, 8);
}

function keyPointsSection(model, locale) {
  const lines = keyPointLines(model, locale);
  if (lines.length < 2) return "";
  return `<section class="msp-section mpa-keypoints" id="one-cikanlar"><h2 class="msp-section-title">${escapeHtml(T[locale].keyPoints)}</h2><article class="card"><ul class="mpa-list">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul></article></section>`;
}

/* ------------------------------------------------------------------ */
/* YORUM                                                                */
/* ------------------------------------------------------------------ */

function streakOf(rows) {
  if (!rows || !rows.length) return null;
  const first = rows[0].result;
  let count = 0;
  for (const row of rows) { if (row.result === first) count += 1; else break; }
  return { result: first, count };
}

/**
 * Ana hikâye — yalnızca sayfadaki doğrulanmış verilerden. Veri azsa kısa,
 * hiç yoksa yalnızca saat ve organizasyon cümlesi.
 */
export function storyParagraph(model, locale) {
  const names = model.names[locale];
  const parts = [];
  const comp = model.competitionName[locale];
  if (locale === "en") {
    parts.push(`${names.home} host ${names.away}${comp ? ` in the ${comp}` : ""}${model.kickoff ? ` on ${shortDate(model.kickoff, "en")}${hasTime(model) ? ` at ${clock(model.kickoff)} Turkey time` : ""}` : ""}.`);
  } else {
    const where = COMPETITION_LOCATIVE_TR[model.competitionId] || "";
    parts.push(`${where ? `${where} ` : ""}${names.home} ile ${names.away} karşı karşıya geliyor.${model.kickoff ? ` Maç ${longDate(model.kickoff, "tr")} oynanacak${hasTime(model) ? `; başlama saati ${clock(model.kickoff).replace(":", ".")} (TSİ)` : ""}.` : ""}`);
  }
  const s = model.standings;
  if (s && s.home && s.away) {
    if (locale === "en") parts.push(`${names.home} sit ${s.home.rank}. on ${s.home.points} points, ${names.away} ${s.away.rank}. on ${s.away.points}.`);
    else parts.push(`Ev sahibi ${s.home.points} puanla ${s.home.rank}., konuk ekip ${s.away.points} puanla ${s.away.rank}. sırada.`);
  }
  const f = model.forms;
  for (const side of ["home", "away"]) {
    const rows = f && f[side];
    if (!rows || rows.length < 3) continue;
    const totals = formTotals(rows);
    const streak = streakOf(rows);
    if (locale === "en") {
      const streakText = streak && streak.count >= 3 ? ` and arrive on a run of ${streak.count} straight ${streak.result === "W" ? "wins" : streak.result === "L" ? "defeats" : "draws"}` : "";
      parts.push(`${names[side]} have ${totals.W} win${totals.W === 1 ? "" : "s"}, ${totals.D} draw${totals.D === 1 ? "" : "s"} and ${totals.L} defeat${totals.L === 1 ? "" : "s"} in their last ${rows.length} (${totals.gf}-${totals.ga} on goals)${streakText}.`);
    } else {
      const streakText = streak && streak.count >= 3 ? `; üst üste ${streak.count} ${streak.result === "W" ? "galibiyetle" : streak.result === "L" ? "yenilgiyle" : "beraberlikle"} geliyor` : "";
      parts.push(`${names[side]} son ${rows.length} maçında ${totals.W} galibiyet, ${totals.D} beraberlik, ${totals.L} yenilgi aldı; ${totals.gf} gol attı, ${totals.ga} gol yedi${streakText}.`);
    }
  }
  if (model.h2h && model.h2h.length) {
    let hw = 0; let aw = 0; let d = 0;
    for (const row of model.h2h) {
      const homeIsHome = row.homeSide === "home";
      const hg = homeIsHome ? row.homeGoals : row.awayGoals;
      const ag = homeIsHome ? row.awayGoals : row.homeGoals;
      if (hg > ag) hw += 1; else if (hg < ag) aw += 1; else d += 1;
    }
    if (locale === "en") parts.push(`Of their last ${model.h2h.length} meeting${model.h2h.length === 1 ? "" : "s"}, ${names.home} won ${hw}, ${names.away} won ${aw} and ${d} ended level.`);
    else parts.push(`İki takımın son ${model.h2h.length} karşılaşmasında ${names.home} ${hw}, ${names.away} ${aw} galibiyet aldı; ${d} maç berabere bitti.`);
  }
  const a = model.absences;
  if (a && model.phase !== "early") {
    const count = (list) => (list ? list.length : 0);
    const total = count(a.home) + count(a.away);
    if (total) {
      if (locale === "en") parts.push(`Absences to watch: ${names.home} ${count(a.home)}, ${names.away} ${count(a.away)}.`);
      else parts.push(`Eksikler: ${names.home} tarafında ${count(a.home)}, ${names.away} tarafında ${count(a.away)} oyuncu.`);
    }
  }
  return parts.join(" ");
}

/* ------------------------------------------------------------------ */
/* SAYFA                                                                */
/* ------------------------------------------------------------------ */

export function previewSchema(model, locale, titles, canonical) {
  const names = model.names[locale];
  const home = locale === "en" ? `${DOMAIN}/en` : `${DOMAIN}/`;
  const calendar = locale === "en" ? `${DOMAIN}/en/matches` : `${DOMAIN}/mac-takvimi`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: titles.title,
        url: canonical,
        description: titles.description,
        inLanguage: locale === "en" ? "en" : "tr",
        about: { "@type": "SportsEvent", name: `${names.home} - ${names.away}`, startDate: model.kickoffIso || undefined, url: model.links.matchCanonical }
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: T[locale].home, item: home },
          { "@type": "ListItem", position: 2, name: T[locale].calendar, item: calendar },
          { "@type": "ListItem", position: 3, name: `${names.home} - ${names.away}`, item: model.links.matchCanonical },
          { "@type": "ListItem", position: 4, name: titles.h1, item: canonical }
        ]
      }
    ]
  };
}

/**
 * Tam sayfa. `layout` = { siteHeader, siteFooter, robots } — kabuk sitenin
 * ortak düzeninden gelir; burada yalnızca gövde kurulur.
 */
export function previewPageHtml(model, locale, { layout, disambiguate = false } = {}) {
  const t = T[locale];
  const names = model.names[locale];
  const base = locale === "en" ? "../../" : "../";
  const titles = previewTitles(model, locale, disambiguate);
  const canonical = locale === "en" ? previewUrlEn(model.enSlug) : previewUrlTr(model.slug);
  const altHref = locale === "en" ? previewPathTr(model.slug) : previewPathEn(model.enSlug);
  const matchHref = locale === "en" ? model.links.matchEn : model.links.matchTr;
  const phaseNote = model.phase === "final" ? t.phaseFinal : model.phase === "frozen" ? t.phaseFrozen : t.phaseEarly;
  const sections = [
    infoSection(model, locale),
    `<section class="msp-section mpa-story" id="mac-hikayesi"><h2 class="msp-section-title">${escapeHtml(t.story)}</h2><article class="card"><p>${escapeHtml(storyParagraph(model, locale))}</p></article></section>`,
    keyPointsSection(model, locale),
    predictionSection(model, locale),
    standingsSection(model, locale),
    formSection(model, locale),
    venueFormSection(model, locale),
    trendsSection(model, locale),
    h2hSection(model, locale),
    scorersSection(model, locale),
    model.phase === "early" ? "" : absencesSection(model, locale),
    model.phase === "early" ? "" : lineupsSection(model, locale)
  ].filter(Boolean);
  const related = [
    { label: t.matchPageShort, title: `${names.home} - ${names.away}`, href: matchHref },
    model.links.home ? { label: names.home, title: names.home, href: model.links.home } : null,
    model.links.away ? { label: names.away, title: names.away, href: model.links.away } : null,
    model.links.standings ? { label: t.fullTable, title: model.competitionName[locale] || t.fullTable, href: model.links.standings } : null,
    ...((model.links.columns || []).map((column) => ({
      label: locale === "en" ? "Column" : "Köşe yazısı",
      title: column.title,
      href: `${base}${String(column.path).replace(/\.html$/, "")}`
    }))),
    { label: t.calendar, title: t.calendar, href: `${base}${locale === "en" ? "en/matches" : "mac-takvimi"}` }
  ].filter(Boolean);
  const schema = previewSchema(model, locale, titles, canonical);
  return {
    titles,
    canonical,
    html: `<!doctype html>
<html lang="${locale === "en" ? "en" : "tr"}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(titles.title)}</title>
    <meta name="description" content="${escapeHtml(titles.description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta name="robots" content="${layout.robots}" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="${locale === "en" ? "en_US" : "tr_TR"}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${escapeHtml(titles.title)}" />
    <meta property="og:description" content="${escapeHtml(titles.description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${DOMAIN}/assets/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(titles.title)}" />
    <meta name="twitter:description" content="${escapeHtml(titles.description)}" />
    <meta name="twitter:image" content="${DOMAIN}/assets/og-image.png" />
    <script type="application/ld+json">${JSON.stringify(schema)}</script>
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="${base}site.webmanifest" />
    <link rel="stylesheet" href="${base}page.css" />
  </head>
  <body class="subpage match-seo-page match-preview-page">
    ${layout.siteHeader({ base, locale, altHref })}
    <main class="container msp mpa" data-match-preview data-preview-slug="${escapeHtml(locale === "en" ? model.enSlug : model.slug)}" data-preview-phase="${escapeHtml(model.phase)}" data-preview-kickoff="${escapeHtml(model.kickoffIso || "")}">
      <nav class="breadcrumb" aria-label="${locale === "en" ? "Breadcrumb" : "Sayfa yolu"}"><a href="${base}${locale === "en" ? "en/index.html" : "index.html"}">${escapeHtml(t.home)}</a><span>/</span><a href="${base}${locale === "en" ? "en/matches" : "mac-takvimi"}">${escapeHtml(t.calendar)}</a><span>/</span><a href="${escapeHtml(matchHref)}">${escapeHtml(names.home)} ${locale === "en" ? "vs" : "-"} ${escapeHtml(names.away)}</a><span>/</span><span>${escapeHtml(locale === "en" ? "Preview" : "Maç önü analizi")}</span></nav>
      <h1 class="msp-h1">${escapeHtml(titles.h1)}</h1>
      <p class="lead mpa-lead">${escapeHtml(phaseNote)}</p>
      <p class="mpa-match-link"><a class="button" href="${escapeHtml(matchHref)}" data-preview-match-link>${escapeHtml(t.matchPage)}</a></p>
      ${sections.join("\n      ")}
      <section class="msp-section msp-related"><h2 class="msp-section-title">${escapeHtml(t.related)}</h2><div class="msp-related-grid">${related.map((item) => `<a class="match-related-card" href="${escapeHtml(item.href)}"><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(item.title)}</strong></a>`).join("")}</div></section>
    </main>
    ${layout.siteFooter({ base, locale })}
    <script src="${base}site.js" defer></script>
  </body>
</html>
`
  };
}

/** Maç sayfasına basılan analiz kartı (gövde içi; başlık/H1/JSON-LD'ye dokunmaz). */
export function matchPagePreviewLinkHtml(entry, locale) {
  if (!isPreviewEntry(entry)) return "";
  const base = locale === "en" ? "../../" : "../";
  const href = `${base}${locale === "en" ? `${PREVIEW_DIR_EN}/${entry.enSlug}` : `${PREVIEW_DIR_TR}/${entry.slug}`}`;
  const label = locale === "en" ? "Match preview" : "Maç önü analizi";
  const text = locale === "en"
    ? "Prediction, kick-off time, TV channel, standings, home and away form, goal trends, injuries and probable line-ups"
    : "Tahmin, maç saati, kanal, puan durumu, iç saha-deplasman formu, gol eğilimleri, sakat-cezalılar ve muhtemel 11'ler";
  return `<section class="msp-section msp-preview-link" data-match-preview-link><a class="match-related-card" href="${escapeHtml(href)}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(text)}</strong></a></section>`;
}
