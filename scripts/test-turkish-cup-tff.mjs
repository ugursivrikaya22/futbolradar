#!/usr/bin/env node
/**
 * ZİRAAT TÜRKİYE KUPASI — TFF ayrıştırıcıları, veri sözleşmesi ve EN sayfa
 * kuralları. Ağ yok.
 *
 *   1. Ayrıştırıcılar (fikstür satırı, uzatma/penaltı, maç kâğıdı, adlar, stat).
 *   2. data/turkiye-kupasi-tff.json sözleşmesi.
 *   3. Güncel turun her maçının EN sayfası: başlık kalıbı, TFF saati, kanal
 *      yalnızca doğrulanmış kayıttan, Türkçe şablon metni ve sağlayıcı adı yok,
 *      SportsEvent JSON-LD, kupa ana sayfasına bağlantı.
 *   4. /en/turkish-cup.html: FAQPage, tüm maçlar, TR eşiyle rota çifti, menü.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = process.cwd();
const cupTff = require("../services/turkishCupTff.js");
const cupPage = require("../services/turkishCupPage.js");
const { broadcastChannel } = require("../services/broadcastSchedule.js");
const { ROUTES, NAV_KEYS } = require("../services/i18n.js");

let failures = 0;
function check(name, condition, detail = "") {
  if (condition) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/* 1. AYRIŞTIRICILAR ------------------------------------------------------ */
