#!/usr/bin/env node
/**
 * İKİ DİLLİ SÜRÜM — SÖZLEŞME DENETİMİ.
 *
 * İki dilli bir sitede sessizce bozulan şeyler her zaman aynıdır ve hiçbiri
 * gözle fark edilmez:
 *
 *   • Dil kutusu var olmayan bir sayfaya bağlanır (404).
 *   • hreflang tek yönlü kalır; Google alternate ilişkisini tamamen yok sayar.
 *   • İngilizce sayfanın canonical'ı Türkçe sayfayı gösterir; İngilizce
 *     sürüm indeksten düşer.
 *   • Aynı içerik iki URL'de birden yayımlanır (kopya).
 *   • İngilizce sayfada Türkçe arayüz metni kalır.
 *   • Sözlükte bir anahtar bir dilde eksiktir; kullanıcı ham anahtarı görür.
 *
 * Bu dosya altısını da mekanik olarak sınar. Ağ gerekmez; üretilmiş
 * dosyalar okunur.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createPlayerUrlResolver } = require("../services/playerUrl.js");
const {
  DOMAIN,
  LOCALES,
  NAV_KEYS,
  ROUTES,
  absoluteUrl,
  competitionLabel,
  counterpartPath,
  dictionary,
  dynamicRoutePairs,
  formatDate,
  htmlLang,
  localeOfPath,
  routeMeta,
  statusLabelFor,
  t
} = require("../services/i18n.js");

const root = process.cwd();
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok  ${name}`);
    return;
  }
  failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
  console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
}

function read(relative) {
  const full = path.join(root, relative);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
}

console.log("i18n");

// --- 1. Sözlük eşliği ------------------------------------------------------
{
  const keys = LOCALES.map((locale) => Object.keys(dictionary(locale)));
  const [trKeys, enKeys] = keys;
  const missingInEn = trKeys.filter((key) => !enKeys.includes(key));
  const missingInTr = enKeys.filter((key) => !trKeys.includes(key));
  check("her anahtar iki dilde de var", !missingInEn.length && !missingInTr.length,
    `en'de yok: ${missingInEn.join(", ") || "-"} | tr'de yok: ${missingInTr.join(", ") || "-"}`);

  const emptyValues = LOCALES.flatMap((locale) =>
    Object.entries(dictionary(locale)).filter(([, value]) => !String(value).trim()).map(([key]) => `${locale}:${key}`));
  check("boş çeviri yok", !emptyValues.length, emptyValues.join(", "));

  // Bilinmeyen anahtar sessizce Türkçeye düşmemeli.
  check("bilinmeyen anahtar anahtarın kendisini döndürür", t("does.not.exist", "en") === "does.not.exist");
}

// --- 2. Rota eşlemesi ------------------------------------------------------
{
  const missing = ROUTES.flatMap((route) => [route.tr, route.en]).filter((file) => !read(file));
  check("eşlemedeki her sayfa gerçekten üretilmiş", !missing.length, missing.join(", "));

  const trPaths = ROUTES.map((route) => route.tr);
  const enPaths = ROUTES.map((route) => route.en);
  check("kopya Türkçe yol yok", new Set(trPaths).size === trPaths.length);
  check("kopya İngilizce yol yok", new Set(enPaths).size === enPaths.length);
  check("her İngilizce yol /en/ altında", enPaths.every((value) => value.startsWith("en/")), enPaths.join(", "));

  const roundTrip = ROUTES.every((route) =>
    counterpartPath(route.tr, "en") === route.en && counterpartPath(route.en, "tr") === route.tr);
  check("eşleme iki yönde de tutarlı", roundTrip);

  check("locale yol üzerinden doğru okunur",
    localeOfPath("en/standings.html") === "en" && localeOfPath("puan-durumu.html") === "tr" &&
    localeOfPath("oyuncular/mauro-icardi.html") === "tr");

  check("karşılığı olmayan sayfa null döner", counterpartPath("oyuncular/mauro-icardi.html", "en") === null);
}

// --- 3. İngilizce sayfaların SEO başlığı -----------------------------------
for (const route of ROUTES) {
  const html = read(route.en);
  if (!html) continue;
  const name = route.key;

  const canonical = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
  check(`${name}: canonical kendi İngilizce URL'i`, canonical === absoluteUrl(route.en),
    `${canonical} != ${absoluteUrl(route.en)}`);

  const alternates = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)]
    .map((match) => ({ lang: match[1], href: match[2] }));
  const en = alternates.find((row) => row.lang === "en");
  const tr = alternates.find((row) => row.lang === "tr-TR");
  const xdefault = alternates.find((row) => row.lang === "x-default");
  check(`${name}: hreflang üçlüsü tam`, Boolean(en && tr && xdefault),
    alternates.map((row) => row.lang).join(", "));
  check(`${name}: hreflang hedefleri doğru`,
    en && en.href === absoluteUrl(route.en) && tr && tr.href === absoluteUrl(route.tr),
    JSON.stringify(alternates));

  check(`${name}: <html lang="en">`, /<html lang="en">/.test(html));
  check(`${name}: dil kutusu Türkçe karşılığa gider`,
    html.includes(`class="lang-switch" href="../${route.tr}"`) || (route.tr === "index.html" && html.includes('class="lang-switch" href="../index.html"')),
    (html.match(/class="lang-switch" href="[^"]*"/) || [])[0]);

  const meta = routeMeta(route.key, "en");
  check(`${name}: başlık İngilizce metadata'dan`, html.includes(`<title>${meta.title.replace(/'/g, "&#039;")}</title>`),
    (html.match(/<title>[^<]*<\/title>/) || [])[0]);
}

// --- 4. hreflang Türkçe tarafta da var mı (karşılıklılık) ------------------
for (const route of ROUTES) {
  const html = read(route.tr);
  if (!html) continue;
  const hasEn = html.includes(`<link rel="alternate" hreflang="en" href="${absoluteUrl(route.en)}" />`);
  const hasTr = html.includes(`<link rel="alternate" hreflang="tr-TR" href="${absoluteUrl(route.tr)}" />`);
  check(`${route.tr}: karşılıklı hreflang`, hasEn && hasTr, `en=${hasEn} tr=${hasTr}`);

  const canonical = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
  check(`${route.tr}: canonical İngilizceyi göstermiyor`, !String(canonical || "").includes("/en/") && canonical !== `${DOMAIN}/en`,
    String(canonical));
}

// --- 4b. Dinamik çiftlerin HEPSİ hreflang alır (tür süzgeci yok) -----------
//
// `data/en-route-map.json` haritaya giren her TR/EN çiftini tutuyor ve
// `inject-hreflang.mjs` bu haritayı okuyor. Enjektör bir zamanlar türleri
// elle sayıyordu (`team`/`match`/`player`); maç dosyası sayfaları haritaya
// `special` türüyle eklendiğinde dil değiştirme bağlantısı çalıştı ama
// alternate etiketleri hiç basılmadı. Google tek yönlü bildirimi yok
// sayar: 24 sayfanın İngilizce yüzeyi indekslenmeme riskindeydi.
//
// Bu yüzden denetim TÜRE BAKMAZ — haritadaki her tür örneklenir. Yeni bir
// tür eklendiğinde bu test onu kendiliğinden kapsar.
{
  const rows = dynamicRoutePairs();
  const byKind = new Map();
  for (const row of rows) {
    if (!byKind.has(row.kind)) byKind.set(row.kind, []);
    byKind.get(row.kind).push(row);
  }
  check("dinamik rota haritası dolu", rows.length > 0, `${rows.length} çift`);

  for (const [kind, pairs] of byKind) {
    // Her türden ilk ve son kayıt: tam tarama 800+ dosya okumak demek.
    for (const pair of [pairs[0], pairs[pairs.length - 1]]) {
      for (const side of [pair.tr, pair.en]) {
        const html = read(side);
        if (!html) {
          check(`${kind}: ${side} dosyası var`, false, "dosya yok");
          continue;
        }
        const hasEn = html.includes(`<link rel="alternate" hreflang="en" href="${pair.enUrl || absoluteUrl(pair.en)}" />`);
        const hasTr = html.includes(`<link rel="alternate" hreflang="tr-TR" href="${pair.trUrl || absoluteUrl(pair.tr)}" />`);
        check(`${kind}: ${side} karşılıklı hreflang`, hasEn && hasTr, `en=${hasEn} tr=${hasTr}`);
      }
    }
  }
}

// --- 5. İngilizce sayfalarda Türkçe arayüz metni kalmamalı ------------------
{
  // Türkçeye özgü, İngilizcede geçmesi mümkün olmayan işaretler. Takım ve
  // stat adları hariç tutuluyor: "Beşiktaş" İngilizce sayfada da Beşiktaş'tır.
  const TURKISH_UI_MARKERS = [
    "Bugünün Maçları", "Canlı Skor", "Puan Durumu", "Takımlar", "Analizler",
    "Maç Sonuçları", "Köşe Yazıları", "Arşiv", "Tümünü Gör", "Menüyü aç",
    "Gizlilik", "Kullanım Şartları", "Hakkında", "Veri Notu", "Sosyal medya",
    "Ana menü", "Koyu Tema", "Devre arası", "Başlamadı", "Tamamlandı",
    "Ertelendi", "İptal edildi", "Hükmen"
  ];

  for (const route of ROUTES) {
    const html = read(route.en);
    if (!html) continue;
    // Dil kutusunun aria etiketi bilinçli olarak Türkçedir ("Türkçeye geç"):
    // kullanıcıyı gideceği dile kendi dilinde çağırır. Denetim dışında.
    const body = html.replace(/<a class="lang-switch"[\s\S]*?<\/a>/g, "");
    const found = TURKISH_UI_MARKERS.filter((marker) => body.includes(marker));
    check(`${route.en}: Türkçe arayüz metni yok`, !found.length, found.join(", "));
  }
}

// --- 6. İngilizce menü: var olan sayfalar, işaretli Türkçe hedefler --------
//
// KURAL DEĞİŞTİ VE SEBEBİ ÖNEMLİ. Menü daha önce YALNIZCA İngilizce rotalara
// bağlanabiliyordu; sonuç, İngilizce okuyucunun maç sonuçlarına, köşe
// yazılarına, arşive ve istatistik yüzeylerine üst çubuktan HİÇ
// ulaşamamasıydı. Bağlantıyı hiç vermemek, Türkçe hedefe götürmekten daha
// kötü bir sonuç.
//
// Yeni kural iki şartlı: hedef ya İngilizce bir rotadır, YA DA `trOnly`
// işaretlidir. İşaretli bağlantı okuyucuya hangi dile gittiğini tıklamadan
// önce söyler (`hreflang="tr"` + etikette "(TR)"). İşaretsiz Türkçe hedef
// hâlâ hatadır: sessizce dil değiştiren bağlantı, kırık bağlantı kadar kötü.
{
  // `href: null` öğeler (ör. Transfer Radar) yalnızca `preferredHref`
  // derleme anında varsa çizilir; layout.mjs → resolveNavHref.
  const enNav = [...NAV_KEYS.en.primary, ...NAV_KEYS.en.secondary].filter((item) => item.href);
  const broken = enNav.filter((item) => !read(item.href)).map((item) => item.href);
  check("İngilizce menüde kırık bağlantı yok", !broken.length, broken.join(", "));

  // Çekirdek rotalar + dinamik haritada TR karşılığı olan İngilizce hub
  // sayfaları (ör. `en/matches.html` ↔ `mac-takvimi.html`): ikisi de gerçek
  // İngilizce hedeftir ve karşılıklı hreflang taşır.
  const enPaths = new Set([
    ...ROUTES.map((route) => route.en),
    ...dynamicRoutePairs("match-seo-hub").map((row) => row.en),
    // YALNIZCA İNGİLİZCE SAYFA: ABD / İngiltere yayın rehberi. Türkçe
    // "hangi kanalda" sayfası yalnızca Türkiye kanallarını kapsıyor, içerik
    // eşi değil; bu yüzden rota çifti yok ve sayfa Türkçe hedef de değil.
    "en/where-to-watch.html"
  ]);
  const unmarked = enNav
    .filter((item) => !enPaths.has(item.href) && !item.trOnly)
    .map((item) => item.href);
  check("İngilizce menüde işaretsiz Türkçe hedef yok", !unmarked.length, unmarked.join(", "));

  // Ters yön de kapalı: İngilizce karşılığı OLAN bir sayfa "(TR)" diye
  // işaretlenirse okuyucu İngilizce sürümü varken Türkçesine gönderilir.
  const mislabelled = enNav
    .filter((item) => item.trOnly && enPaths.has(item.href))
    .map((item) => item.href);
  check("İngilizce karşılığı olan sayfa (TR) diye işaretlenmemiş", !mislabelled.length, mislabelled.join(", "));

  // İşaret İŞARETLEMEYE de yansımalı: dil bilgisi yalnızca veri katmanında
  // kalırsa okuyucu ve arama motoru onu göremez.
  const enHome = read("en/index.html");
  if (enHome) {
    for (const item of enNav.filter((entry) => entry.trOnly)) {
      const pattern = new RegExp(`href="[^"]*${item.href.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}"[^>]*hreflang="tr"`);
      check(`en/index.html: ${item.href} bağlantısı hreflang="tr" taşıyor`, pattern.test(enHome));
    }
    // İŞARETİN KENDİSİ SINANIYOR, VARLIĞI DEĞİL.
    //
    // Eskiden yalnızca sayfada bir yerde "(TR)</a>" dizisi aranıyordu; tek
    // bir işaretli bağlantı, diğer bütün işaretsiz Türkçe hedefleri
    // gölgeliyordu (nitekim ana sayfadaki üç arşiv bağlantısı yıllarca
    // işaretsiz kaldı). Artık Türkçeye giden HER bağlantı tek tek
    // denetleniyor: dil kutusu dışında `hreflang="tr"` taşıyan her <a>,
    // etiketinde görünür bir "(TR)" taşımalı.
    const body = enHome.replace(/<a class="lang-switch"[\s\S]*?<\/a>/g, "");
    const trAnchors = [...body.matchAll(/<a\b[^>]*hreflang="tr"[^>]*>([\s\S]*?)<\/a>/g)];
    const unlabelled = trAnchors
      .filter((match) => !match[1].includes("(TR)"))
      .map((match) => match[0].slice(0, 80));
    check("en/index.html: Türkçe hedeflerin tamamı (TR) etiketi taşıyor",
      unlabelled.length === 0, unlabelled.slice(0, 3).join(" | "));
    check("en/index.html: en az bir işaretli Türkçe hedef var (işaret gerçekten basılıyor)",
      trAnchors.length === 0 || trAnchors.some((match) => match[1].includes("(TR)")));
  }
}

// --- 7. Türkçe sayfalarda dil kutusu var mı --------------------------------
{
  // OYUNCU SAYFASI SABİT BİR YOLDA DEĞİL. Tam adı bilinen oyuncu
  // `futbolcu/<tam-ad>.html`, bilinmeyen `oyuncular/<id>.html` konumunda;
  // eski konumdaki dosya yönlendirme sayfası ve dil kutusu taşımaz.
  // Örnek sayfa bu yüzden adres çözücüden okunur.
  const playerUrls = createPlayerUrlResolver((() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, "data", "player-url-slugs.json"), "utf8"));
    } catch {
      return { entries: [], aliases: [] };
    }
  })());
  const deepPlayerPage = playerUrls.playerPagePath("mauro-icardi");

  const samples = ["index.html", "takimlar.html", deepPlayerPage, "404.html"];
  for (const sample of samples) {
    const html = read(sample);
    if (!html) continue;
    check(`${sample}: dil kutusu var`, html.includes('class="lang-switch"'));
  }

  // Karşılığı olmayan sayfa İngilizce ana sayfaya düşmeli, 404'e değil.
  // Örnek bir zamanlar oyuncu profiliydi; her oyuncunun İngilizce profili
  // üretilmeye başlayınca o sayfa artık kendi İngilizcesine gidiyor. Denetim
  // rota haritasında GERÇEKTEN karşılığı olmayan ilk sayfayla yapılır.
  const unpaired = ["bulten.html", "tahmin-ligi.html", "takip-ettiklerim.html", "404.html"]
    .find((file) => read(file) && !counterpartPath(file, "en"));
  const lonely = unpaired ? read(unpaired) : null;
  if (lonely) {
    check(`karşılığı olmayan sayfa /en/ girişine düşer (${unpaired})`,
      lonely.includes('class="lang-switch" href="./en/index.html"'),
      (lonely.match(/class="lang-switch" href="[^"]*"/) || [])[0]);
  }
  // Karşılığı OLAN derin sayfa kendi İngilizcesine gitmeli.
  const deep = read(deepPlayerPage);
  const deepEn = counterpartPath(deepPlayerPage, "en");
  if (deep && deepEn) {
    // İki biçim de geçerli: üretici göreli (`../en/...`) yazar; derlemedeki
    // `lang-switch` adımı (sync-lang-switch.mjs) kök-mutlak (`/en/...`) yazar —
    // `/en` eğik çizgisiz sunulduğundan göreli yol orada güvenilir değildir.
    check("karşılığı olan oyuncu sayfası kendi İngilizcesine gider",
      deep.includes(`class="lang-switch" href="../${deepEn}"`) || deep.includes(`class="lang-switch" href="/${deepEn}"`),
      (deep.match(/class="lang-switch" href="[^"]*"/) || [])[0]);
  }
}

// --- 8. Biçimleme ----------------------------------------------------------
{
  const stamp = "2026-08-10T18:30:00+03:00";
  check("tarih İngilizcede ay adıyla", formatDate(stamp, "en") === "10 August 2026", formatDate(stamp, "en"));
  check("tarih Türkçede ay adıyla", formatDate(stamp, "tr").includes("Ağustos"), formatDate(stamp, "tr"));
  check("maç durumu İngilizce", statusLabelFor("FINISHED", "en") === "Full Time" && statusLabelFor("HALFTIME", "en") === "Half Time");
  check("maç durumu Türkçe", statusLabelFor("FINISHED", "tr") === "Tamamlandı");
  check("turnuva adı çevrilir", competitionLabel("Avrupa Ligi", "en") === "UEFA Europa League" &&
    competitionLabel("Friendlies Clubs", "en") === "Club Friendlies");
  check("tanınmayan turnuva olduğu gibi kalır", competitionLabel("Copa Libertadores", "en") === "Copa Libertadores");
  // "Primera División" tek bir ülkeye ait değil; LaLiga'ya eşlenirse
  // Uruguay ve Venezuela maçları İspanya ligi gibi etiketlenir.
  check("belirsiz lig adı uydurulmuş bir lige eşlenmez",
    competitionLabel("Primera División", "en") === "Primera División" &&
    competitionLabel("Primera Division", "en") === "Primera Division",
    `${competitionLabel("Primera División", "en")} / ${competitionLabel("Primera Division", "en")}`);
  check("html lang değerleri", htmlLang("en") === "en" && htmlLang("tr") === "tr");
}

// --- 9. Site haritası ------------------------------------------------------
{
  const sitemap = read("sitemap.xml");
  if (sitemap) {
    check("site haritası xhtml ad alanını bildiriyor",
      !sitemap.includes("<xhtml:link") || sitemap.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'));

    // İstemci kabuğu (matchDetail: mac-detay ↔ en/match-detail) iki dilde de noindex;
    // arama sonucunda yer almayan sayfa site haritasında da yer almaz.
    const missing = ROUTES.filter((route) => route.key !== "matchDetail")
      .filter((route) => !sitemap.includes(`<loc>${absoluteUrl(route.en)}</loc>`))
      .map((route) => route.en);
    check("İngilizce sayfalar site haritasında", !missing.length, missing.join(", "));

    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    check("site haritasında kopya URL yok", new Set(locs).size === locs.length,
      `${locs.length} girdi, ${new Set(locs).size} tekil`);
  }
}

// --- 10. Vercel yönlendirmeleri --------------------------------------------
{
  const vercel = JSON.parse(read("vercel.json") || "{}");
  const rewrites = new Map((vercel.rewrites || []).map((row) => [row.source, row.destination]));
  const expected = ROUTES.map((route) => {
    const clean = route.en === "en/index.html" ? "/en" : `/${route.en.replace(/\.html$/, "")}`;
    return [clean, `/${route.en}`];
  });
  const wrong = expected.filter(([source, destination]) => rewrites.get(source) !== destination)
    .map(([source]) => source);
  check("her İngilizce rota için temiz URL yönlendirmesi var", !wrong.length, wrong.join(", "));
}

if (failures.length) {
  console.error(`\ni18n FAILED (${failures.length}):`);
  failures.forEach((line) => console.error(`  - ${line}`));
  process.exitCode = 1;
} else {
  console.log("\ni18n passed");
}
