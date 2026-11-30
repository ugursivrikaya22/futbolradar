/**
 * Yayınlanan sayfalarda kullanılan yerel arma ve oyuncu fotoğrafı adresleri.
 *
 * Dosyalar kökteki `img/` altındadır. `/public/*` kalıcı olarak köke yönlendiği için adres `/img/...` olur.
 * Sayısal olmayan bir takım kimliği arma üretmez; çağıran yer tutucuya
 * düşebilir. Bilinmeyen sayısal kimlik için de yer tutucu dosya vardır.
 */

const TEAM_LOGO_BASE = "/img/teams";
const PLAYER_PHOTO_BASE = "/img/players";
const TEAM_LOGO_PLACEHOLDER = "/img/teams/placeholder.svg";

function teamLogoUrl(id) {
  const value = String(id == null ? "" : id).trim();
  if (!/^\d+$/.test(value)) return "";
  return `${TEAM_LOGO_BASE}/${value}.png`;
}

function teamLogoUrlOrPlaceholder(id) {
  return teamLogoUrl(id) || TEAM_LOGO_PLACEHOLDER;
}

function playerPhotoPublicUrl(idOrUrl) {
  const raw = String(idOrUrl == null ? "" : idOrUrl).trim();
  const fromPath = raw.match(/\/football\/players\/(\d+)\.png(?:$|[?#])/i);
  if (fromPath) return `${PLAYER_PHOTO_BASE}/${fromPath[1]}.png`;
  if (/^\d+$/.test(raw)) return `${PLAYER_PHOTO_BASE}/${raw}.png`;
  return "";
}

module.exports = {
  TEAM_LOGO_BASE,
  PLAYER_PHOTO_BASE,
  TEAM_LOGO_PLACEHOLDER,
  teamLogoUrl,
  teamLogoUrlOrPlaceholder,
  playerPhotoPublicUrl
};
