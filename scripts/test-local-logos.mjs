#!/usr/bin/env node
/**
 * Kulüp/lig armaları ve bayraklar sitenin kendi yolundan (/assets/logos)
 * sunulur: dönüştürücü, API yanıtı, derleme adımı, Vercel geri düşüşü ve
 * istemci kodu. Oyuncu fotoğraflarına dokunulmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { localLogoUrl, localizeLogoUrls, teamLogoPath } = require("../services/localLogos.js");

assert.equal(localLogoUrl("https://media.api-sports.io/football/teams/645.png"), "/assets/logos/football/teams/645.webp");
assert.equal(localLogoUrl("https://media.api-sports.io/football/leagues/203.png"), "/assets/logos/football/leagues/203.webp");
assert.equal(localLogoUrl("https://media.api-sports.io/flags/tr.svg"), "/assets/logos/flags/tr.svg");
assert.equal(localLogoUrl("https://media.api-sports.io/football/players/276.png"), "https://media.api-sports.io/football/players/276.png", "oyuncu fotoğrafı kapsam dışı");
assert.equal(teamLogoPath("645"), "/assets/logos/football/teams/645.webp");
assert.equal(teamLogoPath("mock-1"), "", "rakam olmayan kimlikten arma türetilmez");
assert.equal(
  localizeLogoUrls('{"logo":"https:\\/\\/media.api-sports.io\\/football\\/teams\\/1.png","b":"https://media.api-sports.io/football/teams/2.png"}'),
  '{"logo":"\\/assets\\/logos\\/football\\/teams\\/1.webp","b":"/assets/logos/football/teams/2.webp"}',
  "kaçışlı JSON adresleri de çevrilir"
);

// API yanıtı
const { sendJson } = require("../api/_utils.js");
let sent;
sendJson({ setHeader() {}, status() { return this; }, json(payload) { sent = payload; } }, 200, { data: [{ logo: "https://media.api-sports.io/football/teams/645.png" }] });
assert.equal(sent.data[0].logo, "/assets/logos/football/teams/645.webp");

// Derleme adımı ve Vercel geri düşüşü
const { POSTPROCESS_CHAIN } = await import("./lib/postprocessChain.mjs");
const ids = POSTPROCESS_CHAIN.map((step) => step.id);
assert.ok(ids.includes("local-logos"), "son işlem zincirinde local-logos adımı var");
assert.ok(ids.indexOf("local-logos") < ids.indexOf("asset-version"), "asset-version en sonda kalır");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
for (const kind of ["teams", "leagues"]) {
  assert.ok(vercel.rewrites.some((r) => r.source === `/assets/logos/football/${kind}/:id.webp`), `${kind}: indirilmemiş arma için geri düşüş`);
}

// İstemci kodu sağlayıcı adresinden arma kurmaz
for (const file of ["app.js", "site.js", "scripts/lib/matchCards.mjs", "services/homePoll.js", "services/motmWeekly.js"]) {
  const code = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(code, /media\.api-sports\.io\/football\/teams/, `${file}: arma yerel yoldan`);
}

// İndirilen armalar
const teamsDir = path.join(root, "assets", "logos", "football", "teams");
const count = fs.existsSync(teamsDir) ? fs.readdirSync(teamsDir).filter((f) => f.endsWith(".webp")).length : 0;
assert.ok(count > 1000, `yerel kulüp arması sayısı beklenenden az: ${count}`);
for (const id of ["645", "611", "549", "998"]) { // Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor
  assert.ok(fs.existsSync(path.join(teamsDir, `${id}.webp`)), `${id}.webp yerelde olmalı`);
}
console.log(`local-logos: ok (${count} kulüp arması yerelde)`);
