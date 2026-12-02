#!/usr/bin/env node
/**
 * Süper Lig takımlarının maç takvimini canlı bir kaynaktan tazeler.
 *
 * Neden ayrı bir dosya (data/fixture-calendar.json)?
 * data/matches.json elle doğrulanan, analiz taşıyan editoryal veri seti;
 * maç analizi üretici ve sayfa üretici doğrudan onu okuyor. Sağlayıcıdan
 * gelen ham fikstür satırlarını oraya yazmak, doğrulanmamış kayıtların
 * analiz/sayfa üretimine sızması demek olurdu. Bu yüzden sağlayıcı takvimi
 * kendi dosyasında durur; API katmanı iki kaynağı okuma anında birleştirir
 * ve çakışmada her zaman elle doğrulanmış kayıt kazanır.
 *
 * Kaynak: TheSportsDB v1. Ücretsiz/anahtarsız çalışır (THESPORTSDB_API_KEY
 * ile yükseltilebilir), API-Football'un ücretsiz paketinin aksine içinde
 * bulunulan sezona erişimi vardır. Takım başına eventsnext/eventslast
 * çağrılır; gün bazlı uç nokta ücretsiz katmanda eksik sonuç döndürüyor.
 *
 * Kullanım:
 *   node scripts/sync-fixture-calendar.mjs           # dry-run, sadece rapor
 *   node scripts/sync-fixture-calendar.mjs --apply   # dosyaya yaz
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createRequestBreaker, isRetryableRequestError } from "./lib/requestBreaker.mjs";
import { calendarCoverage } from "./lib/calendarCoverage.mjs";
import { primaryFixtureCalendar } from "./lib/primaryFixtureCalendar.mjs";

const require = createRequire(import.meta.url);
const { findCompetition, normalizeKey } = require("../services/competitionCatalog.js");
const { canonicalStatus, istanbulDay } = require("../services/matchStatus.js");
const { sameClub } = require("../services/superLigTeams.js");
const { externalSourceEnabled } = require("../services/externalSources.js");

const root = process.cwd();
const OUTPUT_PATH = path.join(root, "data", "fixture-calendar.json");
// Public v1 key documented at https://www.thesportsdb.com/docs/api.
const API_KEY = process.env.THESPORTSDB_API_KEY || "123";
const API_ROOT = `https://www.thesportsdb.com/api/v1/json/${API_KEY}`;
const APPLY = process.argv.includes("--apply");
// Ücretsiz katman dakikada ~30 istek kabul ediyor; 36 istek bu aralıkla
// limitin altında kalır. Daha hızlı gitmek yarısı boş dönen bir takvim
// üretiyordu.
const REQUEST_GAP_MS = 2100;
const REQUEST_TIMEOUT_MS = 12000;
const REQUEST_RETRIES = 2;
// Yalnızca yakın pencere tutulur: geçmiş sonuçlar için canlı skor/biten maç
// listesi, ileri için fikstür. Sınırsız büyüyen bir takvim dosyası hem
// gereksiz hem de bayatlama riski.
const PAST_WINDOW_DAYS = 3;
// 35 gün, sezon açılışını her koşulda kapsar. Daha dar bir pencere (21 gün)
// temmuz sonunda 16 Ağustos'taki ilk hafta maçlarını dışarıda bırakıyor ve
// o tarihe giden kullanıcı, veri elimizdeyken boş liste görüyordu. Pencereyi
// genişletmek ek istek maliyeti getirmiyor: sağlayıcıdan takım başına gelen
// olaylar zaten tek çağrıda çekiliyor, fark yalnızca kaçının saklandığı.
const FUTURE_WINDOW_DAYS = 35;
/**
 * Bu koşunun tazelik damgası. Tek bir değer: aynı koşuda yazılan satırların
 * hepsi aynı anda çekildi, farklı zaman damgaları taşımaları yanıltıcı olur.
 * Ömür `services/dataFreshness.js`teki `matches` kaynağıyla (30 dk) aynı
 * tutuldu — takvim saatlik tazeleniyor, daha kısa bir ömür her koşuda
 * "bayat" diyen bir dosya üretirdi.
 */
const FETCHED_AT = new Date().toISOString();
const STALE_AFTER = new Date(Date.parse(FETCHED_AT) + 30 * 60 * 1000).toISOString();

