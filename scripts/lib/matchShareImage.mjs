import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let Resvg;
// A missing native renderer must never break fixture publication.
try { ({ Resvg } = require("@resvg/resvg-js")); } catch {}
const FONT = fileURLToPath(new URL("../../fonts/match-share.ttf", import.meta.url));
const WIDTH = 1200;
const HEIGHT = 630;
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});
const clubKey = (value) => String(value || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Mark}/gu, "").replace(/ı/g, "i");
const derbyIds = new Map([["besiktas", "549"], ["galatasaray", "645"]]);
const esc = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const clip = (value, length) => {
  const chars = Array.from(String(value || "").trim());
  return chars.length > length ? chars.slice(0, length - 1).join("") + "…" : chars.join("");
};

function crestPath(root, value, name) {
  let relative = String(value || "").replace(/^https:\/\/www\.futbolradar\.com/i, "").replace(/^\/(?!\/)/, "");
  // Only an identifier from the trusted fixture data can select a local copy;
  // the supplied URL is never fetched or exposed.
  const id = relative.match(/(?:^|\/)teams\/(\d{1,8})\.png$/i)?.[1] || derbyIds.get(clubKey(name));
  const allowed = /^(?:img\/teams|assets\/match-share-crests)\/[\w-]+\.png$/i.test(relative) ? [relative] : [];
  if (id) allowed.push("img/teams/" + id + ".png", "public/img/teams/" + id + ".png", "assets/match-share-crests/" + id + ".png");
  for (const candidate of allowed) {
    const file = path.join(root, candidate);
    try {
      if (!fs.statSync(file).isFile() || fs.statSync(file).size > 512 * 1024) continue;
      const image = fs.readFileSync(file);
      if (image.subarray(0, 8).equals(PNG_MAGIC)) return "data:image/png;base64," + image.toString("base64");
    } catch {}
  }
  return null;
}

export function matchShareSvg(root, { home, away, homeLogo, awayLogo, kickoff, confirmedTime, state, score, verifiedBroadcast }) {
  if (!home || !away || !kickoff || !Number.isFinite(Date.parse(kickoff))) return null;
  const crests = [crestPath(root, homeLogo, home), crestPath(root, awayLogo, away)];
  if (crests.some((crest) => !crest)) return null;
  const date = Object.fromEntries(clock.formatToParts(new Date(kickoff)).map(({ type, value }) => [type, value]));
  const when = date.day + "." + date.month + "." + date.year + (confirmedTime ? "  •  " + date.hour + ":" + date.minute + " TSİ" : "");
  const result = state === "post" && [score?.home, score?.away].every((n) => Number.isInteger(n) && n >= 0 && n < 100)
    ? score.home + " – " + score.away : null;
  // Build this label solely from the verified record. Raw fixture labels are not evidence.
  const broadcast = [verifiedBroadcast?.turkey, ...(Array.isArray(verifiedBroadcast?.additionalChannels) ? verifiedBroadcast.additionalChannels : [])]
    .filter((value) => typeof value === "string" && value.trim()).map((value) => value.trim());
  const channel = typeof verifiedBroadcast?.turkey === "string" && verifiedBroadcast.turkey.trim()
    ? clip([...new Set(broadcast)].join(" / "), 80) : "";
  const caption = (name, x) => {
    const value = clip(name, 42);
    const size = Math.min(42, Math.floor(380 / Math.max(1, Array.from(value).length * 0.58)));
    return '<text x="' + x + '" y="430" font-size="' + size + '" font-weight="700">' + esc(value) + '</text>';
  };
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + WIDTH + '" height="' + HEIGHT + '" viewBox="0 0 1200 630">'
    + '<defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#071523"/><stop offset="1" stop-color="#123851"/></linearGradient></defs>'
    + '<rect width="1200" height="630" fill="url(#bg)"/><rect width="1200" height="8" fill="#57ecb0"/>'
    + '<path d="M600 115v355M0 490h1200" stroke="#83b2ce" stroke-opacity=".22"/>'
    + '<g font-family="sans-serif" fill="#f2f8ff" text-anchor="middle">'
    + '<text x="600" y="79" fill="#57ecb0" font-size="34" font-weight="700">FutbolRadar</text>'
    + '<circle cx="305" cy="256" r="110" fill="#e9f4fd"/><circle cx="895" cy="256" r="110" fill="#e9f4fd"/>'
    + '<image x="224" y="175" width="162" height="162" xlink:href="' + crests[0] + '"/>'
    + '<image x="814" y="175" width="162" height="162" xlink:href="' + crests[1] + '"/>'
    + '<rect x="495" y="217" width="210" height="80" rx="20" fill="#10233b" stroke="#57ecb0"/>'
    + '<text x="600" y="273" font-size="51" font-weight="700">' + (result || "VS") + '</text>'
    + caption(home, 305) + caption(away, 895)
    + '<text x="600" y="' + (channel ? 547 : 570) + '" font-size="31" font-weight="700">' + esc(when) + '</text>'
    + (channel ? '<text x="600" y="593" fill="#8ff5ce" font-size="24">' + esc(channel) + '</text>' : '')
    + '</g></svg>';
}

export function writeMatchShareImage(root, slug, card, { checkOnly = false, render } = {}) {
  try {
    if (!/^[a-z0-9-]{1,200}$/.test(slug)) return null;
    const svg = matchShareSvg(root, card);
    if (!svg || checkOnly) return null;
    const fingerprint = createHash("sha256").update(svg).digest("hex").slice(0, 12);
    const relative = "assets/match-share/" + slug + "-" + fingerprint + ".png";
    const target = path.join(root, relative);
    if (!fs.existsSync(target)) {
      if (!render && !Resvg) return null;
      const png = Buffer.from(render ? render(svg) : new Resvg(svg, { font: { loadSystemFonts: false, fontFiles: [FONT], sansSerifFamily: "Inter Variable", defaultFontFamily: "Inter Variable" } }).render().asPng());
      if (png.length < 24 || !png.subarray(0, 8).equals(PNG_MAGIC) || png.readUInt32BE(16) !== WIDTH || png.readUInt32BE(20) !== HEIGHT) return null;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, png);
    }
    return "/" + relative;
  } catch {
    return null;
  }
}

