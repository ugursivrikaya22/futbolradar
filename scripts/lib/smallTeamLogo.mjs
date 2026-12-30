const TEAM_LOGO_RE = /(?:(?:https?:\/\/(?:www\.)?futbolradar\.com)?\/medya\/takim\/|(?:https?:\/\/media\.api-sports\.io)?\/(?:media\/)?football\/teams\/|\/media\/football\/teams\/)(\d+)\.png(?:[?#].*)?$/i;

export const SMALL_TEAM_LOGO_MAX_PX = 48;
export const SMALL_TEAM_LOGO_DIR = "assets/team-logos";

export function teamLogoId(url) {
  const match = String(url || "").trim().match(TEAM_LOGO_RE);
  return match ? match[1] : null;
}

export function smallTeamLogoPath(id) {
  return `/${SMALL_TEAM_LOGO_DIR}/${id}.webp`;
}

export function smallTeamLogoSrc(url, sizePx) {
  const size = Number(sizePx);
  if (!url || !Number.isFinite(size) || size <= 0 || size > SMALL_TEAM_LOGO_MAX_PX) return url;
  const id = teamLogoId(url);
  return id ? smallTeamLogoPath(id) : url;
}
