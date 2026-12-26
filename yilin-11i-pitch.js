/* ÜRETİLMİŞ DOSYA — kaynak: scripts/lib/teamOfWeekPitch.mjs. Elle düzenlemeyin;
   `node scripts/generate-year-xi-pages.mjs` ile yeniden üretilir. */
(function () {
/**
 * HAFTANIN 11'İ — SAHA GÖRSELİ (SVG, 1200×630).
 *
 * Haftanın 11'i yazıları kapak ve paylaşım görseli olarak oyuncuları saha
 * üzerinde dizilişine göre gösterir. Kaynak, yazı kaydındaki `teamOfWeek`
 * alanıdır (data/columns.json):
 *
 *   "teamOfWeek": {
 *     "formation": "3-4-3",
 *     "label": { "tr": "Süper Lig 15. Hafta", "en": "Süper Lig Week 15" },
 *     "players": [
 *       { "name": "Uğurcan Çakır", "team": "Galatasaray", "line": "GK" },
 *       { "name": "Milan Skriniar", "team": "Fenerbahçe", "line": "DF" }, ...
 *     ]
 *   }
 *
 * Çizgiler kaleden hücuma: GK → DF → MF → (AM) → FW. Aynı çizgideki
 * oyuncular listede yazıldıkları sırayla yukarıdan aşağı dizilir.
 *
 * SVG hem sayfa içi kapak hem de PNG eşinin kaynağıdır:
 *   node scripts/generate-team-of-week-images.mjs
 *   ONLY_MISSING=1 node scripts/generate-og-images.mjs
 */

const LINES = ["GK", "DF", "DM", "MF", "AM", "FW"];

const STR = {
  tr: { title: "Haftanın 11'i", titleLines: ["Haftanın 11'i"], formation: "Diziliş" },
  en: { title: "Team of the Week", titleLines: ["Team of", "the Week"], formation: "Formation" }
};

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Kayıttaki alanı doğrular; geçersizse null (görsel üretilmez). */
function normalizeTeamOfWeek(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.players)) return null;
  const players = raw.players
    .map((row) => ({
      name: String((row && row.name) || "").trim(),
      team: String((row && row.team) || "").trim(),
      line: String((row && row.line) || "").trim().toUpperCase()
    }))
    .filter((row) => row.name && LINES.includes(row.line));
  if (players.length !== 11 || players.filter((row) => row.line === "GK").length !== 1) return null;
  const label = raw.label && typeof raw.label === "object" ? raw.label : {};
  // İsteğe bağlı başlık (ör. "Yılın 11'i"). Yoksa varsayılan "Haftanın 11'i".
  const titleLines = (value) => (Array.isArray(value) ? value : [value])
    .map((text) => String(text || "").trim()).filter(Boolean).slice(0, 2);
  const title = raw.title && typeof raw.title === "object"
    ? { tr: titleLines(raw.title.tr), en: titleLines(raw.title.en || raw.title.tr) }
    : null;
  return {
    formation: String(raw.formation || "").trim(),
    label: { tr: String(label.tr || "").trim(), en: String(label.en || label.tr || "").trim() },
    title,
    players
  };
}

/** Yaklaşık metin genişliği (Arial/Liberation Sans, kalın). */
function textWidth(text, size) {
  return Math.ceil(String(text).length * size * 0.58);
}

