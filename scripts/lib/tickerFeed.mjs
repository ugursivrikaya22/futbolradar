/**
 * SON DAKİKA BANDI — beslenme kuralı
 *
 * Bant DÖRT doğrulanmış kaynaktan beslenir ve elle güncelleme gerektirmez:
 *
 *   1. Sitenin kendi doğrulanmış maç kaydı (data/matches.json). Bu kayıtlar
 *      yayın politikasından (services/matchEligibility.js) geçmiştir ve CI'ın
 *      beş dakikalık döngüsünde tazelenir; biten bir maçın skoru bandı
 *      kendiliğinden günceller.
 *   2. Doğrulanmış transfer hareketleri (data/transfers.json, status
 *      "confirmed" ve kaynak bağlantısı olanlar).
 *   3. Editoryal haber kayıtları (data/news.json), yalnızca status "verified"
 *      ve kaynak bağlantısı varsa.
 *   4. Küratörlü gündem (data/news-ticker.json): resmî açıklama, maç programı,
 *      sakatlık, teknik direktör/oyuncu sözü ve transfer iddiası. Kural
 *      katmanı services/newsTicker.js, otomatik bakımı
 *      scripts/refresh-news-ticker.mjs.
 *
 * AYNI HABER İKİ KEZ GÖRÜNMEZ. Dört kaynak aynı olaya farklı açılardan
 * bakabiliyor ("Inter Turku 2-0 Başakşehir" ile "Başakşehir Avrupa'ya veda
 * etti"). Havuz birleştirildikten sonra ANLAM düzeyinde bir kez tekleştirilir;
 * kalan sürüm en açık yazımı ve en yüksek önceliği devralır.
 *
 * TAZELİK: "Son Dakika" bir zaman iddiasıdır. Bant daha önce on bir güne
 * kadar eski haberi bu rozetle gösteriyordu — içerik gerçekti ama sunum
 * yanıltıcıydı. Artık her öğenin bir zaman damgası olmak zorunda ve rozet
 * banttaki EN TAZE öğeye göre belirlenir:
 *   • en taze öğe FRESH_WINDOW_HOURS içindeyse  -> "Son Dakika"
 *   • değilse                                    -> "Gündem"
 * Hiçbir durumda uydurma başlık üretilmez.
 *
 * VERİ GEÇİCİ YOKSA: liste boşalırsa bant kaldırılmaz; en son doğrulanmış
 * öğeler korunur (data/ticker-state.json) ve durum iç zaman damgasıyla
 * kaydedilir. Okuyucu gerçek ama eski bir başlık görür, sahte bir "son
 * dakika" görmez.
 *
 * KALABALIK OLMASIN: bant en fazla MAX_ITEMS öğe taşır.
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { apiFootballScoreItems } from "./worldFootballTicker.mjs";

const require = createRequire(import.meta.url);
const {
  publishableTransfers,
  logExcludedTransfers,
  logDuplicateTransfers,
  involvesSuperLigTeam
} = require("../../services/transferService.js");
const {
  MAX_CURATED_ITEMS,
  dedupeByMeaning,
  editorialRank,
  logRejected,
  normalizeTickerItems
} = require("../../services/newsTicker.js");

const { promotedNewsId } = require('../../services/newsPriority.js');
const {
  STRIP_MAX_AGE_HOURS,
  applyStripRules,
  isWithinStripWindow,
  sourceNameForMatch
} = require('../../services/tickerFreshness.js');
const { nationLabelTr } = require('../../services/displayLabels.js');
const { newsHref } = require('../../services/newsFeed.js');
const root = process.cwd();

/** "Son Dakika" rozetinin geçerli sayıldığı pencere. */
export const FRESH_WINDOW_HOURS = 36;

/**
 * Banda alınabilecek en eski içerik: SON 48 SAAT (services/tickerFreshness.js).
 * Bundan eskisi hiç gösterilmez; eskiden 7 gündü ve oynanmış maçların ön
 * izlemeleri, kapanmış transfer dönemleri bantta kalıyordu.
 */
