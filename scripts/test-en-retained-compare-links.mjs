#!/usr/bin/env node
/**
 * Korunan İngilizce oyuncu sayfası, artık üretilmeyen kıyas sayfasına
 * bağlanmamalı — Türkçe (`karsilastirma/`) ya da önceki koşuda çevrilmiş
 * İngilizce (`../compare/`) bağlantı fark etmez. 17 Aralık 2026 tam
 * derlemesi, en/player/mete-demir.html içindeki iki `../compare/` bağlantısı
 * yüzünden üretim kapısında durdu.
 */
import assert from "node:assert/strict";
import { rewriteUnbuiltComparisonLinks } from "./lib/englishPlayerProfiles.mjs";

const built = new Set(["a-vs-b"]);
const fallback = "../../oyuncu-karsilastir.html";
const html = [
  '<a href="../compare/a-vs-b.html">',
  '<a href="../compare/x-vs-y.html">',
  '<a href="../../karsilastirma/a-vs-b.html">',
  '<a href="../../karsilastirma/x-vs-y.html">',
  '<a href="/karsilastirma/x-vs-y.html">',
  '<a href="../news/x-vs-y.html">'
].join("");
const out = rewriteUnbuiltComparisonLinks(html, built, fallback);

assert.ok(out.includes('href="../compare/a-vs-b.html"'), "üretilen İngilizce kıyas bağlantısı korunmalı");
assert.ok(out.includes('href="../../karsilastirma/a-vs-b.html"'), "üretilen Türkçe kıyas bağlantısı korunmalı");
assert.ok(!out.includes("x-vs-y.html\">") || out.includes('href="../news/x-vs-y.html"'), "haber bağlantısı değişmemeli");
assert.ok(!/compare\/x-vs-y|karsilastirma\/x-vs-y/.test(out), "üretilmeyen kıyas bağlantısı seçiciye çevrilmeli");
assert.equal((out.match(/oyuncu-karsilastir\.html/g) || []).length, 3, "üç kırık bağlantı seçiciye gitmeli");

console.log("test-en-retained-compare-links: korunan sayfadaki üretilmeyen TR ve EN kıyas bağlantıları seçiciye çevriliyor.");
