/**
 * TÜRKÇE KÖŞE YAZISI KAPAĞI — yazının takımlarından kurulan 1200×630 çizim.
 *
 * NEDEN: Türkçe yazılar og:image ve NewsArticle.image alanında sitenin genel
 * kartını (og-image.png) paylaşıyordu. Google Discover belgesi logo/genel
 * görsel ve metin ağırlıklı görsel kullanılmamasını, en az 1200 px genişlikte
 * yazıyı temsil eden bir görsel verilmesini istiyor. Bu kapak yazıya özeldir
 * (takım renkleri + kompozisyon) ve üzerinde başlık taşımaz.
 *
 * Yalnızca kulüp RENKLERİ kullanılır; arma, sponsor, gerçek forma tasarımı ya
 * da oyuncu tasviri yoktur. Saf fonksiyon: tarayıcı istemez.
 */
export const TR_COVER_DIR = "assets/columns/tr";
export const trCoverSvgPath = (slug) => `${TR_COVER_DIR}/${slug}.svg`;
export const trCoverPngPath = (slug) => `${TR_COVER_DIR}/${slug}.png`;

/** [ana renk, ikinci renk, desen] — desen: s düz, v dikey çizgi, h yatay bant. */
export const TEAM_COLORS = {
  "Galatasaray": ["#a4161a", "#f6b21b", "v2"], "Fenerbahçe": ["#13296b", "#ffdd1f", "v"], "Beşiktaş": ["#17191c", "#f4f5f6", "v"],
  "Trabzonspor": ["#7a1636", "#3aa0dc", "v"], "Başakşehir": ["#f06a1d", "#152c57", "s"], "Kasımpaşa": ["#1b3d8f", "#f4f5f6", "h"],
  "Alanyaspor": ["#f28a1c", "#128a4a", "s"], "Kocaelispor": ["#128a4a", "#17191c", "v"], "Göztepe": ["#c8202b", "#ffd21f", "v"],
  "Gaziantep FK": ["#c8202b", "#17191c", "v"], "Çaykur Rizespor": ["#128a4a", "#1f6fc0", "h"], "Rizespor": ["#128a4a", "#1f6fc0", "h"],
  "Amedspor": ["#128a4a", "#d3242f", "v"], "Amed Sportif Faaliyetler": ["#128a4a", "#d3242f", "v"], "Samsunspor": ["#c8202b", "#f4f5f6", "s"],
  "Konyaspor": ["#128a4a", "#f4f5f6", "s"], "Eyüpspor": ["#6b3fa0", "#ffd21f", "v"], "Gençlerbirliği": ["#c8202b", "#17191c", "h"],
  "Çorum FK": ["#c8202b", "#17191c", "s"], "Erzurumspor": ["#1f6fc0", "#f4f5f6", "v"],
  "Manchester City": ["#79b6e3", "#f4f5f6", "s"], "Newcastle United": ["#17191c", "#f4f5f6", "v"], "Liverpool": ["#b8141f", "#f4f5f6", "s"],
  "Hull City": ["#f0921e", "#17191c", "v"], "Arsenal": ["#d11a22", "#f4f5f6", "s"], "Crystal Palace": ["#1b458f", "#c4122e", "v"],
  "Manchester United": ["#c8101e", "#17191c", "s"], "Chelsea": ["#1546a0", "#f4f5f6", "s"], "Tottenham": ["#f4f5f6", "#14204a", "s"],
  "Aston Villa": ["#6e1336", "#8fc2e8", "s"], "Real Madrid": ["#f4f5f6", "#c9a13b", "s"], "Barcelona": ["#1a3f94", "#a3123f", "v"],
  "Atlético Madrid": ["#c8202b", "#f4f5f6", "v"], "Bayern Münih": ["#c8102e", "#f4f5f6", "s"], "Werder Bremen": ["#138a50", "#f4f5f6", "s"],
  "Borussia Dortmund": ["#fbdc16", "#17191c", "h"], "Inter": ["#14549e", "#17191c", "v"], "Milan": ["#c8202b", "#17191c", "v"],
  "Juventus": ["#17191c", "#f4f5f6", "v"], "Lecce": ["#f5cf1b", "#c8202b", "v"], "Kızılyıldız": ["#c8202b", "#f4f5f6", "v"],
  "AEK Atina": ["#f7cf1a", "#17191c", "h"], "Vancouver Whitecaps": ["#f4f5f6", "#1d3f6e", "h"], "New England Revolution": ["#14294f", "#c8202b", "s"],
  "Inter Miami": ["#f2b3cb", "#17191c", "s"]
};
const NEUTRAL = [["#0b8f5a", "#f4f5f6", "h"], ["#14294f", "#8fc2e8", "s"]];