/**
 * TheSportsDB takım kimlikleri. Bir kere çözülüp sabitlendi: her koşuda 18
 * ek arama isteği atmak ücretsiz katmanın hız sınırını gereksiz zorlar.
 * `providerName`, sağlayıcının yazımını sitenin kanonik takım adına
 * eşlemek için var (ör. "İstanbul Başakşehir" -> "Başakşehir").
 */
const TRACKED_TEAMS = [
  { id: "133804", name: "Galatasaray" },
  { id: "133807", name: "Fenerbahçe" },
  { id: "133794", name: "Beşiktaş" },
  { id: "133796", name: "Trabzonspor" },
  { id: "133797", name: "Samsunspor" },
  { id: "134589", name: "Başakşehir", providerName: "İstanbul Başakşehir" },
  { id: "133870", name: "Kocaelispor" },
  { id: "138977", name: "Eyüpspor" },
  { id: "133834", name: "Kasımpaşa" },
  { id: "133885", name: "Çaykur Rizespor", providerName: "Rizespor" },
  { id: "138951", name: "Çorum FK", providerName: "Çorum" },
  { id: "135891", name: "Göztepe" },
  { id: "133835", name: "Konyaspor" },
  { id: "133798", name: "Gençlerbirliği" },
  { id: "138092", name: "Gaziantep FK", providerName: "Gaziantep" },
  { id: "138959", name: "Amed Sportif Faaliyetler", providerName: "Amed" },
  { id: "134272", name: "Erzurumspor FK", providerName: "Erzurumspor" },
  { id: "135676", name: "Alanyaspor" }
];

const TEAM_NAME_BY_PROVIDER = new Map(
  TRACKED_TEAMS.map((team) => [normalizeKey(team.providerName || team.name), team.name])
);

function canonicalTeamName(providerName) {
  return TEAM_NAME_BY_PROVIDER.get(normalizeKey(providerName)) || String(providerName || "").trim();
}

function slug(value) {
  return normalizeKey(value);
}

