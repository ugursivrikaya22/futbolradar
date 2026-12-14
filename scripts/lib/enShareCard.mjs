/**
 * İNGİLİZCE PAYLAŞIM KARTI — köşe yazısı başına 1200×630 kapak.
 *
 * İngilizce yazılar paylaşımda ya sitenin genel kartını ("Read the game
 * before the score.") ya da Türkçe yazının kapağını ("KÖŞE YAZISI",
 * Türkçe başlık) gösteriyordu. ABD okuru X/Facebook/WhatsApp önizlemesinde
 * ya hangi yazı olduğunu göremiyor ya da Türkçe bir kart görüyordu.
 *
 * Bu modül yazının İngilizce başlığından markalı bir kart SVG'si üretir.
 * Saf fonksiyon: tarayıcı istemez, derlemede de çalışabilir. PNG eşi
 * `scripts/generate-og-images.mjs` ile rasterlenip depoya işlenir; PNG yoksa
 * sayfa genel İngilizce karta düşer (bkz. generate-column-pages.mjs).
 *
 * Yazı tipi: rasterleyici SVG'yi <img> olarak çiziyor, harici font
 * yükleyemiyor; Chromium "Arial" isteğini metrik uyumlu Liberation Sans'a
 * düşürüyor. Satır kırma bu yüzden Arial Bold genişlik tablosuyla yapılıyor.
 */

export const EN_COVER_DIR = "assets/columns/en";

export function enCoverSvgPath(slug) {
  return `${EN_COVER_DIR}/${slug}.svg`;
}

export function enCoverPngPath(slug) {
  return `${EN_COVER_DIR}/${slug}.png`;
}

// Arial Bold genişlikleri (1000 birimlik em). Tabloda olmayan karakter 600.
const WIDTHS = {
  " ": 278, a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278,
  k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611,
  v: 556, w: 778, x: 556, y: 556, z: 500,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722,
  L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667,
  W: 944, X: 667, Y: 667, Z: 611,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
  ".": 278, ",": 278, ":": 333, ";": 333, "'": 238, "’": 278, "‘": 278, "\"": 474,
  "“": 500, "”": 500, "?": 611, "!": 333, "-": 333, "–": 556, "—": 1000,
  "(": 333, ")": 333, "&": 722, "/": 278, "%": 889, "+": 584, "#": 556, "·": 278
};

function charWidth(ch) {
  if (WIDTHS[ch] !== undefined) return WIDTHS[ch];
  if (ch === "ı") return WIDTHS.i; // ı
  if (ch === "İ") return WIDTHS.I; // İ
  if (ch === "ø") return WIDTHS.o; // ø
  if (ch === "Ø") return WIDTHS.O;
  const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (base && base !== ch && WIDTHS[base[0]] !== undefined) return WIDTHS[base[0]];
  return 600;
}

export function textWidth(text, fontSize) {
  let units = 0;
  for (const ch of String(text)) units += charWidth(ch);
  return (units / 1000) * fontSize;
}

/** Sözcük sınırından kırar; tek sözcük satıra sığmıyorsa olduğu gibi bırakır. */
export function wrapText(text, fontSize, maxWidth) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, fontSize) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Son satır sığmıyorsa sözcük sözcük kısaltıp "…" ekler. */
function ellipsize(line, fontSize, maxWidth) {
  let words = line.split(" ");
  let candidate = `${words.join(" ")}…`;
  while (words.length > 1 && textWidth(candidate, fontSize) > maxWidth) {
    words = words.slice(0, -1);
    candidate = `${words.join(" ").replace(/[,:;–—-]+$/, "")}…`;
  }
  return candidate;
}

const TITLE_MAX_WIDTH = 1040;
const TITLE_SIZES = [70, 62, 56, 50];
const TITLE_MAX_LINES = 3;

/**
 * Başlık için en büyük punto: TITLE_MAX_LINES satıra sığan ilk boyut.
 * Hiçbiri yetmezse en küçük boyutta son satır "…" ile kısaltılır.
 */