export function coverTeams(tags) {
  const seen = new Set();
  const out = [];
  for (const tag of tags || []) {
    const colors = TEAM_COLORS[tag];
    if (!colors || seen.has(colors.join())) continue;
    seen.add(colors.join());
    out.push({ name: tag, colors });
  }
  return out;
}

export function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

const SHIRT = "M-62 -128 C-40 -108 40 -108 62 -128 L128 -98 L176 -8 L116 26 L96 -8 L100 150 C60 164 -60 164 -100 150 L-96 -8 L-116 26 L-176 -8 L-128 -98 Z";

export function shirt(id, [main, second, pattern], x, y, scale, rotate) {
  const stripes = pattern === "v"
    ? [-84, -28, 28, 84].map((sx) => `<rect x="${sx - 14}" y="-140" width="28" height="320" fill="${second}"/>`).join("")
    : pattern === "v2"
      ? `<rect x="0" y="-140" width="190" height="320" fill="${second}"/>`
      : pattern === "h"
        ? `<rect x="-190" y="-34" width="380" height="62" fill="${second}"/>`
        : `<path d="M-176 -8 L-116 26 L-108 12 L-168 -23 Z M176 -8 L116 26 L108 12 L168 -23 Z" fill="${second}"/>`;
  return `<g transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})">
    <clipPath id="${id}"><path d="${SHIRT}"/></clipPath>
    <path d="${SHIRT}" transform="translate(10 14)" fill="#000" opacity=".3"/>
    <path d="${SHIRT}" fill="${main}"/>
    <g clip-path="url(#${id})">${stripes}<path d="M-96 -8 L-82 150 L-108 170 Z M96 -8 L82 150 L108 170 Z" fill="#000" opacity=".16"/><path d="M-30 -40 C-44 30 -20 90 -40 160 L-22 160 C-6 90 -28 30 -14 -40 Z M44 0 C34 60 56 100 42 160 L56 160 C70 100 48 60 58 0 Z" fill="#000" opacity=".1"/><path d="M-128 -98 L-62 -128 L-78 -60 Z" fill="#fff" opacity=".14"/></g>
    <path d="M-62 -128 C-40 -108 40 -108 62 -128 C46 -74 -46 -74 -62 -128 Z" fill="#0a1512" opacity=".55"/>
    <path d="M-62 -128 C-46 -74 46 -74 62 -128" fill="none" stroke="${pattern === "s" ? second : "#fff"}" stroke-width="7" opacity=".9"/>
  </g>`;
}

export function ball(x, y, r) {
  const pent = (cx, cy, s, rot) => `<polygon points="${[0, 1, 2, 3, 4].map((i) => { const a = (rot + i * 72 - 90) * Math.PI / 180; return `${(cx + s * Math.cos(a)).toFixed(1)},${(cy + s * Math.sin(a)).toFixed(1)}`; }).join(" ")}" fill="#17211d"/>`;
  const outer = [0, 72, 144, 216, 288].map((deg) => { const a = (deg - 90) * Math.PI / 180; return pent(x + r * 0.92 * Math.cos(a), y + r * 0.92 * Math.sin(a), r * 0.34, deg + 180); }).join("");
  const seams = [0, 72, 144, 216, 288].map((deg) => { const a = (deg - 90) * Math.PI / 180; return `<path d="M${(x + r * 0.34 * Math.cos(a)).toFixed(1)} ${(y + r * 0.34 * Math.sin(a)).toFixed(1)} L${(x + r * 0.62 * Math.cos(a)).toFixed(1)} ${(y + r * 0.62 * Math.sin(a)).toFixed(1)}" stroke="#17211d" stroke-width="${(r * 0.05).toFixed(1)}"/>`; }).join("");
  return `<ellipse cx="${x}" cy="${y + r * 1.02}" rx="${r * 1.15}" ry="${r * 0.2}" fill="#000" opacity=".35"/><clipPath id="ball"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath><circle cx="${x}" cy="${y}" r="${r}" fill="#f7f8f6"/><g clip-path="url(#ball)">${pent(x, y, r * 0.36, 0)}${outer}${seams}<circle cx="${x + r * 0.35}" cy="${y + r * 0.4}" r="${r}" fill="none" stroke="#000" stroke-width="${r * 0.5}" opacity=".12"/></g>`;
}