function istanbulDateOnly(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

function istanbulParts(date) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`
  };
}

/**
 * TheSportsDB `strTimestamp` UTC'dir. Site tamamen TSİ üzerinden çalıştığı
 * için burada +03:00 ofsetli ISO değerine çevrilir; böylece hem API hem de
 * önyüz tarih karşılaştırmaları (ilk 10 karakter) doğru güne düşer.
 */
function toIstanbulIso(timestamp) {
  const parsed = new Date(`${String(timestamp).replace(" ", "T").replace(/Z?$/, "")}Z`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  const { date, time } = istanbulParts(parsed);
  return { iso: `${date}T${time}:00+03:00`, date, time };
}

/**
 * Durum sözlüğü services/matchStatus.js'de tek yerde. Burada eskiden SUSP,
 * INT, AWD ve WO tanımlı değildi ve bilinmeyen kod skor varsa "FINISHED",
 * yoksa "SCHEDULED" sayılıyordu — askıya alınan bir maç "programlandı"
 * görünüyordu.
 */
function normalizeStatus(event) {
  const state = canonicalStatus(event.strStatus);

  if (state !== "UNKNOWN") {
    return state;
  }

  if (String(event.strPostponed || "").toLowerCase() === "yes") {
    return "POSTPONED";
  }

  // Durum kodu tanınmıyor. Skor varsa maç oynanmıştır; yoksa DURUM
  // UYDURULMAZ — "SCHEDULED" demek, ertelenmiş bir maçı başlayacak gibi
  // göstermek olurdu.
  const hasScore = event.intHomeScore !== null && event.intHomeScore !== undefined && event.intHomeScore !== "";
  return hasScore ? "FINISHED" : "UNKNOWN";
}

function scoreValue(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOnce(url) {
  // Kullanım koşulu doğrulanana kadar bu kaynağa istek atılmaz (services/externalSources.js).
  if (/thesportsdb\.com/i.test(String(url)) && !externalSourceEnabled("theSportsDb")) {
    throw Object.assign(new Error("TheSportsDB istekleri kapalı"), { status: 0 });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" } });
    if (!response.ok) {
      throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url) {
  let lastError;
  for (let attempt = 0; attempt <= REQUEST_RETRIES; attempt += 1) {
    try {
      return await fetchOnce(url);
    } catch (error) {
      lastError = error;
      // Kalıcı 4xx (429 hariç) tekrar denenmez: aynı cevabı alır, süre yakar.
      if (!isRetryableRequestError(error)) break;
      // Hız limiti/geçici hata: artan bekleme ile tekrar dene.
      await sleep(REQUEST_GAP_MS * (attempt + 1));
    }
  }

  throw lastError;
}

function normalizeEvent(event) {
  const competition = findCompetition(event.strLeague);
  // Katalog dışı turnuvalar (alt ligler, kupa test ligleri) editoryal
  // kapsam dışı; tahmin yürütmek yerine atlanır.
  if (!competition) {
    return null;
  }

  const stamp = toIstanbulIso(event.strTimestamp || `${event.dateEvent}T${event.strTime || "00:00:00"}`);
  if (!stamp) {
    return null;
  }

  const homeTeam = canonicalTeamName(event.strHomeTeam);
  const awayTeam = canonicalTeamName(event.strAwayTeam);
  if (!homeTeam || !awayTeam) {
    return null;
  }

  return {
    id: `${slug(homeTeam)}-${slug(awayTeam)}-${stamp.date}`,
    // Kimlik hem eski alanda (geriye dönük uyumluluk) hem de isim alanlı
    // haritada tutulur. İsim alanı şart: bu bir TheSportsDB olay numarası ve
    // API-Football fixture id'si sanılıp o sağlayıcıya gönderilirse istek
    // sessizce boşa gider.
    providerId: String(event.idEvent || ""),
    providerIds: event.idEvent ? { theSportsDb: String(event.idEvent) } : {},
    competitionId: competition.id,
    league: competition.name,
    kickoff: stamp.iso,
    time: stamp.time,
    venue: event.strVenue || null,
    broadcast: event.strTVStation
      ? { turkey: event.strTVStation, source: "thesportsdb" }
      : null,
    homeTeam,
    awayTeam,
    status: normalizeStatus(event),
    score: {
      home: scoreValue(event.intHomeScore),
      away: scoreValue(event.intAwayScore)
    },
    round: event.intRound ? Number(event.intRound) || null : null,
    dataStatus: "provider",
    source: "thesportsdb",
    // TAZELİK KAYDIN ÜZERİNDE TAŞINIR.
    //
    // services/dataFreshness.js kararını dosyanın başlığından değil, tek tek
    // KAYITLARDAN okuyor (`fetchedAt`/`staleAfter`). Bu üretici o damgayı
    // hiç basmıyordu; takvim api-football satırlarıyla dolu olduğu sürece
    // fark edilmedi, çünkü örneklem onlardan geliyordu. Takvim yalnızca
    // TheSportsDB satırlarına düştüğünde örneklem sıfıra iniyor ve tazelik
    // katmanı hiçbir kayıt hakkında konuşamaz hâle geliyor — "bilmiyorum"
    // değil, "soracak kimse yok" durumu.
    fetchedAt: FETCHED_AT,
    staleAfter: STALE_AFTER,
    resource: "matches",
    sourceUrls: event.idEvent ? [`https://www.thesportsdb.com/event/${event.idEvent}`] : []
  };
}

/** TSİ takvim gününe gün ekler/çıkarır. */
function addIstanbulDays(day, offset) {
  const date = new Date(`${day}T12:00:00+03:00`);
  date.setUTCDate(date.getUTCDate() + offset);
  return istanbulDateOnly(date);
}

function withinWindow(match, today) {
  const start = new Date(`${today}T00:00:00+03:00`);
  const matchDate = new Date(`${istanbulDay(match.kickoff)}T00:00:00+03:00`);
  const diffDays = Math.round((matchDate.getTime() - start.getTime()) / 86400000);
  return diffDays >= -PAST_WINDOW_DAYS && diffDays <= FUTURE_WINDOW_DAYS;
}

async function collectMatches() {
  const collected = new Map();
  const failures = [];

  const breaker = createRequestBreaker();
  collect: for (const team of TRACKED_TEAMS) {
    for (const endpoint of ["eventsnext", "eventslast"]) {
      const stopReason = breaker.stopReason();
      if (stopReason) {
        failures.push(`aborted early: ${stopReason}`);
        break collect;
      }
      try {
        const payload = await fetchJson(`${API_ROOT}/${endpoint}.php?id=${team.id}`);
        breaker.record(true);
        const events = payload.events || payload.results || [];
        for (const event of events) {
          const normalized = normalizeEvent(event);
          if (normalized) {
            // Aynı maç iki takımın da beslemesinden gelir; sağlayıcı
            // kimliği olan kayıt tercih edilir, sonra ilk gelen kalır.
            const existing = collected.get(normalized.id);
            if (!existing || (!existing.providerId && normalized.providerId)) {
              collected.set(normalized.id, normalized);
            }
          }
        }
      } catch (error) {
        breaker.record(false);
        failures.push(`${team.name}/${endpoint}: ${error.message}`);
      }
      await sleep(REQUEST_GAP_MS);
    }
  }

  return { matches: [...collected.values()], failures };
}

