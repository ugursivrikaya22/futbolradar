/**
 * HABER KARTI GÖRSELİ — haberin konusundan ve adı geçen kulüplerden kurulan çizim.
 *
 * NEDEN: manşette her haberin altında aynı iki forma duruyordu; okur görselden
 * haberin neyle ilgili olduğunu anlamıyordu. Kart artık konuyu gösterir:
 * soruşturmada tokmak, transferde yön okları, kupada kupa, maçta iki forma ve
 * maçın günü. Yalnızca sitenin kendi çizimi ve kulüp RENKLERİ kullanılır;
 * fotoğraf, arma, marka logosu ya da oyuncu tasviri yoktur.
 */
import fs from "node:fs";
import path from "node:path";
import { TEAM_COLORS, ball, hash, shirt } from "./trCover.mjs";

export const CARD_DIR = "assets/news/kart";
const DAY = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long" });
const TIME = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Sıra önemli: ilk uyan konu kazanır. */
const TOPICS = [
  ["ceza", /soruşturma|ceza|disiplin|pfdk|tahkim|cas\b|mahkeme|dava|men edil|harç/i],
  ["teknoloji", /yapay zek|google|gemini|teknoloji|uygulama|dijital/i],
  ["ayrilik", /ayrıl|veda|yollarını ayır|fesih|feshet|dönemi bitti|serbest kal/i],
  ["sakatlik", /sakat|ameliyat|tedavi|sağlık|menisk|çapraz bağ/i],
  ["hakem", /hakem|var kayıt|penaltı|kırmızı kart|düdük/i],
  ["sozlesme", /sözleşme|imza|sponsor|anlaşma|uzat/i],
  ["transfer", /transfer|bonservis|kirala|teklif|talip|gündemi|istiyor|takibi|listesine|devrede|prensipte|görüşme|kadrosuna/i],
  ["kural", /kural|yönetmelik|kontenjan|limit|statü|lisans|görüşlerini/i],
  ["para", /milyon|gelir|borç|bütçe|mali|hisse|yatırım/i],
  ["kupa", /kupa|final|şampiyonluk/i],
  ["fikstur", /kura|fikstür|program|takvim|ne zaman|hangi kanal|ertelen|saat/i],
  ["aciklama", /açıkla|konuştu|dedi|sözler|röportaj|basın/i]
];

export function cardTopic({ type, title, summary }) {
  if (type === "mac") return "mac";
  for (const [id, test] of TOPICS) if (test.test(String(title || ""))) return id;
  // Özet yalnızca transferi ele verir; öbür konular özette yan cümle olarak da geçer.
  return type === "transfer" || TOPICS.find(([id]) => id === "transfer")[1].test(String(summary || "")) ? "transfer" : "top";
}

