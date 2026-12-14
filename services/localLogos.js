/**
 * KULÜP VE LİG ARMALARI KENDİ ADRESİMİZDEN SUNULUR.
 *
 * Armalar `media.api-sports.io` üzerinden çekiliyordu. Artık her arma ve
 * bayrak adresi sitenin kendi yoluna çevrilir:
 *
 *   https://media.api-sports.io/football/teams/645.png   → /assets/logos/football/teams/645.webp
 *   https://media.api-sports.io/football/leagues/203.png → /assets/logos/football/leagues/203.webp
 *   https://media.api-sports.io/flags/tr.svg             → /assets/logos/flags/tr.svg
 *
 * Dosyalar `scripts/download-club-logos.mjs` ile `assets/logos/` altına
 * indirilir. Henüz indirilmemiş bir arma için (sonradan eklenen kulüp)
 * vercel.json'daki yeniden yazma kuralı aynı yolu karşılar; Vercel önce
 * diskteki dosyaya baktığı için indirilen armalar her zaman yerelden gelir.
 *
 * Oyuncu fotoğrafları (football/players) bu kapsamda DEĞİLDİR.
 */
const LOGO_URL_RE = /https?:\/\/media\.api-sports\.io\/(football\/(?:teams|leagues)\/\d+)\.png|https?:\/\/media\.api-sports\.io\/(flags\/[a-z0-9-]+\.svg)/g;
// JSON içinde kaçışlı yazılmış eğik çizgiler ("https:\/\/media...").
const ESCAPED_LOGO_URL_RE = /https?:\\\/\\\/media\.api-sports\.io\\\/(football\\\/(?:teams|leagues)\\\/\d+)\.png|https?:\\\/\\\/media\.api-sports\.io\\\/(flags\\\/[a-z0-9-]+\.svg)/g;

const LOGO_BASE = "/assets/logos";

function teamLogoPath(providerId) {
  const id = String(providerId == null ? "" : providerId).trim();
  return /^\d+$/.test(id) ? `${LOGO_BASE}/football/teams/${id}.webp` : "";
}

function localLogoUrl(url) {
  const value = String(url == null ? "" : url);
  return value.replace(LOGO_URL_RE, (all, crest, flag) => (crest ? `${LOGO_BASE}/${crest}.webp` : `${LOGO_BASE}/${flag}`));
}

/** Bir metin (HTML, JS, JSON) içindeki bütün arma adreslerini çevirir. */
function localizeLogoUrls(text) {
  const value = String(text);
  if (!value.includes("media.api-sports.io")) return value;
  return value
    .replace(LOGO_URL_RE, (all, crest, flag) => (crest ? `${LOGO_BASE}/${crest}.webp` : `${LOGO_BASE}/${flag}`))
    .replace(ESCAPED_LOGO_URL_RE, (all, crest, flag) => (crest ? `\\/assets\\/logos\\/${crest}.webp` : `\\/assets\\/logos\\/${flag}`));
}

module.exports = { LOGO_BASE, teamLogoPath, localLogoUrl, localizeLogoUrls };