/**
 * Takvim dosyasının İKİ yazarı var ve ikisi aynı satırları yazmıyor:
 *
 *   • bu betik (TheSportsDB)  — 18 Süper Lig takımının -3/+35 günlük
 *     penceresi. İLERİ fikstürün tek kaynağı: yarından sonrası yalnızca
 *     buradan geliyor.
 *   • sync-live-fixtures.mjs (API-Football) — dün/bugün/yarın, tüm
 *     turnuvalar. Canlı skor ve maç detayının kaynağı.
 *
 * Bu betik eskiden dosyayı KOMPLE ezip yerine yalnızca kendi satırlarını
 * yazıyordu. İki sonucu vardı ve ikincisi birincisini gizledi:
 *
 *   1. Yazabilseydi, API-Football'un yüzlerce satırını silecekti.
 *   2. Yazamadı — çünkü "%50 düşüş" koruması, KENDİ 6 satırını dosyadaki
 *      317 satırla kıyaslıyordu. Elmayla armut: koruma her tam koşuda
 *      tetiklendi, adım "failed" işaretlendi ve İLERİ FİKSTÜR AYLARDIR
 *      TAKVİME HİÇ GİRMEDİ. Ligin açılış haftası dosyada yoktu.
 *
 * Artık birleştiriyor: kendi satırlarını kimliğe göre günceller, başka
 * sağlayıcının satırlarına dokunmaz, koruma da yalnızca kendi satır
 * sayısını kendi önceki satır sayısıyla karşılaştırır.
 */
function ownsRow(match) {
  const source = String((match && match.source) || "");
  return source.includes("thesportsdb");
}

function identityOf(match) {
  return [slug(match && match.homeTeam), slug(match && match.awayTeam), istanbulDay(match && match.kickoff || "")].join("|");
}

/**
 * AYNI KULÜBÜN ALT TAKIMI, AYNI MAÇ DEĞİLDİR.
 *
 * bySportsDbId eşleşmesi isim kontrolü yapmadan sağlayıcı kimliğine güveniyordu.
 * UEFA Youth League haftası tam da bu yüzden bozuldu: TheSportsDB'nin ilk takım
 * karşılaşması ("Sporting CP" - "Galatasaray") için döndürdüğü etkinlik kimliği,
 * aynı gün oynanan U19 karşılaşmasının (api-football kaynaklı, "Sporting CP U19")
 * satırına daha önce yanlışlıkla iliştirilmişti. Kimlik eşleşse de takım adları
 * uyuşmuyorsa bu iki farklı gerçek maçtır — ilk takımın canlı skoru, alt yapı
 * maçının satırının üzerine YAZILMAMALI, ayrı bir satır olarak eklenmeli.
 */
function sameFixtureTeams(left, right) {
  return sameClub(left && left.homeTeam, right && right.homeTeam) &&
    sameClub(left && left.awayTeam, right && right.awayTeam);
}