const MAX_AGE_HOURS = STRIP_MAX_AGE_HOURS;

/**
 * Transferler daha uzun ömürlü. Bir maç sonucu bir hafta sonra haber
 * değerini yitirir; transfer dönemi boyunca "X kulübe katıldı" bilgisi
 * geçerliliğini korur. Yedi günlük pencere, doğrulanmış transferlerin
 * banda hiç girememesine yol açıyordu.
 *
 * Bu, tazelik iddiasını gevşetmiyor: "Son Dakika" rozeti hâlâ banttaki EN
 * TAZE öğeye göre veriliyor, eski bir transfer tek başına o rozeti üretemez.
 */
// Kasım 2026: 21 gün → 48 saat. Bant "son 48 saatin haberi" kuralına tabi;
// transfer sayfası (super-lig-transferleri-2026-2027) kalıcı listeyi taşır.
const TRANSFER_MAX_AGE_HOURS = STRIP_MAX_AGE_HOURS;

/**
 * Çıplak skor satırının SERT TAVANI. Tek bir kategori bandı ele geçirmesin:
 * altı maç sonucu varken doğrulanmış transferler hiç görünmüyordu; sıralama
 * önceliği doğruydu ama sonuç tek sesli bir banttı.
 *
 * Maç kotası dörtten ikiye indirildi: küratörlü gündem artık maç sonuçlarını
 * da ANLAMIYLA taşıyor ("Beşiktaş tur atladı") ve iki kaynak aynı olayda
 * çakışıyordu.
 *
 * TAVAN, KOTA DEĞİL. Bu sayı bir süre yalnızca "rezervasyon" gibi davrandı:
 * ayrılan yerleri doldurduktan sonra artan slot önceliğe göre dolduğu için
 * ve maç öğesinin önceliği en yüksek olduğu için, artan her slota bir çıplak
 * skor daha giriyordu. MAX_ITEMS 7 iken kota bandı tam doldurduğundan sınır
 * tesadüfen tutuyordu; 8'e çıkınca üçüncü skor satırı sızdı ve gündem
 * dosyasındaki üç transfer iddiası birden banda hiç giremedi — yani söylenti
 * bandı söylentisiz kaldı. Sınır artık `rest` doldururken de uygulanıyor.
 */
export const MAX_MATCH_ITEMS = 2;
const MIN_TRANSFER_SLOTS = 1;

/**
 * Küratörlü gündeme (iddia, resmî açıklama, sakatlık, teknik direktör sözü)
 * ayrılan en az yer. Maç sonuçları altı slotu da doldurabildiği için,
 * ayrılmadığında bu kategori hiç görünmüyordu.
 *
 * "Gündem" bandın ASIL işi: bir futbol sitesinin üst şeridi skor tablosu
 * değil, gündem şerididir. Dört slot bu yüzden ayrılıyor.
 */
// 10 Kasım 2026: transfer radarı satırları banda sığsın diye 4 → 24.
// Aynı gün akşam: Ugur onayıyla 24 → 36 (MAX_ITEMS 28 → 40 ile orantılı).
export const MIN_CURATED_SLOTS = 36;

/**
 * Bant en fazla bu kadar öğe taşır; şerit kalabalıklaşmamalı.
 *
 * Altıdan sekize çıktı. İki ayrı gerekçe aynı yöne işaret etti: küratörlü
 * gündem beş kategoriden sekize genişledi (maç programı, oyuncu açıklaması,
 * kulüp gündemi) ve gündem dosyası dokuz habere büyüdü. Altı slotta gündeme
 * üç yer kalıyordu. Sekiz, kayan bir şeritte hâlâ okunabilir bir uzunluk —
 * 320px'e kadar tek satır kalması ayrıca sınanıyor.
 */
// 10 Kasım 2026: 8 → 28. Sekiz slotta gündem dosyasındaki doğrulanmış
// transfer iddialarının çoğu banda hiç giremiyordu (tavan gizliyordu).
// Aynı gün akşam: Ugur onayıyla 28 → 40.
export const MAX_ITEMS = 40;

