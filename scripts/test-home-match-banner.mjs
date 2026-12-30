/**
 * Ana sayfa maç bandı: Yarın / Bu akşam pencereleri, kaynak beyaz listesi,
 * geç saatli maçta gece yarısından sonraki bitiş ve Transfer Radarı ile
 * çakışmayan işaretleme.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  MATCH_WINDOW_MINUTES,
  effectiveExpiresMs,
  selectHomeMatchBannerItems,
  selectHomeMatchBannerSchedule,
  renderHomeMatchBanner,
} from "./lib/homeMatchBanner.mjs";

const data = JSON.parse(fs.readFileSync("data/home-match-banner.json", "utf8"));
const at = (iso) => new Date(iso);
const ids = (list) => list.map((i) => i.id);

const expired = [
  "galatasaray-stuttgart-2026-11-03",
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
];
const villa = ["aston-villa-liverpool-2026-12-30-yarin", "aston-villa-liverpool-2026-12-30-bu-aksam"];
const fulham = "fulham-arsenal-2026-12-30-bu-aksam";
const superKupa = ["galatasaray-konyaspor-2027-01-04-yarin", "galatasaray-konyaspor-2027-01-04-aksam", "trabzonspor-fenerbahce-2027-01-05-yarin", "trabzonspor-fenerbahce-2027-01-05-aksam"];

assert.equal(MATCH_WINDOW_MINUTES, 150);
assert.deepEqual(ids(data.items), [...villa, fulham, ...superKupa]);
for (const id of expired) {
  assert.equal(data.items.some((item) => item.id === id), false, `${id} süresi dolmuş kayıt dosyada kalmamalı`);
}

// Kitaplık davranışı: geçmiş pencereler dosyadan bağımsız örnek kayıtlarla sınanır.
const fixture = {
  items: [
    {
      id: "ornek-yarin",
      eyebrow: "UEFA Uluslar Ligi · A Ligi 1. Grup · 5. maç",
      headline: "Yarın Türkiye–Belçika",
      kickoff: "2026-11-12T20:00:00+03:00",
      detail: "12 Kasım 2026 · 20.00 TSİ · Gürsel Aksel Stadyumu, İzmir",
      cta: "Maç sayfasını aç: saat, kadrolar, H2H",
      url: "/mac/turkiye-belcika-12-kasim-2026",
      showFrom: "2026-11-11T08:00:00+03:00",
      expiresAt: "2026-11-12T00:00:00+03:00",
      sourceUrl: "https://www.tff.org/default.aspx?ftxtID=51866&pageID=202",
      sourceName: "TFF.org",
    },
    {
      id: "ornek-bu-aksam",
      eyebrow: "UEFA Uluslar Ligi · A Ligi 1. Grup · 5. maç",
      headline: "Bu akşam Türkiye–Belçika",
      kickoff: "2026-11-12T20:00:00+03:00",
      detail: "12 Kasım 2026 · 20.00 TSİ · Gürsel Aksel Stadyumu, İzmir",
      cta: "Maç sayfasını aç: saat, kadrolar, H2H",
      url: "/mac/turkiye-belcika-12-kasim-2026",
      showFrom: "2026-11-12T00:00:00+03:00",
      expiresAt: "2026-11-12T23:59:59+03:00",
      sourceUrl: "https://www.tff.org/default.aspx?ftxtID=51866&pageID=202",
      sourceName: "TFF.org",
    },
    {
      id: "ornek-canli",
      fixtureId: "1584469",
      eyebrow: "Trendyol Süper Lig · 12. hafta",
      headline: "Bugün Galatasaray – Samsunspor",
      kickoff: "2026-11-21T16:00:00+03:00",
      detail: "21 Kasım 2026 · 16.00 TSİ · Hakem: Ali Şansalan",
      cta: "Maç sayfasını aç: saat, kadrolar, H2H",
      url: "/mac/galatasaray-samsunspor-21-kasim-2026",
      showFrom: "2026-11-21T00:00:00+03:00",
      expiresAt: "2026-11-21T19:00:00+03:00",
      sourceUrl: "https://www.aa.com.tr/tr/spor/super-ligde-12-hafta-maclarini-yonetecek-hakemler-aciklandi/4130531",
      sourceName: "Anadolu Ajansı",
    },
    {
      id: "ornek-cift-a",
      eyebrow: "Trendyol Süper Lig · 16. hafta",
      headline: "Bu akşam Kasımpaşa – Fenerbahçe",
      kickoff: "2026-12-18T20:00:00+03:00",
      detail: "18 Aralık 2026 · 20.00 TSİ · Recep Tayyip Erdoğan Stadyumu · Hakem: Ozan Ergün",
      cta: "Maç sayfası",
      url: "/mac/kasimpasa-fenerbahce-18-aralik-2026",
      analysisUrl: "/kose-yazilari/kasimpasa-fenerbahce-mac-onu-analizi-18-aralik-2026.html",
      showFrom: "2026-12-18T08:00:00+03:00",
      expiresAt: "2026-12-19T00:00:00+03:00",
      sourceUrl: "https://www.aa.com.tr/tr/spor/super-ligde-16-hafta-maclarinda-gorev-alacak-hakemler-aciklandi/4162420",
      sourceName: "Anadolu Ajansı",
    },
    {
      id: "ornek-cift-b",
      eyebrow: "Trendyol Süper Lig · 16. hafta",
      headline: "Bu akşam Amedspor – Göztepe",
      kickoff: "2026-12-18T20:00:00+03:00",
      detail: "18 Aralık 2026 · 20.00 TSİ · Diyarbakır Stadyumu · Hakem: Oğuzhan Çakır",
      cta: "Maç sayfası",
      url: "/mac/amed-sportif-faaliyetler-goztepe-18-aralik-2026",
      analysisUrl: "/kose-yazilari/amedspor-goztepe-mac-onu-analizi-18-aralik-2026.html",
      showFrom: "2026-12-18T08:00:00+03:00",
      expiresAt: "2026-12-19T00:00:00+03:00",
      sourceUrl: "https://www.aa.com.tr/tr/spor/super-ligde-16-hafta-maclarinda-gorev-alacak-hakemler-aciklandi/4162420",
      sourceName: "Anadolu Ajansı",
    },
  ],
};

const yarin = "2026-11-11T20:50:00+03:00";
const midnight = "2026-11-12T00:00:00+03:00";
const matchDay = "2026-11-12T12:00:00+03:00";
const after = "2026-11-13T00:00:00+03:00";
assert.deepEqual(ids(selectHomeMatchBannerItems(fixture, at(yarin))), ["ornek-yarin"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(fixture, at(matchDay))), ["ornek-bu-aksam"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(fixture, at(midnight))), ["ornek-bu-aksam"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(fixture, at(after))), []);

const html = renderHomeMatchBanner(selectHomeMatchBannerSchedule(fixture, at(yarin)), { base: "./", now: at(yarin) });
assert.match(html, /Yarın Türkiye–Belçika/);
assert.match(html, /href="\.\/mac\/turkiye-belcika-12-kasim-2026"/);
assert.match(html, /20\.00 TSİ · Gürsel Aksel Stadyumu, İzmir/);
assert.match(html, /href="https:\/\/www\.tff\.org\/default\.aspx\?ftxtID=51866&amp;pageID=202"[^>]*rel="nofollow noopener noreferrer"/);
assert.doesNotMatch(html, /z-index\s*:/);
assert.match(html, /id="home-match-banner-data"/);
assert.match(html, /Bu akşam Türkiye–Belçika/);
assert.doesNotMatch(html, /hidden[\s\S]*Yarın Türkiye–Belçika/);

const later = renderHomeMatchBanner(selectHomeMatchBannerSchedule(fixture, at(matchDay)), { base: "./", now: at(matchDay) });
assert.match(later, /Bu akşam Türkiye–Belçika/);
assert.doesNotMatch(later, /Yarın Türkiye–Belçika/);

assert.deepEqual(ids(selectHomeMatchBannerItems(fixture, at("2026-11-21T18:00:00+03:00"))), ["ornek-canli"]);
assert.deepEqual(ids(selectHomeMatchBannerItems(fixture, at("2026-11-21T18:30:00+03:00"))), []);
const gsLiveHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(fixture, at("2026-11-21T12:00:00+03:00")), { base: "./", now: at("2026-11-21T12:00:00+03:00") });
assert.match(gsLiveHtml, /data-lsw data-lsw-fixture="1584469"/);
assert.match(gsLiveHtml, /Veri: lisanslı veri sağlayıcı/);
assert.doesNotMatch(gsLiveHtml, /API-Football/);
assert.match(gsLiveHtml, /<script src="\/live-score-widget\.js" defer><\/script>/);
assert.equal((gsLiveHtml.match(/data-home-match-banner[ >]/g) || []).length, 1, "ana sayfada maç tek bantta görünür");
for (const h of [gsLiveHtml, html]) {
  const inline = h.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(inline, "satır içi betik var");
  assert.doesNotThrow(() => new Function(inline[1]), "satır içi bant betiği derlenir");
}
assert.doesNotMatch(html, /data-lsw-fixture="/, "fikstür kimliği olmayan öğe canlı yuva basmaz");

const kfHtml = renderHomeMatchBanner(selectHomeMatchBannerItems(fixture, at("2026-12-18T12:00:00+03:00")), { base: "./", now: at("2026-12-18T12:00:00+03:00") });
assert.match(kfHtml, /class="home-match-banner home-match-banner--multi"/);
assert.match(kfHtml, /Bu akşam Kasımpaşa – Fenerbahçe[\s\S]*Bu akşam Amedspor – Göztepe/);
assert.equal((kfHtml.match(/class="home-match-banner__card"/g) || []).length, 1);
assert.equal((kfHtml.match(/data-banner-row /g) || []).length, 2);
assert.doesNotMatch(kfHtml, /data-banner-row [^>]*hidden/);
assert.match(kfHtml, /href="\.\/kose-yazilari\/kasimpasa-fenerbahce-mac-onu-analizi-18-aralik-2026\.html">Maç önü analizi</);
assert.match(kfHtml, /href="\.\/mac\/amed-sportif-faaliyetler-goztepe-18-aralik-2026"/);
assert.doesNotMatch(renderHomeMatchBanner(selectHomeMatchBannerItems(fixture, at(matchDay)), { now: at(matchDay) }), /class="home-match-banner home-match-banner--multi"/);

// Aston Villa – Liverpool (30 Aralık 2026, 23.15 TSİ, Villa Park, Andy Madley).
const villaYarinItem = data.items.find((item) => item.id === villa[0]);
const villaAksamItem = data.items.find((item) => item.id === villa[1]);
assert.equal(villaYarinItem.kickoff, "2026-12-30T23:15:00+03:00");
assert.equal(villaAksamItem.kickoff, "2026-12-30T23:15:00+03:00");
assert.equal(villaYarinItem.showFrom, "2026-12-29T08:00:00+03:00");
assert.equal(villaYarinItem.expiresAt, "2026-12-30T00:00:00+03:00");
assert.equal(villaAksamItem.showFrom, "2026-12-30T00:00:00+03:00");
assert.ok(Date.parse(villaAksamItem.expiresAt) > Date.parse("2026-12-31T00:00:00+03:00"), "bu-aksam expiresAt gece yarısından sonraki bitişi kapsamalı");
assert.equal(effectiveExpiresMs(villaAksamItem), Date.parse("2026-12-30T23:15:00+03:00") + MATCH_WINDOW_MINUTES * 60000);
assert.equal(new Date(effectiveExpiresMs(villaAksamItem)).toISOString(), "2026-12-30T22:45:00.000Z");

assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-28T12:00:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-29T07:59:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-29T08:00:00+03:00"))), [villa[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-29T21:00:00+03:00"))), [villa[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-30T00:00:00+03:00"))), [villa[1], fulham]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-30T12:00:00+03:00"))), [villa[1], fulham]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-30T23:30:00+03:00"))), [villa[1], fulham]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-31T00:30:00+03:00"))), [villa[1], fulham], "22.30 ve 23.15 maçları gece yarısından sonra da bantta kalır");
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-31T00:59:00+03:00"))), [villa[1], fulham]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-31T01:00:00+03:00"))), [villa[1]], "Fulham–Arsenal bandı başlama + 150 dk sonra düşer");
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-31T01:44:00+03:00"))), [villa[1]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-31T01:45:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerSchedule(data, at("2026-12-31T01:45:00+03:00"))), superKupa);

const villaYarinHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-29T12:00:00+03:00")), { base: "./", now: at("2026-12-29T12:00:00+03:00") });
assert.match(villaYarinHtml, /Yarın Aston Villa – Liverpool/);
assert.match(villaYarinHtml, /Premier Lig · 18\. hafta/);
assert.match(villaYarinHtml, /30 Aralık 2026 · 23\.15 TSİ · Villa Park · Hakem: Andy Madley/);
assert.match(villaYarinHtml, /href="\.\/mac-onu-analiz\/aston-villa-liverpool-30-aralik-2026">Maç önü analizi</);
assert.match(villaYarinHtml, /href="\.\/mac\/aston-villa-liverpool-30-aralik-2026"/);
assert.match(villaYarinHtml, /href="https:\/\/www\.liverpoolfc\.com\/news\/referee-and-match-officials-for-aston-villa-v-liverpool"[^>]*rel="nofollow noopener noreferrer"/);
assert.match(villaYarinHtml, /Liverpool FC/);
assert.doesNotMatch(villaYarinHtml, /z-index\s*:/);
assert.doesNotMatch(villaYarinHtml, /API-Football|thesportsdb|sofascore|flashscore/i);
assert.doesNotMatch(villaYarinHtml, /data-lsw-fixture="/);

const villaAksamHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-30T12:00:00+03:00")), { base: "./", now: at("2026-12-30T12:00:00+03:00") });
assert.match(villaAksamHtml, /Bu akşam Aston Villa – Liverpool/);
assert.match(villaAksamHtml, /Bu akşam Fulham – Arsenal/);
assert.doesNotMatch(villaAksamHtml, /Yarın Aston Villa – Liverpool/);
assert.match(villaAksamHtml, /30 Aralık 2026 · 22\.30 TSİ · Craven Cottage · Hakem: Craig Pawson/);
assert.match(villaAksamHtml, /href="\.\/mac-onu-analiz\/fulham-arsenal-30-aralik-2026">Maç önü analizi</);
assert.match(villaAksamHtml, /href="\.\/mac\/fulham-arsenal-30-aralik-2026"/);
assert.match(villaAksamHtml, /href="https:\/\/www\.premierleague\.com\/en\/match\/2645369\/fulham-vs-arsenal"[^>]*rel="nofollow noopener noreferrer"/);
assert.match(villaAksamHtml, /Premier League/);
assert.match(villaAksamHtml, /"expiresAt":"2026-12-30T22:45:00\.000Z"/);
assert.match(villaAksamHtml, /data-expires="2026-12-30T22:45:00\.000Z"/);
assert.match(villaAksamHtml, /class="home-match-banner home-match-banner--multi"/);

const fulhamItem = data.items.find((item) => item.id === fulham);
assert.equal(fulhamItem.kickoff, "2026-12-30T22:30:00+03:00");
assert.equal(fulhamItem.showFrom, "2026-12-30T00:00:00+03:00");
assert.equal(effectiveExpiresMs(fulhamItem), Date.parse("2026-12-30T22:30:00+03:00") + MATCH_WINDOW_MINUTES * 60000);

const villaAfterMidnightHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2026-12-31T00:30:00+03:00")), { base: "./", now: at("2026-12-31T00:30:00+03:00") });
assert.match(villaAfterMidnightHtml, /Bu akşam Aston Villa – Liverpool/);
assert.match(villaAfterMidnightHtml, /Bu akşam Fulham – Arsenal/);
assert.doesNotMatch(villaAfterMidnightHtml, /hidden[\s\S]*Bu akşam Aston Villa – Liverpool/);

// Süper Kupa: 4 Ocak'ta GS–Konyaspor "Bu akşam" + TS–FB "Yarın"; 5 Ocak'ta yalnızca TS–FB; sonra bant boş.
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-03T12:00:00+03:00"))), [superKupa[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-04T12:00:00+03:00"))), [superKupa[1], superKupa[2]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-05T12:00:00+03:00"))), [superKupa[3]]);
assert.deepEqual(ids(selectHomeMatchBannerSchedule(data, at("2027-01-05T23:01:00+03:00"))), []);
assert.equal(renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-05T23:01:00+03:00")), { now: at("2027-01-05T23:01:00+03:00") }), "");
const skHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-04T12:00:00+03:00")), { base: "./", now: at("2027-01-04T12:00:00+03:00") });
assert.match(skHtml, /Bu akşam Galatasaray – Konyaspor[\s\S]*Yarın Trabzonspor – Fenerbahçe/);
assert.match(skHtml, /Maç önü analizi</);
assert.match(skHtml, /class="home-match-banner home-match-banner--multi"/);

console.log("home-match-banner: Yarın/Bu akşam pencereleri, geç saat bitişi, Liverpool FC kaynağı, z-index yok, istemci geçiş verisi passed");
