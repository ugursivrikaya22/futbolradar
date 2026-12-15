#!/usr/bin/env node
/**
 * YAYIN KAPSAMI.
 *
 * Oynanmamış maçlarda kanalı boş kalanları lig lig sayar. Görünür
 * "Yayın bilgisi bekleniyor" / "Kanal bilgisi bekleniyor" yer tutucusu
 * varsa çıkar. Doğrulanmış ligin yaklaşan kartında kanal satırı olmak
 * zorundadır; tabloda olmayan lig boş kalabilir.
 *
 *   node scripts/test-broadcast-coverage.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { broadcastChannel, cardBroadcastLabel } = require("../services/broadcastSchedule.js");
const { LEAGUE_BROADCASTERS } = require("../services/broadcastTable.js");
const { curatedMatches } = require("../services/providers/mockProvider.js");
const { canonicalStatus, PLAYED_STATES } = require("../services/matchStatus.js");
const { resolveCompetitionId } = require("../services/competitionCatalog.js");
const { broadcastLineHtml } = require("./lib/matchCards.mjs");

const PLACEHOLDER = /Yayın bilgisi bekleniyor|Kanal bilgisi bekleniyor|data-broadcast="pending"|data-channel="pending"/;

const rights = JSON.parse(fs.readFileSync(path.join(root, "data", "broadcast-rights-intl.json"), "utf8"));
assert.ok(!JSON.stringify(rights).includes("A1 Sports"), "doğrulanmayan A1 Sports veri dosyasında yok");

const counts = new Map();
let shown = 0;
let withChannel = 0;
for (const match of curatedMatches()) {
  if (!match || PLAYED_STATES.has(canonicalStatus(match.status))) continue;
  const id = resolveCompetitionId(match) || "(tanımsız)";
  if (!counts.has(id)) counts.set(id, { total: 0, withChannel: 0, empty: 0 });
  const row = counts.get(id);
  row.total += 1;
  shown += 1;
  if (broadcastChannel(match, "tr")) {
    row.withChannel += 1;
    withChannel += 1;
  } else {
    row.empty += 1;
  }
}

console.log("broadcast-coverage: oynanmamış maçlar, Türkiye kanalı");
console.log("lig\ttoplam\tkanallı\tboş");
const ordered = [...counts.entries()].sort((a, b) => b[1].empty - a[1].empty || b[1].total - a[1].total);
for (const [id, row] of ordered) {
  if (row.total < 1) continue;
  if (!LEAGUE_BROADCASTERS[id] && row.total < 5) continue;
  console.log(`${id}\t${row.total}\t${row.withChannel}\t${row.empty}`);
}
console.log(`TOPLAM\t${shown}\t${withChannel}\t${shown - withChannel}`);

for (const [id, channels] of Object.entries(LEAGUE_BROADCASTERS)) {
  const row = counts.get(id);
  if (!row || !row.total) continue;
  assert.equal(row.empty, 0, `${id}: doğrulanmış yayıncı (${channels.join(" / ")}) varken ${row.empty} maç boş`);
}

const files = [
  "index.html",
  "bugunun-maclari.html",
  "bugun-hangi-mac-hangi-kanalda.html",
  "yarinki-maclar-hangi-kanalda.html",
  "en/index.html",
  "en/todays-matches.html",
  "en/match-centre.html"
];
for (const id of Object.keys(LEAGUE_BROADCASTERS)) {
  const leaguePage = path.join(root, "lig", `${id}.html`);
  if (fs.existsSync(leaguePage)) files.push(`lig/${id}.html`);
}

const generator = fs.readFileSync(path.join(root, "scripts", "generate-league-pages.mjs"), "utf8");
assert.match(generator, /cardBroadcastLabel\(match, "tr"\)/, "lig sayfası aynı çözümleyiciyi kullanmalı");
assert.match(
  fs.readFileSync(path.join(root, "scripts", "generate-en-league-pages.mjs"), "utf8"),
  /cardBroadcastLabel\(match, "en"\)/,
  "İngilizce lig sayfası ABD kanalını aynı çözümleyiciden almalı"
);
assert.match(
  fs.readFileSync(path.join(root, "scripts", "generate-broadcast-schedule-page.mjs"), "utf8"),
  /broadcastLabel\(match, "tr"\)/,
  "hangi kanalda sayfası aynı çözümleyiciyi kullanmalı"
);

for (const relative of files) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, "utf8");
  assert.doesNotMatch(html, PLACEHOLDER, `${relative}: yer tutucu yayın yazısı`);
  assert.ok(!html.includes("A1 Sports"), `${relative}: doğrulanmayan A1 Sports`);
}

const sample = cardBroadcastLabel({ competitionId: "sampiyonlar-ligi", league: "UEFA Champions League", kickoff: "2027-02-01T20:00:00+03:00", status: "SCHEDULED" }, "tr");
assert.equal(broadcastLineHtml(sample).includes("bekleniyor"), false);
assert.match(broadcastLineHtml(sample), /TRT/);
assert.equal(broadcastLineHtml(null), "");

console.log("broadcast-coverage: yer tutucu yok, doğrulanmış liglerin yaklaşan kartlarında kanal var");