export function trColumnCoverSvg({ slug, tags }) {
  const h = hash(slug);
  const found = coverTeams(tags);
  const teams = found.length ? found.slice(0, 4).map((t) => t.colors) : NEUTRAL;
  const a = teams[0];
  const b = teams[1] || [a[1], a[0], "s"];
  const horizon = 330 + (h % 3) * 14;
  const goal = 330 + (h >> 3) % 540;
  const bx = [250, 600, 950][(h >> 5) % 3];
  const stripes = Array.from({ length: 9 }, (_, i) => i % 2 ? "" : `<polygon points="${600 + (i - 4.5) * 84},${horizon} ${600 + (i - 3.5) * 84},${horizon} ${600 + (i - 3.5) * 330},630 ${600 + (i - 4.5) * 330},630" fill="#17734a"/>`).join("");
  const crowd = Array.from({ length: 150 }, (_, i) => {
    const s = hash(`${slug}${i}`);
    return `<circle cx="${s % 1200}" cy="${horizon - 24 - (s >> 11) % 104}" r="${3 + (s >> 5) % 3}" fill="${s % 1200 < 600 ? (s >> 7) % 2 ? a[0] : a[1] : (s >> 7) % 2 ? b[0] : b[1]}" opacity=".75"/>`;
  }).join("");
  const lamps = [120, 1080].map((x) => `<path d="M${x} ${horizon - 130} V92" stroke="#2a3b36" stroke-width="9"/><polygon points="${x - 34},84 ${x + 34},84 ${x + (x < 600 ? 520 : -380)},${horizon} ${x + (x < 600 ? 60 : -840)},${horizon}" fill="#fff" opacity=".07"/><rect x="${x - 52}" y="44" width="104" height="50" rx="6" fill="#22312d"/>${[-34, -11, 12, 35].map((d) => `<circle cx="${x + d}" cy="58" r="8" fill="#fffbe6"/><circle cx="${x + d}" cy="80" r="8" fill="#fffbe6"/>`).join("")}`).join("");
  const single = teams.length === 1;
  const spots = single ? [[600, 330, 1.45, -3]] : teams.length === 2 ? [[390, 335, 1.25, -7], [810, 335, 1.25, 7]] : teams.length === 3 ? [[300, 345, 1.02, -8], [600, 325, 1.12, 0], [900, 345, 1.02, 8]] : [[210, 350, 0.84, -8], [470, 330, 0.9, -3], [730, 330, 0.9, 3], [990, 350, 0.84, 8]];
  const shirts = teams.map((colors, i) => shirt(`s${i}`, colors, ...spots[i])).join("");
  const ballX = single ? (bx === 600 ? 930 : bx) : teams.length === 3 ? (bx < 600 ? 450 : 750) : 600;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0c1a22"/>
  <polygon points="0,0 ${620 + (h % 80)},0 ${520 + (h % 80)},${horizon} 0,${horizon}" fill="${a[0]}" opacity=".34"/>
  <polygon points="1200,0 ${620 + (h % 80)},0 ${520 + (h % 80)},${horizon} 1200,${horizon}" fill="${b[0]}" opacity=".34"/>
  <polygon points="0,${horizon - 150} 600,${horizon - 118} 1200,${horizon - 150} 1200,${horizon} 0,${horizon}" fill="#13232b"/>
  ${crowd}
  <rect y="${horizon - 16}" width="1200" height="16" fill="#e9eeec" opacity=".85"/>
  <rect y="${horizon}" width="1200" height="${630 - horizon}" fill="#12633f"/>${stripes}
  <path d="M0 ${horizon + 34} H1200 M${goal - 170} ${horizon} L${goal - 230} ${horizon + 34} M${goal + 170} ${horizon} L${goal + 230} ${horizon + 34}" stroke="#eef6f1" stroke-width="4" opacity=".6" fill="none"/>
  <ellipse cx="600" cy="600" rx="420" ry="104" fill="none" stroke="#eef6f1" stroke-width="6" opacity=".55"/>
  <path d="M${goal - 78} ${horizon + 6} V${horizon - 58} H${goal + 78} V${horizon + 6}" stroke="#fff" stroke-width="6" fill="none"/>
  ${lamps}
  ${shirts}
  ${ball(ballX, 552, 46)}
</svg>\n`;
}
