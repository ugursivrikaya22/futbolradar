/**
 * Yayındaki HTML ve tarayıcı JS'i sağlayıcı adını taşımaz.
 * Sunucu kodu, testler ve veri dosyaları bu taramaya girmez.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { stripProviderFromHtml, containsProviderName, CREDIT_TR, CREDIT_EN } from "./lib/providerSurface.mjs";

const require = createRequire(import.meta.url);
const { teamLogoUrl, teamLogoUrlOrPlaceholder, playerPhotoPublicUrl, TEAM_LOGO_PLACEHOLDER } = require("../services/publicMedia.js");

const root = process.cwd();
const SKIP_DIRS = new Set(["node_modules", ".git", ".vercel", "work", "outputs", "scripts", "services", "server", "tests", "api", "data"]);
const FORBIDDEN = /api-sports|api[-\s]football/i;

function collect(dir, found, ext) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, found, ext);
    else if (entry.name.endsWith(ext)) found.push(full);
  }
}

const html = [];
const js = [];
collect(root, html, ".html");
collect(root, js, ".js");

const hits = [];
for (const file of html.concat(js)) {
  const text = fs.readFileSync(file, "utf8");
  if (!FORBIDDEN.test(text)) continue;
  const line = text.split(/\n/).findIndex((row) => FORBIDDEN.test(row));
  hits.push(`${path.relative(root, file)}:${line + 1}`);
  if (hits.length >= 12) break;
}
assert.equal(hits.length, 0, `yayın dosyasında sağlayıcı adı: ${hits.join("; ")}`);

const sample = stripProviderFromHtml('<html lang="tr"><p>Kaynak: API-Football maç reytingleri ve doğrulanmış sezon istatistikleri.</p><img src="https://media.api-sports.io/football/teams/645.png" alt="Galatasaray" width="28" height="28"></html>');
assert.equal(containsProviderName(sample), false);
assert.ok(sample.includes(CREDIT_TR));
assert.ok(sample.includes('src="/public/img/teams/645.png"'));
assert.ok(sample.includes('alt="Galatasaray"'));
assert.ok(sample.includes('width="28"'));

const english = stripProviderFromHtml('<html lang="en"><p>Source: API-Football match ratings and verified season statistics.</p></html>');
assert.ok(english.includes(CREDIT_EN));
assert.equal(containsProviderName(english), false);

assert.equal(teamLogoUrl("645"), "/public/img/teams/645.png");
assert.equal(teamLogoUrl("mock-1"), "");
assert.equal(teamLogoUrlOrPlaceholder("nope"), TEAM_LOGO_PLACEHOLDER);
assert.equal(playerPhotoPublicUrl("https://media.api-sports.io/football/players/276.png"), "/public/img/players/276.png");
assert.equal(containsProviderName(teamLogoUrlOrPlaceholder("12")), false);
assert.ok(fs.existsSync(path.join(root, "public/img/teams/placeholder.svg")));
assert.ok(!FORBIDDEN.test(fs.readFileSync(path.join(root, "public/img/teams/placeholder.svg"), "utf8")));

console.log(`provider surface ok (${html.length} html, ${js.length} js)`);
