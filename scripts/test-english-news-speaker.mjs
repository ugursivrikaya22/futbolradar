#!/usr/bin/env node
/**
 * Bekçi: konuşan kişi özgün başlıkta doğrulanmadan "X speaks on ..." haberi
 * üretilmez; elle kaldırılan haber (data/removed-news.json) geri gelmez.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const E = require("../services/englishNews.js");

// "Foul? Hair pull?" iki ayrı sorudur; kişi adı değildir.
assert.equal(E.extractPersonName("Blatant handball? Foul? Hair pull? - Man City fury in Arsenal draw"), null);
assert.equal(E.isVerifiedSpeaker("Pep Guardiola says City deserved more", "Pep Guardiola"), true);
assert.equal(E.isVerifiedSpeaker("'We were robbed' - Pep Guardiola", "Pep Guardiola"), true);
assert.equal(E.isVerifiedSpeaker("Hansi Flick: 'We need more'", "Hansi Flick"), true);
assert.equal(E.isVerifiedSpeaker("Vote for your Barclays Manager of the Month", "Barclays Manager"), false);
assert.equal(E.isVerifiedSpeaker("Jude Bellingham sent off for diving", "Jude Bellingham"), false);

const item = (title, link = "https://example.com/a") => ({ title, link, sourceName: "BBC Sport", publishedAt: "2026-11-29T20:44:18Z" });
const feed = { id: "bbc-football", name: "BBC Sport" };
const verified = E.buildEnglishArticle({ item: item("Pep Guardiola says Manchester City deserved more"), feed });
assert.equal(verified.title, "Pep Guardiola speaks on the Manchester City agenda");
const unverified = E.buildEnglishArticle({ item: item("Vote for your Barclays Manager of the Month at Manchester City"), feed });
assert.doesNotMatch(unverified.title, /speaks on/, "doğrulanmamış kişiyle açıklama haberi yazılmaz");
assert.equal(unverified.person, null);

// Kayıtlı eski haber: doğrulanmamış konuşmacı → yayından düşer.
const stale = { ...verified, slug: "x-statement-1", person: "Foul Hair", sourceName: "BBC Sport",
  sources: [{ name: "BBC Sport — Blatant handball? Foul? Hair pull? - Man City fury in Arsenal draw", url: "https://example.com/b" }] };
assert.equal(E.hasUnverifiedSpeaker(stale), true);
assert.equal(E.isStillAcceptable(stale), false);

// Elle kaldırılan haber: aynı kaynak beslemeden yeniden gelse de yayımlanmaz.
const removed = E.buildEnglishArticle({ item: item("Blatant handball? Foul? Hair pull? - Man City fury in Arsenal draw", "https://www.bbc.co.uk/sport/football/articles/c9m2j7nxg8kmo?at_medium=RSS&at_campaign=rss"), feed });
assert.equal(E.isRemovedNews(removed), true);
assert.equal(E.isPublishableEnglish(removed), false);

// Yayındaki veri ve sayfalar temiz.
const stored = JSON.parse(fs.readFileSync("data/news-en.json", "utf8"));
assert.equal(stored.filter(E.hasUnverifiedSpeaker).length, 0, "news-en.json doğrulanmamış konuşmacı taşıyor");
assert.ok(!stored.some((a) => a.slug === "manchester-city-foul-hair-statement-ebf9d11d"));
assert.ok(!fs.existsSync("en/news/manchester-city-foul-hair-statement-ebf9d11d.html"));
for (const file of ["en/news.html", "en/index.html"]) {
  if (fs.existsSync(file)) assert.ok(!fs.readFileSync(file, "utf8").includes("Foul Hair"), `${file} kaldırılan haberi listeliyor`);
}
console.log("english news speaker: doğrulanmamış konuşmacı ve kaldırılan haber kuralları OK");
