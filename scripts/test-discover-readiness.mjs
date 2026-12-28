/** Discover / Google Haberler hazırlığı: yazıya özel görsel, RSS, yayıncı sayfası. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { feedItems, renderFeed, withFeedLink } from "./generate-rss-feed.mjs";
import { turkishColumnCovers } from "./generate-tr-column-covers.mjs";
import { cardTeams, cardTopic, newsCardSvg } from "./lib/newsCard.mjs";
import { CLUBS, COVER_VARIANTS, homeNewsCarousel, hubItems, hubMatches, newsHubHtml, groupByDay, pickSections, pickSlides, variantFile } from "./lib/newsHub.mjs";
import { trCoverPngPath, trCoverSvgPath, trColumnCoverSvg } from "./lib/trCover.mjs";
import { newsCoverPng, NEWS_COVERS, trCover } from "./lib/articleImage.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
const store = JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8"));

// 1. Kapaklar: SVG üretecin çıktısı, depodaki PNG 1200×630. Yeni yazının PNG'si
//    henüz yoksa sayfa genel karta düşer; bu bir hata değil, uyarıdır.
let missing = 0;
for (const { slug, svg } of turkishColumnCovers(store)) {
  assert.ok(!/<text|<image|https?:\/\/(?!www\.w3\.org)/.test(svg), `${slug}: kapakta metin ya da dış görsel olmamalı`);
  const png = path.join(root, trCoverPngPath(slug));
  if (!fs.existsSync(png)) { missing += 1; console.log(`::warning title=Türkçe kapak yok::${slug}`); continue; }
  assert.equal(fs.readFileSync(path.join(root, trCoverSvgPath(slug)), "utf8"), svg, `${slug}: SVG bayat`);
  const head = fs.readFileSync(png).subarray(0, 24);
  assert.deepEqual([head.readUInt32BE(16), head.readUInt32BE(20)], [1200, 630], slug);
}
assert.notEqual(trColumnCoverSvg({ slug: "a", tags: ["Galatasaray"] }), trColumnCoverSvg({ slug: "a", tags: ["Beşiktaş"] }));
assert.equal(trCover({ path: "kose-yazilari/x.html", featuredImage: "assets/columns/foto.jpg" }, root), null, "kendi görseli olan yazıya dokunulmaz");
for (const id of Object.keys(NEWS_COVERS)) assert.ok(fs.existsSync(path.join(root, "assets/news", `${id}.png`)), id);
assert.equal(newsCoverPng({ team: "Galatasaray" }, root), "assets/news/galatasaray.png");
assert.equal(newsCoverPng({ team: "Bilinmeyen" }, root), "assets/news/futbol.png");

// 2. RSS: yeni önce, gelecekteki kayıt yok, kaçışlı.
const now = Date.parse("2027-01-02T00:00:00Z");
const items = feedItems({ now, root, columns: [{ path: "kose-yazilari/a.html", title: "A & B", date: "2027-01-01T10:00:00+03:00" }], articles: [{ slug: "b", title: "B", publishedAt: "2027-01-01T12:00:00+03:00" }, { slug: "c", title: "C", publishedAt: "2027-02-01T12:00:00+03:00" }] });
assert.deepEqual(items.map((i) => i.url), ["https://www.futbolradar.com/haber/b", "https://www.futbolradar.com/kose-yazilari/a"]);
assert.match(renderFeed(items, root), /A &amp; B/);
const linked = withFeedLink("<head></head>");
assert.equal(withFeedLink(linked), linked);

// 3. Yayıncı sayfası.
const about = fs.readFileSync(path.join(root, "hakkinda.html"), "utf8");
for (const text of ["Kim yazıyor?", "Haberi nasıl doğruluyoruz?", "yapay zekâ", "iletisim"]) assert.ok(about.includes(text), text);
// 4. Haberler sayfası ve ana sayfadaki kayan haberler.
const day = Date.parse("2027-01-10T12:00:00+03:00");
const hub = hubItems({ root, now: day,
  columns: [{ path: "kose-yazilari/y.html", title: "Yazı", date: "2027-01-10T10:00:00+03:00", tags: ["Beşiktaş"] }],
  radar: { items: [
    { id: "r1", status: "claim", date: "2027-01-10", headlineTr: "İddia: X", textTr: "t", moves: [{ team: "galatasaray", direction: "in", player: "X" }] },
    { id: "r2", status: "official", date: "2027-01-05", headlineTr: "Resmî Y", textTr: "t", moves: [{ team: "trabzonspor", direction: "in", player: "Y" }] },
    { id: "r3", status: "claim", date: "2026-12-01", headlineTr: "Eski", textTr: "t" }] },
  articles: [{ slug: "h", title: "Arşiv <haberi>", publishedAt: "2026-11-01T10:00:00+03:00", team: "Fenerbahçe", sources: [{ name: "AA", url: "https://www.aa.com.tr/x" }] }] });
assert.equal(hub.length, 4, "14 günden eski radar kaydı akışa girmez");
assert.deepEqual(pickSlides(hub).map((i) => i.title), ["Resmî Y", "Yazı", "İddia: X"], "resmî kayıt manşette önde");
// Haber alanı köşe yazısından ibaret kalmasın: taze haber önde, yazı sınırlı, büyük maç kartı var.
const daysAgo = (n) => new Date(Date.parse("2027-01-05T12:00:00+03:00") - n * 864e5).toISOString();
const many = hubItems({ root, now: Date.parse("2027-01-06T12:00:00+03:00"), radar: { items: [] },
  columns: Array.from({ length: 30 }, (_, i) => ({ title: `Yazı ${i}`, path: `kose-yazilari/y${i}.html`, date: daysAgo(i / 10), tags: [] })),
  articles: Array.from({ length: 4 }, (_, i) => ({ slug: `n${i}`, title: `Haber ${i}`, publishedAt: daysAgo(i / 2), team: "Galatasaray" })) });
const games = hubMatches({ now: Date.parse("2027-01-04T12:00:00+03:00"), score: (m) => m.score, slugFor: (h) => h, channelOf: () => "ATV", exists: (slug) => slug !== "Sayfasız",
  matches: [["Büyük", 1300, "05"], ["Büyük", 1300, "05"], ["Küçük", 300, "05"], ["Sayfasız", 1300, "06"], ["Oynanmış", 1300, "03"]].map(([homeTeam, score, d]) => ({ homeTeam, awayTeam: "Fenerbahçe", score, kickoff: `2027-01-${d}T20:30:00+03:00`, league: "Süper Kupa" })) });
assert.deepEqual(games.map((g) => g.slug), ["Büyük"], "yalnızca sayfası olan, oynanmamış büyük maç kart alır");
assert.deepEqual(pickSlides(many, games).map((i) => i.title.split(" ")[0]), ["Haber", "Haber", "Haber", "Büyük", "Yazı", "Haber"], "manşet altı kart, ağırlık haberde");
// Bölümler: haber, iddia ve köşe yazısı ayrı durur; haberler günlere ayrılır.
const parts = pickSections(hub, day);
assert.deepEqual([parts.news.map((i) => i.title), parts.claims.map((i) => i.title), parts.columns.map((i) => i.title)], [["Resmî Y", "Arşiv <haberi>"], ["İddia: X"], ["Yazı"]], "iddia haber bölümüne girmez");
assert.equal(hubItems({ root, now: day, columns: [], radar: { items: [] }, articles: [{ slug: "i", title: "Yıldız oyuncu iddiası", publishedAt: "2027-01-10T10:00:00+03:00" }] })[0].label, "İddia", "etiket haber sayfasıyla aynı kuraldan");
assert.equal(pickSections(many, day).columns.length, 12, "köşe yazısı sınırı");
assert.deepEqual(groupByDay([{ date: "2027-01-10T00:30:00+03:00" }, { date: "2027-01-09T23:30:00+03:00" }]).map(([key]) => key), ["2027-01-10", "2027-01-09"], "gün İstanbul saatine göre");
const tagged = hubItems({ root, now: day, columns: [], radar: { items: [] }, articles: [{ slug: "t", title: "T", publishedAt: "2027-01-10T10:00:00+03:00", team: "Süper Lig", tags: ["Beşiktaş", "Galatasaray"] }] });
assert.deepEqual(tagged[0].clubs, ["galatasaray", "besiktas"], "etiketteki kulübün süzgecinde de çıkar");
assert.match(newsHubHtml({ items: many, matches: games }), /Yaklaşan büyük maçlar/);
assert.doesNotMatch(newsHubHtml({ items: many }), /Yaklaşan büyük maçlar/, "maç yoksa raf da yok");
const home = homeNewsCarousel({ items: hub });
assert.match(home, /data-status="claim">İddia</);
assert.match(home, /class="nh-pause"/, "kendiliğinden kayan içerik durdurulabilmeli");
assert.equal((home.match(/data-go="/g) || []).length, (home.match(/class="nh-slide"/g) || []).length, "her manşetin numarası var");
// Görsel haberin konusunu ve adı geçen kulüpleri taşır.
assert.equal(cardTopic({ type: "haber", title: "UEFA, Galatasaray'a soruşturma açtı" }), "ceza");
assert.equal(cardTopic({ type: "transfer", title: "Fenerbahçe, Guirassy için yeniden devrede", summary: "Oyuncu kulübünden ayrılmak istiyor." }), "transfer");
assert.deepEqual(cardTeams({ title: "Beşiktaş ve Galatasaray anlaştı", teams: ["Fenerbahçe"] }), ["Beşiktaş", "Galatasaray"]);
assert.deepEqual(cardTeams({ title: "Uluslararası karar", teams: ["Fenerbahçe"] }), ["Fenerbahçe"], "başlıkta kulüp yoksa kaydın kulübü");
assert.doesNotMatch(newsCardSvg({ key: "x", type: "haber", title: "Deneme <b>" }), /<b>|NaN|undefined/);
assert.doesNotMatch(home, /<img src="(?!\.\/assets\/)/, "yalnızca sitenin kendi görselleri");
assert.match(newsHubHtml({ items: hub }), /Arşiv &lt;haberi&gt;/);
for (const [id] of CLUBS) for (let i = 0; i < COVER_VARIANTS; i += 1) assert.ok(fs.existsSync(path.join(root, variantFile(id, i))), id);
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert.ok(index.indexOf('id="bugunun-maclari-preview"') < index.indexOf('id="ana-haberler"') && index.indexOf('id="ana-haberler"') < index.indexOf('id="bugunun-mac-yayinlari"'), "haberler canlı skorların altında");
console.log(`test-discover-readiness: ok${missing ? ` (${missing} kapak PNG bekliyor)` : ""}`);
