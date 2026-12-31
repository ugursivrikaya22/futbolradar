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
  "aston-villa-liverpool-2026-12-30-yarin",
  "aston-villa-liverpool-2026-12-30-bu-aksam",
  "fulham-arsenal-2026-12-30-bu-aksam",
];
const espanyol = ["espanyol-barcelona-2027-01-02-yarin", "espanyol-barcelona-2027-01-02-bu-aksam"];
const city = ["manchester-city-tottenham-2027-01-03-yarin", "manchester-city-tottenham-2027-01-03-bu-aksam"];
const superKupa = ["galatasaray-konyaspor-2027-01-04-yarin", "galatasaray-konyaspor-2027-01-04-aksam", "trabzonspor-fenerbahce-2027-01-05-yarin", "trabzonspor-fenerbahce-2027-01-05-aksam"];

assert.equal(MATCH_WINDOW_MINUTES, 150);
assert.deepEqual(ids(data.items), [...espanyol, ...city, ...superKupa]);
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

// Espanyol – Barcelona (2 Ocak 2027, 23.00 TSİ, RCDE Stadium) ve Manchester City – Tottenham (3 Ocak 2027, 19.30 TSİ, Etihad Stadium).
const espanyolYarin = data.items.find((item) => item.id === espanyol[0]);
const espanyolAksam = data.items.find((item) => item.id === espanyol[1]);
const cityYarin = data.items.find((item) => item.id === city[0]);
const cityAksam = data.items.find((item) => item.id === city[1]);
assert.equal(espanyolYarin.kickoff, "2027-01-02T23:00:00+03:00");
assert.equal(espanyolAksam.kickoff, "2027-01-02T23:00:00+03:00");
assert.equal(espanyolYarin.showFrom, "2027-01-01T08:00:00+03:00");
assert.equal(espanyolYarin.expiresAt, "2027-01-02T00:00:00+03:00");
assert.equal(espanyolAksam.showFrom, "2027-01-02T00:00:00+03:00");
assert.equal(cityYarin.kickoff, "2027-01-03T19:30:00+03:00");
assert.equal(cityAksam.kickoff, "2027-01-03T19:30:00+03:00");
assert.equal(cityYarin.showFrom, "2027-01-02T08:00:00+03:00");
assert.equal(cityAksam.showFrom, "2027-01-03T00:00:00+03:00");
assert.doesNotMatch(espanyolAksam.detail, /Hakem:/);
assert.doesNotMatch(cityAksam.detail, /Hakem:/);

assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2026-12-31T12:00:00+03:00"))), []);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-01T08:00:00+03:00"))), [espanyol[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-02T07:59:00+03:00"))), [espanyol[1]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-02T12:00:00+03:00"))), [espanyol[1], city[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-03T00:30:00+03:00"))), [espanyol[1], city[1]], "23.00 derbisi gece yarısından sonra da bantta kalır");
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-03T01:30:00+03:00"))), [city[1]]);

const espanyolHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-02T12:00:00+03:00")), { base: "./", now: at("2027-01-02T12:00:00+03:00") });
assert.match(espanyolHtml, /Bu akşam Espanyol – Barcelona/);
assert.match(espanyolHtml, /Yarın Manchester City – Tottenham/);
assert.match(espanyolHtml, /2 Ocak 2027 · 23\.00 TSİ · RCDE Stadium/);
assert.match(espanyolHtml, /href="\.\/mac-onu-analiz\/espanyol-barcelona-2-ocak-2027">Maç önü analizi</);
assert.match(espanyolHtml, /href="\.\/mac\/espanyol-barcelona-2-ocak-2027"/);
assert.match(espanyolHtml, /href="https:\/\/www\.laliga\.com\/clubes\/rcd-espanyol\/proximos-partidos"/);
assert.doesNotMatch(espanyolHtml, /Hakem:/);

const cityHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-03T12:00:00+03:00")), { base: "./", now: at("2027-01-03T12:00:00+03:00") });
assert.match(cityHtml, /Bu akşam Manchester City – Tottenham/);
assert.match(cityHtml, /Yarın Galatasaray – Konyaspor/);
assert.match(cityHtml, /3 Ocak 2027 · 19\.30 TSİ · Etihad Stadium/);
assert.match(cityHtml, /href="\.\/mac-onu-analiz\/manchester-city-tottenham-3-ocak-2027">Maç önü analizi</);
assert.match(cityHtml, /href="https:\/\/www\.mancity\.com\/news\/mens\/city-v-spurs-match-preview-pl-3-jan-2027-63934167"/);
assert.doesNotMatch(cityHtml, /Hakem:/);

// Süper Kupa: 4 Ocak'ta GS–Konyaspor "Bu akşam" + TS–FB "Yarın"; 5 Ocak'ta yalnızca TS–FB; sonra bant boş.
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-03T12:00:00+03:00"))), [city[1], superKupa[0]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-04T12:00:00+03:00"))), [superKupa[1], superKupa[2]]);
assert.deepEqual(ids(selectHomeMatchBannerItems(data, at("2027-01-05T12:00:00+03:00"))), [superKupa[3]]);
assert.deepEqual(ids(selectHomeMatchBannerSchedule(data, at("2027-01-05T23:01:00+03:00"))), []);
assert.equal(renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-05T23:01:00+03:00")), { now: at("2027-01-05T23:01:00+03:00") }), "");
const skHtml = renderHomeMatchBanner(selectHomeMatchBannerSchedule(data, at("2027-01-04T12:00:00+03:00")), { base: "./", now: at("2027-01-04T12:00:00+03:00") });
assert.match(skHtml, /Bu akşam Galatasaray – Konyaspor[\s\S]*Yarın Trabzonspor – Fenerbahçe/);
assert.match(skHtml, /Maç önü analizi</);
assert.match(skHtml, /class="home-match-banner home-match-banner--multi"/);

console.log("home-match-banner: Yarın/Bu akşam pencereleri, geç saat bitişi, Liverpool FC kaynağı, z-index yok, istemci geçiş verisi passed");