function mergeIntoCalendar(previousMatches, incoming) {
  const output = (Array.isArray(previousMatches) ? previousMatches : []).map((row) => ({ ...row }));
  const byIdentity = new Map();
  const bySportsDbId = new Map();
  const usedIds = new Set();
  output.forEach((row, index) => {
    byIdentity.set(identityOf(row), index);
    const id = (row.providerIds && row.providerIds.theSportsDb) || (ownsRow(row) ? row.providerId : null);
    if (id) bySportsDbId.set(String(id), index);
    if (row.id) usedIds.add(String(row.id));
  });

  let added = 0;
  let updated = 0;

  for (const row of incoming) {
    const bySportsDbIdIndex = row.providerId && bySportsDbId.has(String(row.providerId))
      ? bySportsDbId.get(String(row.providerId))
      : undefined;
    const index = bySportsDbIdIndex !== undefined && sameFixtureTeams(output[bySportsDbIdIndex], row)
      ? bySportsDbIdIndex
      : byIdentity.get(identityOf(row));

    if (index === undefined) {
      // Aynı kulübün alt takımı aynı gün, aynı rakibe karşı oynayınca
      // (bkz. sameFixtureTeams) iki farklı gerçek maç aynı `id` gövdesini
      // üretebilir — biri gerçek takım adını taşımayan eski bir kayıttan
      // kalma olabilir. Kimlik dosya genelinde EŞSİZ olmak zorunda: aksi
      // halde maç detayı, site haritası ve arama dizini ikisinden birine
      // rastgele bağlanır. Çakışma varsa yeni satır ayırt edici bir ek alır,
      // mevcut kayıt hiç dokunulmadan kalır.
      let uniqueId = row.id;
      let suffix = 2;
      while (usedIds.has(uniqueId)) {
        uniqueId = `${row.id}-${suffix}`;
        suffix += 1;
      }
      const finalRow = uniqueId === row.id ? row : { ...row, id: uniqueId };
      usedIds.add(uniqueId);
      output.push(finalRow);
      const at = output.length - 1;
      byIdentity.set(identityOf(finalRow), at);
      if (finalRow.providerId) bySportsDbId.set(String(finalRow.providerId), at);
      added += 1;
      continue;
    }

    // Aynı maç iki sağlayıcıda da varsa: API-Football'un canlı alanları
    // (skor, durum, dakika, detay) KORUNUR — o kaynak daha sık tazeleniyor.
    // TheSportsDB yalnızca kendi doldurduğu alanları getirir; en değerlisi
    // yayın bilgisi, çünkü API-Football onu vermiyor.
    const existing = output[index];
    const fromApiFootball = String(existing.source || "").includes("api-football");
    const merged = fromApiFootball
      ? {
        ...existing,
        venue: existing.venue || row.venue,
        broadcast: existing.broadcast || row.broadcast,
        round: existing.round ?? row.round,
        providerIds: { ...(existing.providerIds || {}), ...(row.providerId ? { theSportsDb: row.providerId } : {}) },
        source: row.providerId ? "api-football+thesportsdb" : existing.source,
        sourceUrls: Array.from(new Set([...(existing.sourceUrls || []), ...(row.sourceUrls || [])]))
      }
      // Sağlayıcı kimlikleri burada da BİRLEŞTİRİLİR, ezilmez: `row`
      // TheSportsDB'nin kendi alanlarını taşır ama api-football kimliği
      // (varsa) `existing`de zaten doğrulanmıştır — düz obje yayılımı o
      // alanı sessizce silerdi.
      : { ...existing, ...row, providerIds: { ...(existing.providerIds || {}), ...(row.providerIds || {}) } };

    if (JSON.stringify(existing) === JSON.stringify(merged)) continue;
    output[index] = merged;
    updated += 1;
  }

  return { matches: output, added, updated };
}