console.log("Ayrıştırıcılar");
{
  const row = (n, date, homeId, home, macId, score, awayId, away, extra) => `<tr><td><b><span id="x_ctl${n}_lblTarih">${date}</span></b></td><td><a id="x_ctl${n}_lblTakim1" href="Default.aspx?pageID=28&amp;kulupID=${homeId}">${home}</a></td><td nowrap><a id="x_ctl${n}_lblSkor" href="Default.aspx?pageID=29&amp;macId=${macId}" style="font-weight:bold;">${score}</a>${extra ? `<div><span id="x_ctl${n}_lblSkor90SonrasiBilgi">(${extra[0]}</span><span id="x_ctl${n}_lblSkor90Sonrasi">${extra[1]})</span></div>` : ""}</td><td><a id="x_ctl${n}_lblTakim2" href="Default.aspx?pageID=28&amp;kulupID=${awayId}">${away}</a></td></tr>`;
  const html = `<b>4.Tur Maçları</b>${row("01", "1 Aralık 2026 15:00", "135", "BALIKESİRSPOR", "1", "3-1", "3617", "İSTANBULSPOR A.Ş.")}${row("02", "2 Aralık 2026 20:30", "3678", "AMED SPORTİF FAALİYETLER", "2", "-", "3598", "KARŞIYAKA")}<b>3.Tur Maçları</b>${row("03", "27 Ekim 2026 15:30", "1", "BOLUSPOR", "3", "1-1", "3598", "KARŞIYAKA", ["Uzt.", "1-3"])}${row("04", "28 Ekim 2026 13:30", "4167", "SERİK SPOR FUTBOL A.Ş.", "4", "1-1", "9", "HAKKARİ ZAP SPOR KULÜBÜ", ["Pen.", "6-5"])}`;
  const rounds = cupTff.parseCupFixturePage(html);
  check("iki tur ayrıştırıldı", rounds.length === 2 && rounds[0].round === 4 && rounds[1].round === 3);
  const balikesir = rounds[0].matches[0];
  check("TFF saati korunuyor (Balıkesirspor - İstanbulspor 15:00)", balikesir.kickoff === "2026-12-01T15:00:00+03:00", balikesir.kickoff);
  check("oynanmamış maçın skoru yok", rounds[0].matches[1].scoreText === null);
  const boluspor = cupTff.parseCupScore(rounds[1].matches[0].scoreText);
  check("uzatma skoru satırdaki ayrı alandan okunuyor", boluspor && boluspor.extraTime && boluspor.extraTime.away === 3, rounds[1].matches[0].scoreText);
  const serik = cupTff.parseCupScore(rounds[1].matches[1].scoreText);
  check("penaltı skoru okunuyor", serik && serik.penalties && serik.penalties.home === 6 && serik.penalties.away === 5);
  check("penaltıda tur atlayan doğru", cupTff.cupWinner(serik) === "home");
  check("uzatmada tur atlayan doğru", cupTff.cupWinner(boluspor) === "away");
  check("penaltılı maçta 120. dk skoru gol yoksa uydurulmuyor", cupTff.afterExtraTimeFromGoals(serik, []) === null);
  check("penaltılı maçta 120. dk skoru gollerden", JSON.stringify(cupTff.afterExtraTimeFromGoals(serik, [{ side: "home", type: "F" }, { side: "away", type: "F" }, { side: "home", type: "S" }])) === JSON.stringify({ home: 1, away: 1 }));

  const detail = cupTff.parseCupMatchDetail(`<table id="x_MacBilgiDisplay1_dtMacBilgisi"><a id="x_MacBilgiDisplay1_dtMacBilgisi_lnkStad" href="#">OF İLÇE - TRABZON - OF</a><span id="x_MacBilgiDisplay1_dtMacBilgisi_lblTarih">2.12.2026 - 13:30</span><a id="x_MacBilgiDisplay1_dtMacBilgisi_rpt_ctl00_lnkHakem" href="#">ERDAL YILMAZ(Hakem)</a><a id="x_MacBilgiDisplay1_dtMacBilgisi_rpt_ctl01_lnkHakem" href="#">ALİ VELİ(1. Yardımcı Hakem)</a></table><a id="x_grdTakim2_rptGoller_ctl01_lblGol" href="#">DAL VARESANOVIC,38.dk (F)</a><img id="x_grdTakim1_rptKartlar_ctl01_k" src="App_Themes/x/icon.kirmizikart.gif" alt="K" />&nbsp;<a id="x_grdTakim1_rptKartlar_ctl01_lblKart" href="#">SIAKA BAKAYOKO</a><span id="x_grdTakim1_rptKartlar_ctl01_d">89.dk</span>`);
  check("maç kâğıdı: hakem", detail && detail.officials.referee === "Erdal Yılmaz", detail && detail.officials.referee);
  check("maç kâğıdı: yardımcı hakem", detail && detail.officials.assistant1 === "Ali Veli");
  check("maç kâğıdı: yabancı adda 'ı' yok", detail && detail.goals[0].player === "Dal Varesanovic", detail && detail.goals[0].player);
  check("maç kâğıdı: kırmızı kart", detail && detail.cards[0].card === "red" && detail.cards[0].minute === 89);
  check("stat adı İngilizce sunumda genel sözcüğü çeviriyor", detail && detail.venue.name === "Of District Stadium" && detail.venue.nameTr === "Of İlçe Stadyumu", detail && JSON.stringify(detail.venue));
  check("tanımlı kulüp adı (Karabük İdman Yurdu)", cupTff.clubDisplayName("10580", "KARABÜK İDMANYURDU SPOR") === "Karabük İdman Yurdu");
  check("tanımlı kulüp adı (Isparta 32 Spor)", cupTff.clubDisplayName("1484", "ISBAŞ ISPARTA 32 SPOR KULÜBÜ") === "Isparta 32 Spor");
  check("genel ad tüzel ekleri atıyor", cupTff.genericClubName("SERİK SPOR FUTBOL A.Ş.") === "Serik Spor");
  check("İngilizce tarih aralığı", cupPage.trDatesToEn("15-17 Eylül 2026") === "15–17 September 2026");
}

/* 2. VERİ SÖZLEŞMESİ ----------------------------------------------------- */
console.log("Veri sözleşmesi");
const cup = JSON.parse(fs.readFileSync(path.join(root, "data", "turkiye-kupasi-tff.json"), "utf8"));
const ctx = cupPage.createCupContext(cup);
const current = ctx.currentRoundMatches();
check("güncel tur ve maçlar var", ctx.currentRound >= 1 && current.length > 0);
check("her maçın TFF saati var", current.every((match) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+03:00$/.test(match.kickoff)));
check("her maçın TFF kimliği var", current.every((match) => /^\d+$/.test(String(match.tffMatchId))));
check("TR sayfasının eski biçimi korunuyor", cup.rounds && Array.isArray(cup.rounds[`${ctx.currentRound}. eleme turu`]));
check("tur takvimi ve final tarihi var", Array.isArray(cup.roundCalendar) && cup.roundCalendar.some((row) => /^final$/i.test(row.round)));