/** Başlıkta geçiş sırasıyla kulüpler; başlıkta yoksa kaydın kulübü. */
export function cardTeams(item) {
  const title = String(item.title || "");
  const seen = new Set();
  const inTitle = Object.keys(TEAM_COLORS)
    .map((name) => [title.search(new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^\\p{L}])`, "u")), name])
    .filter(([at]) => at > -1).sort((a, b) => a[0] - b[0]).map(([, name]) => name);
  return [...inTitle, ...(inTitle.length ? [] : item.teams || [])]
    .filter((name) => TEAM_COLORS[name] && !seen.has(TEAM_COLORS[name].join()) && seen.add(TEAM_COLORS[name].join())).slice(0, 3);
}

const W = "#f7faf8", INK = "#13201c", GOLD = "#f4b92f", RED = "#dc2f3c";
/** Konu simgeleri: 0,0 merkezli, yaklaşık 300×300 birim. */
const ICONS = {
  ceza: `<g transform="rotate(-32)"><rect x="-104" y="-118" width="150" height="92" rx="14" fill="#a8652f"/><rect x="-126" y="-128" width="34" height="112" rx="10" fill="#7c4519"/><rect x="34" y="-128" width="34" height="112" rx="10" fill="#7c4519"/><rect x="-42" y="-28" width="26" height="190" rx="12" fill="#c98548"/></g><rect x="-150" y="112" width="190" height="34" rx="10" fill="#7c4519"/><rect x="-128" y="88" width="146" height="28" rx="8" fill="#a8652f"/>`,
  teknoloji: `${[-60, -20, 20, 60].map((v) => `<path d="M${v} -140 V140 M-140 ${v} H140" stroke="${GOLD}" stroke-width="11" stroke-linecap="round"/>`).join("")}<rect x="-104" y="-104" width="208" height="208" rx="26" fill="${INK}"/><rect x="-78" y="-78" width="156" height="156" rx="16" fill="#223832"/><path d="M0 -62 C8 -16 16 -8 62 0 C16 8 8 16 0 62 C-8 16 -16 8 -62 0 C-16 -8 -8 -16 0 -62 Z" fill="${W}"/>`,
  ayrilik: `<rect x="-120" y="-138" width="150" height="276" rx="10" fill="#22352f"/><path d="M-120 -138 L-8 -104 V172 L-120 138 Z" fill="${W}"/><circle cx="-30" cy="34" r="10" fill="${INK}"/><path d="M36 -36 H92 V-82 L172 0 L92 82 V36 H36 Z" fill="${GOLD}"/>`,
  sakatlik: `<rect x="-146" y="-84" width="292" height="206" rx="28" fill="${W}"/><path d="M-54 -84 V-118 Q-54 -138 -34 -138 H34 Q54 -138 54 -118 V-84" fill="none" stroke="${W}" stroke-width="20"/><path d="M-24 -52 H24 V-6 H70 V42 H24 V88 H-24 V42 H-70 V-6 H-24 Z" fill="${RED}"/>`,
  hakem: `<rect x="-128" y="-140" width="116" height="164" rx="14" fill="${GOLD}" transform="rotate(-14 -70 -58)"/><rect x="-44" y="-146" width="116" height="164" rx="14" fill="${RED}" transform="rotate(8 14 -64)"/><g transform="translate(18 70)"><path d="M-128 -44 H72 V-8 A62 62 0 1 1 -46 14 L-58 -4 H-128 Z" fill="${W}"/><circle cx="12" cy="18" r="26" fill="${INK}"/><circle cx="96" cy="-34" r="18" fill="none" stroke="${W}" stroke-width="10"/></g>`,
  sozlesme: `<g transform="rotate(-6)"><rect x="-112" y="-146" width="212" height="284" rx="14" fill="${W}"/><path d="M-80 -104 H34 M-80 -66 H68 M-80 -28 H68 M-80 10 H30" stroke="#b8c7c1" stroke-width="13" stroke-linecap="round"/><path d="M-78 88 C-50 40 -34 118 -8 78 C6 58 18 104 46 74" fill="none" stroke="#1d5fae" stroke-width="9" stroke-linecap="round"/></g><g transform="translate(76 34) rotate(38)"><rect x="-17" y="-140" width="34" height="164" rx="9" fill="${GOLD}"/><path d="M-17 24 H17 L0 66 Z" fill="${INK}"/></g>`,
  transfer: `<path d="M-150 -86 H34 V-138 L150 -50 L34 38 V-14 H-150 Z" fill="${W}"/><path d="M150 62 H-34 V10 L-150 98 L-34 186 V134 H150 Z" fill="${GOLD}" transform="translate(0 -22)"/>`,
  kural: `<rect x="-112" y="-132" width="224" height="284" rx="20" fill="${INK}"/><rect x="-92" y="-104" width="184" height="236" rx="8" fill="${W}"/><rect x="-46" y="-152" width="92" height="44" rx="12" fill="${GOLD}"/>${[-60, 4, 68].map((y, i) => `<path d="M-68 ${y} l14 15 l26 -30" fill="none" stroke="${i < 2 ? "#0b8f5a" : "#b8c7c1"}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="M-4 ${y} H66" stroke="#b8c7c1" stroke-width="13" stroke-linecap="round"/>`).join("")}`,
  para: `${[[-66, 96], [-66, 58], [-66, 20], [66, 96], [66, 58], [66, 20], [66, -18], [66, -56]].map(([x, y]) => `<path d="M${x - 72} ${y} v24 a72 26 0 0 0 144 0 v-24 Z" fill="#c98a12"/><ellipse cx="${x}" cy="${y}" rx="72" ry="26" fill="${GOLD}"/><ellipse cx="${x}" cy="${y}" rx="48" ry="16" fill="none" stroke="#c98a12" stroke-width="6"/>`).join("")}`,
  kupa: `<path d="M-84 -140 H84 V-60 C84 20 40 56 0 60 C-40 56 -84 20 -84 -60 Z" fill="${GOLD}"/><path d="M-84 -112 H-140 C-140 -40 -112 -14 -72 -8 M84 -112 H140 C140 -40 112 -14 72 -8" fill="none" stroke="${GOLD}" stroke-width="20"/><path d="M-14 56 H14 V104 H-14 Z" fill="#c98a12"/><rect x="-64" y="100" width="128" height="46" rx="8" fill="${INK}"/><path d="M-56 -120 V-56 C-56 -14 -42 12 -24 24 C-34 -10 -36 -60 -34 -120 Z" fill="#fff" opacity=".55"/>`,
  fikstur: `<rect x="-138" y="-112" width="276" height="250" rx="24" fill="${W}"/><path d="M-138 -88 A24 24 0 0 1 -114 -112 H114 A24 24 0 0 1 138 -88 V-42 H-138 Z" fill="${RED}"/><path d="M-70 -142 V-88 M70 -142 V-88" stroke="${INK}" stroke-width="18" stroke-linecap="round"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${-108 + (i % 4) * 58}" y="${-12 + Math.floor(i / 4) * 64}" width="42" height="42" rx="8" fill="${i === 5 ? "#0b8f5a" : "#d3deda"}"/>`).join("")}`,
  aciklama: `<g transform="rotate(28)"><rect x="-26" y="-6" width="52" height="176" rx="20" fill="${INK}"/><rect x="-40" y="-26" width="80" height="34" rx="10" fill="${GOLD}"/><circle cx="0" cy="-84" r="66" fill="#c9d6d1"/><path d="M-60 -104 H60 M-66 -80 H66 M-58 -56 H58 M-26 -144 V-24 M0 -150 V-20 M26 -144 V-24" stroke="#7f938b" stroke-width="6"/></g><path d="M96 -120 a90 90 0 0 1 0 116 M130 -148 a130 130 0 0 1 0 172" fill="none" stroke="${W}" stroke-width="13" stroke-linecap="round" opacity=".85"/>`
};

function mix(hex, other, amount) {
  const read = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [a, b] = [read(hex), read(other)];
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * amount).toString(16).padStart(2, "0")).join("")}`;
}
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
const light = (hex) => [1, 3, 5].reduce((sum, i, k) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][k], 0) > 170;

export function newsCardSvg(item) {
  const topic = cardTopic(item);
  const teams = cardTeams(item).map((name) => TEAM_COLORS[name]);
  const h = hash(item.key || item.title);
  const base = teams[0] || [["#0b7a4c", "#8fe0b8", "s"], ["#1b4d8f", "#8fc2e8", "s"], ["#5b3d99", "#d3c2f5", "s"], ["#9a4a12", "#ffd9a8", "s"]][h % 4];
  const rest = teams[1] || [light(base[1]) ? mix(base[0], "#000000", 0.35) : base[1], base[0], "s"];
  // Forma ile zemin aynı renge düşmesin: zemin kulüp renginin koyusu.
  const left = mix(base[0], "#06120e", light(base[0]) ? 0.62 : 0.5);
  const right = mix(rest[0], "#06120e", light(rest[0]) ? 0.66 : 0.58);
  const slash = 560 + (h % 5) * 34;
  const dots = Array.from({ length: 84 }, (_, i) => {
    const x = i % 14, y = Math.floor(i / 14);
    return `<circle cx="${(h >> 4) % 2 ? 1180 - x * 30 : 20 + x * 30}" cy="${20 + y * 30}" r="${(8 - x * 0.42 - y * 0.6).toFixed(1)}"/>`;
  }).join("");
  const shirts = (spots) => spots.map(([x, y, scale, rotate], i) => shirt(`f${i}`, teams[i], x, y, scale, rotate)).join("");
  let scene;
  if (topic === "mac" && teams.length > 1) {
    scene = `${shirts([[300, 268, 1.22, -7], [900, 268, 1.22, 7]])}<circle cx="600" cy="250" r="112" fill="${W}"/><circle cx="600" cy="250" r="112" fill="none" stroke="${GOLD}" stroke-width="10"/><text x="600" y="240" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="44" fill="${INK}">${esc(DAY.format(new Date(item.date)))}</text><text x="600" y="296" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="50" fill="${RED}">${esc(TIME.format(new Date(item.date)))}</text>`;
  } else {
    const icon = ICONS[topic] || null;
    const [ix, scale] = teams.length ? [teams.length > 2 ? 935 : 860, 1.12] : [600, 1.32];
    const spots = teams.length > 2 ? [[210, 290, 0.92, -10], [610, 290, 0.92, 9], [410, 262, 1.02, 0]] : teams.length === 2 ? [[270, 280, 1.06, -8], [560, 280, 1.06, 7]] : teams.length ? [[370, 268, 1.36, -5]] : [];
    scene = `${shirts(spots)}<g transform="translate(${ix} 262)"><circle r="${Math.round(214 * scale)}" fill="#fff" opacity=".1"/><circle r="${Math.round(178 * scale)}" fill="#fff" opacity=".12"/></g>${icon ? `<g transform="translate(${ix + 9} ${274}) scale(${scale})" opacity=".28"><g filter="url(#siyah)">${icon}</g></g><g transform="translate(${ix} 262) scale(${scale})">${icon}</g>` : ball(ix, 262, 150)}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs><linearGradient id="l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(left, "#ffffff", 0.16)}"/><stop offset="1" stop-color="${left}"/></linearGradient><linearGradient id="r" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(right, "#ffffff", 0.14)}"/><stop offset="1" stop-color="${right}"/></linearGradient><filter id="siyah"><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"/></filter></defs>
  <rect width="1200" height="630" fill="url(#l)"/>
  <polygon points="${slash + 150},0 1200,0 1200,630 ${slash - 150},630" fill="url(#r)"/>
  <polygon points="${slash + 150},0 ${slash + 172},0 ${slash - 128},630 ${slash - 150},630" fill="${light(base[1]) ? base[1] : W}" opacity=".85"/>
  <g fill="#fff" opacity=".1">${dots}</g>
  <ellipse cx="600" cy="640" rx="620" ry="120" fill="none" stroke="#fff" stroke-width="5" opacity=".16"/><path d="M600 520 V630" stroke="#fff" stroke-width="5" opacity=".16"/>
  ${scene}
</svg>\n`;
}

export const cardFile = (key) => `${CARD_DIR}/${key}.svg`;

/** Kartı diske yazar, sayfadan kullanılacak yolu döndürür. */
export function writeNewsCard(root, item) {
  const file = cardFile(item.key);
  fs.mkdirSync(path.join(root, CARD_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, file), newsCardSvg(item));
  return file;
}
