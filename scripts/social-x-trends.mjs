#!/usr/bin/env node
/**
 * X gündem paylaşımı — tek koşu (elle ya da yerel önizleme).
 *   node scripts/social-x-trends.mjs                       # X gündemini okur; bayrak/anahtar yoksa KURU KOŞU
 *   node scripts/social-x-trends.mjs --local --dry-run --trends="#KASvFB,Dia Saba,#AzizYıldırımİstifa"
 *   [--now=2026-12-19T00:20:00+03:00]
 * Gerçek gönderim: X_TRENDS_ENABLED=1 + X anahtarları (OAuth 1.0a ya da 2.0) + SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { runXTrends, FILES } = require("../services/socialAutopost/xTrends.js");
const { loadJsonFromDisk } = require("../services/socialAutopost/common.js");

const args = process.argv.slice(2);
const arg = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const now = arg("now") ? new Date(arg("now")) : new Date();
const env = args.includes("--dry-run") ? { ...process.env, X_TRENDS_ENABLED: "0" } : process.env;
const data = args.includes("--local") ? loadJsonFromDisk(FILES) : undefined;
const trends = arg("trends") ? arg("trends").split(",").map((s) => ({ trend_name: s.trim() })).filter((t) => t.trend_name) : undefined;
const summary = await runXTrends({ env, now, data, trends });
console.log(JSON.stringify({ mode: summary.mode, reason: summary.reason, trends: summary.trends, candidates: summary.candidates, rejected: summary.rejected, posted: summary.posted, skipped: summary.skipped }, null, 2));
