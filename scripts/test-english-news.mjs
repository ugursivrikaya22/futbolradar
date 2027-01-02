#!/usr/bin/env node
/**
 * İNGİLİZCE HABER AKIŞI — SÖZLEŞME DENETİMİ.
 *
 * Bu akışın var olma sebebi tek bir kuraldı: /en sayfalarında Türkçe
 * cümle kalmayacak. Denetim önce bu kuralı, sonra akışın kendi
 * kalitesini (özgünlük, künye, sınıflama, bayatlama) sabitler.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  buildEnglishArticle,
  containsTurkish,
  detectClub,
  detectCompetition,
  detectEventType,
  hasLatinPublisherName,
  isPublishableEnglish,
  isRemovedEnglishNews,
  isStillAcceptable,
  isVerifiedSpeaker,
  withVerifiedSpeaker,
  jaccard,
  rankEnglishNews,
  ENGLISH_FEEDS
} = require("../services/englishNews.js");
const { STATUS } = require("../services/editorialStatus.js");

console.log("english-news");

const NOW = new Date("2026-09-16T12:00:00.000Z");
const make = (title, sourceName, link, publishedAt = "2026-09-16T11:30:00.000Z") =>
  buildEnglishArticle({
    item: { title, sourceName, link, publishedAt },
    feed: { id: "test-feed", competition: "World football" },
    now: NOW
  });

// ── 1. KAYNAK CÜMLESİ KOPYALANMAZ ────────────────────────────────────────
{
  const headline = "Arsenal complete stunning deadline day signing of Real Madrid midfielder";
  const article = make(headline, "BBC Sport", "https://www.bbc.co.uk/sport/football/1");
  assert.notEqual(article.title, headline, "kaynak başlığı olduğu gibi kullanılmamalı");
  for (const paragraph of article.body) {
    assert.ok(
      jaccard(paragraph, headline) < 0.6,
      `gövde cümlesi kaynağa fazla benziyor: ${paragraph}`
    );
  }
  // Kaynak yine de AÇIKÇA belirtilmeli — özgünlük, künyesizlik demek değil.
  assert.ok(article.sources.length > 0, "kaynak künyesi olmalı");
  assert.ok(article.sources[0].url.includes("bbc.co.uk"), "künye özgün adrese gitmeli");
  assert.ok(article.body.join(" ").includes("BBC Sport"), "kaynak gövdede anılmalı");
}

// ── 2. AKIŞA TÜRKÇE CÜMLE GİREMEZ ────────────────────────────────────────
{
  const article = make(
    "Fenerbahce sign a new goalkeeper",
    "Sky Sports",
    "https://www.skysports.com/news/1"
  );
  const composed = [article.title, article.summary, ...article.body].join(" ");
  assert.equal(containsTurkish(composed), false, `üretilen metin Türkçe taşıyor: ${composed}`);
  assert.equal(article.lang, "en", "kayıt İngilizce olarak işaretlenmeli");

  // Özel isim geçebilir; dil yapısı geçemez.
  assert.equal(containsTurkish("Fenerbahçe and Beşiktaş meet on Sunday"), false,
    "kulüp adları Türkçe sızıntı sayılmamalı");
  assert.equal(containsTurkish("Fenerbahçe'de transfer görüşmesi yapıldı"), true,
    "gerçek Türkçe cümle yakalanmalı");
}

// ── 3. TÜRKÇE KAYIT İNGİLİZCE AKIŞTAN ELENİR ─────────────────────────────
{
  const leaked = {
    slug: "sizinti",
    title: "Galatasaray'da transfer gündemi",
    summary: "Sporx'in haberine göre bir açıklama aktarıldı.",
    body: ["Sporx'in haberine göre bir açıklama aktarıldı."],
    sources: [{ name: "Sporx", url: "https://www.sporx.com/1" }]
  };
  assert.equal(isPublishableEnglish(leaked), false,
    "Türkçe kayıt İngilizce akışta yayımlanmamalı");
}

// ── 4. KÜNYESİZ KAYIT YAYIMLANMAZ ────────────────────────────────────────
{
  const orphan = { slug: "x", title: "Arsenal win", summary: "Arsenal win.", body: [], sources: [] };
  assert.equal(isPublishableEnglish(orphan), false, "kaynaksız kayıt yayımlanmamalı");
}

// ── 5. SINIFLAMA: "DRAW" İKİ ANLAMA GELİR ────────────────────────────────
{
  assert.equal(detectEventType("Galatasaray held to a draw in Champions League opener"), "result",
    "beraberlik maç sonucu olmalı");
  assert.equal(detectEventType("The draw for the Europa League group stage takes place Friday"), "competition",
    "kura çekimi takvim haberi olmalı");
}

// ── 6. BAŞLIK TURNUVA SÖYLEMİYORSA KULÜBÜN LİGİNE DÜŞÜLÜR ────────────────
{
  assert.equal(detectClub("Arsenal complete signing"), "Arsenal");
  assert.equal(detectCompetition("Arsenal complete signing", { competition: "World football" }, "Arsenal"),
    "Premier League", "kulüp biliniyorsa ligi de bilinir");
  // Kulüp de bilinmiyorsa genel etiket kalır — uydurma lig atanmaz.
  assert.equal(detectCompetition("Refereeing standards under review", { competition: "World football" }, null),
    "World football");
}

// ── 7. RESMÎ KAYNAK RESMÎ DURUM VERİR ────────────────────────────────────
{
  const official = make("UEFA confirms new Champions League format", "UEFA", "https://www.uefa.com/news/1");
  assert.equal(official.editorialStatus, STATUS.OFFICIAL, "uefa.com resmî sayılmalı");
  assert.ok(official.editorialStatusLabel.en, "İngilizce rozet metni olmalı");
}

// ── 8. BAYAT İÇERİK GERİ PLANA ALINIR, SİLİNMEZ ──────────────────────────
{
  const fresh = make("Chelsea sign defender", "BBC Sport", "https://www.bbc.co.uk/1", "2026-09-16T11:00:00.000Z");
  const stale = make("Everton sign defender", "BBC Sport", "https://www.bbc.co.uk/2", "2026-09-01T11:00:00.000Z");
  const ranked = rankEnglishNews([stale, fresh], { now: NOW });
  assert.equal(ranked[0].slug, fresh.slug, "taze haber üste çıkmalı");
  assert.equal(ranked.length, 2, "bayat haber listeden SİLİNMEMELİ, yalnızca aşağı inmeli");
}

// ── 9. ÖNCELİKLİ TURNUVA ÖNE ÇIKAR ───────────────────────────────────────
{
  const sameMoment = "2026-09-16T11:00:00.000Z";
  const ucl = make("Champions League fixtures confirmed", "UEFA", "https://www.uefa.com/3", sameMoment);
  const minor = make("Refereeing standards under review", "BBC Sport", "https://www.bbc.co.uk/4", sameMoment);
  const ranked = rankEnglishNews([minor, ucl], { now: NOW });
  assert.equal(ranked[0].slug, ucl.slug, "Şampiyonlar Ligi haberi öne çıkmalı");
}

// ── 10. AYNI GİRDİ AYNI SLUG'I ÜRETİR ────────────────────────────────────
{
  const a = make("Napoli appoint new head coach", "ESPN", "https://www.espn.com/1");
  const b = make("Napoli appoint new head coach", "ESPN", "https://www.espn.com/1");
  assert.equal(a.slug, b.slug, "aynı girdi her koşuda aynı adresi üretmeli");
  const other = make("Napoli appoint new head coach", "ESPN", "https://www.espn.com/2");
  assert.notEqual(a.slug, other.slug, "farklı kaynak farklı kayıt olmalı");
}

// ── 11. BESLEMELER İNGİLİZCE VE BENZERSİZ ────────────────────────────────
{
  const ids = ENGLISH_FEEDS.map((feed) => feed.id);
  assert.equal(new Set(ids).size, ids.length, "besleme kimlikleri benzersiz olmalı");
  for (const feed of ENGLISH_FEEDS) {
    assert.ok(/^https:\/\//.test(feed.url), `${feed.id} https olmalı`);
  }
}

// ── 12. BİRLEŞİK AKIŞ: EDİTORYAL + TAZELİK ─────────────────────────────
//
// /en üst akışı indekslenebilir editoryal haberlere aittir. İnce keşif
// şablonları (noindex) silinmez ama editoryalin üstüne çıkamaz. Çeviri
// akışa girebilir; köken cezası yalnızca aynı günkü taze kayıtlarda küçük
// bir fark yaratır ve 48 saati aşmış kaydın altına düşürmez.
{
  const editorialTranslated = {
    slug: "editorial-translated-fresh",
    title: "Fenerbahce confirm midfielder signing",
    summary: "The club confirmed the signing through an official channel.",
    body: ["The club confirmed the signing through an official channel. ".repeat(20)],
    sources: [{ name: "FutbolRadar", url: "https://www.futbolradar.com/1" }],
    origin: "translated",
    editorialStatus: STATUS.OFFICIAL,
    isBreaking: true,
    publishedAt: "2026-09-16T11:59:00.000Z"
  };
  const staleThinEnglish = {
    ...make("Refereeing standards under review", "BBC Sport", "https://www.bbc.co.uk/9"),
    publishedAt: "2026-09-13T08:00:00.000Z"
  };

  assert.equal(isPublishableEnglish(editorialTranslated), true,
    "İngilizce metni olan çeviri akışa girebilmeli");

  const ranked = rankEnglishNews([staleThinEnglish, editorialTranslated], { now: NOW });
  assert.equal(ranked[0].slug, editorialTranslated.slug,
    "taze editoryal çeviri, bayat ince keşif kaydının üstünde olmalı");
  assert.equal(ranked[1].slug, staleThinEnglish.slug, "ince keşif kaydı listeden düşmemeli");

  const sameDayEnglish = {
    slug: "editorial-english-same-day",
    title: "UEFA confirms Champions League kick-off times",
    summary: "UEFA published the confirmed kick-off times.",
    body: ["UEFA published the confirmed kick-off times. ".repeat(20)],
    sources: [{ name: "UEFA", url: "https://www.uefa.com/1" }],
    publishedAt: "2026-09-16T10:00:00.000Z"
  };
  const sameDay = rankEnglishNews([editorialTranslated, sameDayEnglish], { now: NOW });
  assert.equal(sameDay[0].slug, sameDayEnglish.slug,
    "aynı günkü taze İngilizce kaynaklı haber, küçük farkla çevirinin üstünde olmalı");

  const staleEditorialEnglish = {
    ...sameDayEnglish,
    slug: "editorial-english-stale",
    publishedAt: "2026-09-13T08:00:00.000Z"
  };
  const freshnessWins = rankEnglishNews([editorialTranslated, staleEditorialEnglish], { now: NOW });
  assert.equal(freshnessWins[0].slug, editorialTranslated.slug,
    "çeviri cezası taze haberi 48 saati aşmış kaydın altına düşürmemeli");

  const untagged = { ...editorialTranslated, origin: undefined };
  const pair = rankEnglishNews([untagged, sameDayEnglish], { now: NOW });
  assert.equal(pair[0].slug, untagged.slug,
    "köken işareti olmayan kayıt cezalandırılmamalı");
}

// ── 12. KÜNYE DE İNGİLİZCE OKUNABİLMELİ ──────────────────────────────────
{
  // Gövde kalıplardan üretiliyor, her zaman İngilizce. Künye ise doğrudan
  // yayıncıdan geliyor ve o denetimin dışındaydı: canlı koşuda Suriye
  // devlet ajansı "سانا" adıyla /en kartlarına düştü.
  for (const name of ["BBC Sport", "The Guardian", "turkish-football.com", "ESPN"]) {
    assert.equal(hasLatinPublisherName(name), true, `${name} meşru künye sayılmalı`);
  }
  // Türkçe/Latin-ötesi harf taşıyan MEŞRU künyeler elenmemeli.
  for (const name of ["Türkiye Today", "Beşiktaş JK", "Fenerbahçe"]) {
    assert.equal(hasLatinPublisherName(name), true, `${name} elenmemeli — Latin alfabesi`);
  }
  // Latin olmayan yazı sistemleri tek kuralla elenir; engel listesi gerekmez.
  for (const name of ["سانا", "Спорт-Экспресс", "日本サッカー"]) {
    assert.equal(hasLatinPublisherName(name), false, `${name} /en künyesinde görünmemeli`);
  }
  // Künyesizlik künye değildir.
  assert.equal(hasLatinPublisherName(""), false, "boş künye geçmemeli");
  assert.equal(hasLatinPublisherName("123"), false, "harfsiz künye bir yayın adı değildir");
}

// ── 13. LATİN OLMAYAN KÜNYELİ KAYIT AKIŞA GİRMEZ ─────────────────────────
{
  const leaked = buildEnglishArticle({
    item: {
      title: "Galatasaray sign a new midfielder",
      sourceName: "سانا",
      sourceUrl: "https://sana.sy",
      link: "https://sana.sy/en/1",
      publishedAt: "2026-09-16T11:30:00.000Z"
    },
    feed: { id: "turkish-football-en", requireClub: true, competition: "Süper Lig" },
    now: NOW
  });
  assert.equal(leaked, null, "Latin olmayan künyeli kayıt üretilmemeli");
}

// ── 14. SKOR SERVİSİ VE BAHİS SİTESİ HABER DEĞİLDİR ──────────────────────
{
  // İkisi de meşru site ama haber ÜRETMİYOR; künyede bir yayın kurulu
  // varmış izlenimi verirler.
  for (const host of ["https://oddsscanner.com", "https://www.flashscore.com"]) {
    const junk = buildEnglishArticle({
      item: {
        title: "Fenerbahce vs Besiktas preview",
        sourceName: "Odds Scanner",
        sourceUrl: host,
        link: `${host}/x`,
        publishedAt: "2026-09-16T11:30:00.000Z"
      },
      feed: { id: "turkish-football-en", requireClub: true, competition: "Süper Lig" },
      now: NOW
    });
    assert.equal(junk, null, `${host} akışa girmemeli`);
  }

  // MEŞRU haber kurumu elenmemeli — bu kural bir yayıncı kara listesi değil.
  const legit = buildEnglishArticle({
    item: {
      title: "Galatasaray sign a new midfielder",
      sourceName: "France 24",
      sourceUrl: "https://www.france24.com",
      link: "https://www.france24.com/en/1",
      publishedAt: "2026-09-16T11:30:00.000Z"
    },
    feed: { id: "turkish-football-en", requireClub: true, competition: "Süper Lig" },
    now: NOW
  });
  assert.ok(legit, "France 24 meşru bir haber kurumudur, elenmemeli");
}

// ── 15. AÇIK UÇLU BESLEME İZİNLİ LİSTEYLE SINIRLIDIR ─────────────────────
{
  // Yazı kuralı Latin alfabeli ama İngilizce OLMAYAN yayıncıyı yakalayamaz:
  // Endonezya yerel gazetesi "SuaraGarut.ID" üç süzgeçten de geçmişti
  // (Latin alfabesi, haber sitesi, başlıkta kulüp adı). Kapalı liste,
  // açık uçlu sorgunun tek yapısal karşılığı.
  const foreign = buildEnglishArticle({
    item: {
      title: "Galatasaray menang atas Besiktas",
      sourceName: "SuaraGarut.ID",
      sourceUrl: "https://suaragarut.id",
      link: "https://suaragarut.id/1",
      publishedAt: "2026-09-16T11:30:00.000Z"
    },
    feed: ENGLISH_FEEDS.find((f) => f.id === "turkish-football-en"),
    now: NOW
  });
  assert.equal(foreign, null, "izinli listede olmayan yayıncı akışa girmemeli");

  const allowed = buildEnglishArticle({
    item: {
      title: "Galatasaray sign a new midfielder",
      sourceName: "turkish-football.com",
      sourceUrl: "https://turkish-football.com",
      link: "https://turkish-football.com/1",
      publishedAt: "2026-09-16T11:30:00.000Z"
    },
    feed: ENGLISH_FEEDS.find((f) => f.id === "turkish-football-en"),
    now: NOW
  });
  assert.ok(allowed, "izinli yayıncı geçmeli");
}

// ── 16. KURAL DEĞİŞİNCE ESKİ KAYIT DA DÜŞER ──────────────────────────────
{
  // Asıl kusur buydu: izinli liste eklendiğinde YENİ kayıtlar engellendi
  // ama dosyadaki eskisi ayakta kaldı. Geriye dönük denetim, kaydın KENDİ
  // beslemesinin kurallarını uygulamak zorunda.
  const stored = {
    slug: "eski-kayit",
    lang: "en",
    title: "Galatasaray transfer development",
    summary: "A publisher reports a transfer development involving Galatasaray.",
    body: ["A publisher reports a transfer development involving Galatasaray."],
    sourceName: "SuaraGarut.ID",
    publisherUrl: "https://suaragarut.id",
    sources: [{ name: "SuaraGarut.ID", url: "https://suaragarut.id/1" }],
    discovery: { source: "turkish-football-en" }
  };
  assert.equal(isStillAcceptable(stored), false,
    "beslemenin izinli listesi eski kayda da uygulanmalı");

  // Meşru kayıt elenmemeli.
  assert.equal(isStillAcceptable({ ...stored, sourceName: "BBC Sport", publisherUrl: "https://www.bbc.co.uk", sources: [{ name: "BBC", url: "https://www.bbc.co.uk/1" }] }), true,
    "izinli yayıncının eski kaydı korunmalı");
}

// ── KONUŞAN KİŞİ DOĞRULANMADAN "X speaks on" BAŞLIĞI YOK ─────────────────
{
  const bbc = { title: "Blatant handball? Foul? Hair pull? - Man City fury in Arsenal draw", sourceName: "BBC Sport", link: "https://www.bbc.co.uk/sport/football/articles/test-hair" };
  const article = make(bbc.title, bbc.sourceName, bbc.link);
  assert.ok(article, "kayıt yine üretilir");
  assert.doesNotMatch(article.title, /speaks on/, "başlıktaki 'Foul? Hair pull?' kişi adı sayılmamalı");
  assert.doesNotMatch(`${article.title} ${article.summary} ${article.slug}`, /hair/i, "uydurma kişi adı hiçbir alanda geçmemeli");
  assert.equal(article.person, null, "doğrulanmamış kişi kayda yazılmamalı");

  assert.equal(isVerifiedSpeaker("Foul Hair", bbc.title), false);
  assert.equal(isVerifiedSpeaker("Cookie Policy", "Cookie Policy - Premier League"), false);
  assert.equal(isVerifiedSpeaker("Jude Bellingham", "Jude Bellingham sent off for diving as Real Madrid slip"), false,
    "ad geçse de söz atfı yoksa doğrulanmış değildir");
  assert.equal(isVerifiedSpeaker("Elliot Anderson", "Elliot Anderson says Arsenal ‘protected’ by officials"), true);
  assert.equal(isVerifiedSpeaker("Rui Pinto", "Manchester City guilty verdict ‘a historic decision’, says whistleblower Rui Pinto"), true);

  const quoted = make("Elliot Anderson says Arsenal ‘protected’ by officials after City denied late penalty", "The Guardian", "https://www.theguardian.com/football/test-anderson");
  assert.match(quoted.title, /^Elliot Anderson speaks on the /, "söz atfı doğrulanan kişi başlıkta kalır");
}

// ── YAYINDAN KALDIRILAN HABER GERİ GELMEZ ────────────────────────────────
{
  const removed = make("Blatant handball? Foul? Hair pull? - Man City fury in Arsenal draw", "BBC Sport",
    "https://www.bbc.co.uk/sport/football/articles/c9m2j7nxg8kmo?at_medium=RSS&at_campaign=rss");
  assert.equal(isRemovedEnglishNews(removed), true, "aynı kaynak bağlantısı yeni slug ile de tanınmalı");
  assert.equal(isPublishableEnglish(removed), false, "kaldırılan haber yeniden yayımlanmamalı");
  assert.equal(isPublishableEnglish({ ...removed, slug: "manchester-city-foul-hair-statement-ebf9d11d", sources: [{ name: "x", url: "https://example.com" }], discovery: {} }), false);
}

// ── KAYITLI ESKİ HABER: doğrulanmamış kişi başlıktan düşer, slug korunur ──
{
  const stored = {
    slug: "premier-league-cookie-policy-statement-1234abcd", eventType: "statement", person: "Cookie Policy",
    team: null, competition: "Premier League", sourceName: "Premier League",
    title: "Cookie Policy speaks on the Premier League agenda",
    summary: "Premier League reports comments from Cookie Policy relating to Premier League.",
    spot: "Premier League reports comments from Cookie Policy relating to Premier League. Extra.",
    body: ["Premier League reports comments from Cookie Policy relating to Premier League.", "x"],
    tags: ["Premier League", "Cookie Policy"],
    sources: [{ name: "Premier League — Cookie Policy - Premier League", url: "https://www.premierleague.com/cookie" }]
  };
  const fixed = withVerifiedSpeaker(stored);
  assert.equal(fixed.slug, stored.slug);
  assert.equal(fixed.person, null);
  assert.doesNotMatch(JSON.stringify([fixed.title, fixed.summary, fixed.spot, fixed.body, fixed.tags]), /Cookie Policy/);
  const real = { ...stored, person: "Mikel Arteta", title: "Mikel Arteta speaks on the Arsenal agenda", team: "Arsenal",
    sources: [{ name: "The Guardian — Mikel Arteta says Arsenal must improve", url: "https://www.theguardian.com/a" }], sourceName: "The Guardian" };
  assert.equal(withVerifiedSpeaker(real), real, "doğrulanan kişi korunur");
  const { readFileSync } = await import("node:fs");
  const live = JSON.parse(readFileSync(new URL("../data/news-en.json", import.meta.url), "utf8"));
  for (const article of live) assert.equal(withVerifiedSpeaker(article), article, `kayıtlı veride doğrulanmamış konuşan kalmamalı: ${article.title}`);
}

// Şablonlu haberlerin İngilizcesi Türkçeye sadık mı (özne, tutar)? Ayrı dosyada
// durur (npm run test:news-english-fidelity) ve `npm test` zincirinde bu dosya
// üzerinden koşar: dev `test` satırı sık değiştiğinden ona ayrıca eklenmedi.
await import("./test-news-english-fidelity.mjs");

console.log("english-news passed");
