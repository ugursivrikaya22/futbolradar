#!/usr/bin/env node
/**
 * RESMÎ YAYIN AKIŞI AYRIŞTIRICILARI — AĞSIZ SÖZLEŞME TESTİ.
 *
 * Örnekler yayıncı sayfalarının gerçek yapısını (2 Aralık 2026) küçültülmüş
 * biçimde taklit eder:
 *   beIN SPORTS — __NEXT_DATA__ → props.pageProps.data.listTvGuides
 *   TRT         — __NEXT_DATA__ içinde { date, tvChannels: [{ slug, past, current, upcoming }] }
 *   S Sport     — sunucuda çizilen gün listesi (data-date, streaming-time, h3, kanal logoları)
 *
 * Asıl sınanan risk: TAHMİN. Tekrar yayın, maç önü programı, başka saatteki
 * aynı adlı yayın ya da başka yayıncının logosu bir maça kanal olarak
 * YAZILMAMALI.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const feeds = require("../services/broadcastFeeds.js");
const { normalizeChannelName, normalizeChannelList, sourceLabel } = require("../services/broadcastChannelNames.js");

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`  FAIL ${name}\n${error.stack}`);
  }
}

const nextDataPage = (payload) => `<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;

const beinPage = nextDataPage({
  props: {
    pageProps: {
      activeLeagues: [
        { rewriteId: "beinsports", channelId: 1 },
        { rewriteId: "beinsports-2", channelId: 2 }
      ],
      data: {
        event_date: "2026-12-04",
        listTvGuides: [
          { channel_id: 1, event_date: "12/4/2026 12:00:00 AM", event_time: "15:00:00", name: "Ç. Rizespor - Kasımpaşa" },
          { channel_id: 1, event_date: "12/4/2026 12:00:00 AM", event_time: "18:15:00", name: "Galatasaray - Rizespor" },
          { channel_id: 1, event_date: "12/4/2026 12:00:00 AM", event_time: "20:00:00", name: "Galatasaray - Ç.Rizespor" },
          { channel_id: 2, event_date: "12/4/2026 12:00:00 AM", event_time: "20:15:00", name: "A. Keçiörengücü - Kayserispor" },
          { channel_id: 1, event_date: "12/4/2026 12:00:00 AM", event_time: "22:00:00", name: "Süper Lig Maç Özetleri" }
        ]
      }
    }
  }
});

const trtPage = nextDataPage({
  props: {
    pageProps: {
      pageComponents: {
        componentData: [{
          data: {
            rows: [{
              data: {
                content: {
                  epg: [{
                    date: "2026-12-08",
                    tvChannels: [
                      {
                        slug: "trt1",
                        title: "TRT 1",
                        past: [],
                        current: { title: "Ana Haber", starttime: "2026-12-08T16:00:00.000Z", isRepeat: false },
                        upcoming: [
                          { title: "UEFA ŞAMPİYONLAR LİGİ  AEK ATİNA - GALATASARAY", starttime: "2026-12-08T19:45:00.000Z", isRepeat: false },
                          { title: "UEFA ŞAMPİYONLAR LİGİ  AEK ATİNA - GALATASARAY", starttime: "2026-12-09T01:00:00.000Z", isRepeat: true },
                          { title: "KADINLAR HENTBOL  TÜRKİYE - YUNANİSTAN", starttime: "2026-12-08T20:00:00.000Z", isRepeat: false }
                        ]
                      },
                      { slug: "tabii-spor", title: "tabii Spor" }
                    ]
                  }]
                }
              }
            }]
          }
        }]
      }
    }
  }
});

const ssportPage = `<div class="thb-yayin-akisi"><div class="program-lists"><ul id="switcher-day-all">
<li data-date="2026-12-05"><ul class="streaming-list">
<li><div class="uk-grid"><div class="uk-text-bold streaming-time" style="width: 45px"> 18:00 </div>
<div class="streaming-name"><div><h3 class="uk-h5"> Real Madrid &#8211; Barcelona </h3></div></div>
<div class="streaming-explanation"><p>LaLiga</p></div>
<div class="streaming-calendar"><a>Takvime ekle</a></div>
<div class="streaming-channels"><img alt="S Sport Plus"> <img alt="S Sport"> <img alt="TRT Spor"></div></div></li>
<li><div class="uk-grid"><div class="uk-text-bold streaming-time" style="width: 45px"> 21:00 </div>
<div class="streaming-name"><div><h3 class="uk-h5"> Real Madrid &#8211; Barcelona </h3></div></div>
<div class="streaming-explanation"><p>Euroleague Basketbol</p></div>
<div class="streaming-channels"><img alt="S Sport Plus"></div></div></li>
</ul></li>
<li data-date="2026-12-06"><ul class="streaming-list">
<li><div class="uk-grid"><div class="uk-text-bold streaming-time" style="width: 45px"> 20:30 </div>
<div class="streaming-name"><div><h3 class="uk-h5"> Juventus &#8211; Inter </h3></div></div>
<div class="streaming-explanation"><p>Serie A</p></div>
<div class="streaming-channels"><img alt="S Sport 2"> <img alt="Eurosport"></div></div></li>
</ul></li></ul></div></div>`;

console.log("broadcast-feeds");

check("kanal adları tek standarda iner", () => {
  const cases = [
    ["beIN Sports 1", "beIN SPORTS 1"],
    ["BEIN SPORTS 2 HD", "beIN SPORTS 2"],
    ["beIN SPORTS", "beIN SPORTS"],
    ["beIN Sports Haber", "beIN SPORTS HABER"],
    ["beIN SPORTS MAX 1", "beIN SPORTS MAX 1"],
    ["beIN SPORTS 1 4K", "beIN SPORTS 1 4K"],
    ["TRT1", "TRT 1"],
    ["trt 1", "TRT 1"],
    ["TRT SPOR", "TRT Spor"],
    ["TRT SPOR YILDIZ", "TRT Spor Yıldız"],
    ["Tabii", "tabii"],
    ["TABİİ SPOR", "tabii Spor"],
    ["S Sport Plus", "S Sport Plus"],
    ["SSport 2", "S Sport 2"],
    ["A SPOR", "A Spor"],
    ["exxen", "Exxen"],
    ["Tivibu Spor 1", "Tivibu Spor 1"]
  ];
  for (const [raw, expected] of cases) assert.equal(normalizeChannelName(raw), expected, raw);
  assert.equal(normalizeChannelName("Bilinmeyen Kanal"), "Bilinmeyen Kanal", "tanınmayan ad uydurulmaz");
  assert.deepEqual(normalizeChannelList("beIN Sports 1 / beIN SPORTS 1 / TRT1"), ["beIN SPORTS 1", "TRT 1"]);
  assert.equal(sourceLabel("beIN SPORTS yayın akışı", "en"), "beIN SPORTS TV schedule");
  assert.equal(sourceLabel("beIN SPORTS yayın akışı", "tr"), "beIN SPORTS yayın akışı");
});

check("beIN SPORTS akışı: kanal numarası, tarih ve saat okunur", () => {
  const url = feeds.beinUrl("beinsports", "cuma");
  assert.equal(url, "https://www.beinsports.com.tr/yayin-akisi/beinsports/cuma");
  const rows = feeds.parseBeinSchedule(beinPage, url);
  assert.equal(rows.length, 5);
  const match = rows.find((row) => row.title === "Galatasaray - Ç.Rizespor");
  assert.equal(match.channel, "beIN SPORTS 1");
  assert.equal(match.startMs, Date.parse("2026-12-04T20:00:00+03:00"));
  assert.equal(match.day, "2026-12-04");
  assert.equal(match.home, "Galatasaray");
  assert.equal(match.away, "Ç.Rizespor");
  assert.equal(match.source, "beIN SPORTS yayın akışı");
  assert.equal(rows.find((row) => /Keçiörengücü/.test(row.title)).channel, "beIN SPORTS 2");
  assert.deepEqual(feeds.beinChannelsFromPage(beinPage).map((item) => item.rewriteId), ["beinsports", "beinsports-2"]);
  assert.deepEqual(feeds.parseBeinSchedule("<html></html>", url), [], "veri yoksa boş");
});

check("TRT akışı: EPG okunur, futbol dışı yayın atılır, tekrar işaretlenir", () => {
  const rows = feeds.parseTrtSchedule(trtPage, "https://www.trt1.com.tr/yayin-akisi", "TRT 1 yayın akışı");
  assert.ok(!rows.some((row) => /HENTBOL/.test(row.title)), "hentbol maçı alınmaz");
  const live = rows.find((row) => /AEK/.test(row.title) && !row.isRepeat);
  assert.equal(live.channel, "TRT 1");
  assert.equal(live.home, "AEK ATİNA");
  assert.equal(live.away, "GALATASARAY");
  assert.equal(live.source, "TRT 1 yayın akışı");
  assert.ok(rows.some((row) => /AEK/.test(row.title) && row.isRepeat), "tekrar yayın bayrağı korunur");
});

check("S Sport akışı: yalnızca S Sport kanalları, basketbol atılır", () => {
  const rows = feeds.parseSsportSchedule(ssportPage);
  const clasico = rows.filter((row) => row.home === "Real Madrid" && row.away === "Barcelona");
  assert.deepEqual(clasico.map((row) => row.channel).sort(), ["S Sport", "S Sport Plus"], "başka yayıncının logosu (TRT Spor) alınmaz");
  assert.ok(clasico.every((row) => row.startMs === Date.parse("2026-12-05T18:00:00+03:00")), "21:00 basketbol maçı alınmaz");
  const derby = rows.filter((row) => row.home === "Juventus");
  assert.deepEqual(derby.map((row) => row.channel), ["S Sport 2"], "Eurosport alınmaz");
  assert.equal(derby[0].day, "2026-12-06");
});

check("eşleşme: iki takım + başlama saati; maç önü ve tekrar elenir", () => {
  const entries = [
    ...feeds.parseBeinSchedule(beinPage, feeds.beinUrl("beinsports", "cuma")),
    ...feeds.parseTrtSchedule(trtPage, "https://www.trt1.com.tr/yayin-akisi", "TRT 1 yayın akışı"),
    ...feeds.parseSsportSchedule(ssportPage)
  ];
  const gs = { homeTeam: "Galatasaray", awayTeam: "Çaykur Rizespor", kickoff: "2026-12-04T20:00:00+03:00" };
  const hits = feeds.findBroadcastEntries(gs, entries);
  assert.deepEqual(hits.map((hit) => hit.channel), ["beIN SPORTS 1"], "18:15 maç önü programı kanal sayılmaz");
  // Saat tutmuyorsa (maç 21:30'a alınmış) kanal YAZILMAZ.
  assert.deepEqual(feeds.findBroadcastEntries({ ...gs, kickoff: "2026-12-04T21:30:00+03:00" }, entries), []);
  // Takım tutmuyorsa yazılmaz.
  assert.deepEqual(feeds.findBroadcastEntries({ ...gs, awayTeam: "Kasımpaşa" }, entries), []);
  // Ters eşleşme (ev/deplasman yer değiştirmiş) kabul edilmez.
  assert.deepEqual(feeds.findBroadcastEntries({ ...gs, homeTeam: "Çaykur Rizespor", awayTeam: "Galatasaray" }, entries), []);
  // Kısaltmalı adlar: "A. Keçiörengücü" = "Ankara Keçiörengücü".
  assert.deepEqual(feeds.findBroadcastEntries({ homeTeam: "Ankara Keçiörengücü", awayTeam: "Kayserispor", kickoff: "2026-12-04T20:15:00+03:00" }, entries).map((hit) => hit.channel), ["beIN SPORTS 2"]);
  // TRT: canlı yayın eşleşir, ertesi geceki tekrar eşleşmez.
  const aek = { homeTeam: "AEK Athens FC", awayTeam: "Galatasaray", kickoff: "2026-12-08T23:00:00+03:00" };
  assert.deepEqual(feeds.findBroadcastEntries({ ...aek, homeTeam: "AEK Atina" }, entries).map((hit) => hit.channel), ["TRT 1"]);
  assert.deepEqual(feeds.findBroadcastEntries({ ...aek, homeTeam: "AEK Atina", kickoff: "2026-12-09T04:00:00+03:00" }, entries), [], "tekrar yayın kanal sayılmaz");
  // S Sport: iki kanal, sıra korunur.
  assert.deepEqual(feeds.findBroadcastEntries({ homeTeam: "Real Madrid", awayTeam: "FC Barcelona", kickoff: "2026-12-05T18:00:00+03:00" }, entries).map((hit) => hit.channel), ["S Sport", "S Sport Plus"]);
});

check("takım adı eşleştirme kısaltmaları tanır, alakasız adı reddeder", () => {
  const yes = [
    ["Çaykur Rizespor", "Ç.Rizespor"],
    ["Amed Sportif Faaliyetler", "Amed SF"],
    ["Alanyaspor", "C.Alanyaspor"],
    ["Konyaspor", "T.Konyaspor"],
    ["Başakşehir", "Başakşehir FK"],
    ["Manchester United", "Man Utd"],
    ["Nottingham Forest", "Nott'm Forest"],
    ["Crystal Palace", "C. Palace"],
    ["Paris Saint-Germain", "PSG"],
    ["Esenler Erokspor", "E. Erokspor"]
  ];
  for (const [site, feed] of yes) assert.ok(feeds.feedTeamMatches(site, feed), `${site} ≈ ${feed}`);
  const no = [
    ["Galatasaray", "Fenerbahçe"],
    ["Manchester United", "Man City"],
    ["Real Madrid", "Real Sociedad"],
    ["Kasımpaşa", "Kayserispor"]
  ];
  for (const [site, feed] of no) assert.ok(!feeds.feedTeamMatches(site, feed), `${site} ≠ ${feed}`);
});

check("tarama çıktısı: her kayıt resmî kaynak adı + https adresi taşır, ücretli sağlayıcı adı yok", () => {
  const scan = JSON.parse(fs.readFileSync(path.join(root, "data", "broadcast-schedule.json"), "utf8"));
  assert.ok(Array.isArray(scan.records));
  for (const record of scan.records) {
    assert.match(record.source, /^(beIN SPORTS|TRT( 1| Spor)?|S Sport) yayın akışı$/, `${record.homeTeam}: kaynak adı`);
    assert.match(record.sourceUrl, /^https:\/\/(www\.)?(beinsports\.com\.tr|trt1\.com\.tr|trtspor\.com\.tr|ssportplus\.com)\//, `${record.homeTeam}: resmî adres`);
    assert.equal(record.turkey, normalizeChannelName(record.turkey), `${record.homeTeam}: standart kanal adı`);
  }
  assert.doesNotMatch(JSON.stringify(scan), /api-?football|api-sports/i, "ücretli sağlayıcının adı geçmez");
});

check("tarayıcı ücretli sağlayıcıya istek atmaz", () => {
  for (const file of ["scripts/scan-broadcast-schedule.mjs", "services/broadcastFeeds.js"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /api-sports\.io|apiFootballProvider|API_FOOTBALL|x-apisports-key/i, `${file}: ücretli sağlayıcı yok`);
  }
});

if (failed) {
  console.error(`broadcast-feeds: ${failed} denetim başarısız`);
  process.exit(1);
}
console.log("broadcast-feeds OK");