export function layoutTitle(title) {
  for (const size of TITLE_SIZES) {
    const lines = wrapText(title, size, TITLE_MAX_WIDTH);
    if (lines.length <= TITLE_MAX_LINES) return { size, lines };
  }
  const size = TITLE_SIZES[TITLE_SIZES.length - 1];
  const lines = wrapText(title, size, TITLE_MAX_WIDTH).slice(0, TITLE_MAX_LINES);
  const rest = wrapText(title, size, TITLE_MAX_WIDTH).slice(TITLE_MAX_LINES).join(" ");
  lines[TITLE_MAX_LINES - 1] = ellipsize(`${lines[TITLE_MAX_LINES - 1]} ${rest}`, size, TITLE_MAX_WIDTH);
  return { size, lines };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-14" → "December 14, 2026" (ABD okuru için ay önce). */
export function usDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
  if (!match) return "";
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return "";
  return `${month} ${Number(match[3])}, ${match[1]}`;
}

const FONT = "Arial, Helvetica, sans-serif";

/**
 * @param {{ title: string, section?: string, date?: string, kicker?: string, meta?: string }} input
 *   title   — yazının İngilizce başlığı
 *   section — rozet yanındaki bölüm ("Preview", "Post-match" …)
 *   date    — YYYY-MM-DD
 *   kicker  — rozet (varsayılan "COLUMN"; maç rehberinde "WHERE TO WATCH")
 *   meta    — alt satır (varsayılan ABD biçiminde tarih)
 */
export function enColumnCoverSvg({ title, section = "", date = "", kicker = "COLUMN", meta = "" }) {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("enColumnCoverSvg: başlık boş");
  const { size, lines } = layoutTitle(cleanTitle);
  const lineHeight = Math.round(size * 1.14);
  // Başlık bloğu 200–470 arasında dikey ortalanır.
  const blockHeight = lineHeight * (lines.length - 1) + size;
  const top = 200 + Math.max(0, Math.round((270 - blockHeight) / 2));
  const firstBaseline = top + Math.round(size * 0.82);
  const label = [String(kicker || "").trim().toUpperCase(), String(section || "").trim().toUpperCase()].filter(Boolean).join("  ·  ");
  const dateLine = String(meta || "").trim() || usDate(date);

  const titleText = lines
    .map((line, index) => `  <text x="78" y="${firstBaseline + index * lineHeight}" font-family="${FONT}" font-size="${size}" font-weight="900" fill="#eef8f5">${escapeXml(line)}</text>`)
    .join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="title desc">
  <title id="title">${escapeXml(cleanTitle)}</title>
  <desc id="desc">FutbolRadar column share card${dateLine ? `, ${escapeXml(dateLine)}` : ""}.</desc>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#071017"/>
      <stop offset="0.55" stop-color="#081b20"/>
      <stop offset="1" stop-color="#041012"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#80ff9b"/>
      <stop offset="1" stop-color="#4de5ff"/>
    </linearGradient>
    <linearGradient id="bar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#80ff9b"/>
      <stop offset="1" stop-color="#4de5ff"/>
    </linearGradient>
    <pattern id="grid" width="96" height="84" patternUnits="userSpaceOnUse">
      <path d="M96 0H0V84" fill="none" stroke="#80ff9b" stroke-opacity="0.06" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <circle cx="1080" cy="96" r="230" fill="#4de5ff" fill-opacity="0.06"/>
  <circle cx="1080" cy="96" r="150" fill="none" stroke="#80ff9b" stroke-opacity="0.22" stroke-width="3"/>
  <circle cx="1080" cy="96" r="92" fill="none" stroke="#4de5ff" stroke-opacity="0.18" stroke-width="3"/>
  <rect x="0" y="0" width="10" height="630" fill="url(#bar)"/>
  <rect x="78" y="56" width="64" height="64" rx="16" fill="#10262b" stroke="#80ff9b" stroke-width="3"/>
  <text x="110" y="98" text-anchor="middle" font-family="${FONT}" font-size="26" font-weight="900" fill="#80ff9b">FR</text>
  <text x="162" y="99" font-family="${FONT}" font-size="34" font-weight="900" fill="#eef8f5">FutbolRadar</text>
  <text x="80" y="176" font-family="${FONT}" font-size="24" font-weight="800" letter-spacing="4" fill="#80ff9b">${escapeXml(label)}</text>
${titleText}
  <rect x="78" y="500" width="140" height="6" rx="3" fill="url(#accent)"/>
  ${dateLine ? `<text x="78" y="566" font-family="${FONT}" font-size="28" font-weight="700" fill="#b8cbc8">${escapeXml(dateLine)}</text>` : ""}
  <text x="1122" y="566" text-anchor="end" font-family="${FONT}" font-size="30" font-weight="900" letter-spacing="1" fill="#4de5ff">futbolradar.com</text>
</svg>
`;
}