function teamOfWeekPitchSvg(raw, locale = "tr") {
  const team = normalizeTeamOfWeek(raw);
  if (!team) return "";
  const lang = locale === "en" ? "en" : "tr";
  const base = STR[lang];
  const custom = team.title && team.title[lang] && team.title[lang].length ? team.title[lang] : null;
  const copy = custom ? { ...base, title: custom.join(" "), titleLines: custom } : base;
  const W = 1200;
  const H = 630;

  // Saha: sağda yatay, kale solda, hücum sağa.
  const px = 392;
  const py = 26;
  const pw = 782;
  const ph = 578;

  const stripes = Array.from({ length: 10 }, (_, index) =>
    `<rect x="${px + (pw / 10) * index}" y="${py}" width="${pw / 10}" height="${ph}" fill="${index % 2 ? "#127a4c" : "#16875a"}"/>`
  ).join("");

  const line = 'stroke="#ffffff" stroke-opacity="0.55" stroke-width="3" fill="none"';
  const boxH = ph * 0.56;
  const smallH = ph * 0.26;
  const markings = [
    `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" ${line}/>`,
    `<line x1="${px + pw / 2}" y1="${py}" x2="${px + pw / 2}" y2="${py + ph}" ${line}/>`,
    `<circle cx="${px + pw / 2}" cy="${py + ph / 2}" r="64" ${line}/>`,
    `<rect x="${px}" y="${py + (ph - boxH) / 2}" width="${pw * 0.15}" height="${boxH}" ${line}/>`,
    `<rect x="${px}" y="${py + (ph - smallH) / 2}" width="${pw * 0.055}" height="${smallH}" ${line}/>`,
    `<rect x="${px + pw - pw * 0.15}" y="${py + (ph - boxH) / 2}" width="${pw * 0.15}" height="${boxH}" ${line}/>`,
    `<rect x="${px + pw - pw * 0.055}" y="${py + (ph - smallH) / 2}" width="${pw * 0.055}" height="${smallH}" ${line}/>`
  ].join("");

  const used = LINES.filter((key) => team.players.some((row) => row.line === key));
  const columnX = (index) => {
    if (index === 0) return px + 84;
    const outfield = used.length - 1;
    const start = px + pw * 0.365;
    const end = px + pw * 0.87;
    return outfield === 1 ? (start + end) / 2 : start + ((end - start) * (index - 1)) / (outfield - 1);
  };

  const players = used.map((key, columnIndex) => {
    const rows = team.players.filter((row) => row.line === key);
    const x = columnX(columnIndex);
    return rows.map((row, rowIndex) => {
      const y = py + (ph * (rowIndex + 1)) / (rows.length + 1) - 10;
      const nameSize = row.name.length > 16 ? 17 : 19;
      const nameW = textWidth(row.name, nameSize) + 18;
      const teamW = textWidth(row.team, 14) + 4;
      const isGk = key === "GK";
      return `<g>` +
        `<circle cx="${x}" cy="${y}" r="21" fill="${isGk ? "#f2c94c" : "#ffffff"}" stroke="#0b3d2a" stroke-width="3"/>` +
        `<rect x="${x - nameW / 2}" y="${y + 26}" width="${nameW}" height="28" rx="7" fill="#062b1d" fill-opacity="0.86"/>` +
        `<text x="${x}" y="${y + 46}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${nameSize}" font-weight="700" fill="#ffffff">${esc(row.name)}</text>` +
        (row.team
          ? `<text x="${x}" y="${y + 72}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="#e7fff3" stroke="#062b1d" stroke-width="3" paint-order="stroke" textLength="${Math.min(teamW, nameW)}" lengthAdjust="spacingAndGlyphs">${esc(row.team)}</text>`
          : "") +
        `</g>`;
    }).join("");
  }).join("");

  const label = locale === "en" ? team.label.en : team.label.tr;
  const extra = (copy.titleLines.length - 1) * 58;
  const panel = [
    `<rect width="${W}" height="${H}" fill="#062b1d"/>`,
    `<rect x="0" y="0" width="372" height="${H}" fill="#0b3d2a"/>`,
    `<rect x="40" y="44" width="56" height="56" rx="14" fill="#0b8f5a"/>`,
    `<circle cx="68" cy="72" r="16" fill="none" stroke="#ffffff" stroke-width="3"/>`,
    `<line x1="68" y1="72" x2="80" y2="62" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>`,
    `<text x="110" y="82" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="700" fill="#ffffff">futbolradar</text>`,
    copy.titleLines.map((text, index) => `<text x="40" y="${200 + index * 58}" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="800" fill="#ffffff">${esc(text)}</text>`).join(""),
    label ? `<text x="40" y="${252 + extra}" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" fill="#7fe0b0">${esc(label)}</text>` : "",
    team.formation ? `<text x="40" y="${320 + extra}" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#cfeee0">${esc(copy.formation)}</text>` : "",
    team.formation ? `<text x="40" y="${372 + extra}" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="800" fill="#ffffff">${esc(team.formation)}</text>` : "",
    `<text x="40" y="580" font-family="Arial, Helvetica, sans-serif" font-size="24" font-weight="700" fill="#7fe0b0">#futbolradar</text>`
  ].join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${copy.title}${label ? ` · ${label}` : ""}`)}">` +
    panel + stripes + markings + players +
    `</svg>\n`;
}

window.FRPitch = { teamOfWeekPitchSvg: teamOfWeekPitchSvg, normalizeTeamOfWeek: normalizeTeamOfWeek, LINES: LINES };
})();
