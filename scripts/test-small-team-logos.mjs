import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { smallTeamLogoSrc, teamLogoId } from "./lib/smallTeamLogo.mjs";
import { rewriteLogoHtml } from "./rewrite-small-team-logos.mjs";

assert.equal(teamLogoId("/media/football/teams/645.png"), "645");
assert.equal(teamLogoId("https://media.api-sports.io/football/teams/42.png"), "42");
assert.equal(teamLogoId("/medya/takim/51.png"), "51");
assert.equal(smallTeamLogoSrc("/media/football/teams/645.png", 22), "/assets/team-logos/645.webp");
assert.equal(smallTeamLogoSrc("/media/football/teams/645.png", 64), "/media/football/teams/645.png");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fr-logos-"));
const previous = process.cwd();
try {
  fs.mkdirSync(path.join(dir, "assets", "team-logos"), { recursive: true });
  fs.writeFileSync(path.join(dir, "assets", "team-logos", "645.webp"), "webp");
  process.chdir(dir);
  const html = '<img class="home-standing-logo" src="/media/football/teams/645.png" alt="" width="22" height="22" />';
  const rewritten = rewriteLogoHtml(html);
  assert.match(rewritten, /\/assets\/team-logos\/645\.webp/);
  assert.match(rewritten, /data-full-logo="\/media\/football\/teams\/645\.png"|onerror=/);
  const large = rewriteLogoHtml('<img src="/media/football/teams/645.png" width="96" height="96" />');
  assert.match(large, /\/media\/football\/teams\/645\.png/);
} finally {
  process.chdir(previous);
  fs.rmSync(dir, { recursive: true, force: true });
}

const ignore = fs.readFileSync(".vercelignore", "utf8");
assert.doesNotMatch(
  ignore,
  /^public\/?$/m,
  "Vercel strips .vercelignore paths before npm run build; public/index.html is a build input"
);
assert.ok(fs.existsSync("public/index.html"), "public/index.html must be present for the production build");
assert.match(
  fs.readFileSync("scripts/build-referee-agenda.mjs", "utf8"),
  /public\/index\.html/,
  "referee agenda build still writes the public homepage mirror"
);
assert.match(fs.readFileSync("vercel.json", "utf8"), /"source": "\/public\/:path\*"/);
console.log("small team logo tests passed");
