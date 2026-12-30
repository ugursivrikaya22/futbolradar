#!/usr/bin/env node
/**
 * Haber detay iç bağlantıları (P1-1): tam ad eşleşmesi, üst sınırlar,
 * aynı dil, disk/noindex doğrulaması ve yanlış eşleşme koruması.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  MAX_COLUMNS,
  MAX_MATCHES,
  MAX_PLAYERS,
  MAX_TEAM_LEAGUE,
  buildNewsInternalLinks,
  foldName,
  hasFullNameMatch,
  isNoindexHtml,
  resolveTargetFile
} = require("../services/newsInternalLinks.js");

const root = process.cwd();

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents, "utf8");
}

function page(robots = "index,follow") {
  return `<!doctype html><html><head><meta name="robots" content="${robots}" /></head><body><h1>x</h1></body></html>`;
}

console.log("news-internal-links");

assert.equal(MAX_PLAYERS, 3);
assert.equal(MAX_COLUMNS, 2);
assert.equal(MAX_TEAM_LEAGUE, 3);
assert.equal(MAX_MATCHES, 2);

// ── Tam ad + kelime sınırı ──────────────────────────────────────────────
{
  assert.equal(hasFullNameMatch("Victor Osimhen gol attı.", "Victor Osimhen"), true);
  assert.equal(hasFullNameMatch("Victor Osimhen'in golü", "Victor Osimhen"), true);
  assert.equal(hasFullNameMatch("Osimhen gol attı.", "Victor Osimhen"), false, "kısa ad eşleşmemeli");
  assert.equal(hasFullNameMatch("Alisson Becker kurtardı.", "Ali Son"), false, "alt dize eşleşmemeli");
  assert.equal(hasFullNameMatch("Ali Songo oynadı.", "Ali Son"), false, "kelime içi alt dize eşleşmemeli");
  assert.equal(hasFullNameMatch("Yunus Emre Çift forma giydi.", "Yunus Emre Çift"), true);
  assert.equal(hasFullNameMatch("Yunus Emre forma giydi.", "Yunus Emre Çift"), false);
  assert.equal(foldName("Abdülkerim Bardakcı"), "abdulkerim bardakci");
  console.log("  ok  tam ad ve kelime sınırı; kısa ad / alt dize yok");
}

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "fr-news-links-"));
write(path.join(fixture, "data", "player-url-slugs.json"), JSON.stringify({
  entries: [
    { id: " victor", name: "V. Osimhen", fullName: "Victor Osimhen", slug: "victor-osimhen" },
    { id: "baris", name: "B. Yılmaz", fullName: "Barış Alper Yılmaz", slug: "baris-alper-yilmaz" },
    { id: "yunus", name: "Y. Akgün", fullName: "Yunus Akgün", slug: "yunus-akgun" },
    { id: "mert", name: "M. Günok", fullName: "Mert Günok", slug: "mert-gunok" },
    { id: "ghost", name: "G. Player", fullName: "Ghost Player", slug: "ghost-player" },
    { id: "hidden", name: "H. Page", fullName: "Hidden Player", slug: "hidden-player" },
    { id: "short", name: "Ali", fullName: "Ali", slug: "ali" }
  ]
}));
write(path.join(fixture, "futbolcu", "victor-osimhen.html"), page());
write(path.join(fixture, "futbolcu", "baris-alper-yilmaz.html"), page());
write(path.join(fixture, "futbolcu", "yunus-akgun.html"), page());
write(path.join(fixture, "futbolcu", "mert-gunok.html"), page());
write(path.join(fixture, "futbolcu", "hidden-player.html"), page("noindex,follow"));
write(path.join(fixture, "en", "player", "victor-osimhen.html"), page());
write(path.join(fixture, "en", "player", "baris-alper-yilmaz.html"), page());
write(path.join(fixture, "en", "player", "yunus-akgun.html"), page());
write(path.join(fixture, "en", "player", "mert-gunok.html"), page());
write(path.join(fixture, "en", "player", "hidden-player.html"), page("noindex,follow"));
write(path.join(fixture, "takimlar", "galatasaray.html"), page());
write(path.join(fixture, "galatasaray-puan-durumu.html"), page());
write(path.join(fixture, "super-lig-puan-durumu.html"), page());
write(path.join(fixture, "galatasaray-maclari.html"), page());
write(path.join(fixture, "haberler.html"), page());
write(path.join(fixture, "en", "team", "galatasaray.html"), page());
write(path.join(fixture, "en", "galatasaray-standings.html"), page());
write(path.join(fixture, "en", "news.html"), page());
write(path.join(fixture, "kose-yazilari", "galatasaray-osimhen.html"), page());
write(path.join(fixture, "kose-yazilari", "galatasaray-derbi.html"), page());
write(path.join(fixture, "kose-yazilari", "galatasaray-ucuncu.html"), page());
write(path.join(fixture, "kose-yazilari", "taslak-yazi.html"), page());
write(path.join(fixture, "kose-yazilari", "gizli-kose.html"), page("noindex,follow"));
write(path.join(fixture, "en", "columns", "galatasaray-osimhen-column.html"), page());
write(path.join(fixture, "en", "columns", "galatasaray-derby-column.html"), page());
write(path.join(fixture, "haber", "ornek.html"), page());
write(path.join(fixture, "en", "news", "ornek.html"), page());
write(path.join(fixture, "mac", "galatasaray-kasimpasa-9-ekim-2026.html"), page());
write(path.join(fixture, "mac", "galatasaray-fenerbahce-26-ekim-2026.html"), page("noindex,follow"));
write(path.join(fixture, "en", "match", "galatasaray-kasimpasa-october-9-2026.html"), page());
write(path.join(fixture, "data", "match-seo-pages.json"), JSON.stringify({
  pages: [
    { slug: "galatasaray-kasimpasa-9-ekim-2026", enSlug: "galatasaray-kasimpasa-october-9-2026", homeTeam: "Galatasaray", awayTeam: "Kasımpaşa", kickoff: "2026-10-09T19:00:00+03:00" },
    { slug: "galatasaray-fenerbahce-26-ekim-2026", enSlug: "galatasaray-fenerbahce-october-26-2026", homeTeam: "Galatasaray", awayTeam: "Fenerbahçe", kickoff: "2026-10-26T19:00:00+03:00" },
    { slug: "galatasaray-missing-1-kasim-2026", enSlug: "galatasaray-missing-november-1-2026", homeTeam: "Galatasaray", awayTeam: "Missing FK", kickoff: "2026-11-01T19:00:00+03:00" }
  ]
}));

write(path.join(fixture, "data", "columns.json"), JSON.stringify({
  columns: [
    {
      id: "galatasaray-osimhen",
      slug: "galatasaray-osimhen",
      title: "Victor Osimhen yine sahneye çıktı",
      author: "futbolradar",
      date: "2026-12-20T12:00:00+03:00",
      category: "galatasaray",
      status: "published",
      excerpt: "Osimhen ve Galatasaray",
      tags: ["Galatasaray", "Victor Osimhen", "Köşe Yazısı"],
      body: ["Victor Osimhen Galatasaray formasıyla oynadı."],
      en: {
        slug: "galatasaray-osimhen-column",
        title: "Victor Osimhen stole the show again",
        excerpt: "Osimhen and Galatasaray",
        tags: ["Galatasaray", "Victor Osimhen", "Opinion"],
        body: ["Victor Osimhen played for Galatasaray."]
      }
    },
    {
      id: "galatasaray-derbi",
      slug: "galatasaray-derbi",
      title: "Galatasaray derbi notları",
      author: "futbolradar",
      date: "2026-12-18T12:00:00+03:00",
      category: "galatasaray",
      status: "published",
      excerpt: "Galatasaray derbisi",
      tags: ["Galatasaray", "Köşe Yazısı"],
      body: ["Galatasaray derbiye hazırlanıyor."],
      en: {
        slug: "galatasaray-derby-column",
        title: "Galatasaray derby notes",
        excerpt: "Galatasaray derby",
        tags: ["Galatasaray", "Opinion"],
        body: ["Galatasaray are preparing for the derby."]
      }
    },
    {
      id: "galatasaray-ucuncu",
      slug: "galatasaray-ucuncu",
      title: "Galatasaray üçüncü yazı",
      author: "futbolradar",
      date: "2026-12-10T12:00:00+03:00",
      category: "galatasaray",
      status: "published",
      excerpt: "Galatasaray gündemi",
      tags: ["Galatasaray", "Köşe Yazısı"],
      body: ["Galatasaray üçüncü köşe."],
      en: {
        slug: "missing-en-column",
        title: "Galatasaray third column",
        excerpt: "Galatasaray agenda",
        tags: ["Galatasaray", "Opinion"],
        body: ["Galatasaray third column."]
      }
    },
    {
      id: "taslak-yazi",
      slug: "taslak-yazi",
      title: "Galatasaray taslak yazı Victor Osimhen",
      author: "futbolradar",
      date: "2026-12-21T12:00:00+03:00",
      category: "galatasaray",
      status: "draft",
      excerpt: "Taslak",
      tags: ["Galatasaray", "Victor Osimhen"],
      body: ["Taslak gövde."]
    },
    {
      id: "gizli-kose",
      slug: "gizli-kose",
      title: "Galatasaray gizli köşe Victor Osimhen",
      author: "futbolradar",
      date: "2026-12-22T12:00:00+03:00",
      category: "galatasaray",
      status: "published",
      excerpt: "Gizli",
      tags: ["Galatasaray", "Victor Osimhen", "Köşe Yazısı"],
      body: ["Victor Osimhen gizli sayfa."]
    }
  ]
}));

const articleTr = {
  slug: "ornek",
  title: "Galatasaray'da Victor Osimhen, Barış Alper Yılmaz, Yunus Akgün ve Mert Günok",
  spot: "Dört oyuncu konuşuluyor. Hidden Player ve Ghost Player da geçiyor. Ali tek başına yetmez.",
  summary: "Osimhen kısa adı yetmez.",
  team: "Galatasaray",
  tags: ["Galatasaray", "Victor Osimhen"],
  body: [
    "Victor Osimhen ile Barış Alper Yılmaz çalıştı.",
    "Yunus Akgün ve Mert Günok da kadroda. Hidden Player noindex. Ghost Player sayfası yok."
  ],
  internalLinks: [
    { label: "Galatasaray takım sayfası", href: "../takimlar/galatasaray.html" },
    { label: "Galatasaray puan durumu", href: "../galatasaray-puan-durumu.html" },
    { label: "Süper Lig puan durumu", href: "../super-lig-puan-durumu.html" },
    { label: "Galatasaray maçları", href: "../galatasaray-maclari.html" },
    { label: "Tüm haberler", href: "../haberler.html" },
    { label: "Kırık hedef", href: "../yok-boyle-bir-sayfa.html" },
    { label: "İngilizce sızıntı", href: "../en/news.html" }
  ]
};

{
  const links = buildNewsInternalLinks(articleTr, {
    locale: "tr",
    root: fixture,
    pageFile: "haber/ornek.html"
  });
  const players = links.filter((link) => link.kind === "player");
  const columns = links.filter((link) => link.kind === "column");
  const hubs = links.filter((link) => link.kind === "hub");

  assert.equal(players.length, 3, "en fazla 3 futbolcu");
  assert.deepEqual(players.map((link) => link.label), [
    "Victor Osimhen",
    "Barış Alper Yılmaz",
    "Yunus Akgün"
  ]);
  assert.ok(players.every((link) => /futbolcu\//.test(link.href)));
  assert.ok(!players.some((link) => /hidden-player|ghost-player|mert-gunok/.test(link.href)));
  assert.ok(!links.some((link) => /(?:^|\/)ali(?:\.html)?$/.test(link.href)));

  assert.equal(columns.length, 2, "en fazla 2 köşe yazısı");
  assert.ok(columns.every((link) => /kose-yazilari\//.test(link.href)));
  assert.ok(!columns.some((link) => /taslak-yazi|gizli-kose/.test(link.href)));
  assert.ok(!columns.some((link) => /missing-en-column|en\/columns/.test(link.href)));

  assert.equal(hubs.length, 3, "takım/lig en fazla 3");
  assert.ok(hubs.every((link) => !/en\//.test(link.file)));
  assert.ok(links.some((link) => /haberler/.test(link.href)), "takım/lig dışı mevcut bağlantı korunur");
  assert.ok(!links.some((link) => /yok-boyle-bir-sayfa|en\/news/.test(link.href)));

  for (const link of links) {
    const file = resolveTargetFile(fixture, "haber/ornek.html", link.href);
    assert.ok(file, `kırık link: ${link.href}`);
    const html = fs.readFileSync(path.join(fixture, file), "utf8");
    assert.equal(isNoindexHtml(html), false, `noindex hedef: ${file}`);
    assert.ok(!file.startsWith("en/"), `TR sayfa İngilizce hedefe bağlandı: ${file}`);
  }
  console.log("  ok  TR: 3 futbolcu / 2 köşe / 3 takım-lig, disk+noindex+dil");
}

{
  const matchArticle = {
    slug: "galatasaray-kasimpasa-mac-dosyasi",
    title: "Galatasaray ile Kasımpaşa 9 Ekim 2026 maçı",
    team: "Galatasaray",
    tags: ["Galatasaray", "Kasımpaşa", "9 Ekim 2026"],
    body: ["Galatasaray, Kasımpaşa karşısında 9 Ekim 2026 günü oynadı."]
  };
  const links = buildNewsInternalLinks(matchArticle, { locale: "tr", root: fixture, pageFile: "haber/ornek.html" });
  const matches = links.filter((link) => link.kind === "match");
  assert.equal(matches.length, 1, "tarih ve iki takım eşleşen tek maç");
  assert.ok(matches[0].href.includes("galatasaray-kasimpasa-9-ekim-2026"));
  const teamOnly = buildNewsInternalLinks({
    slug: "galatasaray-transfer",
    title: "Galatasaray transfer gündemi",
    team: "Galatasaray",
    tags: ["Galatasaray"],
    body: ["Galatasaray kadro planını konuşuyor."]
  }, { locale: "tr", root: fixture, pageFile: "haber/ornek.html" });
  assert.equal(teamOnly.filter((link) => link.kind === "match").length, 0, "yalnızca takım adı maç linki üretmemeli");
  const english = buildNewsInternalLinks({
    ...matchArticle,
    title: "Galatasaray and Kasımpaşa on October 9 2026",
    body: ["Galatasaray played Kasımpaşa on October 9 2026."]
  }, { locale: "en", root: fixture, pageFile: "en/news/ornek.html" });
  assert.ok(english.some((link) => link.kind === "match" && String(link.file).startsWith("en/match/")), "İngilizce haber İngilizce maç sayfasına bağlanmalı");
  assert.ok(!english.some((link) => /(?:^|\/)mac\//.test(link.file || "")));
  console.log("  ok  maç bağlantısı: tarih+iki takım, eksik/noindex sayfa yok");
}

{
  const articleEn = {
    ...articleTr,
    title: "Galatasaray: Victor Osimhen, Barış Alper Yılmaz, Yunus Akgün and Mert Günok",
    spot: "Four players are mentioned. Hidden Player and Ghost Player also appear.",
    body: ["Victor Osimhen and Barış Alper Yılmaz trained.", "Yunus Akgün and Mert Günok are in the squad."],
    internalLinks: [
      { label: "Galatasaray takım sayfası", href: "../takimlar/galatasaray.html" },
      { label: "All football news", href: "../news.html" }
    ]
  };
  const links = buildNewsInternalLinks(articleEn, {
    locale: "en",
    root: fixture,
    pageFile: "en/news/ornek.html"
  });
  const players = links.filter((link) => link.kind === "player");
  const columns = links.filter((link) => link.kind === "column");
  const hubs = links.filter((link) => link.kind === "hub");

  assert.equal(players.length, 3);
  assert.ok(players.every((link) => /(?:^|\/)player\//.test(link.href) || /en\/player\//.test(link.file)));
  assert.ok(players.every((link) => String(link.file).startsWith("en/player/")));
  assert.equal(columns.length, 2);
  assert.ok(columns.every((link) => String(link.file).startsWith("en/columns/")));
  assert.ok(columns.every((link) => !/kose-yazilari/.test(link.href)));
  assert.ok(hubs.length <= 3);
  assert.ok(hubs.length >= 1, "İngilizce takım merkezi türetilmeli");
  assert.ok(hubs.every((link) => String(link.file).startsWith("en/")));
  assert.ok(!links.some((link) => /takimlar|kose-yazilari|futbolcu/.test(link.href)));
  assert.ok(links.some((link) => /news\.html/.test(link.href)));

  for (const link of links) {
    const file = resolveTargetFile(fixture, "en/news/ornek.html", link.href);
    assert.ok(file, `EN kırık link: ${link.href}`);
    assert.ok(file.startsWith("en/"), `EN sayfa Türkçe hedefe bağlandı: ${file}`);
    const html = fs.readFileSync(path.join(fixture, file), "utf8");
    assert.equal(isNoindexHtml(html), false, `EN noindex hedef: ${file}`);
  }
  console.log("  ok  EN: aynı dil, en/player + en/columns, Türkçe hedef yok");
}

{
  write(path.join(fixture, "kose-yazilari", "besiktas-govde-eyup.html"), page());
  const store = JSON.parse(fs.readFileSync(path.join(fixture, "data", "columns.json"), "utf8"));
  store.columns.push({
    id: "besiktas-govde-eyup",
    slug: "besiktas-govde-eyup",
    title: "Beşiktaş iç saha notları",
    author: "futbolradar",
    date: "2026-12-23T12:00:00+03:00",
    category: "besiktas",
    status: "published",
    excerpt: "Beşiktaş formu",
    tags: ["Beşiktaş", "Köşe Yazısı"],
    body: ["Bu yazının gövdesinde Eyüpspor ve Çorum geçiyor ama konu Beşiktaş."]
  });
  fs.writeFileSync(path.join(fixture, "data", "columns.json"), JSON.stringify(store));
  const eyup = buildNewsInternalLinks({
    slug: "ornek",
    title: "Eyüpspor'da Çorum'a ilişkin açıklama iddiası",
    body: ["Eyüpspor çevresinde Çorum'a dair bir açıklama aktarıldı."],
    team: "Eyüpspor",
    tags: ["Eyüpspor", "Çorum", "Süper Lig"]
  }, { locale: "tr", root: fixture, pageFile: "haber/ornek.html" });
  assert.ok(!eyup.some((link) => /besiktas-govde-eyup/.test(link.href)), "gövde geçişi köşe yazısı eşleşmesi sayılmamalı");
  console.log("  ok  köşe yazısı gövde geçişi yanlış eşleşme üretmez");
}

{
  const onlyShort = buildNewsInternalLinks({
    slug: "ornek",
    title: "Osimhen ve Akgün konuşuluyor",
    body: ["Osimhen gol attı, Akgün asist yaptı."],
    team: "Galatasaray",
    tags: ["Galatasaray"]
  }, { locale: "tr", root: fixture, pageFile: "haber/ornek.html" });
  assert.equal(onlyShort.filter((link) => link.kind === "player").length, 0, "kısa ad futbolcu linki üretmemeli");
  console.log("  ok  kısa ad yanlış eşleşmesi yok");
}

// Gerçek depo: üretici indeksleri yüklenebilsin, noindex oyuncuya bağlanılmasın.
{
  const { loadPlayerIndex } = require("../services/newsInternalLinks.js");
  const players = loadPlayerIndex(root, "tr");
  assert.ok(players.length > 50, "gerçek oyuncu dizini yüklenmeli");
  const osimhen = players.find((row) => row.slug === "victor-osimhen");
  assert.ok(osimhen, "Victor Osimhen slug tablosunda olmalı");
  const links = buildNewsInternalLinks({
    slug: "fixture-osimhen",
    title: "Victor Osimhen Galatasaray antrenmanında",
    body: ["Victor Osimhen tam adı geçiyor."],
    team: "Galatasaray",
    tags: ["Galatasaray", "Victor Osimhen"],
    internalLinks: [{ label: "Galatasaray takım sayfası", href: "../takimlar/galatasaray.html" }]
  }, { locale: "tr", root, pageFile: "haber/fixture-osimhen.html" });
  const player = links.find((link) => link.kind === "player");
  assert.ok(player, "gerçek depoda Victor Osimhen bağlanmalı");
  const file = resolveTargetFile(root, "haber/fixture-osimhen.html", player.href);
  assert.equal(file, "futbolcu/victor-osimhen.html");
  assert.equal(isNoindexHtml(fs.readFileSync(path.join(root, file), "utf8")), false);
  console.log("  ok  gerçek depo: Victor Osimhen indekslenebilir profile bağlanır");
}

// Üretilmiş haber sayfaları: iç bağlantı hedefleri diskte ve indekslenebilir.
{
  const { resolveTargetFile, isNoindexHtml } = require("../services/newsInternalLinks.js");
  const BLOCK_RE = /<section class="article-sources(?: news-internal-links)?" aria-labelledby="article-internal-links-title">[\s\S]*?<\/section>/;
  const broken = [];
  const noindex = [];
  const cross = [];
  for (const [dir, locale] of [["haber", "tr"], ["en/news", "en"]]) {
    const absDir = path.join(root, dir);
    if (!fs.existsSync(absDir)) continue;
    for (const name of fs.readdirSync(absDir).filter((entry) => entry.endsWith(".html"))) {
      const pageFile = `${dir}/${name}`;
      const html = fs.readFileSync(path.join(root, pageFile), "utf8");
      const block = (html.match(BLOCK_RE) || [])[0] || "";
      for (const href of [...block.matchAll(/href="([^"]+)"/g)].map((match) => match[1])) {
        const file = resolveTargetFile(root, pageFile, href);
        if (!file) {
          broken.push(`${pageFile} → ${href}`);
          continue;
        }
        const targetHtml = fs.readFileSync(path.join(root, file), "utf8");
        if (isNoindexHtml(targetHtml)) noindex.push(`${pageFile} → ${file}`);
        const english = file === "en" || file.startsWith("en/");
        if (locale === "tr" && english) cross.push(`${pageFile} → ${file}`);
        if (locale === "en" && !english) cross.push(`${pageFile} → ${file}`);
      }
    }
  }
  assert.deepEqual(broken, [], `kırık iç bağlantı: ${broken.slice(0, 5).join(" | ")}`);
  assert.deepEqual(noindex, [], `noindex hedef: ${noindex.slice(0, 5).join(" | ")}`);
  assert.deepEqual(cross, [], `çapraz dil hedef: ${cross.slice(0, 5).join(" | ")}`);
  console.log("  ok  üretilmiş haber sayfalarında 0 kırık / 0 noindex / aynı dil");
}

console.log("news-internal-links: tamam");