const STATE_FILE = path.join(root, "data", "ticker-state.json");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  } catch {
    return fallback;
  }
}

function asArray(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (payload && Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function hoursSince(value, now) {
  const time = Date.parse(value);
  if (Number.isNaN(time)) return Infinity;
  return (now.getTime() - time) / 3600000;
}

function hasScore(match) {
  const score = match && match.score;
  return Boolean(score) &&
    score.home !== null && score.home !== undefined &&
    score.away !== null && score.away !== undefined;
}

function slugify(value) {
  return String(value || "")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Maç kayıtları: canlı skor, biten sonuç ve bugünün başlama saatleri. */
function matchItems(now) {
  const matches = asArray(readJson("matches.json", []), "matches");
  const reports = asArray(readJson("post-match-reports.json", { records: [] }), "records");
  const reportByMatch = new Map(reports
    .filter((record) => record && record.matchId && record.publishState === "page" && record.reportUrl)
    .map((record) => [record.matchId, String(record.reportUrl).replace(/^\.\//, "")]));
  const items = [];

  for (const match of matches) {
    if (!match || !match.homeTeam || !match.awayTeam) continue;

    const status = String(match.status || "").toUpperCase();
    const stamp = match.lastVerifiedAt || match.fetchedAt || match.kickoff;
    const age = hoursSince(stamp, now);
    if (age > MAX_AGE_HOURS) continue;
    // Yeniden doğrulanan ESKİ maç taze sayılmaz: haber değeri başlama
    // saatinden ölçülür. Üç hafta önceki skor bugün yeniden doğrulandı diye
    // banda dönmez.
    if (match.kickoff && hoursSince(match.kickoff, now) > MAX_AGE_HOURS) continue;

    const live = ["LIVE", "IN_PLAY", "1H", "2H", "HT", "HALFTIME", "ET"].includes(status);
    const finished = ["FINISHED", "FT", "AET", "PEN"].includes(status);

    // Gündem sırası tek yerde tanımlı (services/newsTicker.js): dört
    // büyükler, sonra Avrupa'daki Türk kulüpleri, sonra Süper Lig. Aynı
    // öncelik listesi dört kaynağın hepsine uygulanıyor ki bant kaynak
    // değiştirdiğinde sıralama mantığı değişmesin.
    const rank = editorialRank({
      teams: [match.homeTeam, match.awayTeam],
      competition: match.league || match.competition
    });

    if (live && hasScore(match)) {
      if (match.kickoff && hoursSince(match.kickoff, now) > 4) continue;
      items.push({
        label: "Canlı",
        text: `${nationLabelTr(match.homeTeam)} ${match.score.home}-${match.score.away} ${nationLabelTr(match.awayTeam)}`,
        // Parça (#maç) YOK: canlı maçlar canli-skor.html'de istemcide çizilir,
        // statik sayfada o çapa bulunmaz ve bağlantı denetimi kırılırdı.
        href: "canli-skor.html",
        at: stamp,
        source: "match",
        sourceName: sourceNameForMatch(match),
        priority: 0 + rank / 10
      });
    } else if (finished && hasScore(match)) {
      items.push({
        label: "Sonuç",
        text: `${nationLabelTr(match.homeTeam)} ${match.score.home}-${match.score.away} ${nationLabelTr(match.awayTeam)}`,
        // Sayfası yoksa çapasız sonuçlar sayfası: canli-skor.html#maç statik
        // sayfada yok (istemcide çizilir) ve bağlantı denetimini kırar.
        href: match.matchPage || match.analysisPage || reportByMatch.get(match.id) || "mac-sonuclari.html",
        at: stamp,
        source: "match",
        sourceName: sourceNameForMatch(match),
        priority: 1 + rank / 10
      });
    }
  }

  return items;
}

/**
 * Doğrulanmış transferler.
 *
 * Yayın kuralı burada tekrarlanmıyor: services/transferService.js tek yetkili
 * nokta. Kural iki yerde ayrı ayrı yazılsaydı biri gevşediğinde diğeri fark
 * etmez ve bant ile takım sayfaları farklı şeyler gösterirdi.
 */
function transferItems(now) {
  const { transfers, excluded, duplicates } = publishableTransfers();
  logExcludedTransfers("ticker", excluded);
  logDuplicateTransfers("ticker", duplicates);

  return transfers
    // Bant Süper Lig gündemi: en az bir taraf lig kulübü olmalı. Giden
    // transferde karşı taraf yabancı kulüp olabilir, o da lig haberidir.
    .filter((item) => involvesSuperLigTeam(item))
    .filter((item) => hoursSince(item.date, now) <= TRANSFER_MAX_AGE_HOURS)
    .map((item) => ({
      label: "Transfer",
      // Yön açıkça yazılıyor: "kadrosunda" ifadesi gidenler için yanıltıcıydı.
      text: `${item.playerName}, ${item.toTeam} kadrosuna katıldı (${item.type})`,
      href: `super-lig-transferleri-2026-2027.html#transfer-${slugify(item.playerName)}`,
      at: item.date,
      source: "transfer",
      priority: 2 + editorialRank({ teams: [item.toTeam, item.fromTeam] }) / 10
    }));
}

/**
 * BANTTAKİ KENDİ HABERİMİZ GÖRELİ ADRESLE VERİLİR VE SAYFASI OLMADAN GİRMEZ.
 *
 * data/news.json kayıtları `url` alanını MUTLAK yazıyor
 * (https://www.futbolradar.com/haber/<slug>). Bant bunu olduğu gibi
 * kullandığında iki sorun çıkıyordu:
 *
 *   1. Künye ile sayfa AYNI dağıtımda gitmiyordu. 21 Eylül 16:17'de banda
 *      giren "Dursun Özbek'ten Okan Buruk açıklaması" son dakika manşeti
 *      canlıda 404 veriyordu: kayıt eklenmişti, sayfası henüz yayında
 *      değildi. Son dakika manşetine tıklayan okuyucu boş sayfa görüyordu.
 *   2. Mutlak adres, sayfanın kendi dağıtımını değil canlı siteyi çağırıyor;
 *      önizleme ve denetim ortamları da üretim sunucusuna gidiyordu.
 *
 * Artık kendi alan adımıza giden künye göreli yola çevriliyor ve HEDEF SAYFA
 * BU ÜRETİMDE YOKSA künye banda hiç girmiyor. "Veri yoksa gösterme" kuralı:
 * bir manşet asla 404'e götürmez.
 */
const SELF_NEWS_PATH = /^https?:\/\/(?:www\.)?futbolradar\.com\/haber\/([^/?#]+)\/?$/i;

export function selfNewsHref(url) {
  const match = SELF_NEWS_PATH.exec(String(url || "").trim());
  if (!match) return null;
  const slug = match[1].replace(/\.html$/i, "");
  return { slug, href: `haber/${slug}.html` };
}

export function newsPageExists(slug) {
  return fs.existsSync(path.join(root, "haber", `${slug}.html`));
}

/** Editoryal haberler; yalnızca doğrulanmış ve kaynaklı olanlar. */
function newsItems(now) {
  const news = asArray(readJson("news.json", []), "news", "items");

  const lead = promotedNewsId(news.filter(item => item.status === "verified"), now);
  return news
    .filter((item) =>
      item &&
      item.title &&
      String(item.status || "").toLowerCase() === "verified" &&
      item.includeInTicker !== false &&
      item.url)
    .filter((item) => hoursSince(item.publishedAt, now) <= MAX_AGE_HOURS)
    // Kendi haberimizse sayfası bu üretimde olmalı; yoksa banda girmez.
    .filter((item) => {
      const kendi = selfNewsHref(item.url);
      return !kendi || newsPageExists(kendi.slug);
    })
    .map((item) => ({
      label: item.category || "Gündem",
      id: item.id,
      text: item.ticker?.text || item.title,
      // BANTTAKİ KENDİ HABERİMİZ SİTE İÇİNDE KALIR.
      //
      // `item.url` kendi haberimizde mutlak üretim adresi tutuyor
      // (https://www.futbolradar.com/haber/...). Bant bunu ham basınca
      // bağlantı İÇ sayılıp yeni sekme almıyor ama tıklayan kişiyi
      // bulunduğu kopyadan çıkarıp canlı siteye atıyordu: önizleme ve
      // denetim ortamlarında henüz yayınlanmamış haber 404 veriyor.
      // `newsHref` kendi kaynağımızdan gelen adresi göreli yola çevirir,
      // dış kaynağın adresini olduğu gibi bırakır — kaynak künyesi
      // mutlak kalmaya devam eder.
      href: newsHref(item, ""),
      at: item.publishedAt,
      source: "news",
      // `category` tekleştirmede EDİTORYAL işareti: aynı olayın hem çıplak
      // skor satırı hem de yazılmış başlığı varsa başlık kazanır.
      category: item.category || "Gündem",
      priority: item.id === lead ? -1 : 3 + editorialRank({ team: item.team, competition: item.competition || item.category }) / 10
    }));
}

/**
 * KÜRATÖRLÜ GÜNDEM — transfer iddiaları, resmî açıklamalar, maç sonu
 * tepkileri, teknik direktör sözleri, kadro ve sakatlık haberleri.
 *
 * Diğer üç kaynak türetilmiş veriden beslenir; bu kaynak elle girilir. O
 * yüzden kural katmanı ayrı bir serviste (services/newsTicker.js) ve
 * DOĞRULAMA ZORUNLU: güveni belirtilmemiş, kaynağı gösterilmemiş ya da
 * rozetiyle çelişen bir öğe banda hiç girmez.
 */
function isWorldEntry(entry) {
  return Boolean(entry) && (String(entry.id || "").startsWith("world-") || entry.origin === "world-rss");
}

function curatedItems(now) {
  const payload = readJson("news-ticker.json", { items: [] });
  const raw = Array.isArray(payload) ? payload : (Array.isArray(payload.items) ? payload.items : []);
  const manualPayload = Array.isArray(payload) ? raw.filter((entry) => !isWorldEntry(entry)) : { ...payload, items: raw.filter((entry) => !isWorldEntry(entry)) };
  const manual = normalizeTickerItems(manualPayload, { now, limit: MAX_CURATED_ITEMS });
  const world = normalizeTickerItems({ items: raw.filter(isWorldEntry) }, { now, limit: 8 });
  const items = [...manual.items, ...world.items];
  const rejected = [...manual.rejected, ...world.rejected];

  logRejected("ticker", rejected);

  // İki bant içi öncelik:
  //   • SON DAKİKA (0.5–0.96) — canlı skorun hemen ardında, biten maçın
  //     önünde. 24 saatlik pencere dolduğunda işaret kendiliğinden sönüyor
  //     (services/newsTicker.js), dolayısıyla bu öncelik kalıcı olamaz.
  //   • Normal gündem (1.5–1.96) — biten maç sonuçlarının ardında,
  //     editoryal haberlerin önünde.
  //
  // İkisinin içinde de sıra: editoryal rütbe (dört büyükler önce), sonra
  // kategori. Kesinleşmemiş öğeler kendi rozetlerini taşıdıkları için öne
  // çıkmaları yanıltıcı olmuyor.
  return items
    // Küratörlü künye de kendi haberimize mutlak adresle bağlanabiliyor
    // (news-ticker.json'daki source.url). Aynı kural: göreli yola çevrilir,
    // sayfası bu üretimde yoksa banda girmez. Kural katmanı (services/
    // newsTicker.js) saf kalsın diye dosya sistemi kontrolü burada.
    .filter((item) => {
      const kendi = selfNewsHref(item.href);
      return !kendi || newsPageExists(kendi.slug);
    })
    .map((item) => ({
      ...item,
      href: (selfNewsHref(item.href) || {}).href || item.href,
      source: "curated",
      world: String(item.id || "").startsWith("world-"),
      priority: String(item.id || "").startsWith("world-")
        ? 2.4 + item.rank / 10
        : (item.breaking ? 0.5 : 1.5) + item.rank / 10 + item.priority / 100
    }));
}

/** Oynanmış maçın ön izlemesinin yerine giren sonuç satırı (skor kayıtta varsa). */
export function resultTickerItem(result, now = new Date()) {
  const rank = editorialRank({ teams: [result.home, result.away] });
  return {
    id: result.id,
    label: "Sonuç",
    text: `${nationLabelTr(result.home)} ${result.homeScore}-${result.awayScore} ${nationLabelTr(result.away)}`,
    href: "mac-sonuclari.html",
    at: result.kickoff || now.toISOString(),
    source: "match",
    sourceName: result.sourceName || "",
    replacesPreview: true,
    priority: 0.9 + rank / 10
  };
}

function calendarMatches() {
  const payload = readJson("fixture-calendar.json", { matches: [] });
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.matches) ? payload.matches : [];
}

/**
 * Kota hesabı. Dünya başlığı veya taze skor varken elle girilen gündem
 * hâlâ önde kalır; otomatik başlık için ayrılan yer, tavanı aşarsa
 * küratörlü rezervden düşülür.
 */
export function allocateTickerSlots({
  manualCount = 0,
  worldCount = 0,
  matchCount = 0,
  transferCount = 0,
  maxItems = MAX_ITEMS,
  minCurated = MIN_CURATED_SLOTS,
  maxMatches = MAX_MATCH_ITEMS,
  minTransfers = MIN_TRANSFER_SLOTS,
  worldSlots = 6
} = {}) {
  let world = Math.min(worldCount, worldSlots);
  let matches = Math.min(matchCount, maxMatches);
  let transfers = Math.min(transferCount, minTransfers);
  let manual = Math.min(manualCount, minCurated);
  while (manual + world + matches + transfers > maxItems) {
    if (manual > 0 && (world > 0 || matches > 0)) manual -= 1;
    else if (transfers > 0) transfers -= 1;
    else if (world > 0) world -= 1;
    else if (matches > 0) matches -= 1;
    else manual -= 1;
  }
  return { manual, world, matches, transfers };
}

/**
 * Aynı olayın farklı yazımlarını eler.
 *
 * Kelimesi kelimesine karşılaştırma yetmiyordu: bandın bir kaynağı
 * "Inter Turku 2-0 Başakşehir" yazarken diğeri "Başakşehir Konferans
 * Ligi'nde elendi" yazıyor ve okuyucu aynı haberi iki kez görüyordu.
 * Karşılaştırma kuralı da tek yerde (services/newsTicker.js).
 */
function dedupe(items, scope = "ticker") {
  const { items: unique, dropped } = dedupeByMeaning(items);
  logRejected(scope, dropped);
  return unique;
}

/** İki listenin aynı içeriği taşıyıp taşımadığını karşılaştırmak için. */
function signature(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => `${item.label}|${item.text}|${item.href}|${item.at}`)
    .join("\n");
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return null;
  }
}

function writeState(state) {
  try {
    fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } catch {
    /* Durum dosyası yazılamazsa bant yine çalışır; yalnızca yedek kaybolur. */
  }
}

/**
 * Bandın içeriğini ve rozetini üretir.
 * @returns {{items: Array, badge: string, fresh: boolean, generatedAt: string, usedFallback: boolean}}
 */
export function buildTickerFeed(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();

  const byRecency = (left, right) => String(right.at || "").localeCompare(String(left.at || ""));
  const byImportance = (left, right) => {
    if (left.priority !== right.priority) return left.priority - right.priority;
    return byRecency(left, right);
  };

  // TEKLEŞTİRME BİR KEZ, DÖRT KAYNAK BİRLEŞTİKTEN SONRA.
  //
  // Daha önce her kaynak ayrı ayrı ve sonra birleşik liste yeniden
  // eleniyordu. Aynı olayın maç kaydındaki ve haber kaydındaki sürümü ancak
  // son turda karşılaşıyordu; o tur da seçim yapıldıktan SONRA geldiği için
  // seçilmiş bir slot elenip yerine bir şey konmuyordu. Tek turda elemek hem
  // bu boşluğu kapatıyor hem de "hangi haber hangi kotaya sayılıyor"
  // sorusunu tek cevaplı hâle getiriyor.
  // ŞERİT KURALI (services/tickerFreshness.js): son 48 saat + oynanmış
  // maçın ön izlemesi düşer, skoru biliniyorsa yerine sonuç satırı girer.
  const fixtures = [...asArray(readJson("matches.json", []), "matches"), ...calendarMatches()];
  const strip = applyStripRules([
    ...matchItems(now),
    ...apiFootballScoreItems(calendarMatches(), { nowMs: now.getTime() }),
    ...curatedItems(now),
    ...transferItems(now),
    ...newsItems(now)
  ], { now, matches: fixtures, atOf: (item) => item.at });
  for (const row of strip.dropped) logRejected("ticker-strip", [{ id: row.item.id || row.item.text, errors: [row.reason] }]);
  const replacements = strip.results.map((result) => resultTickerItem(result, now));
  const replacementIds = new Set(replacements.map((item) => item.id));
  const pool = dedupe([
    ...replacements,
    ...strip.items.filter((item) => !replacementIds.has(item.id))
  ]);

  const fromSource = (name) => pool.filter((item) => item.source === name).sort(byImportance);

  // Oynanmış maçın ön izlemesinin YERİNE gelen sonuç satırı maç tavanına
  // takılmaz: ön izleme bantta yer tutuyordu, sonucu o yeri devralır.
  const forced = pool.filter((item) => item.replacesPreview).sort(byImportance);
  const matches = fromSource("match").filter((item) => !item.replacesPreview);
  const curated = fromSource("curated");
  const manual = curated.filter((item) => !item.world);
  const world = curated.filter((item) => item.world);
  const transfers = fromSource("transfer");

  // Kategori kotası: maç sonuçları bandı tek başına doldurmasın, doğrulanmış
  // transferlere ve küratörlü gündeme yer kalsın. Kota dolmazsa boş slot
  // israf edilmez, kalan yerler önceliğe göre doldurulur.
  //
  // Küratörlü gündeme yer AYRILMASI şart: altı maç sonucu varken transfer
  // iddiaları ve resmî açıklamalar hiç görünmüyordu — transferler için
  // zaten yaşanmış ve çözülmüş olan sorunun aynısı.
  const slots = allocateTickerSlots({
    manualCount: manual.length,
    worldCount: world.length,
    matchCount: matches.length,
    transferCount: transfers.length
  });
  const reservedForTransfers = slots.transfers;
  const matchQuota = slots.matches;

  const picked = [
    ...forced,
    ...matches.slice(0, Math.max(matchQuota, 0)),
    ...manual.slice(0, slots.manual),
    ...world.slice(0, slots.world),
    ...transfers.slice(0, reservedForTransfers)
  ];

  // Kalan yerleri önceliğe göre doldur. Havuz zaten tekleştirildiği için
  // burada nesne kimliğiyle karşılaştırmak güvenli.
  //
  // Maç öğesi için SERT TAVAN burada da geçerli: süzgeç sıralamadan SONRA
  // çalışıyor, böylece kalan yer varsa en önemli maç girer — ama tavan
  // aşılmaz. Süzgeç olmasaydı maç en yüksek öncelikli kaynak olduğu için
  // artan her slotu o kapardı ve gündem hiç görünmezdi.
  let matchRoom = Math.max(0, MAX_MATCH_ITEMS - Math.max(matchQuota, 0));
  const rest = pool
    .filter((item) => !picked.includes(item))
    .sort(byImportance)
    .filter((item) => {
      if (item.source !== "match" || item.replacesPreview) return true;
      if (matchRoom <= 0) return false;
      matchRoom -= 1;
      return true;
    });

  // Bant kendi içinde de önceliğe göre dizilir: kota hangi öğelerin
  // gireceğini belirler, SIRAYI belirlemez. Kota olmasaydı canlı skor bir
  // transfer duyurusunun altına düşebilirdi.
  const promoted = pool.filter(item => item.priority === -1);
  const items = [...promoted, ...picked.filter(item => !promoted.includes(item)), ...rest.filter(item => !promoted.includes(item))].slice(0, MAX_ITEMS).sort(byImportance);
  const previous = readState();

  // Doğrulanmış hiçbir öğe kalmadıysa son bilinen liste korunur. Bant boş
  // kalmaz ama uydurma da üretilmez: gösterilen her başlık daha önce
  // doğrulanmış gerçek bir kayıttır.
  if (!items.length) {
    // ESKİ AMA DOĞRU ≠ TARİHİ GEÇMİŞ.
    //
    // Yedek listenin varlık sebebi "gerçek ama eski başlık göster"; tarihi
    // geçmiş bir duyuru ise eski değil, YANLIŞ. "5 Ağustos'ta oynanacak"
    // satırı 20 Ağustos'ta yedekten çizilirse bant okuyucuya yanlış bilgi
    // vermiş olur. Kesinti sürerken bile bu satırlar elenir; hepsi elenirse
    // bant boş kalır, çünkü yanlış bir başlık boş bant'tan kötüdür.
    // Yedek de 48 saat kuralına tabidir: eski haberle doldurulmaz, şerit
    // daha az öğe (ya da hiç öğe) gösterir.
    const stillTrue = (previous && Array.isArray(previous.items) ? previous.items : [])
      .filter((item) => isWithinStripWindow(item && item.at, { now }))
      .filter((item) => {
        const expires = Date.parse(item && item.expiresAt);
        return Number.isNaN(expires) || now.getTime() <= expires;
      });

    if (stillTrue.length) {
      // fallbackSince kesintinin ilk görüldüğü andır; kesinti sürerken
      // yeniden yazılmaz, böylece her tur yeni bir commit üretmez.
      if (!previous.usedFallback || !previous.fallbackSince) {
        writeState({
          ...previous,
          items: stillTrue,
          usedFallback: true,
          fallbackSince: now.toISOString(),
          fallbackReason: "doğrulanmış taze öğe bulunamadı"
        });
      }
      return {
        items: stillTrue,
        badge: "Gündem",
        fresh: false,
        generatedAt: previous.generatedAt || null,
        usedFallback: true
      };
    }

    if (!previous || previous.items?.length || !previous.fallbackSince) {
      writeState({
        items: [],
        generatedAt: null,
        usedFallback: false,
        fallbackSince: now.toISOString(),
        fallbackReason: "doğrulanmış öğe yok"
      });
    }
    return { items: [], badge: "Gündem", fresh: false, generatedAt: null, usedFallback: false };
  }

  const newestAge = Math.min(...items.map((item) => hoursSince(item.at, now)));
  const fresh = newestAge <= FRESH_WINDOW_HOURS;

  // Durum dosyası yalnızca içerik gerçekten değiştiğinde yazılır. Aksi hâlde
  // her beş dakikalık CI turu sırf zaman damgası değişti diye bir commit ve
  // ardından gereksiz bir dağıtım tetiklerdi.
  const unchanged = previous &&
    previous.fresh === fresh &&
    signature(previous.items) === signature(items);
  const generatedAt = unchanged && previous.generatedAt ? previous.generatedAt : now.toISOString();

  if (!unchanged) {
    writeState({
      items,
      generatedAt,
      newestItemAgeHours: Number.isFinite(newestAge) ? Math.round(newestAge * 10) / 10 : null,
      fresh,
      usedFallback: false
    });
  }

  return {
    items,
    badge: fresh ? "Son Dakika" : "Gündem",
    fresh,
    generatedAt,
    usedFallback: false
  };
}
