#!/usr/bin/env node
/**
 * DÜNYA YILDIZLARI — HAFTALIK ANALİZ PARAGRAFI.
 *
 * Her yıldızın "Oyun stili ve rolü" paragrafını o anki gerçek veriden
 * (sezon istatistiği + kayıtlı son maçlar) kurar ve
 * data/world-stars-analysis.json'a dondurur. Sayfa üreticisi bu kaydı
 * 8 gün boyunca kullanır; böylece istatistikler her maçtan sonra
 * tazelenirken paragraf haftada bir değişir.
 * Haftalık koşu: .github/workflows/world-stars.yml (Pazartesi).
 *
 *   node scripts/refresh-world-star-analyses.mjs           # kuru koşu
 *   node scripts/refresh-world-star-analyses.mjs --apply   # yazar
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const WS = require("../services/worldStars.js");

export function buildAnalysisState({ now = new Date() } = {}) {
  const config = WS.loadConfig();
  const stars = [...config.players, ...(Array.isArray(config.alumni) ? config.alumni : [])];
  // Dondurulmuş kayıt yok sayılır: paragraf taze veriden kurulsun.
  const models = WS.buildWorldStars({ config: { ...config, players: stars }, analysisState: null, now });
  const players = {};
  for (const m of models) {
    const tr = WS.composeAnalysis(m, "tr");
    const en = WS.composeAnalysis(m, "en");
    if (tr || en) players[m.id] = { tr, en };
  }
  return {
    _comment: "Haftalık dondurulmuş analiz paragrafları (scripts/refresh-world-star-analyses.mjs). Elle düzenlenmez.",
    generatedAt: now.toISOString(),
    players
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const state = buildAnalysisState();
  const count = Object.keys(state.players).length;
  if (process.argv.includes("--apply")) {
    fs.writeFileSync(WS.ANALYSIS_PATH, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    console.log(`[world-stars-analysis] ${count} paragraf yazıldı (${state.generatedAt})`);
  } else {
    console.log(`[world-stars-analysis] ${count} paragraf hazır (kuru koşu; --apply ile yazılır)`);
  }
}
