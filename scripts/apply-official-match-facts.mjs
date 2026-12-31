#!/usr/bin/env node
/**
 * Resmî maç olgularını fikstür takvimine işler.
 * `prebuild` hydrate sonrasında koşar; derleme yer tutucu TBD kaydı görmez.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { applyOfficialMatchFactsToCalendar } = require("../services/officialMatchFacts.js");

const root = process.cwd();
const files = ["data/fixture-calendar.json", "public/data/fixture-calendar.json"];
let total = 0;
for (const relative of files) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) continue;
  const calendar = JSON.parse(fs.readFileSync(file, "utf8"));
  const { changed } = applyOfficialMatchFactsToCalendar(calendar);
  if (changed) {
    fs.writeFileSync(file, `${JSON.stringify(calendar, null, 2)}\n`, "utf8");
    total += changed;
    console.log(`[official-match-facts] ${relative}: ${changed} kayıt güncellendi`);
  } else {
    console.log(`[official-match-facts] ${relative}: değişiklik yok`);
  }
}
if (!total) console.log("[official-match-facts] takvim zaten resmî olgularla uyumlu");