async function main() {
  const today = istanbulDateOnly(new Date());
  const primary = require("../services/providers/apiFootballProvider.js");
  if (primary.hasConfig()) {
    const previous = fs.existsSync(OUTPUT_PATH) ? JSON.parse(fs.readFileSync(OUTPUT_PATH, "utf8")) : { matches: [] };
    const output = await primaryFixtureCalendar({ previous, today, fetchSeason: () => primary.getSeasonFixtures({}) });
    console.log(`Fixture calendar: ${output.returnedInWindow} primary-provider matches; one season request, existing other competitions retained.`);
    if (APPLY) fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
    else console.log("Dry run - no files written.");
    return;
  }
  const { matches, failures } = await collectMatches();

  // Boş çekim koruması: sağlayıcı tümüyle sessizse mevcut takvimi silmek
  // yerine hiçbir şey yapmadan çıkılır.
  if (!matches.length) {
    console.error(`Fixture calendar sync aborted: no usable events returned (${failures.length} request failures).`);
    if (failures.length) {
      console.error(failures.slice(0, 5).join("\n"));
    }
    process.exitCode = failures.length ? 1 : 0;
    return;
  }

  const windowed = matches
    .filter((match) => withinWindow(match, today))
    .sort((left, right) => String(left.kickoff).localeCompare(String(right.kickoff)));

  const previous = fs.existsSync(OUTPUT_PATH)
    ? JSON.parse(fs.readFileSync(OUTPUT_PATH, "utf8"))
    : { matches: [] };
  const previousMatches = Array.isArray(previous.matches) ? previous.matches : [];
  // KIYAS AYNI KÜME VE AYNI PENCERE ÜZERİNDEN.
  //
  // Eskiden dosyadaki BÜTÜN sağlayıcı satırları sayılıyordu; oysa `windowed`
  // yalnızca BUGÜNKÜ pencereyi taşıyor. Betik birkaç gün koşmayınca stoktaki
  // satırlar pencerenin gerisine düşüyor, sayıları ise sayaçta kalmaya devam
  // ediyordu: sağlayıcı sağlıklı cevap verse bile taze pencere eski toplamın
  // yarısını tutturamıyor ve koşu iptal ediliyordu. İptal budamayı da
  // engellediği için eski satırlar hiç düşmüyordu — dosya bayatladıkça
  // kilidin açılması İMKÂNSIZLAŞIYORDU. (Takvim 23 Ağustos'ta durdu:
  // pencere içi 0 satıra karşı 21 bayat satır sayılıyordu.)
  //
  // Korumanın amacı bozulmadı: takvim tazeyken sağlayıcı kısmi cevap
  // verirse pencere içi sayı hâlâ yarıya düşer ve koşu yine iptal edilir.
  // Yalnızca DÜŞÜŞÜN BEKLENDİĞİ durumda — stok pencerenin dışına kaymışken —
  // susuyor.
  const previousOwned = previousMatches
    .filter((row) => ownsRow(row) && withinWindow(row, today))
    .length;

  // Sayı düşüşü koruması: sağlayıcı kısmi cevap verdiyse (ör. hız limiti)
  // dolu bir takvimi yarısına indirmek yerine mevcut dosya korunur.
  const coverage = calendarCoverage({ publicKey: API_KEY === "123", failures: failures.length, previousCount: previousOwned, incomingCount: windowed.length });
  if (!coverage.safe) {
    console.error(
      `Fixture calendar sync aborted: ${coverage.mode}, ${windowed.length} incoming, ${previousOwned} stored, ${failures.length} failed requests.`
    );
    if (failures.length) console.error(failures.slice(0, 8).join("\n"));
    process.exitCode = 1;
    return;
  }

  const merged = mergeIntoCalendar(previousMatches, windowed);

  // Pencere dışına düşmüş GEÇMİŞ satırlar atılır. Bu dosya statik yedek
  // olarak tarayıcıya da iniyor; sınırsız büyüyen bir takvim hem taşıma
  // maliyeti hem de "eski maç bugünün listesinde" riski demek. İleri
  // tarihli satırlar hiçbir koşulda atılmaz.
  const kept = [];
  let pruned = 0;
  for (const row of merged.matches) {
    const day = istanbulDay(row.kickoff || "");
    if (day && day < addIstanbulDays(today, -PAST_WINDOW_DAYS)) {
      pruned += 1;
      continue;
    }
    kept.push(row);
  }
  kept.sort((left, right) => String(left.kickoff || "").localeCompare(String(right.kickoff || "")));

  const output = {
    ...previous,
    source: "TheSportsDB + API-Football",
    provider: "thesportsdb",
    providers: Array.from(new Set([...(previous.providers || []), "thesportsdb"])),
    fetchedAt: new Date().toISOString(),
    windowDays: { past: PAST_WINDOW_DAYS, future: FUTURE_WINDOW_DAYS },
    teamCount: TRACKED_TEAMS.length,
    requestFailures: failures.length,
    coverageMode: coverage.mode,
    // Unreturned fixtures retain their own fetchedAt/staleAfter. This
    // timestamp certifies the requests, not freshness of retained rows.
    returnedInWindow: windowed.length,
    matches: kept
  };

  const todayCount = kept.filter((match) => istanbulDay(match.kickoff) === today).length;
  const upcomingCount = kept.filter((match) => istanbulDay(match.kickoff) > today).length;
  console.log(
    `Fixture calendar: ${windowed.length} TheSportsDB matches in window ` +
    `(+${merged.added} new, ${merged.updated} updated, ${pruned} pruned) -> ${kept.length} rows total ` +
    `(${todayCount} today, ${upcomingCount} upcoming, ${failures.length} request failures).`
  );

  if (!APPLY) {
    console.log("Dry run - use --apply to write data/fixture-calendar.json");
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`Wrote ${path.relative(root, OUTPUT_PATH)}`);
}

await main();
