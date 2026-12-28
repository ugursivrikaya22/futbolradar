/**
 * Ana sayfa maç bandı: Türkiye–Belçika pencereleri, kaynak beyaz listesi,
 * "Yarın" / "Bu akşam" geçişi ve Transfer Radarı ile çakışmayan işaretleme.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  selectHomeMatchBannerItems,
  selectHomeMatchBannerSchedule,
  renderHomeMatchBanner,
} from "./lib/homeMatchBanner.mjs";

const data = JSON.parse(fs.readFileSync("data/home-match-banner.json", "utf8"));
const yarin = "2026-11-11T20:50:00+03:00";
const midnight = "2026-11-12T00:00:00+03:00";
const matchDay = "2026-11-12T12:00:00+03:00";
const after = "2026-11-13T00:00:00+03:00";

const at = (iso) => new Date(iso);
// Süper Kupa yarı finalleri (4 ve 5 Ocak 2027, TFF kurası).
const superKupa = ["galatasaray-konyaspor-2027-01-04-yarin", "galatasaray-konyaspor-2027-01-04-aksam", "trabzonspor-fenerbahce-2027-01-05-yarin", "trabzonspor-fenerbahce-2027-01-05-aksam"];
const ids = (list) => list.map((i) => i.id);

assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(yarin))), ["turkiye-belcika-2026-11-12-yarin"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(matchDay))), ["turkiye-belcika-2026-11-12-bu-aksam"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(midnight))), ["turkiye-belcika-2026-11-12-bu-aksam"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(after))), []);

const sched = selectHomeMatchBannerSchedule(data, at(yarin));
assert.deepEqual(ids(sched), [
  "turkiye-belcika-2026-11-12-yarin",
  "turkiye-belcika-2026-11-12-bu-aksam",
  "fransa-turkiye-2026-11-15-yarin",
  "fransa-turkiye-2026-11-15-bu-aksam",
  "galatasaray-samsunspor-2026-11-21-yarin",
  "galatasaray-samsunspor-2026-11-21-bugun",
  "fenerbahce-erzurumspor-2026-11-29-bugun",
  "besiktas-galatasaray-2026-11-30-bugun",
  "besiktas-samsunspor-2026-12-06-bugun",
  "trabzonspor-corum-fk-2026-12-06-aksam",
  "kasimpasa-goztepe-2026-12-07-bugun",
  "kasimpasa-fenerbahce-2026-12-18-aksam",
  "amedspor-goztepe-2026-12-18-aksam",
  "genclerbirligi-corum-2026-12-20-bugun",
  "samsunspor-gaziantep-2026-12-20-bugun",
  "besiktas-caykur-rizespor-2026-12-20-aksam",
  "trabzonspor-kocaelispor-2026-12-21-yarin",
  "trabzonspor-kocaelispor-2026-12-21-bugun",
  "galatasaray-konyaspor-2027-01-04-yarin",
  "galatasaray-konyaspor-2027-01-04-aksam",
  "trabzonspor-fenerbahce-2027-01-05-yarin",
  "trabzonspor-fenerbahce-2027-01-05-aksam",
]);

const html = renderHomeMatchBanner(sched, { base: "./", now: at(yarin) });
assert.match(html, /Yarın Türkiye–Belçika/);
assert.match(html, /href="\.\/mac\/turkiye-belcika-12-kasim-2026"/);
assert.match(html, /20\.00 TSİ · Gürsel Aksel Stadyumu, İzmir/);
assert.match(html, /href="https:\/\/www\.tff\.org\/default\.aspx\?ftxtID=51866&amp;pageID=202"[^>]*rel="nofollow noopener noreferrer"/);
assert.doesNotMatch(html, /z-index\s*:/);
assert.match(html, /id="home-match-banner-data"/);
assert.match(html, /Bu akşam Türkiye–Belçika/); // gelecek pencere JSON'da durur
assert.doesNotMatch(html, /hidden[\s\S]*Yarın Türkiye–Belçika/);

const later = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(matchDay)), { base: "./", now: at(matchDay) });
assert.match(later, /Bu akşam Türkiye–Belçika/);
assert.doesNotMatch(later, /Yarın Türkiye–Belçika/);

// Fransa–Türkiye (15 Kasım 2026, 22.45 TSİ, Matmut Atlantique, TFF kaynaklı)
const frYarin = "2026-11-14T09:00:00+03:00";
const frMatchDay = "2026-11-15T12:00:00+03:00";
const frAfter = "2026-11-16T00:00:00+03:00";
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(after))), []);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(frYarin))), ["fransa-turkiye-2026-11-15-yarin"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(frMatchDay))), ["fransa-turkiye-2026-11-15-bu-aksam"]);
const frHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(frYarin)), { base: "./", now: at(frYarin) });
assert.match(frHtml, /Yarın Fransa–Türkiye/);
assert.match(frHtml, /href="\.\/mac\/fransa-turkiye-15-kasim-2026"/);
assert.match(frHtml, /22\.45 TSİ · Matmut Atlantique Stadyumu, Bordeaux/);
assert.match(frHtml, /href="https:\/\/www\.tff\.org\/default\.aspx\?pageID=202&amp;ftxtID=51916"[^>]*rel="nofollow noopener noreferrer"/);

assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(frAfter))), []);

// Galatasaray–Samsunspor (21 Kasım 2026, 16.00 TSİ, hakem Ali Şansalan; AA/TFF hakem açıklaması)
const gsYarin = "2026-11-20T09:30:00+03:00";
const gsMatchDay = "2026-11-21T12:00:00+03:00";
const gsFullTime = "2026-11-21T18:30:00+03:00";
const gsAfter = "2026-11-22T00:00:00+03:00";
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(gsYarin))), ["galatasaray-samsunspor-2026-11-21-yarin"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(gsMatchDay))), ["galatasaray-samsunspor-2026-11-21-bugun"]);
const gsHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(gsYarin)), { base: "./", now: at(gsYarin) });
assert.match(gsHtml, /Yarın Galatasaray – Samsunspor/);
assert.match(gsHtml, /href="\.\/mac\/galatasaray-samsunspor-21-kasim-2026"/);
assert.match(gsHtml, /16\.00 TSİ · Hakem: Ali Şansalan/);
assert.match(gsHtml, /href="https:\/\/www\.aa\.com\.tr\/tr\/spor\/super-ligde-12-hafta-maclarini-yonetecek-hakemler-aciklandi\/4130531"[^>]*rel="nofollow noopener noreferrer"/);

// Maç bitince bant düşer: kickoff + 150 dk'da pencere kapanır (expiresAt gece yarısı olsa bile).
// Maç sırasında bant canlı skor yuvası taşır (skor/dakika/golcüler /api/matches'ten).
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-11-21T18:00:00+03:00"))), ["galatasaray-samsunspor-2026-11-21-bugun"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(gsFullTime))), []);
const gsLiveHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(gsMatchDay)), { base: "./", now: at(gsMatchDay) });
assert.match(gsLiveHtml, /data-lsw data-lsw-fixture="1584469"/);
assert.match(gsLiveHtml, /Veri: lisanslı veri sağlayıcı/);
assert.doesNotMatch(gsLiveHtml, /API-Football/);
assert.match(gsLiveHtml, /<script src="\/live-score-widget\.js" defer><\/script>/);
assert.equal((gsLiveHtml.match(/data-home-match-banner[ >]/g) || []).length, 1, "ana sayfada maç tek bantta görünür");
// Satır içi geçiş betiği gerçekten derlenmeli (eskiden `/^//` yüzünden SyntaxError veriyordu).
for (const h of [gsLiveHtml, frHtml]) {
  const inline = h.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(inline, "satır içi betik var");
  assert.doesNotThrow(() => new Function(inline[1]), "satır içi bant betiği derlenir");
}
assert.doesNotMatch(frHtml, /data-lsw-fixture="/, "fikstür kimliği olmayan öğe canlı yuva basmaz");

const gsAfterHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(gsAfter)), { now: at(gsAfter) });
assert.match(gsAfterHtml, /hidden/);
assert.match(gsAfterHtml, /Bugün Fenerbahçe – Erzurumspor FK/);
assert.doesNotMatch(gsAfterHtml, /data-lsw-fixture="/);

// 29 Kasım 09:00 TSİ: bant Fenerbahçe–Erzurumspor'u gösterir. 30 Kasım'da derbiye geçer.
const fenerMorning = "2026-11-29T09:00:00+03:00";
const derbyDay = "2026-11-30T12:00:00+03:00";
const afterDerby = "2026-12-01T00:00:00+03:00";
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(fenerMorning))), ["fenerbahce-erzurumspor-2026-11-29-bugun"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(derbyDay))), ["besiktas-galatasaray-2026-11-30-bugun"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(afterDerby))), []);
const fenerHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(fenerMorning)), { base: "./", now: at(fenerMorning) });
assert.match(fenerHtml, /Bugün Fenerbahçe – Erzurumspor FK/);
assert.match(fenerHtml, /href="\.\/mac\/fenerbahce-erzurumspor-fk-29-kasim-2026"/);
assert.match(fenerHtml, /19\.00 TSİ · Hakem: Batuhan Kolak/);
assert.match(fenerHtml, /data-lsw data-lsw-fixture="1584479"/);
assert.match(fenerHtml, /href="https:\/\/www\.aa\.com\.tr\/tr\/spor\/super-ligde-13-hafta-maclarini-yonetecek-hakemler-aciklandi\/4138439"[^>]*rel="nofollow noopener noreferrer"/);
const derbyHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(derbyDay)), { base: "./", now: at(derbyDay) });
assert.match(derbyHtml, /Bugün Beşiktaş – Galatasaray/);
assert.match(derbyHtml, /21\.00 TSİ · Hakem: Oğuzhan Çakır/);
assert.match(derbyHtml, /data-lsw data-lsw-fixture="1584476"/);
assert.doesNotMatch(derbyHtml, /Veri: API-Football/);
const afterDerbyHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(afterDerby)), { now: at(afterDerby) });
assert.match(afterDerbyHtml, /hidden/);
assert.match(afterDerbyHtml, /Bugün Beşiktaş – Samsunspor/);

// 6 Aralık 2026 09:00 TSİ: günün beIN 1 maçı Beşiktaş–Samsunspor. 19:00'da Trabzonspor'a, 7 Aralık'ta Kasımpaşa–Göztepe'ye geçer.
const sundayMorning = "2026-12-06T09:00:00+03:00";
const sundayEvening = "2026-12-06T19:30:00+03:00";
const monday = "2026-12-07T12:00:00+03:00";
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(sundayMorning))), ["besiktas-samsunspor-2026-12-06-bugun"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(sundayEvening))), ["trabzonspor-corum-fk-2026-12-06-aksam"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at(monday))), ["kasimpasa-goztepe-2026-12-07-bugun"]);
const sundayHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at(sundayMorning)), { base: "./", now: at(sundayMorning) });
assert.match(sundayHtml, /Bugün Beşiktaş – Samsunspor/);
assert.match(sundayHtml, /16\.00 TSİ · Beşiktaş Park · Hakem: Cihan Aydın/);
assert.match(sundayHtml, /data-lsw data-lsw-fixture="1584486"/);
assert.match(sundayHtml, /Veri: lisanslı veri sağlayıcı/);
assert.doesNotMatch(sundayHtml, /API-Football/);
assert.match(sundayHtml, /href="https:\/\/www\.tff\.org\/Default\.aspx\?pageId=29&amp;macId=317908"[^>]*rel="nofollow noopener noreferrer"/);

// 7 Aralık 2026: Kasımpaşa–Göztepe 20.00'de başladı; maç bittikten sonra (22.30+) bant ana sayfada kalmaz.
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-07T21:30:00+03:00"))), ["kasimpasa-goztepe-2026-12-07-bugun"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-07T22:30:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerSchedule(data, at("2026-12-07T22:45:00+03:00"))), [
  "kasimpasa-fenerbahce-2026-12-18-aksam",
  "amedspor-goztepe-2026-12-18-aksam",
  "genclerbirligi-corum-2026-12-20-bugun",
  "samsunspor-gaziantep-2026-12-20-bugun",
  "besiktas-caykur-rizespor-2026-12-20-aksam",
  "trabzonspor-kocaelispor-2026-12-21-yarin",
  "trabzonspor-kocaelispor-2026-12-21-bugun",
  ...superKupa,
]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-07T22:45:00+03:00"))), []);
// İstemci betiği de aynı sınırı kullanır: JSON'daki expiresAt etkin bitiş saatidir.
const kgLive = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-07T21:00:00+03:00")), { now: at("2026-12-07T21:00:00+03:00") });
assert.match(kgLive, /"expiresAt":"2026-12-07T19:30:00\.000Z"/);
assert.match(kgLive, /data-expires="2026-12-07T19:30:00\.000Z"/);

// 18 Aralık 2026: Kasımpaşa–Fenerbahçe 20.00 (hakem Ozan Ergün, AA kaynaklı); maç bitince bant düşer.
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-18T07:30:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-18T12:00:00+03:00"))), ["kasimpasa-fenerbahce-2026-12-18-aksam", "amedspor-goztepe-2026-12-18-aksam"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-18T22:31:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerSchedule(data, at("2026-12-18T22:45:00+03:00"))), [
  "genclerbirligi-corum-2026-12-20-bugun",
  "samsunspor-gaziantep-2026-12-20-bugun",
  "besiktas-caykur-rizespor-2026-12-20-aksam",
  "trabzonspor-kocaelispor-2026-12-21-yarin",
  "trabzonspor-kocaelispor-2026-12-21-bugun",
  ...superKupa,
]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-18T22:45:00+03:00"))), []);
assert.match(renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-18T22:45:00+03:00")), { now: at("2026-12-18T22:45:00+03:00") }), /data-home-match-banner[^>]*hidden/);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-20T08:50:00+03:00"))), [
  "genclerbirligi-corum-2026-12-20-bugun",
  "samsunspor-gaziantep-2026-12-20-bugun",
  "besiktas-caykur-rizespor-2026-12-20-aksam",
  "trabzonspor-kocaelispor-2026-12-21-yarin",
]);
const dec20Html = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-20T08:50:00+03:00")), { base: "./", now: at("2026-12-20T08:50:00+03:00") });
assert.match(dec20Html, /Bugün Gençlerbirliği – Çorum FK/);
assert.match(dec20Html, /Eryaman Stadyumu · Hakem: Ümit Öztürk/);
assert.match(dec20Html, /Samsun Yeni 19 Mayıs Stadyumu · Hakem: Çağdaş Altay/);
assert.match(dec20Html, /Beşiktaş Park · Hakem: Batuhan Kolak/);
assert.match(dec20Html, /Yarın Trabzonspor – Kocaelispor/);
assert.match(dec20Html, /Papara Park · Hakem: Halil Umut Meler/);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-21T08:50:00+03:00"))), ["trabzonspor-kocaelispor-2026-12-21-bugun"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-28T12:00:00+03:00"))), []);
const kfHtml = renderHomeMatchBanner(selectHomeMatchBannerItems(data, at("2026-12-18T12:00:00+03:00")), { base: "./", now: at("2026-12-18T12:00:00+03:00") });
assert.match(kfHtml, /Bu akşam Kasımpaşa – Fenerbahçe/);
assert.match(kfHtml, /Recep Tayyip Erdoğan Stadyumu · Hakem: Ozan Ergün/);
assert.match(kfHtml, /href="\.\/mac\/kasimpasa-fenerbahce-18-aralik-2026"/);

// Aynı akşam iki maç: Kasımpaşa–Fenerbahçe ve Amedspor–Göztepe tek kırmızı kartta alt alta, küçültülmüş.
assert.match(kfHtml, /class="home-match-banner home-match-banner--multi"/);
assert.match(kfHtml, /Bu akşam Kasımpaşa – Fenerbahçe[\s\S]*Bu akşam Amedspor – Göztepe/);
assert.equal((kfHtml.match(/class="home-match-banner__card"/g) || []).length, 1);
assert.equal((kfHtml.match(/data-banner-row /g) || []).length, 2);
assert.doesNotMatch(kfHtml, /data-banner-row [^>]*hidden/);
assert.match(kfHtml, /href="\.\/kose-yazilari\/kasimpasa-fenerbahce-mac-onu-analizi-18-aralik-2026\.html">Maç önü analizi</);
assert.match(kfHtml, /href="\.\/kose-yazilari\/amedspor-goztepe-mac-onu-analizi-18-aralik-2026\.html">Maç önü analizi</);
assert.match(kfHtml, /href="\.\/mac\/amed-sportif-faaliyetler-goztepe-18-aralik-2026"/);
assert.match(kfHtml, /Diyarbakır Stadyumu · Hakem: Oğuzhan Çakır/);
assert.doesNotMatch(kfHtml, /z-index\s*:/);
for (const url of ["kose-yazilari/kasimpasa-fenerbahce-mac-onu-analizi-18-aralik-2026.html", "kose-yazilari/amedspor-goztepe-mac-onu-analizi-18-aralik-2026.html", "mac/amed-sportif-faaliyetler-goztepe-18-aralik-2026.html"]) {
  assert.ok(fs.existsSync(url), `${url} yok`);
}
// Tek maçlık akşamda küçültme yok.
assert.doesNotMatch(renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-07T12:00:00+03:00")), { now: at("2026-12-07T12:00:00+03:00") }), /class="home-match-banner home-match-banner--multi"/);

// Süper Kupa: 4 Ocak'ta GS–Konyaspor "Bu akşam" + TS–FB "Yarın"; 5 Ocak'ta yalnızca TS–FB; sonra bant boş.
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-03T12:00:00+03:00"))), [superKupa[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-04T12:00:00+03:00"))), [superKupa[1], superKupa[2]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-05T12:00:00+03:00"))), [superKupa[3]]);
assert.deepEqual(ids(selectHomeMatchBannerSchedule(data, at("2027-01-05T23:01:00+03:00"))), []);
assert.equal(renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-05T23:01:00+03:00")), { now: at("2027-01-05T23:01:00+03:00") }), "");
const skHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-04T12:00:00+03:00")), { base: "./", now: at("2027-01-04T12:00:00+03:00") });
assert.match(skHtml, /Bu akşam Galatasaray – Konyaspor[\s\S]*Yarın Trabzonspor – Fenerbahçe/);
assert.match(skHtml, /Maç önü analizi</);

console.log("home-match-banner: Yarın/Bu akşam pencereleri, TFF kaynağı, z-index yok, istemci geçiş verisi passed");