/* 3. EN MAÇ SAYFALARI ---------------------------------------------------- */
console.log("EN kupa maç sayfaları");
const registry = JSON.parse(fs.readFileSync(path.join(root, "data", "match-seo-pages.json"), "utf8"));
const byTff = new Map(registry.pages.filter((entry) => entry.providerIds && entry.providerIds.tff).map((entry) => [String(entry.providerIds.tff), entry]));
const TURKISH_TEMPLATE = /(?<!\p{L})(Maç|Maçı|Saat Kaçta|Hangi Kanalda|Hafta|Stadyumu|Eleme Turu|Hakem|Kanal|Sonucu|İlçe|Futbol Sahası|Canlı|Ertelendi)(?!\p{L})/u;
for (const match of current) {
  const entry = byTff.get(String(match.tffMatchId));
  const label = `${match.home.name} - ${match.away.name}`;
  if (!entry) {
    check(`${label}: sicilde`, false);
    continue;
  }
  const file = path.join(root, "en", "match", `${entry.enSlug}.html`);
  if (!fs.existsSync(file)) {
    check(`${label}: EN sayfa var`, false, file);
    continue;
  }
  const html = fs.readFileSync(file, "utf8");
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || "";
  const expected = match.score ? /^.+ \d+-\d+ .+ Result \| Turkish Cup$/ : /^.+ vs .+: Where to Watch & Kick-off Time \| Turkish Cup$/;
  check(`${label}: başlık kalıbı`, expected.test(title.replace(/&amp;/g, "&")), title);
  check(`${label}: H1 kalıbı`, expected.test(h1.replace(/&amp;/g, "&")), h1);
  check(`${label}: saat TFF ile aynı`, entry.kickoff === match.kickoff && html.includes(`"startDate":"${match.kickoff}"`), `${entry.kickoff} / ${match.kickoff}`);
  const channel = broadcastChannel(entry);
  const shown = /<dt>TV channel<\/dt>/.test(html);
  check(`${label}: kanal kutusu yalnızca doğrulanmışsa`, Boolean(channel) === shown, `kanal=${channel || "yok"}`);
  const main = (html.match(/<main[\s\S]*?<\/main>/) || [""])[0].replace(/<script[\s\S]*?<\/script>/g, "");
  const visible = main.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  check(`${label}: sağlayıcı adı geçmiyor`, !/api-?football/i.test(html));
  const leak = visible.match(TURKISH_TEMPLATE);
  check(`${label}: Türkçe şablon metni yok`, !leak, leak && leak[0]);
  check(`${label}: kupa ana sayfasına bağlantı`, /href="[^"]*en\/turkish-cup(\.html)?"/.test(html));
  check(`${label}: SportsEvent JSON-LD`, /"@type":"SportsEvent"/.test(html) && /"eventStatus":"https:\/\/schema\.org\/Event/.test(html));
  check(`${label}: tur sistemi bölümü`, html.includes('id="cup-format"'));
  if (match.score) check(`${label}: maç raporu bölümü`, html.includes('id="cup-match-report"'));
}

/* 4. KUPA ANA SAYFASI ---------------------------------------------------- */
console.log("EN kupa ana sayfası");
const hubFile = path.join(root, "en", "turkish-cup.html");
check("en/turkish-cup.html var", fs.existsSync(hubFile));
if (fs.existsSync(hubFile)) {
  const hub = fs.readFileSync(hubFile, "utf8");
  check("FAQPage JSON-LD", /"@type":"FAQPage"/.test(hub));
  check("final sorusu", hub.includes("When is the Turkish Cup final?"));
  check("güncel turun bütün maçları listede", current.every((match) => hub.includes(`${match.home.name} vs ${match.away.name}`.replace(/&/g, "&amp;"))));
  check("sağlayıcı adı geçmiyor", !/api-?football/i.test(hub));
}
const route = ROUTES.find((item) => item.key === "turkishCup");
check("TR↔EN rota çifti (hreflang)", route && route.tr === "turkiye-kupasi-fikstur.html" && route.en === "en/turkish-cup.html");
check("EN menüde Turkish Cup", [...NAV_KEYS.en.primary, ...NAV_KEYS.en.secondary].some((item) => item.href === "en/turkish-cup.html"));
const enHome = path.join(root, "en", "index.html");
if (fs.existsSync(enHome)) check("EN ana sayfada kupa bölümü", fs.readFileSync(enHome, "utf8").includes('id="turkish-cup"'));

if (failures) {
  console.error(`\n${failures} kontrol başarısız.`);
  process.exit(1);
}
console.log("\nTürkiye Kupası kontrolleri geçti.");
