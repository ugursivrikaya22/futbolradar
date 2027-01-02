#!/usr/bin/env node
/**
 * İNGİLİZCE SÜRÜM — GERÇEK SAYFALAR, İSTEMCİ ÇEVİRİSİ DEĞİL.
 *
 * `/en/` altındaki her sayfa burada, derleme sırasında, Türkçe sayfalarla
 * AYNI veri dosyalarından üretilir. Sağlayıcıya ikinci bir istek gitmez:
 * fikstür, skor, puan tablosu ve kadro verisi dilden bağımsızdır; yerelleşen
 * tek katman sunum ve metadata'dır.
 *
 * Neden istemci tarafı çeviri değil: arama motoru JavaScript ile değişen
 * metni ayrı bir sayfa olarak indekslemez. Türkçe bir sayfanın üzerine
 * İngilizce kelimeler basmak, tek bir URL'de iki dil demektir — hreflang
 * kurulamaz, canonical anlamsızlaşır, iki dil de zarar görür.
 *
 * İÇERİK UYDURULMAZ. Bir bölümün verisi yoksa boş durum metni yazılır;
 * Türkçe editoryal paragraflar İngilizce sayfaya kopyalanmaz (dil karışması
 * yasak). Bu yüzden İngilizce sayfalar dilden bağımsız olguları gösterir:
 * takımlar, tarihler, saatler, skorlar, sıralamalar.
 */
import fs from "node:fs";
import { POSITION_EN } from "./lib/positionEn.mjs";
import path from "node:path";
import { createRequire } from "node:module";
import { siteHeader, siteFooter } from "./lib/layout.mjs";
import {
  fixtureCard as sharedFixtureCard,
  fixtureTeamInitials,
  formDotsHtml,
  leagueMarkHtml,
  sectionHead as sharedSectionHead,
  trendCard as sharedTrendCard,
  superLigTodayStripHtml,
  officialLineupAlertHtml,
  isLineupAlertStale
} from "./lib/matchCards.mjs";
import { homePollBlock, interleavePollPromo, pollPromoCardHtml, pollStickyWidgetHtml } from "./lib/homePoll.mjs";
import { liveTickerBlock } from "./lib/liveScoresTicker.mjs";
import { renderStandingsTabsInner } from "./lib/standingsHomeWidget.mjs";
import { renderTrendCategoryTabs } from "./lib/trendPlayerCategoriesHtml.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";
import { DIRECTORY_LIKE_PAGES, rootAbsoluteLinks } from "./lib/servedLinks.mjs";

const require = createRequire(import.meta.url);
const { filterScoredMatches } = require("../services/liveScoreFilter.js");
const { leadersStampHtml } = require("../services/leadersStamp.js");
const { cardBroadcastLabel } = require("../services/broadcastSchedule.js");
const {
  DOMAIN,
  ROUTES,
  absoluteUrl,
  competitionLabel,
  counterpartPath,
  formatDate,
  formatTime,
  formatWeekday,
  hreflangOf,
  htmlLang,
  ogLocale,
  routeMeta,
  statusLabelFor,
  t
} = require("../services/i18n.js");
const { canonicalStatus, cardPhase, istanbulDay, liveVerdict } = require("../services/matchStatus.js");
// Ana sayfa bölümlerinin SEÇİM ve SIRALAMA kuralları Türkçe tarafla aynı
// servislerden okunur. İngilizce sayfa yalnızca metni değiştirir; hangi
// maçın öne çıktığına, hangi başlığın kaçıncı sırada olduğuna dair tek bir
// karar burada yeniden yazılmaz — yoksa iki dil sessizce ayrışır.
const { selectFeaturedMatches } = require("../services/featuredMatchSelector.js");
const { buildDailyHeadlines, scoreOf } = require("../services/dailyHeadlines.js");
const { isHomeFixture } = require("../services/homeFixtureVisibility.js");
const { publishableNews, newsHref } = require("../services/newsFeed.js");
const { publishedColumns } = require("../services/columnService.js");
const { isPublishableEnglish, rankEnglishNews, withVerifiedSpeaker } = require("../services/englishNews.js");
const { isThinAutomatedNews } = require("../services/newsIndexPolicy.js");
const { categoryEn } = require("../services/sporxNews.js");
const { pageShareHtml } = require("../services/columnShare.js");
const { canonicalFromPath, columnShareHtml } = require("../services/columnShare.js");
const { statusLabel, BREAKING_LABEL, editorialStatusOf } = require("../services/editorialStatus.js");
const { selectLiveTickerRecords } = require("../services/liveScoresTicker.js");
const { withRelevance } = require("../services/matchRelevance.js");
// Maç programı sırası ve makine okunur karşılığı — Türkçe tarafla aynı servis.
const { orderMatchProgram } = require("../services/matchProgram.js");
const { venueLabel } = require("../services/displayLabels.js");
const { matchListSchema } = require("../services/matchSchema.js");
// Anket seçimi servistedir; işaretleme iki dilde ORTAK bileşenden gelir.
const { localizePoll, selectHomePoll } = require("../services/homePoll.js");
const { curatedMatches: programMatches } = require("../services/providers/mockProvider.js");
const { enPathForMatch: seoEnPathForMatch, loadRegistry: loadSeoRegistry } = require("../services/matchSeoPages.js");
const seoRegistryPages = loadSeoRegistry().pages;

// Maça özel kalıcı İngilizce sayfa — Türkçe tarafla AYNI sicil ve AYNI
// uzantısız kural (bkz. services/matchSeoPages.js#trPageUrl: adres
// UZANTISIZDIR, vercel.json'daki /en/match/:slug yeniden yazımı dosyaya
// çözer). Sicilde yoksa (düşük öncelikli/hazırlık maçı) tek elde bulunan
// hedef genel canlı skor sayfasıdır — artık bu yalnızca gerçek bir
// istisna, HER kartın kaderi değil.
function enMatchHref(match) {
  const enPath = seoEnPathForMatch(match, seoRegistryPages);
  if (enPath) return `../${enPath}`;
  const id = match.id || match.fixtureId;
  return id ? `./match-detail.html?id=${encodeURIComponent(id)}${match.kickoff ? `&date=${encodeURIComponent(String(match.kickoff).slice(0, 10))}` : ""}` : "./todays-matches.html";
}

const { getPlayers, formatMarketValueEur } = require("../services/playerService.js");
/**
 * Oyuncu adresleri tek çözücüden okunur. Kimlikten yol türetmek, oyuncu
 * tam isimli adrese taşındığı anda var olmayan bir dosyaya işaret ediyor.
 */
const playerUrls = require("../services/playerUrl.js").createPlayerUrlResolver((() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "player-url-slugs.json"), "utf8"));
  } catch {
    return { entries: [], aliases: [] };
  }
})());

const { evaluatePlayerIdentity, filterPlayerCards, identityEvidenceStamp, publicPlayerView } = require("../services/cardCredibility.js");
const { computeTrendCategories } = require("../services/trendPlayerCategories.js");
const { fixtureTeamNames, slug: teamSlug } = require("../services/superLigTeams.js");
// "Başlangıçta kaç kart görünür?" sayısı TEK yerde durur; Türkçe ön derleme,
// istemci ve bu üretici aynı sabiti okur (bkz. services/matchListWindow.js).
const { MATCH_LIST_INITIAL } = require("../services/matchListWindow.js");
// Fikstür haftaları Türkçe yüzeyle AYNI servisten gelir: hafta sınırlarını
// burada yeniden hesaplamak, iki dilde farklı bir fikstür göstermek olurdu.
const { getFixtureWeeks } = require("../services/superLigFixtureService.js");

const root = process.cwd();
const OUT_DIR = path.join(root, "en");
const LOCALE = "en";
const BASE = "../";

function readJson(file, fallback) {
  const full = path.join(root, "data", file);
  if (!fs.existsSync(full)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(full, "utf8"));
  } catch {
    return fallback;
  }
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function label(key) {
  return t(key, LOCALE);
}

// ── Veri ────────────────────────────────────────────────────────────────────

const calendar = readJson("fixture-calendar.json", { matches: [] });
const calendarMatches = Array.isArray(calendar.matches) ? calendar.matches : [];
const curatedMatches = readJson("matches.json", []);
const teams = readJson("teams.json", []);
const { isActiveStatsPlayer, filterActiveLeaderRows } = require("../services/playerStatsEligibility.js");
const allPlayers = getPlayers(readJson("players.json", []));
const players = allPlayers.filter(isActiveStatsPlayer);
// `scripts/sync-super-lig-leaders.mjs` yazar; `/players/topscorers` ve
// `/players/topassists` LİGİN KENDİSİYLE sorgulanır — players.json'un
// turnuva-toplamı goals/assists alanlarından bağımsız, yalnızca Trendyol
// Süper Lig'e ait bir kaynak. TR ve EN taraflar AYNI dosyayı okur, böylece
// iki dil arasında sayı farkı olmaz (bkz. görev notu: TR/EN parity).
const leagueLeaders = readJson("league-leaders.json", { topScorers: [], topAssists: [] });
for (const key of ["topScorers", "topAssists"]) {
  leagueLeaders[key] = filterActiveLeaderRows(leagueLeaders[key], allPlayers);
}
/**
 * KÖŞE YAZILARI — SERVİSTEN, İNGİLİZCE OLARAK.
 *
 * Eskiden `columns.json` doğrudan okunuyor ve yalnızca `draft` eleniyordu;
 * yani İngilizcesi HİÇ OLMAYAN yazılar da bu listeye giriyor, kartta Türkçe
 * başlıkla `lang="tr"` etiketi taşıyarak yayımlanıyordu.
 *
 * Artık liste `services/columnService.js`ten geliyor ve orada `locale: "en"`
 * istendiğinde İngilizcesi olmayan yazı HİÇ DÖNMÜYOR. Başlık, spot, künye
 * ve kategori rozeti de İngilizce geliyor; bu dosyada dile dair ayrı bir
 * kural kalmadı.
 */
const columnList = publishedColumns(
  readJson("columns.json", { columns: [] }),
  { locale: "en" }
).columns;

/*
 * İNGİLİZCE YÜZEYDE YALNIZCA İNGİLİZCESİ OLAN YAZI.
 *
 * Köşe yazısı kartları, İngilizcesi olmayan yazıyı Türkçe başlık ve
 * Türkçe özetle (`lang="tr"`) gösteriyordu; en/columns.html bu yüzden
 * 96 Türkçe düğüm taşıyordu. Yazılar İNSAN KALEMİNDEN çıkma yorum
 * metinleri: makineyle çevrilmezler ve uydurulmazlar.
 *
 * Bu yüzden çözüm çevirmek değil SÜZMEK. Depoda zaten bunun için bir yol
 * var: bir yazının `en` alanı doldurulduğunda İngilizce sürümü yayımlanıyor
 * (bkz. englishColumn). İngilizce yüzey artık yalnızca o yazıları gösterir.
 * Türkçe yazılar silinmez, Türkçe tarafta olduğu gibi kalır — yalnızca
 * okunamayacakları yüzeye basılmazlar. Bir yazıya `en` eklendiği anda
 * kendiliğinden buraya da düşer.
 */
function pickFeaturedColumn(columns, now = Date.now()) {
  const dated = (columns || [])
    .map((column) => ({ column, time: Date.parse(column && column.date) }))
    .filter(({ column, time }) => column && column.path && Number.isFinite(time) && time <= now);
  dated.sort((left, right) => right.time - left.time);
  return dated.length ? dated[0].column : null;
}

function englishColumnList() {
  return columnList.filter((entry) => englishColumn(entry) !== null);
}

/**
 * YAZININ İNGİLİZCESİ VAR MI?
 *
 * Varsa İngilizce yüzey İngilizce metne bağlanır ve başlık İngilizce
 * yazılır. Yoksa eski davranış aynen sürer: başlık `lang="tr"` ile kaynak
 * dilinde gösterilir ve bağlantı Türkçe yazıya gider. Makine çevirisi hâlâ
 * yok — değişen tek şey, gerçekten İngilizce yazılmış yazıların artık kendi
 * sayfası olması.
 */
function englishColumn(entry) {
  // Liste `publishedColumns(..., { locale: "en" })` üzerinden geldiği için
  // her kayıt ZATEN İngilizce sunulmuş durumda: `path` İngilizce sayfayı,
  // `title`/`excerpt` İngilizce metni gösteriyor. Bu sarmalayıcı yalnızca
  // çağrı yerlerinin biçimini koruyor.
  if (!entry || !entry.title || !entry.path) return null;
  return {
    href: `${BASE}${String(entry.path).replace(/^\.?\//, "")}`,
    title: entry.title,
    excerpt: entry.excerpt || ""
  };
}
// Haber akışı kuralı servistedir (services/newsFeed.js) ve Türkçe ön derleme
// de aynı listeyi oradan alır. Süzgeç burada tekrar yazılmıyor: yazıldığı
// için `archived` haberler bu sayfada kart olmuş, sayfaları üretilmediğinden
// bağlantıları 404 vermişti.
/*
 * /en HABER AKIŞI — TEK SIRALI AKIŞ, İKİ KÖKEN.
 *
 * Burada iki yaklaşım birleşiyor. Biri akışı İNGİLİZCE KAYNAKTAN yazıyor
 * (`services/englishNews.js`: UEFA, FIFA, lig kurumları, BBC, Sky,
 * Guardian, ESPN). Öteki, Türkçe haberin İngilizce sürümünü üretim anında
 * aynı yapısal veriden kuruyor ve ona kendi sayfasını veriyor
 * (`newsFeed.publishableNews({ locale: "en" })`). İkisi de gerekliydi:
 * yalnızca İngilizce kaynak, Türkiye gündemini okuyana hiç göstermiyordu;
 * yalnızca çeviri ise İngilizce okura Avrupa'yı hiç vermiyordu.
 *
 * Havuz ortak ama KAPI KAPALI: her iki kökenden gelen HER kayıt havuza
 * girmeden `isPublishableEnglish`ten geçer — metninde Türkçe cümle olan
 * kayıt, kökeni ne olursa olsun akışa giremez. Ayrı dosyalar tasarımının
 * koruduğu güvence budur ve burada kapıya taşındı; sayfa taraması
 * (`test-en-language-purity`) ikinci ağ olarak duruyor.
 */
function englishNewsHref(item) {
  // BASE BURADA KULLANILMAZ. `BASE` ("../") /en sayfalarından KÖK dizine
  // çıkmak için var; haber sayfaları ise /en'in ALTINDA. `${BASE}news/…`
  // yazıldığında bağlantı var olmayan bir kök dizin yoluna gidiyordu.
  return `news/${item.slug}.html`;
}

const englishSourced = readJson("news-en.json", []).map((item) => ({
  ...item,
  href: englishNewsHref(item)
}));

/*
 * Türkçe kökenli kayıtlar. `editorialStatus` bu kayıtlarda saklanmıyor,
 * kaynak kademesinden HESAPLANIYOR — rozet iki kökende de aynı ölçüte
 * dayansın diye. Bağlantı `newsFeed.newsHref(..., "en")`ten geliyor:
 * İngilizce kart Türkçe sayfaya düşmez.
 */
const turkishOriginEnglish = publishableNews(readJson("news.json", []), { locale: "en" })
  .map((item) => {
    const verdict = editorialStatusOf(item);
    return {
      ...item,
      href: newsHref(item, BASE, "en"),
      origin: "translated",
      editorialStatus: verdict.status,
      isBreaking: verdict.isBreaking
    };
  });

const englishNewsList = rankEnglishNews(
  [...englishSourced, ...turkishOriginEnglish].map(withVerifiedSpeaker).filter(isPublishableEnglish)
);

/**
 * Durum rozetleri. Türkçe taraftaki "Transfer/Radar" rozetinin yerine
 * okura gerçekten bilgi veren etiket geçer: haber resmî mi, görüşme mi,
 * iddia mı. "Breaking" bunun yerine geçmez, yanına eklenir.
 */
function englishStatusBadges(item) {
  const badges = [
    `<span class="mega-badge mega-badge--status" data-status="${escapeHtml(item.editorialStatus || "reported")}">${escapeHtml(statusLabel(item.editorialStatus, "en"))}</span>`
  ];
  if (item.isBreaking) {
    badges.push(`<span class="mega-badge mega-badge--breaking">${escapeHtml(BREAKING_LABEL.en)}</span>`);
  }
  return badges.join("");
}

/** Kart üstündeki etiket İngilizce olmalı; "Avrupa Futbolu" gibi Türkçe kategori adları yerelleşir. */
function englishNewsKicker(item) {
  const raw = item.team || item.competition || item.category || "FutbolRadar";
  return categoryEn(raw) || raw;
}

/** Tek bir İngilizce haber kartı — iki bölüm de, iki köken de bunu kullanır. */
function englishNewsCard(item) {
  const published = item.publishedAt || item.date || "";
  return `<a class="news-card" data-card="news" data-news="${escapeHtml(item.id || item.slug || "")}" data-origin="${escapeHtml(item.origin || "english-source")}" href="${escapeHtml(item.href)}">` +
    `<div class="news-card-meta">${englishStatusBadges(item)}` +
    `<time datetime="${escapeHtml(published)}">${escapeHtml(formatDate(published, LOCALE))}</time></div>` +
    `<div><span class="card-kicker">${escapeHtml(englishNewsKicker(item))}</span>` +
    `<h3>${escapeHtml(item.title || "")}</h3><p>${escapeHtml(item.summary || "")}</p></div>` +
    `<div class="news-card-footer"><span>${escapeHtml(item.sourceName || "Source")}</span>` +
    `<span class="detail-link">Read the story</span></div></a>`;
}
const postMatchRecords = (() => {
  const doc = readJson("post-match-reports.json", {});
  return Array.isArray(doc.records) ? doc.records : [];
})();
const superLigTeamNames = new Set(
  teams.filter((team) => team.isCurrentSuperLigTeam !== false).map((team) => String(team.name || "").toLowerCase())
);

/**
 * TÜRK FUTBOLU ÖNCE.
 *
 * FutbolRadar'ın uzmanlık alanı Türk futbolu; İngilizce sürüm bunun genel
 * bir dünya futbolu sitesine dönüştüğü yer değil. Sıralama bu yüzden önce
 * Süper Lig'i, sonra Türk kulüplerinin Avrupa maçlarını, sonra kalanları
 * getirir. Aynı grup içinde başlama saatine göre sıralanır.
 */
function isSuperLig(match) {
  return String(match.league || "").toLowerCase().includes("süper lig") ||
    String(match.league || "").toLowerCase().includes("super lig") ||
    String(match.competitionId || "") === "super-lig";
}

function hasTurkishClub(match) {
  return superLigTeamNames.has(String(match.homeTeam || "").toLowerCase()) ||
    superLigTeamNames.has(String(match.awayTeam || "").toLowerCase());
}

function turkishPriority(match) {
  if (isSuperLig(match)) return 0;
  if (hasTurkishClub(match)) return 1;
  return 2;
}

function byTurkishThenKickoff(left, right) {
  const priority = turkishPriority(left) - turkishPriority(right);
  if (priority !== 0) return priority;
  return String(left.kickoff || "").localeCompare(String(right.kickoff || ""));
}

function todayInIstanbul() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

const TODAY = todayInIstanbul();

/**
 * Günün maçları — SIRA TÜRKÇE TARAFLA AYNI.
 *
 * Eskiden yalnızca "Türk kulübü önce, sonra saat" kuralı vardı: Süper Lig ve
 * Türk kulüpleri doğru yerdeydi ama gerisi saate göre diziliyordu, yani
 * Şampiyonlar Ligi maçı bir alt lig hazırlık maçının arkasında kalabiliyordu.
 * Kural artık tek yerde (services/matchProgram.js) ve iki dil de aynı
 * listeyi aynı sırada gösteriyor.
 */
function matchesOnDay(day) {
  // Use the same merged, source-checked pool as the Turkish program, so a
  // verified editorial record can be shown while the calendar is rebuilding.
  const list = programMatches().filter((match) => istanbulDay(match.kickoff) === day);
  return orderMatchProgram(withRelevance(list));
}

function upcomingMatches(limit) {
  return calendarMatches
    .filter((match) => istanbulDay(match.kickoff) >= TODAY)
    .filter((match) => canonicalStatus(match.status) === "SCHEDULED")
    .sort(byTurkishThenKickoff)
    .slice(0, limit);
}

function finishedMatches(limit) {
  const pool = [...curatedMatches, ...calendarMatches]
    .filter((match) => canonicalStatus(match.status) === "FINISHED")
    .filter((match) => match.score && match.score.home !== null && match.score.home !== undefined)
    .filter((match) => hasTurkishClub(match) || isSuperLig(match));
  const seen = new Set();
  const unique = [];
  for (const match of pool.sort((left, right) => String(right.kickoff || "").localeCompare(String(left.kickoff || "")))) {
    const key = `${match.homeTeam}|${match.awayTeam}|${istanbulDay(match.kickoff)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(match);
  }
  return unique.slice(0, limit);
}

// ── Parçacıklar ─────────────────────────────────────────────────────────────

/**
 * MAÇ KARTI — TÜRKÇE SAYFALARLA AYNI BİLEŞEN.
 *
 * İşaretleme scripts/lib/matchCards.mjs'de, BİR KEZ. Türkçe üretici
 * (prerender-core-pages.mjs) ile bu dosya aynı şablonu çağırır; kart
 * tasarımı iki dilde ayrışamaz. Buradaki iş yalnızca durum etiketini
 * İngilizce hesaplamak.
 *
 * Skor yalnızca sağlayıcı gerçekten skor verdiyse yazılır. "Live" ibaresi
 * ise `liveVerdict` onaylamadan basılmaz: başlama saati geçmiş ama
 * doğrulanmış canlı verisi olmayan bir maçı canlı göstermek, sitenin en
 * temel iddiasını (skorun doğruluğu) çürütürdü.
 */
function fixtureCard(match) {
  const state = canonicalStatus(match.status);
  const verdict = liveVerdict(match);
  const live = Boolean(verdict && verdict.live);
  // Saat, skor ve durum metni tek faz kararından gelir (services/matchStatus.js
  // #cardPhase): TBD / ertelenmiş / yarıda kalmış / saati geçmiş maç saat
  // olarak "04:05" yazmaz, nihai değilse skor basılmaz.
  const phase = cardPhase(match, { locale: "en" });
  const hasScore = phase.showScore && match.score && match.score.home !== null && match.score.home !== undefined &&
    match.score.away !== null && match.score.away !== undefined;
  const stateLabel = phase.paused
    ? phase.label
    : live
      ? `${label("status.LIVE")}${Number.isFinite(Number(match.minute)) ? ` ${match.minute}'` : ""}`
      : phase.phase === "upcoming"
        ? formatTime(match.kickoff, LOCALE)
        : phase.phase === "final"
          ? label("card.fullTimeShort")
          : phase.label || statusLabelFor(state, LOCALE);

  return sharedFixtureCard({
    locale: LOCALE,
    league: competitionLabel(match.league, LOCALE),
    live: live && !phase.paused,
    stateClass: live && !phase.paused ? "is-live" : phase.phase === "final" ? "is-final" : "",
    stateLabel,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    homeScore: hasScore ? Number(match.score.home) : null,
    awayScore: hasScore ? Number(match.score.away) : null,
    formHtml: "",
    actionHref: enMatchHref(match),
    broadcast: cardBroadcastLabel(match, LOCALE),
    withMatchClick: false
  });
}

const teamInitials = fixtureTeamInitials;
const leagueMark = leagueMarkHtml;

function matchList(list, emptyKey = "common.noData") {
  if (!list.length) return `<p class="muted-copy">${escapeHtml(label(emptyKey))}</p>`;
  return `<div class="matches-grid">${list.map(fixtureCard).join("\n")}</div>`;
}

/** Ortak bileşenin ince sarmalayıcısı: pozisyonel argümanları korur. */
function sectionHead(kicker, titleId, title, lead, linkHref, linkText) {
  return sharedSectionHead({ locale: LOCALE, kicker, titleId, title, lead, linkHref, linkText });
}

/**
 * ANA SAYFA "STANDINGS" SEKMELİ WIDGET'I (EN) — TR ana sayfasıyla (bkz.
 * `prerender-core-pages.mjs#staticStandingsTabsSection`) AYNI paylaşılan
 * fonksiyonu çağırır, yalnızca `locale: "en"` ve İngilizce sekme sırası
 * (`EN_TAB_ORDER`, `scripts/lib/standingsCatalog.mjs`) farklıdır. Bu sayfa
 * `en/` klasöründe yaşadığı için `base: "./"` hedef sayfalarla (ör.
 * `en/premier-league-standings.html`) aynı klasörü işaret eder.
 */
function standingsTabsSection() {
  return `<section class="container section standings-tabs-section" id="en-standings-tabs" aria-labelledby="en-standings-tabs-title">
        ${sectionHead("9 Competitions", "en-standings-tabs-title", "Standings", "Süper Lig, the major European leagues and UEFA competitions — current tables in one place.", "", "")}
        <div class="standings-tabs">${renderStandingsTabsInner("en", "./", { tabOrder: "tr" })}</div>
      </section>`;
}

/**
 * Kaydırmalı bölümlerin başlığı (.section-head-actions + .slider-nav).
 * Türkçe ana sayfada oyuncu radarı ve trend takımlar bu başlığı kullanıyor;
 * ortak `sectionHead` bileşeni eylem grubunu taşımadığı için burada yazılır.
 */
function sliderSectionHead({ kicker, titleId, title, lead, prevLabel, nextLabel, linkHref, linkText }) {
  return `<div class="section-head"><div class="section-title"><span class="section-kicker">${escapeHtml(kicker)}</span>` +
    `<h2 id="${escapeHtml(titleId)}">${escapeHtml(title)}</h2>${lead ? `<p>${escapeHtml(lead)}</p>` : ""}</div>` +
    `<div class="section-head-actions"><span class="slider-nav">` +
    `<button type="button" data-slider-prev aria-label="${escapeHtml(prevLabel)}">&lsaquo;</button>` +
    `<button type="button" data-slider-next aria-label="${escapeHtml(nextLabel)}">&rsaquo;</button>` +
    `</span><a class="section-link" href="${escapeHtml(linkHref)}">${escapeHtml(linkText)}</a></div></div>`;
}

function formDots(team) {
  return formDotsHtml(team.form, LOCALE);
}

function standingsTable(rows) {
  const played = rows.reduce((sum, team) => sum + Number(team.played || 0), 0);
  const note = played > 0 ? "" : `<p class="muted-copy">${escapeHtml(label("standings.preseason"))}</p>`;
  const head = ["standings.rank", "standings.team", "standings.played", "standings.won", "standings.drawn",
    "standings.lost", "standings.goalsFor", "standings.goalsAgainst", "standings.goalDifference", "standings.points"]
    .map((key) => `<th scope="col">${escapeHtml(label(key))}</th>`).join("");

  const body = rows.map((team) => `<tr>
              <td>${escapeHtml(team.rank ?? "")}</td>
              <th scope="row">${escapeHtml(team.name || "")}</th>
              <td>${escapeHtml(team.played ?? 0)}</td>
              <td>${escapeHtml(team.won ?? 0)}</td>
              <td>${escapeHtml(team.drawn ?? 0)}</td>
              <td>${escapeHtml(team.lost ?? 0)}</td>
              <td>${escapeHtml(team.goalsFor ?? 0)}</td>
              <td>${escapeHtml(team.goalsAgainst ?? 0)}</td>
              <td>${escapeHtml(team.goalDifference ?? 0)}</td>
              <td><b>${escapeHtml(team.points ?? 0)}</b></td>
            </tr>`).join("");

  return `${note}<div class="standings-table-wrap"><table class="en-table">
          <caption class="sr-only">Trendyol Süper Lig standings</caption>
          <thead><tr>${head}</tr></thead>
          <tbody>${body}</tbody>
        </table></div>`;
}

function sortedStandings() {
  return teams
    .filter((team) => team.isCurrentSuperLigTeam !== false)
    .slice()
    .sort((left, right) => Number(left.rank || 99) - Number(right.rank || 99));
}

function sectionLinks() {
  return `<section class="trend-section" aria-labelledby="en-sections-title">
        <div class="section-head"><div class="section-title"><span class="section-kicker">FutbolRadar</span><h2 id="en-sections-title">Explore FutbolRadar in English</h2></div></div>
        <div class="trend-link-grid">
          <a href="./todays-matches.html"><span>Fixtures</span><strong>Today's Matches</strong><p>Every match played today, kick-off times in Türkiye time.</p></a>
          <a href="./live-football-scores.html"><span>Live</span><strong>Live Scores</strong><p>Match states and scores, only shown as live once verified.</p></a>
          <a href="./standings.html"><span>Table</span><strong>Süper Lig Standings</strong><p>The full Trendyol Süper Lig table.</p></a>
          <a href="./analysis.html"><span>Results</span><strong>Match Analysis</strong><p>Verified results for Turkish clubs at home and in Europe.</p></a>
          <a href="./teams.html"><span>Clubs</span><strong>Süper Lig Teams</strong><p>All 18 clubs with league position and form.</p></a>
        </div>
      </section>`;
}

// ── Sayfa iskeleti ──────────────────────────────────────────────────────────

/**
 * hreflang ÇİFTİ HER İKİ YÖNDE DE YAZILIR.
 *
 * Google alternate ilişkisini yalnızca karşılıklıysa kabul eder: İngilizce
 * sayfa Türkçeyi gösterip Türkçe sayfa İngilizceyi göstermezse ilişki tamamen
 * yok sayılır. Türkçe taraftaki karşılık `scripts/inject-hreflang.mjs` ile
 * yazılıyor; ikisi de aynı rota eşlemesini (services/i18n.js) okuyor.
 *
 * canonical HER DİLİN KENDİ URL'İDİR. İngilizce sayfanın canonical'ını
 * Türkçe sayfaya vermek, İngilizce sürümü indeksten silmek demek olurdu.
 */
function pageShell({ routeKey, trPath, enPath, heroKicker, heroTitle, heroLead, heroMeta, body, schema, bare, liveTicker, stickyWidget }) {
  const meta = routeMeta(routeKey, LOCALE);
  const canonical = absoluteUrl(enPath);
  const trUrl = absoluteUrl(trPath);
  const altHref = trPath;

  // `bare`: gövde kendi hero'sunu ve tam genişlik bölümlerini çiziyor
  // (ana sayfa, Türkçe ana sayfayla aynı `.container hero` + `.container
  // section` düzenini kullanır). Standart kabuk hero'su o durumda çizilmez
  // ve gövde `main.container` içine hapsedilmez.
  const main = bare
    ? `<main class="home-main">
      <section class="container favourite-team" data-favourite-team data-placeholder aria-hidden="true"></section>
      <section class="container now-football" data-now-football data-placeholder aria-hidden="true"></section>
${body}
      <section class="container source-strip" aria-label="Data information">
        <div><span>Time zone</span><b>${escapeHtml(label("common.timezoneNote"))}</b></div>
        <div><span>Data policy</span><b>Compiled from official sources — never generated.</b></div>
      </section>
    </main>`
    : `<main class="container">
      <section class="hero">
        <div class="hero-row">
          <div>
            <span class="eyebrow">${escapeHtml(heroKicker)}</span>
            <h1>${escapeHtml(heroTitle)}</h1>
            <p class="lead">${escapeHtml(heroLead)}</p>
          </div>
          ${heroMeta ? `<span class="hero-meta">${escapeHtml(heroMeta)}</span>` : ""}
        </div>
      </section>
${body}
      <section class="source-strip" aria-label="Data information">
        <div><span>Time zone</span><b>${escapeHtml(label("common.timezoneNote"))}</b></div>
        <div><span>Data policy</span><b>Compiled from official sources — never generated.</b></div>
      </section>
      ${["topScorers", "topAssists", "statsHub"].includes(routeKey) ? pageShareHtml({ url: canonical, title: heroTitle, locale: "en" }) : ""}
    </main>`;

  return `<!doctype html>
<html lang="${htmlLang(LOCALE)}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(meta.title)}</title>
    <meta name="description" content="${escapeHtml(meta.description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <link rel="alternate" hreflang="${hreflangOf("en")}" href="${escapeHtml(canonical)}" />
    <link rel="alternate" hreflang="${hreflangOf("tr")}" href="${escapeHtml(trUrl)}" />
    <link rel="alternate" hreflang="x-default" href="${escapeHtml(trUrl)}" />
    <meta name="robots" content="${routeKey === "matchDetail" ? ROBOTS_NOINDEX_FOLLOW : ROBOTS_INDEX}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="${ogLocale(LOCALE)}" />
    <meta property="og:locale:alternate" content="${ogLocale("tr")}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${escapeHtml(meta.title)}" />
    <meta property="og:description" content="${escapeHtml(meta.description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${DOMAIN}/assets/og-image.png" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(meta.title)}" />
    <meta name="twitter:description" content="${escapeHtml(meta.description)}" />
    <meta name="twitter:image" content="${DOMAIN}/assets/og-image.png" />
    <link rel="icon" href="${BASE}favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="${BASE}site.webmanifest" />
    <link rel="stylesheet" href="${BASE}page.css" />
    <script type="application/ld+json">${JSON.stringify(schema)}</script>
  </head>
  <body class="${bare ? "home-page" : "subpage"}">
    ${siteHeader({ base: BASE, locale: LOCALE, altHref })}${liveTicker ? `\n    ${liveScoresTicker()}` : ""}
    ${main}
    ${siteFooter({ base: BASE, locale: LOCALE })}
    ${stickyWidget || ""}
    <script src="${BASE}site.js" defer></script>
    <script src="/en-live-scores.js" defer></script>
  </body>
</html>
`;
}

function schemaFor(routeKey, enPath, type, extra = {}) {
  const meta = routeMeta(routeKey, LOCALE);
  const url = absoluteUrl(enPath);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": type,
        "@id": url,
        url,
        name: meta.title,
        description: meta.description,
        inLanguage: "en",
        isPartOf: { "@type": "WebSite", name: "FutbolRadar", url: `${DOMAIN}/` },
        ...extra
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: label("breadcrumb.home"), item: absoluteUrl("en/index.html") },
          ...(routeKey === "home" ? [] : [{ "@type": "ListItem", position: 2, name: meta.title.split(" | ")[0], item: url }])
        ]
      }
    ]
  };
}

// ── Sayfalar ────────────────────────────────────────────────────────────────

const todaysMatches = matchesOnDay(TODAY);
const standings = sortedStandings();
const todayLabel = `${formatWeekday(`${TODAY}T12:00:00+03:00`, LOCALE)}, ${formatDate(`${TODAY}T12:00:00+03:00`, LOCALE)}`;

// ── Ana sayfa bölümleri — Türkçe ana sayfayla AYNI SIRA, AYNI SINIFLAR ─────
//
// Türkçe ana sayfanın bölüm sırası (prerender-core-pages.mjs):
//   hero → köşe yazıları → günün başlıkları → bugünün maçları → son maç
//   raporu → son raporlar → oyuncu radarı → trend takımlar → hızlı gezinme
//   → transfer radarı → haber akışı → arşiv → kaynak şeridi
//
// Köşe yazıları, günün başlıkları, haber akışı ve arşiv girişleri BİLEREK
// çizilmiyor: dördü de Türkçe editoryal içerik taşıyor ve İngilizce sayfada
// Türkçe paragraf gösterilmez, makine çevirisi de yapılmaz. Geri kalan her
// bölüm aynı sınıflarla, aynı sırada, aynı veriden çiziliyor.

/** app.js'teki `normalizeSearchText` ile aynı iş: aksan ve büyük harf nötr. */
function foldText(value) {
  return String(value === undefined || value === null ? "" : value)
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ç/g, "c")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .trim();
}

/**
 * Kulüp adı ÇEVRİLMEZ — "Fiorentina" her dilde Fiorentina'dır. Çevrilen tek
 * şey kulüp OLMAYAN yer tutucu: kadrosuz oyuncu için veri "Serbest oyuncu"
 * yazıyor ve bu bir isim değil, bir durum. Oyuncu ve kadro yüzeyleri
 * bunu kullanır.
 */
function clubLabelEn(value) {
  const name = String(value || "").trim();
  return foldText(name) === "serbest oyuncu" ? "Free agent" : name;
}

/**
 * CANLI SKORLAR BANDI - IKINCI BANT, INGILIZCE TARAFTA DA.
 *
 * Turkce ana sayfada bandin kabugu index.html icinde duruyor ve icini
 * app.js (LiveScoresTicker) dolduruyor. app.js Ingilizce sayfalara
 * yuklenmiyor - yuklenseydi bandin butun etiketleri Turkce basilirdi.
 * Statik kabuk yine burada basilir (JS'siz de skor gorunur) ama
 * `live:true` kancasi `en-live-scores.js`'in `?live=all` ile tazelemesi
 * icindir. Takim/lig adlari dilden bagimsizdir.
 *
 * Secim ve siralama SERVISTEN gelir (services/liveScoresTicker.js) -
 * Turkce on derleme de ayni fonksiyonu kullanir.
 */
function liveScoresTickerRecords() {
  return selectLiveTickerRecords(programMatches());
}

/**
 * Isaretleme scripts/lib/liveScoresTicker.mjs te - Turkce on derleme ve bu
 * uretici ayni fonksiyondan cizer.
 *
 * keepEmpty: canli mac yoksa bant kaybolmaz, no live matches mesajiyla
 * kalir. Ana sayfanin sabit bir parcasi oldugu icin kaybolmasi duzeni
 * oynatirdi.
 */
function liveScoresTicker() {
  return liveTickerBlock(liveScoresTickerRecords(), { locale: "en", keepEmpty: true, base: BASE, live: true });
}

/**
 * SAYAÇ ŞERİDİ — sıfır olan sayaç çizilmez (services/homeQuickStats.js kuralı).
 * Şeridin kendisi Türkçe etiketlerle ve Türkçe hedeflerle tanımlı olduğu için
 * İngilizce karşılığı burada, AYNI kuralla yazılır.
 */
function quickStatsStrip(counts) {
  const defs = [
    { key: "live", label: "Live", href: "./live-football-scores.html", modifier: "is-live", valueClass: "live-number" },
    { key: "upcoming", label: "Upcoming", href: "./todays-matches.html", modifier: "", valueClass: "" },
    { key: "finished", label: "Finished", href: "./todays-matches.html", modifier: "", valueClass: "" },
    { key: "analysisReady", label: "Analysis ready", href: "./analysis.html", modifier: "is-ready", valueClass: "" },
    { key: "total", label: "Total", href: "./todays-matches.html", modifier: "", valueClass: "" }
  ];
  const cells = defs
    .map((def) => ({ ...def, value: Math.floor(Number(counts[def.key]) || 0) }))
    .filter((stat) => stat.value > 0)
    .map((stat) => `<a class="quick-stat${stat.modifier ? ` ${stat.modifier}` : ""}" href="${stat.href}">` +
      `<span>${escapeHtml(stat.label)}</span><b${stat.valueClass ? ` class="${stat.valueClass}"` : ""}>${stat.value}</b></a>`)
    .join("");
  return cells ? `<div class="quick-stats" aria-label="Today's match summary">${cells}</div>` : "";
}

/**
 * ÖNE ÇIKAN MAÇ KARUSELİ — Türkçe hero ile AYNI seçim, AYNI sıra.
 *
 * Hangi maçın hangi sırada döneceğine `services/featuredMatchSelector.js`
 * karar veriyor; burada yalnızca kartın metni İngilizce yazılır. Seçim
 * kuralını kopyalamak, iki dilin ana sayfasında farklı maçları öne çıkarmak
 * demek olurdu.
 */
const FEATURED_REASON_EN = {
  "turkish-live": "Turkish club live now",
  "turkish-in-progress": "Turkish club match in progress",
  "turkish-upcoming": "Next Turkish club match today",
  "turkish-played": "Last Turkish club match played today",
  "turkish-next": "No Turkish club match today; next fixture",
  "major-live": "Major club live now",
  live: "Live match",
  "in-progress": "Match in progress",
  upcoming: "Kicking off today",
  played: "Played today",
  "next-fixture": "No match today; next fixture in the calendar",
  empty: "No verified match to show"
};

function featuredCarousel() {
  const pool = programMatches();
  const selections = selectFeaturedMatches(pool, { today: TODAY }).filter((entry) => entry && entry.match);

  const todayList = pool.filter((match) => istanbulDay(match.kickoff || match.date) === TODAY);
  const liveCount = todayList.filter((match) => {
    const verdict = liveVerdict(match);
    return Boolean(verdict && verdict.live);
  }).length;
  const finishedCount = todayList.filter((match) => canonicalStatus(match.status) === "FINISHED").length;
  const upcomingCount = todayList.filter((match) => canonicalStatus(match.status) === "SCHEDULED").length;
  const reportIds = new Set(postMatchRecords
    .filter((record) => record && record.analysisStatus !== "failed")
    .map((record) => String(record.matchId || "")));
  const analysisReady = todayList.filter((match) => reportIds.has(String(match.id || ""))).length;
  const stats = quickStatsStrip({
    live: liveCount,
    upcoming: upcomingCount,
    finished: finishedCount,
    analysisReady,
    total: todayList.length
  });

  if (!selections.length) {
    return `<div class="featured-carousel is-compact-mode" data-featured-carousel data-featured-interval="10000" data-featured-count="1" aria-roledescription="carousel" aria-label="Featured matches">
      <div class="featured-carousel-viewport"><div class="featured-carousel-slide is-active" data-featured-slide="0" role="group" aria-roledescription="slide" aria-label="1 / 1">
      <div class="featured-fixture">
      <div class="featured-fixture-head"><span class="featured-fixture-league">Live score board</span><span>No headline match right now</span></div>
      <div class="home-match-command-empty"><strong>No featured match at the moment.</strong><span>Live scores and today's full schedule are one tap away.</span></div>
      <div class="home-match-command-actions featured-match-actions"><a class="button primary" href="./live-football-scores.html">${escapeHtml(t("nav.liveScores", LOCALE))}</a><a class="button secondary" href="./todays-matches.html">${escapeHtml(t("nav.todayMatches", LOCALE))}</a></div>
    </div></div></div>
    </div>${stats}`;
  }

  const side = (name) => `<div class="featured-fixture-team">
        <span class="fixture-row-fallback" aria-hidden="true">${escapeHtml(teamInitials(name))}</span>
        <strong>${escapeHtml(name)}</strong>
      </div>`;

  const card = (entry) => {
    const match = entry.match;
    const state = canonicalStatus(match.status);
    // TÜRKÇE ANA SAYFAYLA AYNI KAPI (services/matchStatus.js#liveVerdict).
    // Rozet ham `status` üzerinden türetiliyordu: tazelik kapısından düşmüş
    // bir kayıt İngilizce ana sayfaya "Live 61'" diye basılıyordu. İki dilin
    // canlılık kararı ayrışamaz.
    const live = Boolean(liveVerdict(match).live);
    const hasScore = match.score && match.score.home !== null && match.score.home !== undefined &&
      match.score.away !== null && match.score.away !== undefined;
    const headline = hasScore
      ? `${match.score.home} - ${match.score.away}`
      : (formatTime(match.kickoff, LOCALE) || match.time || "—");
    const stateLabel = state === "FINISHED"
      ? label("card.fullTimeShort")
      : live
        ? `${label("status.LIVE")}${Number.isFinite(Number(match.minute)) ? ` ${match.minute}'` : ""}`
        : label("common.kickoff");
    const dateLabel = istanbulDay(match.kickoff || match.date) === TODAY ? "Today" : formatDate(match.kickoff, LOCALE);
    const competition = competitionLabel(match.league, LOCALE);
    const reasonLabel = FEATURED_REASON_EN[entry.reason] || entry.reason;

    return `<div class="featured-fixture${live ? " is-live" : ""}" data-featured-reason="${escapeHtml(entry.reason)}" data-featured-turkish="${entry.turkish ? "true" : "false"}" data-featured-reason-label="${escapeHtml(reasonLabel)}" data-kickoff="${escapeHtml(match.kickoff || "")}">
      <div class="featured-fixture-head"><span class="featured-fixture-league">${leagueMark(competition)}${escapeHtml(competition)}</span><span>${escapeHtml(`${dateLabel} · ${venueLabel(match.venue, LOCALE) || "Venue to be confirmed"}`)}</span></div>
      <div class="featured-fixture-board">
        ${side(match.homeTeam)}
        <div class="featured-fixture-score"><b>${escapeHtml(headline)}</b><span>${escapeHtml(stateLabel)}</span></div>
        ${side(match.awayTeam)}
      </div>
      <div class="home-match-command-actions featured-match-actions"><a class="button primary" href="${escapeHtml(enMatchHref(match))}">Match analysis</a><a class="button secondary" href="./todays-matches.html">${escapeHtml(t("nav.todayMatches", LOCALE))}</a></div>
    </div>`;
  };

  const slides = selections.map((entry, index) =>
    `<div class="featured-carousel-slide${index === 0 ? " is-active" : ""}" data-featured-slide="${index}" data-featured-match="${escapeHtml(String(entry.match.id || ""))}" role="group" aria-roledescription="slide" aria-label="${index + 1} / ${selections.length}"${index === 0 ? "" : " hidden"}>${card(entry)}</div>`).join("");

  // Tek maç varsa dönecek bir şey yok; gezinme çizilmez (Türkçe tarafla aynı).
  const nav = selections.length < 2 ? "" : `<div class="featured-carousel-nav">
      <button type="button" class="featured-carousel-arrow" data-featured-prev aria-label="Previous match"><span aria-hidden="true">&lsaquo;</span></button>
      <div class="featured-carousel-dots" role="tablist" aria-label="Featured matches">${selections.map((entry, index) =>
    `<button type="button" class="featured-carousel-dot${index === 0 ? " is-active" : ""}" data-featured-go="${index}" role="tab" aria-selected="${index === 0 ? "true" : "false"}" aria-label="${escapeHtml(`${entry.match.homeTeam || "?"} - ${entry.match.awayTeam || "?"}`)}"><span aria-hidden="true"></span></button>`).join("")}</div>
      <button type="button" class="featured-carousel-arrow" data-featured-next aria-label="Next match"><span aria-hidden="true">&rsaquo;</span></button>
      <button type="button" class="featured-carousel-arrow featured-carousel-pause" data-featured-pause aria-pressed="false" aria-label="Pause automatic rotation"><span class="featured-carousel-pause-icon" aria-hidden="true"></span></button>
    </div>`;

  // Türkçe ana sayfayla aynı damga: statik "Live" rozeti derleme anını
  // taşır ve istemci ömrü dolmuş rozeti söker.
  return `<div class="featured-carousel" data-featured-carousel data-live-rendered-at="${escapeHtml(new Date().toISOString())}" data-featured-interval="10000" data-featured-count="${selections.length}" aria-roledescription="carousel" aria-label="Featured matches">
      <div class="featured-carousel-viewport">${slides}</div>
      ${nav}
    </div>${stats}`;
}

/** Hero: Türkçe #hero-canli-skor ile aynı yapı — sol metin + öne çıkan maç. */
function heroSection() {
  return `<section class="container hero" id="hero-canli-skor">
          <div>
            <span class="eyebrow"><i class="live-pulse" aria-hidden="true"></i> Live match centre</span>
            <h1><span>Live scores.</span><span>Match centre.</span></h1>
            <p class="hero-value-prop">Anyone can give you the score; we tell you why the match ended that way.</p>
            <p class="hero-copy">Turkish football first: the Trendyol Süper Lig, plus Galatasaray, Fenerbahçe, Beşiktaş and Trabzonspor in Europe. Every number comes from verified data — nothing is invented.</p>
            <div class="hero-actions">
              <a class="button primary" href="./live-football-scores.html">${escapeHtml(t("nav.liveScores", LOCALE))}</a>
              <a class="button secondary" href="./todays-matches.html">${escapeHtml(t("nav.todayMatches", LOCALE))}</a>
            </div>
          </div>
          <div class="hero-featured" id="featured-radar-match" aria-label="Today's match centre summary">
            ${featuredCarousel()}
          </div>
        </section>`;
}

/**
 * KÖŞE YAZILARI — Türkçe .section-columns ile aynı kart ızgarası.
 *
 * TAMAMI İNGİLİZCE. Liste `publishedColumns(..., { locale: "en" })`ten
 * geliyor; İngilizcesi olmayan yazı listeye hiç girmiyor. Bu yüzden eski
 * "başlığı `lang="tr"` ile kaynak dilinde göster" dalı kaldırıldı: artık
 * hiçbir koşulda çalışmayacak bir dal, kartın Türkçe kalmasının tek yoluydu.
 */
function columnsSection() {
  const columns = englishColumnList()
    .sort((left, right) => String(right.date || "").localeCompare(String(left.date || "")))
    .slice(0, 3);
  if (!columns.length) return "";

  const cards = columns.map((column) => {
    const href = escapeHtml(`${BASE}${String(column.path || "").replace(/^\.?\//, "")}`);
    // Kategori rozeti servisten İngilizce geliyor ("Match commentary");
    // burada ayrıca biçimlendirilmiyor.
    const category = String(column.categoryLabel || "");
    const tags = (Array.isArray(column.tags) ? column.tags : []).slice(0, 3)
      .map((tag) => `<span class="column-tag">${escapeHtml(tag)}</span>`).join("");
    return `<article class="column-card" data-card="column">
      <div class="column-card-head">
        <span class="column-badge">${escapeHtml(column.badge || "Opinion")}</span>
        ${category ? `<span class="column-category">${escapeHtml(category)}</span>` : ""}
      </div>
      <h3><a href="${href}">${escapeHtml(column.title || "")}</a></h3>
      <p>${escapeHtml(column.excerpt || "")}</p>
      <div class="column-card-meta">
        <span class="column-author">${escapeHtml(column.author || "FutbolRadar")}</span>
        <time datetime="${escapeHtml(column.date || "")}">${escapeHtml(formatDate(column.date, LOCALE))}</time>
      </div>
      <div class="column-tags">${tags}</div>
      <div class="column-card-actions"><a class="column-card-detail" href="${href}">Read the column</a></div>
    </article>`;
  }).join("");

  return `<section class="container section section-columns" id="radar-yorumu" aria-labelledby="radar-yorumu-title">
          ${sectionHead("Radar Comment", "radar-yorumu-title", "Latest columns", "Personal assessments by our writers. This section is opinion; it is separate from the site's verified match data.", "./columns.html", "All columns")}
          <div class="column-grid column-grid-home">${cards}</div>
        </section>`;
}

/**
 * GÜNÜN ÜÇ BAŞLIĞI — Türkçe .section-daily-headlines ile aynı yapı.
 *
 * SIRA Türkçe tarafla aynı serviste hesaplanır (services/dailyHeadlines.js);
 * burada yalnızca metin İngilizce yeniden yazılır. Kanca Türkçe editoryal
 * cümleden değil, YAPISAL alanlardan kurulur: lig, saha, başlama saati,
 * skor. Kancası kurulamayan başlık — Türkçe taraftaki kuralın aynısı —
 * çizilmez.
 */
function dailyHeadlinesSection() {
  const pool = programMatches();
  const byId = new Map(pool.map((match) => [String(match.id || ""), match]));
  // Sıra Türkçe tarafla aynı serviste hesaplanır; ilgi puanı da aynı yerden.
  const ordered = buildDailyHeadlines(withRelevance(pool.filter(match => isHomeFixture(match))), { today: TODAY, reports: postMatchRecords });

  const cards = ordered.map((headline) => {
    const match = byId.get(String(headline.matchId || ""));
    if (!match) return "";
    const score = ["live", "finished"].includes(headline.state) ? scoreOf(match) : null;

    const kicker = headline.state === "live"
      ? label("status.LIVE")
      : headline.state === "finished"
        ? "Full time"
        : "Today";
    const title = score
      ? `${match.homeTeam} ${score.home}-${score.away} ${match.awayTeam}`
      : `${match.homeTeam} – ${match.awayTeam}`;

    const hookParts = [];
    if (headline.state === "upcoming") {
      const kickoff = formatTime(match.kickoff, LOCALE) || match.time || "";
      if (kickoff) hookParts.push(`${kickoff} (Türkiye time)`);
    }
    if (match.stage) hookParts.push(String(match.stage));
    else if (match.league) hookParts.push(competitionLabel(match.league, LOCALE));
    if (match.venue) hookParts.push(venueLabel(match.venue, LOCALE));
    const hook = hookParts.join(" · ");
    // Kancası olmayan başlık düşer — Türkçe taraftaki kuralın aynısı.
    if (!hook) return "";

    const href = headline.state === "live" ? "./live-football-scores.html" : "./todays-matches.html";
    return `<a class="daily-headline${headline.state === "live" ? " is-live" : ""}" href="${href}" data-headline-match="${escapeHtml(headline.matchId)}" data-headline-state="${escapeHtml(headline.state)}">
      <span class="daily-headline-index" aria-hidden="true"></span>
      <span class="daily-headline-body">
        <span class="daily-headline-kicker">${escapeHtml(kicker)}</span>
        <strong class="daily-headline-title">${escapeHtml(title)}</strong>
        <span class="daily-headline-hook">${escapeHtml(hook)}</span>
      </span>
    </a>`;
  }).filter(Boolean);

  if (!cards.length) return "";

  // Sıra numarası işaretlemede yazılıydı; kanca düşen başlıktan sonra
  // numaralar atlamasın diye çizilen kartlar üzerinden yeniden verilir.
  const numbered = cards.map((card, index) => card
    .replace('<span class="daily-headline-index" aria-hidden="true"></span>', `<span class="daily-headline-index" aria-hidden="true">${index + 1}</span>`)
    .replace('<a class="daily-headline', `<a data-headline-rank="${index + 1}" class="daily-headline`)).join("");

  return `<section class="container section section-daily-headlines" id="gunun-basliklari" aria-labelledby="gunun-basliklari-title">
          ${sectionHead("Today in brief", "gunun-basliklari-title", "Three headlines to start with", "Ordered by relevance: matches in play, then finished games, then today's schedule. Nothing unverified goes in here.", "./analysis.html", "All analysis")}
          <div class="daily-headlines">${numbered}</div>
        </section>`;
}

/**
 * BUGÜNÜN MAÇLARI — Türkçe #bugunun-maclari-preview ile aynı pencere.
 *
 * Türkçe tarafta ilk `MATCH_LIST_INITIAL` kart görünür, gerisi
 * `data-match-overflow` ile gizlenir ve altındaki düğme açar. Pencereyi
 * `app.js` çiziyor; o dosya İngilizce sayfalara yüklenmediği için burası
 * yalnızca ilk 12 kartı basıyordu — açılışta görünen sayı doğruydu ama
 * "Daha Fazla Göster" karşılığı hiç yoktu ve günün kalan maçları İngilizce
 * ana sayfada bulunamıyordu. Artık pencere derleme sırasında kuruluyor;
 * düğmeyi `site.js` çeviriyor (app.js yoksa).
 */
/**
 * TÜRKİYE KUPASI ŞERİDİ (EN ana sayfa). Veri yalnızca TFF kaydından
 * (data/turkiye-kupasi-tff.json); kanal yalnızca doğrulanmış kayıttan.
 * Bugün kupa maçı varsa bugünün maçları, yoksa güncel turun sıradaki
 * maçları, o da yoksa son sonuçlar. Her satır kalıcı EN maç sayfasına gider.
 */
function turkishCupSection() {
  let cup = null;
  try {
    cup = JSON.parse(fs.readFileSync(path.join(root, "data", "turkiye-kupasi-tff.json"), "utf8"));
  } catch {
    return "";
  }
  const cupPage = require("../services/turkishCupPage.js");
  const { broadcastChannel } = require("../services/broadcastSchedule.js");
  const ctx = cupPage.createCupContext(cup);
  const list = ctx.currentRoundMatches().slice().sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  if (!list.length || !fs.existsSync(path.join(root, "en", "turkish-cup.html"))) return "";
  const byTff = new Map(seoRegistryPages.filter((entry) => entry.providerIds && entry.providerIds.tff).map((entry) => [String(entry.providerIds.tff), entry]));
  const today = list.filter((match) => cupPage.istanbulDay(match.kickoff) === TODAY);
  const upcoming = list.filter((match) => !match.score && cupPage.istanbulDay(match.kickoff) > TODAY);
  const recent = list.filter((match) => match.score).reverse();
  const [heading, rows] = today.length
    ? ["Turkish Cup today", today]
    : upcoming.length ? ["Next Turkish Cup matches", upcoming.slice(0, 8)] : ["Latest Turkish Cup results", recent.slice(0, 8)];
  const roundName = cupPage.roundNameEn(ctx.currentRound);
  const items = rows.map((match) => {
    const entry = byTff.get(String(match.tffMatchId));
    const channel = broadcastChannel({ homeTeam: match.home.name, awayTeam: match.away.name, kickoff: match.kickoff, providerIds: {} });
    const when = match.score
      ? ctx.scoreLine(match)
      : `${today.length ? "" : `${cupPage.kickoffDateEn(match.kickoff, { weekday: false })}, `}${cupPage.kickoffTime(match.kickoff)}${channel ? ` · ${channel}` : ""}`;
    const text = `${match.home.name} vs ${match.away.name} — ${when}`;
    return `<li>${entry ? `<a href="./match/${escapeHtml(entry.enSlug)}">${escapeHtml(text)}</a>` : escapeHtml(text)}</li>`;
  }).join("");
  return `<section class="container section" id="turkish-cup" aria-labelledby="turkish-cup-title">
          ${sectionHead("Turkish Cup", "turkish-cup-title", heading, `Ziraat Turkish Cup ${roundName}: kick-off times in Türkiye time, confirmed TV channels and results from the TFF fixture list.`, "./turkish-cup.html", "All Turkish Cup fixtures")}
          <ul class="msp-link-list">${items}</ul>
        </section>`;
}

function todaySection() {
  const list = todaysMatches.filter(match => isHomeFixture(match));
  const remaining = list.filter((match) => !isSuperLig(match));
  const body = remaining.length
    ? remaining.map((match, index) => {
      const card = fixtureCard(match);
      // Fazlalık kartın damgası app.js'teki `markMatchOverflow` ile aynı:
      // aynı öznitelik, aynı `hidden`, aynı kapsam kuralı.
      return index < MATCH_LIST_INITIAL
        ? card
        : card.replace(/^(\s*)<article /, `$1<article data-match-overflow hidden `);
    }).join("\n")
    : `<p class="muted-copy">${escapeHtml(label("common.noMatchesToday"))}</p>`;

  const hiddenCount = Math.max(0, remaining.length - MATCH_LIST_INITIAL);
  // Ölü düğme yok: gizlenecek kart yoksa düğme hiç çizilmez.
  const moreRow = hiddenCount
    ? `<div class="match-more-row"><button class="match-more" type="button" data-match-more="today-matches" aria-expanded="false">` +
      `<span class="match-more-label" data-match-more-label="collapsed">Show more (+${hiddenCount} matches)</span>` +
      `<span class="match-more-label" data-match-more-label="expanded" hidden>Show less</span>` +
      `</button></div>`
    : "";

  // SÜPER LİG BUGÜN ŞERİDİ — Türkçe ana sayfayla AYNI bileşen
  // (scripts/lib/matchCards.mjs). EN sayfalarında maç başına ayrı bir
  // ayrıntı sayfası yok (aşağıdaki genel ızgara da aynı nedenle her
  // karta `./live-football-scores.html`e bağlanıyor); şerit de aynı kuralı izler.
  // Kalıcı EN maç sayfası varsa şerit satırı oraya gider; yoksa canlı skor.
  const superLigStrip = superLigTodayStripHtml(list, teams, LOCALE, {
    hrefFor: (match) => {
      const enPath = seoEnPathForMatch(match, seoRegistryPages);
      return enPath ? `../${enPath}` : "./live-football-scores.html";
    },
    cardFor: fixtureCard
  });

  return `<section class="container section section-matches" id="todays-matches-preview" aria-labelledby="today-title">
          ${sectionHead("Today's fixtures", "today-title", "Matches and live scores", "Follow matches in play and today's upcoming kick-offs. Completed matches remain in the results archive.", "./todays-matches.html", label("common.viewAll"))}
          <div data-daily-fixtures-en data-home-only>
          ${superLigStrip ? `<div class="superlig-strip" aria-label="Today's Süper Lig matches">${superLigStrip}</div>` : ""}
          <div class="matches-grid" data-match-list="today-matches">
${body}
          ${moreRow}
          </div>
          </div><script src="/daily-fixtures-en.js" defer></script>
        </section>`;
}

/**
 * GÜNÜN RADAR MAÇI — Türkçe .home-radar-matches karşılığı.
 * Türkçe tarafta bölüm `hidden` başlar ve istemci doldurur; İngilizce tarafta
 * dolduracak bir istemci yok, bu yüzden aynı kabuk aynı şekilde gizli durur:
 * iki sürümün işaretlemesi ayrışmasın, boş bir başlık da görünmesin.
 */
function radarMatchSection() {
  return `<section class="container section home-radar-matches" id="gunun-radar-maci" aria-labelledby="gunun-radar-maci-title" hidden>
          ${sectionHead("FutbolRadar analysis", "gunun-radar-maci-title", "Radar Match of the Day", "A rule-based pre-match read built from squad, form and data reliability.", "./todays-matches.html", "Open the match centre")}
          <div class="grid"></div>
        </section>`;
}

/**
 * OYUNCU RADARI — Türkçe .section-player-radar ile aynı kartlar.
 *
 * Kayıt aynı güvenilirlik kapısından geçer (services/cardCredibility.js) ve
 * alanlar HAM kayıttan değil `publicPlayerView`den okunur: Türkçe tarafta
 * gizlenen bir metrik İngilizce tarafta doğrulanmış gibi görünemez.
 */
function playerRadarSection() {
  const ranked = players.slice().sort((left, right) =>
    Number(right.overallRating || 0) - Number(left.overallRating || 0));
  const { kept } = filterPlayerCards(ranked, { trend: true, leagueTeams: fixtureTeamNames() });
  const shortlist = kept.slice(0, 3);

  const body = shortlist.length
    ? shortlist.map((player) => {
      const view = publicPlayerView(player);
      const age = player.computedAge || player.age;
      const rating = view.fields.overallRating || view.fields.aiRating || view.fields.rating;
      const minutes = view.fields.minutesPlayed ?? view.fields.minutes;
      const market = view.fields.marketValueEur !== undefined
        ? formatMarketValueEur(view.fields.marketValueEur)
        : (view.fields.marketValue || null);
      const club = view.fields.currentTeam || view.fields.team;
      const kicker = [club, player.position].filter(Boolean).join(" · ");
      const badge = rating ? `<strong class="big-value player-rating-badge">${escapeHtml(rating)}</strong>` : "";
      const metrics = [`<span>Age <b>${escapeHtml(age || label("common.noData"))}</b></span>`];
      if (minutes !== undefined && minutes !== null) metrics.push(`<span>Minutes <b>${escapeHtml(minutes)}</b></span>`);
      if (market) metrics.push(`<span>Market value <b>${escapeHtml(market)}</b></span>`);
      return `<article class="card player-detail-card" data-card="player" data-player="${escapeHtml(player.id)}"><div class="card-head"><div><span class="card-kicker">${escapeHtml(kicker)}</span><h2>${escapeHtml(player.name)}</h2></div>${badge}</div><div class="metric-grid compact">${metrics.join("")}</div><p>Profile metrics and transfer history are on the player page.</p><a class="detail-link" href="./player/${escapeHtml(playerUrls.slugFor(player.id))}.html">Open player profile</a></article>`;
    }).join("")
    : `<article class="card data-empty" data-card="empty-state"><strong>Waiting for data</strong><span>Trend player cards are only built from verified current-season records with a provider identity. This area fills in automatically once the squad sync delivers that data.</span></article>`;

  // Veri yoksa bölüm hiç basılmaz: ne kart ne kategori varken yalnızca
  // "Waiting for data" kutuları kalıyordu.
  const trendBlock = trendPlayerCategoriesBlock();
  if (!shortlist.length && !trendBlock) return "";
  return `<section class="container section section-player-radar" id="oyuncu-radar-preview" aria-labelledby="players-title" data-slider>
          ${sliderSectionHead({
    kicker: "Trending players",
    titleId: "players-title",
    title: "Players in form and on the rise",
    lead: "Discover the profiles standing out for rating, goal threat and creativity.",
    prevLabel: "Previous players",
    nextLabel: "Next players",
    linkHref: "./teams.html",
    linkText: "Open all clubs"
  })}
          <div class="slider-shell">
            <div class="slider-rail" id="player-radar-grid">${body}</div>
          </div>
          ${trendBlock ? `<div class="trend-category-shell" id="trend-player-categories">${trendBlock}</div>` : ""}
        </section>`;
}

/**
 * Trend oyuncu kategorileri — Türkçe ana sayfadaki sekmelerin İngilizcesi.
 * Aynı hesap (services/trendPlayerCategories.js), aynı güvenilirlik kapısı;
 * kart yalnızca İngilizce profil sayfası gerçekten üretilmişse basılır.
 * Ana sayfa kara listesi Türkçe tarafla aynı (Mauro Icardi).
 */
function trendPlayerCategoriesBlock() {
  const { kept } = filterPlayerCards(players.filter((player) => player && player.id !== "mauro-icardi"), {
    trend: true,
    leagueTeams: fixtureTeamNames()
  });
  let history = { rows: [] };
  try {
    history = JSON.parse(fs.readFileSync(path.join(root, "data", "player-match-history.json"), "utf8"));
  } catch (error) {
    console.warn(`[trend-categories:en] maç geçmişi okunamadı: ${error.message}`);
  }
  const result = computeTrendCategories({
    players: kept,
    history: history.rows || [],
    now: new Date(),
    hasProfile: (player) => fs.existsSync(path.join(root, playerUrls.enPlayerPagePath(player.id))),
    viewOptions: { leagueTeams: fixtureTeamNames() }
  });
  return renderTrendCategoryTabs(result, "en", (card) => `./player/${playerUrls.slugFor(card.id)}.html`);
}

/**
 * Trend takımlar — Türkçe .section-trend-teams ile aynı kartlar, aynı sayı.
 *
 * SÜZGEÇ YOK: seçim Türkçe taraftaki `trendTeamCards()` ile birebir aynı
 * olmalı. Buradaki eski `Number.isFinite(momentum)` koşulu, momentum alanı
 * henüz yazılmamış kulüpleri (Başakşehir, Konyaspor, Göztepe) eliyordu ve
 * İngilizce ana sayfa sekiz yerine beş kart gösteriyordu. Kartın momentum
 * değeri yoksa ortak bileşen zaten "–" basıyor; kaydı tümden düşürmek
 * "aynı bölüm, aynı sıra" sözünü bozuyordu.
 */
function trendTeamsSection() {
  const trending = teams
    .slice()
    .sort((left, right) => Number(right.momentum || 0) - Number(left.momentum || 0))
    .slice(0, 8);
  if (!trending.length) return "";
  const cards = trending.map((team) => sharedTrendCard({
    locale: LOCALE,
    id: team.id,
    name: team.name,
    leagueLabel: team.league,
    momentum: team.momentum,
    formDotsHtml: formDotsHtml(team.form, LOCALE),
    attack: team.attack,
    defense: team.defense,
    formScore: team.formScore,
    actionHref: "./team/" + teamSlug(team.name) + ".html"
  })).join("\n");
  return `<section class="container section section-trend-teams" id="trend-takimlar" aria-labelledby="trend-teams-title" data-slider>
          ${sliderSectionHead({
    kicker: "Trending teams",
    titleId: "trend-teams-title",
    title: "Teams on the rise",
    lead: "Recent form, attacking output and defensive balance.",
    prevLabel: "Previous teams",
    nextLabel: "Next teams",
    linkHref: "./teams.html",
    linkText: "All teams"
  })}
          <div class="slider-shell">
            <div class="slider-rail" id="home-trend-teams">
${cards}
            </div>
          </div>
        </section>`;
}


/**
 * HIZLI GEZİNME — Türkçe .home-statistics-entry ile aynı ızgara, aynı sekiz kutu.
 *
 * Önceki sürüm `.trend-link-grid` kullanıyordu (üç sütun yerine farklı bir
 * düzen, kutu başına fazladan açıklama paragrafı) ve yalnızca beş kutu
 * çiziyordu; iki ana sayfa yan yana konduğunda bu bölüm gözle görülür
 * biçimde ayrışıyordu. Artık işaretleme `.stats-route-grid`, sıra Türkçe
 * taraftaki sıra.
 *
 * Sekiz hedefin sekizinin de İngilizce karşılığı var (momentum, stats-hub,
 * top-scorers, player-comparisons, fixtures). İngilizce ana sayfa gövdesi
 * Türkçe sayfaya bağlanmaz; Türkçeye geçiş yalnızca dil düğmesinden.
 */
function quickNavSection() {
  const routes = [
    { kicker: "League", label: t("nav.standings", LOCALE), href: "./standings.html", tr: false },
    { kicker: "Form", label: "Momentum table", href: "./momentum.html", tr: false },
    { kicker: "Clubs", label: t("nav.teams", LOCALE), href: "./teams.html", tr: false },
    { kicker: "Stats", label: "Stats hub", href: "./stats-hub.html", tr: false },
    { kicker: "Goals", label: "Top scorers", href: "./top-scorers.html", tr: false },
    { kicker: "Compare", label: "Player comparisons", href: "./player-comparisons.html", tr: false },
    { kicker: "Fixtures", label: "Süper Lig fixtures", href: "./fixtures.html", tr: false },
    { kicker: "Analysis", label: t("nav.analysis", LOCALE), href: "./analysis.html", tr: false }
  ];
  const tiles = routes.map((route) =>
    `<a href="${escapeHtml(route.href)}"${route.tr ? ' hreflang="tr"' : ""}>` +
    `<span>${escapeHtml(route.kicker)}</span><strong>${escapeHtml(route.label)}${route.tr ? " (TR)" : ""}</strong></a>`).join("\n            ");

  return `<section class="container section home-statistics-entry" aria-labelledby="stats-home-title">
          ${sectionHead("Explore", "stats-home-title", "Find your way around FutbolRadar.", "Reach the most searched screens in one click.", null, "")}
          <div class="stats-route-grid">
            ${tiles}
          </div>
        </section>`;
}

/**
 * FUTBOL GÜNDEMİ — artık İngilizce akıştan beslenir.
 *
 * Kart başlığı, özeti ve bağlantısı İngilizcedir; `lang="tr"` işareti
 * taşımaz çünkü taşıyacak Türkçe metin yoktur. Liste birleşik havuzdan
 * geliyor: İngilizce kaynaklı haberler ve İngilizce sürümü olan Türkçe
 * kökenli haberler, tek sıralamada.
 */
function newsSection() {
  const items = englishNewsList.filter((item) => !isThinAutomatedNews(item)).slice(0, 3);
  if (!items.length) return "";
  const cards = items.map(englishNewsCard).join("");

  return `<section class="container section home-news" id="football-agenda" aria-labelledby="news-title">
          ${sectionHead("Football agenda", "news-title", "Match, fixture and transfer flow", "Written in English from English-language sources, with the original report linked on every story.", "./news.html", "All updates")}
          <div class="news-grid">${cards}</div>
        </section>`;
}

/** Sezon arşivi — Türkçe .section-archive ile aynı üç kart. */
function archiveSection() {
  // ARŞİV KUTUSU İNGİLİZCE ARŞİV SAYFASINA GİDER.
  //
  // Üç kartın üçü de doğrudan Türkçe `arsiv.html`e bağlanıyordu ve etiketleri
  // İngilizceydi: "Go to the seasons" yazan bir bağlantı okuyucuyu uyarısız
  // Türkçe bir sayfaya düşürüyordu. `en/archive.html` üretiliyor; okuyucu
  // önce orada kalır, Türkçe arşive geçmek isterse oradaki bağlantı "(TR)"
  // ekiyle açıkça işaretli.
  const archiveHref = `${BASE}en/archive.html`;
  return `<section class="container section section-archive" id="arsiv-girisi" aria-labelledby="archive-title">
          ${sectionHead("Season archive", "archive-title", "Past matches, squads and managerial spells", "Every season's recorded matches, team records, archived squads and sourced managerial history.", archiveHref, "Open the archive")}
          <div class="grid">
            <article class="card"><span class="card-kicker">Match archive</span><h3>Results season by season</h3><p>Every finished match is written to the season it belongs to, linked straight to its report where one exists.</p><a class="detail-link" href="${archiveHref}">Go to the seasons</a></article>
            <article class="card"><span class="card-kicker">Squad archive</span><h3>Squads of the season</h3><p>A squad is captured once per season and stays in the archive even if it is trimmed later.</p><a class="detail-link" href="${archiveHref}">See the squads</a></article>
            <article class="card"><span class="card-kicker">Managers</span><h3>Spell pages</h3><p>Start date, recorded match record and source credits. A record without a source produces no page.</p><a class="detail-link" href="${archiveHref}">Review the spells</a></article>
          </div>
        </section>`;
}

/**
 * TAHMİN ANKETİ — İKİ DİLDE BİREBİR AYNI ANKET.
 *
 * Türkçe ana sayfaya blok `scripts/inject-home-poll.mjs` ile basılıyor
 * (`index.html` elle tutulan bir kabuk); İngilizce ana sayfa üretilen bir
 * dosya olduğu için blok burada, her derlemede yeniden yazılıyor. İki
 * tarafta da kaynak AYNI: `scripts/lib/homePoll.mjs`. Metin ikinci kez
 * yazılmıyor, yalnızca `locale` değişiyor — ve oylar TEK havuzda toplanıyor
 * (aynı anket kimliği), çünkü dil başına ayrı havuz aynı soruya iki farklı
 * "topluluk kararı" üretirdi.
 */
function currentPollSelection() {
  return selectHomePoll({
    polls: readJson("home-polls.json", {}),
    teams: readJson("teams.json", []),
    matches: readJson("matches.json", [])
  });
}

/** Ana anket kutusu: canlı skor kahramanının hemen ardında. */
function homePollSection() {
  const selection = currentPollSelection();
  if (!selection.poll) return "";
  return homePollBlock(localizePoll(selection.poll, LOCALE), {
    locale: LOCALE,
    status: selection.status
  });
}

/** Sabit/yapışkan anket kutusu; görünürlüğü istemci yönetiyor. */
function pollStickySection() {
  const selection = currentPollSelection();
  if (!selection.poll) return "";
  return pollStickyWidgetHtml(localizePoll(selection.poll, LOCALE), {
    locale: LOCALE,
    status: selection.status
  });
}

function pollPromoSection(href) {
  const selection = currentPollSelection();
  if (!selection.poll) return "";
  return pollPromoCardHtml(localizePoll(selection.poll, LOCALE), {
    locale: LOCALE,
    status: selection.status,
    href
  });
}

/**
 * RESMÎ İLK 11 UYARISI — `data/official-lineup-alerts.json`den, kaynaklı.
 * services/matchSpecial.js'nin "muhtemel 11" katmanına karışmaz.
 *
 * Kayıt hiçbir süre damgası taşımadan sonsuza kadar basılıyordu (aynı
 * kusur prerender-core-pages.mjs'de de vardı, gerekçesi orada). Süresi
 * geçen uyarı KAYITTAN SİLİNMEZ, yalnızca bu sayfada basılmaz.
 *
 * Eşik iki üreticide birden yazılıydı ve tek taraflı değiştirilebiliyordu;
 * artık scripts/lib/matchCards.mjs'de ORTAK (gerekçesi de orada).
 */
function officialLineupAlertsSection() {
  const alerts = require("../data/official-lineup-alerts.json").records || [];
  const now = Date.now();
  return alerts
    .filter((alert) => !isLineupAlertStale(alert, now))
    .map((alert) => officialLineupAlertHtml(alert, LOCALE))
    .join("");
}

/**
 * LIVE MATCH PULSE — ANA SAYFA KARTININ KABUĞU (İNGİLİZCE YÜZEY).
 *
 * Türkçe ana sayfada aynı kabuk `index.html` içinde elle duruyor, çünkü o
 * dosya bir KAYNAK; İngilizce ana sayfa ise tamamen burada üretiliyor, bu
 * yüzden kabuk da burada basılıyor.
 *
 * İçi boş ve `hidden` doğar: "canlı maç var" iddiası derleme anında
 * doğrulanamaz. `radar-home-card.js` gerçekten oynanan bir maç bulduğunda
 * doldurup açar, maç bitince yeniden kapatır — canlı maç yokken ana
 * sayfada boşluk kalmaz.
 */
function radarHomeCardShell() {
  return `<section class="container rp-home" data-radar-home-card data-radar-locale="en" hidden aria-label="Live Match Pulse">
        <div data-radar-home-body></div>
      </section>
      <script src="${BASE}radar-pulse.js" defer></script>
      <script src="${BASE}radar-home-card.js" defer></script>`;
}


function emptyLeadersNote(title, note) {
  return `<article class="data-empty" data-card="empty"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(note)}</p></article>`;
}

function homeLeaderRow(rank, name, kicker, value, href, unit) {
  const nameHtml = href
    ? `<a class="leaders-name" href="${escapeHtml(href)}"><strong>${escapeHtml(name)}</strong>${kicker ? `<span>${escapeHtml(kicker)}</span>` : ""}</a>`
    : `<span class="leaders-name"><strong>${escapeHtml(name)}</strong>${kicker ? `<span>${escapeHtml(kicker)}</span>` : ""}</span>`;
  const valueHtml = value == null || value === ""
    ? ""
    : `<span class="leaders-value">${escapeHtml(String(value))}${unit ? `<small>${escapeHtml(unit)}</small>` : ""}</span>`;
  return `<li class="leaders-row" data-card="leader-player"><span class="leaders-rank">${rank}</span>${nameHtml}${valueHtml}</li>`;
}

function leadersListHtml(rows, emptyTitle, emptyNote) {
  if (!rows.length) return emptyLeadersNote(emptyTitle, emptyNote);
  return `<ol class="leaders-list">${rows.join("")}</ol>`;
}

/**
 * İNGİLİZCE ANA SAYFADA OYUNCU BAĞLANTISI — yalnızca İngilizce profil varsa.
 *
 * `playerCanonicalHref` TÜRKÇE kanonik yolu (`futbolcu/<slug>`) döndürür;
 * İngilizce sayfada `./` ile birleşince `/en/futbolcu/<slug>` olur ve bu
 * adres yoktur (kırık bağlantı — üretim kapısı `audit-interaction-routes`
 * derlemeyi durdurur). İngilizce profil `en/player/<slug>.html` altında ve
 * yalnızca yayın kapısından geçen oyuncular için üretilir; sayfa yoksa
 * bağlantı basılmaz, ad düz metin kalır (`leagueLeaderCell` ile aynı kural).
 */
function enHomePlayerHref(playerRef) {
  if (!playerRef) return "";
  const profile = playerUrls.enPlayerPagePath(playerRef);
  return fs.existsSync(path.join(process.cwd(), profile))
    ? `./player/${playerUrls.slugFor(playerRef)}.html`
    : "";
}

/**
 * SÜPER LIG LEADERS RAIL — same data as the Turkish homepage
 * (`data/league-leaders.json`, form players, team momentum). English chrome only.
 */
function leadersRailSection() {
  const scorers = (leagueLeaders.topScorers || []).slice(0, 5).map((row, index) =>
    homeLeaderRow(index + 1, row.name, row.team, row.goals, enHomePlayerHref(row.slug), "goals"));
  const assists = (leagueLeaders.topAssists || []).slice(0, 5).map((row, index) =>
    homeLeaderRow(index + 1, row.name, row.team, row.assists, enHomePlayerHref(row.slug), "assists"));
  const { kept: formPlayers } = filterPlayerCards(
    players.filter((player) => player && player.id !== "mauro-icardi"),
    { trend: true, leagueTeams: fixtureTeamNames() }
  );
  const formRows = formPlayers.slice(0, 5).map((player, index) =>
    homeLeaderRow(index + 1, player.name, [player.currentTeam || player.team, player.position].filter(Boolean).join(" · "), "", enHomePlayerHref(player.id), ""));
  const teamRows = teams
    .filter((team) => team && team.name && Number.isFinite(Number(team.momentum)))
    .sort((left, right) => Number(right.momentum || 0) - Number(left.momentum || 0))
    .slice(0, 5)
    .map((team, index) => homeLeaderRow(index + 1, team.name, "Form", team.momentum, `./team/${teamSlug(team.name)}.html`, ""));

  const panel = (id, labelId, body, moreHref, moreLabel) =>
    `<section class="leaders-tabs__panel" id="${id}" role="tabpanel" aria-labelledby="${labelId}">
                  <div class="leaders-tabs__panel-body">${body}</div>
                  <a class="leaders-see-all" href="${escapeHtml(moreHref)}">${escapeHtml(moreLabel)}</a>
                </section>`;

  return `<aside class="home-stats-rail" id="ana-sayfa-istatistik-merkezi" aria-labelledby="home-stats-rail-title">
            <div class="section-head home-stats-rail__head">
              <div class="section-title">
                <span class="section-kicker">Süper Lig</span>
                <h2 id="home-stats-rail-title">Süper Lig leaders</h2>
              </div>
            </div>
            <div class="leaders-tabs">
              <input type="radio" name="leaders-tab" id="leaders-tab-scorers" class="leaders-tabs__radio" checked>
              <input type="radio" name="leaders-tab" id="leaders-tab-assists" class="leaders-tabs__radio">
              <input type="radio" name="leaders-tab" id="leaders-tab-form" class="leaders-tabs__radio">
              <input type="radio" name="leaders-tab" id="leaders-tab-team" class="leaders-tabs__radio">
              <div class="leaders-tabs__list" role="tablist" aria-label="Süper Lig leader categories">
                <label class="leaders-tabs__label" id="leaders-tablabel-scorers" role="tab" aria-selected="true" aria-controls="leaders-panel-scorers" for="leaders-tab-scorers">Goals</label>
                <label class="leaders-tabs__label" id="leaders-tablabel-assists" role="tab" aria-selected="false" aria-controls="leaders-panel-assists" for="leaders-tab-assists">Assists</label>
                <label class="leaders-tabs__label" id="leaders-tablabel-form" role="tab" aria-selected="false" aria-controls="leaders-panel-form" for="leaders-tab-form">Form</label>
                <label class="leaders-tabs__label" id="leaders-tablabel-team" role="tab" aria-selected="false" aria-controls="leaders-panel-team" for="leaders-tab-team">Team form</label>
              </div>
              <div class="leaders-tabs__panels">
                ${panel("leaders-panel-scorers", "leaders-tablabel-scorers", leadersListHtml(scorers, "Waiting for data", "The top-scorer table updates as official league matches are played."), "./top-scorers.html", "See all top scorers")}
                ${panel("leaders-panel-assists", "leaders-tablabel-assists", leadersListHtml(assists, "Waiting for data", "The assist table updates as official league matches are played."), "./top-assists.html", "See all top assists")}
                ${panel("leaders-panel-form", "leaders-tablabel-form", leadersListHtml(formRows, "Waiting for data", "Players in form are drawn only from verified current-season data."), "./player-radar.html", "See all players in form")}
                ${panel("leaders-panel-team", "leaders-tablabel-team", leadersListHtml(teamRows, "Waiting for data", "Team form is updated from official match results."), "./momentum.html", "See the full team form table")}
              </div>
            </div>
          </aside>`;
}

function motmWeekSection() {
  return `<section class="container section motm-week" id="haftanin-oyunculari" aria-labelledby="motm-week-title" data-motm-week data-motm-week-source="/api/motm-week" data-motm-week-locale="en" hidden>
          ${sectionHead("Man of the match", "motm-week-title", "This week's most-voted players", "Names that readers voted as man of the match. The percentage is the player's share of votes in their own match; voting closes 24 hours after full time.", "./results.html", "Results")}
          <ol class="motm-week__list" data-motm-week-list aria-live="polite"></ol>
        </section>`;
}

function bigClubsSection() {
  const links = [
    ["Galatasaray standings", "./galatasaray-standings.html"],
    ["Galatasaray matches", "./team/galatasaray.html"],
    ["Fenerbahçe standings", "./fenerbahce-standings.html"],
    ["Fenerbahçe matches", "./team/fenerbahce.html"],
    ["Beşiktaş standings", "./besiktas-standings.html"],
    ["Beşiktaş matches", "./team/besiktas.html"],
    ["Trabzonspor standings", "./trabzonspor-standings.html"],
    ["Trabzonspor matches", "./team/trabzonspor.html"]
  ];
  // English pages only: club standings pages and the English team hubs
  // (fixtures, results, squad). The Turkish URLs are reached through the
  // language switch, never from the English homepage body.
  return `<section class="container section big-clubs-links" id="buyuk-takimlar" aria-labelledby="buyuk-takimlar-title">
          ${sectionHead("The Big 4", "buyuk-takimlar-title", "Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor", "Each club's standings and fixture page — one tap away.", "", "")}
          <div class="popular-links" aria-label="Big 4 club pages">${links.map(([label, href]) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`).join("")}</div>
        </section>`;
}

function featuredColumnSection() {
  const column = pickFeaturedColumn(englishColumnList(), Date.now());
  if (!column) return "";
  const resolved = englishColumn(column) || {};
  const href = resolved.href || `./${String(column.path || "").replace(/^\.?\//, "")}`;
  const badge = "Column";
  const when = column.date ? formatDate(column.date, LOCALE) : "";
  return `<section class="container home-featured-column" id="one-cikan-kose-yazisi" data-featured-column aria-label="Featured column">
          <article class="home-featured-column__card" data-card="featured-column">
            <div class="home-featured-column__meta">
              <span class="column-badge">${escapeHtml(badge)}</span>
              ${column.date ? `<time datetime="${escapeHtml(column.date)}">${escapeHtml(when)}</time>` : ""}
            </div>
            <h2 class="home-featured-column__title" id="home-featured-column-title"><a href="${escapeHtml(href)}">${escapeHtml(resolved.title || column.title)}</a></h2>
            ${resolved.excerpt || column.excerpt ? `<p class="home-featured-column__excerpt">${escapeHtml(resolved.excerpt || column.excerpt)}</p>` : ""}
            <div class="home-featured-column__foot">
              <span class="home-featured-column__author">${escapeHtml(column.author || "FutbolRadar")}</span>
              <a class="home-featured-column__cta" href="${escapeHtml(href)}" aria-label="Continue reading: ${escapeHtml(resolved.title || column.title)}">Continue reading <span aria-hidden="true">→</span></a>
            </div>
          </article>
        </section>`;
}

function evergreenSection() {
  const links = [
    ["./todays-matches.html", "Today's matches"],
    ["./super-lig-standings.html", "Süper Lig standings"],
    ["./super-lig-form-table.html", "Süper Lig form table"],
    ["./teams.html", "All teams"],
    ["./standings.html", "Standings"],
    ["./stats-hub.html", "Stats hub"],
    ["./top-scorers.html", "Top scorers"],
    ["./top-assists.html", "Top assists"],
    ["./momentum.html", "Team momentum"],
    ["./player-radar.html", "Player radar"],
    ["./fixtures.html", "Süper Lig fixtures"],
    ["./results.html", "Results"],
    ["./analysis.html", "Analysis"],
    ["./news.html", "News"],
    ["./columns.html", "Columns"],
    ["./archive.html", "Season archive"],
    ["./turkey-national-team.html", "Türkiye national team"],
    ["./live-football-scores.html", "Live scores"],
    ["./match-centre.html", "Match centre"],
    ["./polls.html", "Polls"]
  ];
  return `<section class="container section evergreen-home-links" aria-labelledby="evergreen-home-title">
          ${sectionHead("Football guide", "evergreen-home-title", "Standings, form, clubs and comparison pages", "Permanent FutbolRadar guides, from today's fixtures to club profiles.", "", "")}
          <nav class="evergreen-link-grid" aria-label="Football guides">${links.map(([href, label]) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`).join("")}</nav>
        </section>`;
}

function homeShareSection() {
  return pageShareHtml({ url: absoluteUrl("en/index.html"), title: routeMeta("home", "en").title || "FutbolRadar", locale: "en" });
}

/**
 * ÜÇ KATMAN — ana sayfada duran sabit metin.
 *
 * Türkçe karşılık `index.html` kabuğunda, prerender slot'larının dışında
 * durur; o dosyayı bir sonraki derleme silmez. İngilizce ana sayfa burada
 * üretildiği için blok da burada basılır.
 *
 * Metin yalnızca bugün sitede olanı söyler. Yorum kutusu depo kapalıyken
 * hiç açılmaz (`radar-fan.js`). Gol, kart ve oyuncu değişikliği maç
 * sayfasının olay listesine ve canlı skora yazılır. Kısa haber veya grafik,
 * ancak gerçekten yayımlandıysa eklenir — her olay için ayrı bir grafik
 * vaat edilmez. Sosyal bağlantılar footer'daki hesaplardır.
 */
function homeGrowthSection() {
  const social = (href, name) =>
    `<a class="detail-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a>`;
  return `<section class="container section home-growth" id="home-growth" aria-labelledby="home-growth-title">
          ${sectionHead("Three layers", "home-growth-title", "Match day, community and social", "FutbolRadar grows in these three layers. Each line describes what is on the site today.", "", "")}
          <div class="grid tight">
            <article class="card"><span class="card-kicker">1 · Match day</span><h3>Goals, bookings and substitutions</h3><p>${escapeHtml("A goal, a booking or a substitution is written into the match page event list, and the live score follows the same feed. A short story or a graphic is added only when one is actually published.")}</p><a class="detail-link" href="./live-football-scores.html">Live scores</a></article>
            <article class="card"><span class="card-kicker">2 · Community</span><h3>Comments, when the store is open</h3><p>${escapeHtml("Comments are not open on every page. On a match page the box appears only when the comment store is available. Profanity and links are rejected, and a reported comment is reviewed. If the store is off, the box stays hidden.")}</p></article>
            <article class="card"><span class="card-kicker">3 · Social</span><h3>Share and follow</h3><p>${escapeHtml("Share buttons on a page pass its link. Follow FutbolRadar on these accounts.")}</p>${social("https://x.com/Futbolradarcom", "X")}${social("https://www.instagram.com/futbolradar", "Instagram")}${social("https://www.youtube.com/@futbolradar", "YouTube")}</article>
          </div>
        </section>`;
}


function homePage() {
  // Section order matches the live Turkish homepage:
  //   hero → poll → standings (9 tabs) → Süper Lig leaders → lineup alerts →
  //   man-of-the-match → daily headlines → today's matches → Big 4 →
  //   radar match → player radar → trend teams → explore → news →
  //   featured column → latest columns → archive → three layers →
  //   football guide → share.
  // Transfer Radar is injected by apply-shared-layout immediately under
  // the Headlines band, as on the Turkish page.
  const body = `      ${radarHomeCardShell()}
      ${heroSection()}
      ${homePollSection()}
      ${standingsTabsSection()}
      ${leadersRailSection()}
      ${officialLineupAlertsSection()}
      ${motmWeekSection()}
      ${dailyHeadlinesSection()}
      ${todaySection()}
      ${turkishCupSection()}
      ${bigClubsSection()}
      ${radarMatchSection()}
      ${playerRadarSection()}
      ${trendTeamsSection()}
      ${quickNavSection()}
      ${newsSection()}
      ${featuredColumnSection()}
      ${columnsSection()}
      ${archiveSection()}
      ${homeGrowthSection()}
      ${evergreenSection()}
      ${homeShareSection()}
      ${pollStickySection()}`;

  return pageShell({
    routeKey: "home",
    liveTicker: true,
    trPath: "index.html",
    enPath: "en/index.html",
    heroKicker: label("en.turkishFirst"),
    heroTitle: "Turkish football, in English",
    heroLead: "Live scores, fixtures, standings and verified results from the Trendyol Süper Lig and Turkish clubs in European competitions.",
    heroMeta: todayLabel,
    body,
    schema: schemaFor("home", "en/index.html", "WebPage"),
    bare: true
  });
}

function todaysMatchesPage() {
  // Maçların makine okunur karşılığı — Türkçe sayfayla aynı servis
  // (services/matchSchema.js). Eksik alan uydurulmaz: stadyum adı yoksa
  // `location` hiç yazılmaz.
  const schemaBlock = matchListSchema(todaysMatches, { name: "Today's football matches", locale: LOCALE });
  const schemaScript = schemaBlock
    ? `\n<script type="application/ld+json">${JSON.stringify(schemaBlock).replace(/</g, "\\u003c")}</script>`
    : "";

  const body = `      <section class="data-panel" aria-labelledby="en-fixtures-title">
        <h2 class="panel-title" id="en-fixtures-title">${escapeHtml(todayLabel)}</h2>
        <div data-daily-fixtures-en>${matchList(todaysMatches, "common.noMatchesToday")}</div><script src="/daily-fixtures-en.js" defer></script>
      </section>${schemaScript}
${sectionLinks()}`;

  return pageShell({
    routeKey: "todaysMatches",
    trPath: "bugunun-maclari.html",
    enPath: "en/todays-matches.html",
    heroKicker: "Fixtures",
    heroTitle: "Football Matches Today",
    heroLead: "Today's football fixtures, led by the Turkish Süper Lig and Turkish clubs in Europe — every football match played today, kick-off times in Türkiye time.",
    heroMeta: todayLabel,
    body,
    schema: schemaFor("todaysMatches", "en/todays-matches.html", "CollectionPage")
  });
}

function liveScoresPage() {
  // CANLI SKOR ALANININ KURALI BURADA DA GEÇERLİ: skoru olmayan maç bu
  // sayfaya HİÇ girmez. Süzgeç Türkçe yüzeyle aynı veri katmanından
  // (services/liveScoreFilter.js) geliyor. Başlamamış maçların bölümü bu
  // yüzden kaldırıldı — başlamamış maçın skoru yok, skor sayfasında yeri
  // de yok; program bilgisi kendi sayfasında (todays-matches.html) yaşıyor
  // ve "Full time today" altından oraya bağlantı verilir.
  const scored = filterScoredMatches(todaysMatches);
  const live = scored.filter((match) => {
    const verdict = liveVerdict(match);
    return verdict && verdict.live;
  });
  const finished = scored.filter((match) => canonicalStatus(match.status) === "FINISHED");

  const body = `      <section class="data-panel" aria-labelledby="en-live-title">
        <h2 class="panel-title" id="en-live-title">Live now</h2>
        <div data-api-section="live-score" data-api-target="live-score" data-static-fallback="true" data-matches-day="${escapeHtml(TODAY)}">
        ${matchList(live, "common.noData")}
        </div>
        <p class="muted-copy">A match appears here only when the provider confirms it is live and a real score is available. Matches without a published score are not listed on this page.</p>
      </section>
      <section class="data-panel" aria-labelledby="en-ft-title">
        <h2 class="panel-title" id="en-ft-title">Full time today</h2>
        ${matchList(finished, "common.noData")}
        <p class="muted-copy">Looking for fixtures that have not kicked off yet? See <a href="./todays-matches.html">today's matches</a> for the full schedule.</p>
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "liveScores",
    trPath: "canli-skor.html",
    enPath: "en/live-football-scores.html",
    heroKicker: "Live",
    heroTitle: "Live Football Scores",
    heroLead: "Live football scores for the Turkish Süper Lig and European competitions — match states and minutes, in Türkiye time.",
    heroMeta: todayLabel,
    body,
    schema: schemaFor("liveScores", "en/live-football-scores.html", "CollectionPage")
  });
}

function standingsPage() {
  const season = standings.find((team) => team.standingsSeason)?.standingsSeason || "";
  const body = `      <section class="data-panel" aria-labelledby="en-table-title">
        <h2 class="panel-title" id="en-table-title">Trendyol Süper Lig${season ? ` ${escapeHtml(season)}` : ""}</h2>
        ${standingsTable(standings)}
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "standings",
    trPath: "puan-durumu.html",
    enPath: "en/standings.html",
    heroKicker: "Table",
    heroTitle: "Turkish Süper Lig Standings",
    heroLead: "Played, won, drawn, lost, goals for and against, goal difference and points for all 18 Trendyol Süper Lig clubs.",
    heroMeta: season ? `Season ${season}` : "",
    body,
    schema: schemaFor("standings", "en/standings.html", "CollectionPage")
  });
}

function analysisPage() {
  const results = finishedMatches(12);
  const body = `      <section class="data-panel" aria-labelledby="en-results-title">
        <h2 class="panel-title" id="en-results-title">Verified results</h2>
        ${matchList(results, "common.noData")}
        <p class="muted-copy">Only matches with a provider-confirmed final score appear here. Turkish-language match reports live on the Turkish site; English write-ups are not machine-translated.</p>
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "analysis",
    trPath: "analizler.html",
    enPath: "en/analysis.html",
    heroKicker: "Results",
    heroTitle: "Turkish Football Match Analysis",
    heroLead: "Confirmed final scores for Turkish Süper Lig matches and Turkish clubs in European competitions.",
    heroMeta: todayLabel,
    body,
    schema: schemaFor("analysis", "en/analysis.html", "CollectionPage")
  });
}

function teamsPage() {
  const cards = standings.map((team) => `<article class="team-card">
            <header><div><h3><a href="./team/${escapeHtml(teamSlug(team.name))}.html">${escapeHtml(team.name || "")}</a></h3><span>Trendyol Süper Lig</span></div><strong class="momentum-number">${escapeHtml(team.points ?? 0)}</strong></header>
            ${formDots(team)}
            <div class="metric-grid compact"><span>Position <b>${escapeHtml(team.rank ?? "–")}</b></span><span>Played <b>${escapeHtml(team.played ?? 0)}</b></span></div>
          </article>`).join("");

  const body = `      <section class="grid two" aria-label="Süper Lig clubs">
${cards || `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "teams",
    trPath: "takimlar.html",
    enPath: "en/teams.html",
    heroKicker: "Clubs",
    heroTitle: "Turkish Süper Lig Teams",
    heroLead: "All 18 Trendyol Süper Lig clubs with league position, points and recent form.",
    heroMeta: `${standings.length} clubs`,
    body,
    schema: schemaFor("teams", "en/teams.html", "CollectionPage")
  });
}

/* ══════════════════════════════════════════════════════════════════════════
   MENÜDEKİ HER TÜRKÇE YÜZEYİN İNGİLİZCE KARŞILIĞI
   ──────────────────────────────────────────────────────────────────────────
   İngilizce menü bir aşama önce eksik sayfalara Türkçe hedefle bağlanıyordu.
   Aşağıdaki üreticiler o boşluğu kapatır.

   İKİ TÜR SAYFA VAR VE AYRIMI ÖNEMLİ:

     • VERİ SAYFALARI (sonuçlar, fikstür, momentum, gol krallığı, oyuncu
       radarı, transfer radarı, arşiv) — içeriği sayı ve yapısal alan.
       Bunlar tam anlamıyla İngilizce üretilir; çeviri sorunu yoktur.

     • METİN SAYFALARI (köşe yazıları, haberler) — İNGİLİZCE SÜRÜMÜ OLAN
       KAYITLAR YAYIMLANIR, DİĞERLERİ HİÇ GÖRÜNMEZ. Eskiden çevrilmemiş bir
       yazı İngilizce listede Türkçe başlığıyla ve `lang="tr"` işaretiyle
       çıkıyordu; yani "bu metin senin dilinde değil" demek, metni çevirmenin
       yerine geçiyordu. Artık eleme servistedir (columnService/newsFeed) ve
       İngilizce yüzey yalnızca İngilizce metin taşır.

     • İNGİLİZCE KARŞILIĞI OLMAYAN ARAÇ SAYFALARI (arşiv, karşılaştırma
       aracı) için bağlantı hâlâ Türkçe sayfaya gidebilir; ama etiketi
       İngilizcedir ve görünür bir "(TR)" eki taşır (bkz. `trLink`).
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * Türkçe yüzeye giden bağlantı: hedefin dili okuyucuya söylenir.
 *
 * `hreflang` VAR, `lang` YOK. İkisi farklı şey söyler: `hreflang` BAĞLANTININ
 * GİTTİĞİ sayfanın dilidir, `lang` ise ETİKETİN KENDİ dili. Bu etiket
 * İngilizce yazılıyor ("Open the archive (TR)"); `lang="tr"` eklemek ekran
 * okuyucusuna İngilizce bir cümleyi Türkçe telaffuzla okutur. Okuyucuya
 * hedefin Türkçe olduğunu söyleyen şey zaten görünen "(TR)" ekidir.
 */
function trLink(href, text) {
  return `<a class="detail-link" href="${escapeHtml(`${BASE}${href}`)}" hreflang="tr">${escapeHtml(text)} (TR)</a>`;
}

function resultsPage() {
  // Sonuç listesi maç analiziyle aynı kaynaktan ama daha uzun: bu sayfanın
  // KONUSU sonuçlar, analiz sayfasının konusu ise dökümler.
  const results = finishedMatches(40);
  const body = `      <section class="data-panel" aria-labelledby="en-results-title">
        <h2 class="panel-title" id="en-results-title">Verified final scores</h2>
        ${matchList(results, "common.noData")}
        <p class="muted-copy">A match appears here only once its final score is confirmed by the data provider. Nothing is shown as finished on an estimate.</p>
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "results",
    trPath: "mac-sonuclari.html",
    enPath: "en/results.html",
    heroKicker: "Results",
    heroTitle: "Football Results Today",
    heroLead: "Live match results and football results today from the Trendyol Süper Lig and Turkish clubs in European competitions — confirmed final scores only.",
    heroMeta: `${results.length} matches`,
    body,
    schema: schemaFor("results", "en/results.html", "CollectionPage")
  });
}

function fixturesPage() {
  const weeks = getFixtureWeeks(readJson("super-lig-fixtures.json", {}));
  // Hafta etiketi Türkçe veride "1. Hafta" biçiminde; İngilizce sayfada
  // hafta NUMARASINDAN kurulur, Türkçe etiket basılmaz.
  const blocks = weeks.map((week) => {
    const rows = (week.matches || []).map((match) => `<tr>
              <th scope="row">${escapeHtml(match.homeTeam || "")} – ${escapeHtml(match.awayTeam || "")}</th>
              <td>${escapeHtml(match.kickoff ? formatDate(match.kickoff, LOCALE) : "—")}</td>
              <td>${escapeHtml(match.kickoff ? formatTime(match.kickoff, LOCALE) : "—")}</td>
            </tr>`).join("");
    if (!rows) return "";
    return `<section class="data-panel" aria-labelledby="week-${week.round}-title">
        <h2 class="panel-title" id="week-${week.round}-title">Week ${escapeHtml(week.round)}</h2>
        <div class="standings-table-wrap"><table class="en-table">
          <thead><tr><th scope="col">Match</th><th scope="col">Date</th><th scope="col">Kick-off</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </section>`;
  }).filter(Boolean).join("\n");

  const body = `${blocks || `      <section class="data-panel"><p class="muted-copy">${escapeHtml(label("common.noData"))}</p></section>`}
${sectionLinks()}`;

  return pageShell({
    routeKey: "fixtures",
    trPath: "super-lig-fikstur.html",
    enPath: "en/fixtures.html",
    heroKicker: "Fixtures",
    heroTitle: "Turkish Süper Lig Fixtures",
    heroLead: "The full Trendyol Süper Lig fixture list, week by week, with kick-off times in Türkiye time.",
    heroMeta: `${weeks.length} weeks`,
    body,
    schema: schemaFor("fixtures", "en/fixtures.html", "CollectionPage")
  });
}

function matchCentrePage() {
  const screens = [
    { href: "./todays-matches.html", kicker: "Fixtures", title: "Today's Matches", copy: "Every match scheduled for today with kick-off times." },
    { href: "./live-football-scores.html", kicker: "Live", title: "Live Scores", copy: "Scores and match states, never shown as live without verification." },
    { href: "./results.html", kicker: "Results", title: "Match Results", copy: "Confirmed final scores from Turkish football." },
    { href: "./analysis.html", kicker: "Analysis", title: "Match Analysis", copy: "Statistical breakdowns of played matches." },
    { href: "./fixtures.html", kicker: "Season", title: "Süper Lig Fixtures", copy: "The full league fixture list, week by week." },
    { href: "./standings.html", kicker: "Table", title: "Standings", copy: "The full Trendyol Süper Lig table." }
  ];
  const cards = screens.map((screen) => `<article class="card">
            <span class="card-kicker">${escapeHtml(screen.kicker)}</span>
            <h3>${escapeHtml(screen.title)}</h3>
            <p>${escapeHtml(screen.copy)}</p>
            <a class="detail-link" href="${escapeHtml(screen.href)}">Open</a>
          </article>`).join("");

  const body = `      <section class="data-panel" aria-labelledby="en-centre-title">
        <h2 class="panel-title" id="en-centre-title">Every match screen</h2>
        <div class="grid">${cards}</div>
      </section>
      <section class="data-panel" aria-labelledby="en-centre-today-title">
        <h2 class="panel-title" id="en-centre-today-title">${escapeHtml(todayLabel)}</h2>
        ${matchList(todaysMatches.slice(0, MATCH_LIST_INITIAL), "common.noMatchesToday")}
      </section>`;

  return pageShell({
    routeKey: "matchCentre",
    trPath: "mac-merkezi.html",
    enPath: "en/match-centre.html",
    heroKicker: "Match Centre",
    heroTitle: "Turkish Football Match Centre",
    heroLead: "Live scores, today's fixtures, verified results and analysis — every match screen in one place.",
    heroMeta: todayLabel,
    body,
    schema: schemaFor("matchCentre", "en/match-centre.html", "CollectionPage")
  });
}

/**
 * Oyuncu kartları için ortak süzgeç — TÜRKÇE YÜZEYLE AYNI SERVİS.
 *
 * `filterPlayerCards` yayımlanamaz kayıtları eler, `publicPlayerView` ise
 * hangi ALANIN yayımlanabileceğine karar verir. İkisini atlayıp ham kayıttan
 * okumak, Türkçe tarafta gizlenen bir metriği İngilizce tarafta doğrulanmış
 * gibi göstermek olurdu.
 *
 * Dönen satırlar yalnızca `view.fields` taşır: kasıtlı gizlenmiş bir alan
 * burada YOKTUR ve çağıran ona "—" basar, sıfır basmaz.
 */
function verifiedPlayerCards() {
  const { kept } = filterPlayerCards(players, { leagueTeams: fixtureTeamNames() });
  return kept.map((player) => {
    const view = publicPlayerView(player);
    const fields = view.fields || {};
    return {
      id: player.id,
      name: fields.name || fields.fullName || "",
      team: fields.currentTeam || fields.team || "",
      position: fields.position || "",
      rating: fields.overallRating ?? fields.aiRating ?? fields.rating,
      goals: fields.goals,
      assists: fields.assists,
      marketValueEur: fields.marketValueEur,
      verified: view.verified
    };
  }).filter((row) => row.name);
}

/**
 * KADRO DOĞRULAMASI ESKİDİĞİNDE. Kartların 45 günlük tazelik kapısı kapanınca
 * sayfa "0 players" yazıp boş kalıyordu. Kimliği doğrulanmış oyuncular dizin
 * olarak listelenir; kulüp, puan ve sezon sayıları `publicPlayerView`
 * tarafından gizli kalır ve son kontrol tarihi sayfada yazar.
 */
function playerDirectoryFallback() {
  const rows = players
    .filter((player) => player.isCurrentSuperLigPlayer && evaluatePlayerIdentity(player).publishable)
    .map((player) => ({ player, fields: publicPlayerView(player).fields }))
    .filter((row) => row.fields.name && fs.existsSync(path.join(root, "en", "player", `${playerUrls.slugFor(row.player.id)}.html`)));
  const checkedAt = rows.map((row) => Date.parse(identityEvidenceStamp(row.player))).filter(Number.isFinite)
    .reduce((latest, stamp) => Math.max(latest, stamp), 0);
  return { rows, checkedAt };
}

/** Gizlenmiş alan sıfırla doldurulmaz: yokluğu açıkça gösterilir. */
function statCell(value) {
  return value === null || value === undefined || String(value).trim() === "" ? "—" : String(value);
}

function playerRadarPage() {
  const roster = verifiedPlayerCards();
  const cards = roster
    .slice()
    .sort((left, right) => Number(right.rating || 0) - Number(left.rating || 0))
    .slice(0, 40)
    .map((player) => `<article class="player-card">
            <header><div><h3><a href="./player/${escapeHtml(playerUrls.slugFor(player.id))}.html">${escapeHtml(player.name)}</a></h3>
            <span>${escapeHtml([player.team, player.position].filter(Boolean).join(" · ") || "Player profile")}</span></div>
            <strong class="momentum-number">${escapeHtml(statCell(player.rating))}</strong></header>
            <div class="metric-grid compact">
              <span>Goals <b>${escapeHtml(statCell(player.goals))}</b></span>
              <span>Assists <b>${escapeHtml(statCell(player.assists))}</b></span>
              ${player.marketValueEur !== undefined ? `<span>Value <b>${escapeHtml(formatMarketValueEur(player.marketValueEur))}</b></span>` : ""}
            </div>
          </article>`).join("");

  const directory = roster.length ? { rows: [], checkedAt: 0 } : playerDirectoryFallback();
  const directoryCards = directory.rows
    .sort((left, right) => Number(right.fields.marketValueEur || 0) - Number(left.fields.marketValueEur || 0)
      || String(left.fields.name).localeCompare(String(right.fields.name), "tr"))
    .slice(0, 40)
    .map(({ player, fields }) => `<article class="player-card">
            <header><div><h3><a href="./player/${escapeHtml(playerUrls.slugFor(player.id))}.html">${escapeHtml(fields.name)}</a></h3>
            <span>${escapeHtml(POSITION_EN[String(fields.position || "").trim().toLocaleLowerCase("tr-TR")]?.label || "Player profile")}</span></div></header>
            ${fields.marketValueEur !== undefined ? `<div class="metric-grid compact"><span>Value <b>${escapeHtml(formatMarketValueEur(fields.marketValueEur))}</b></span></div>` : ""}
          </article>`).join("");
  const checkedOn = directory.checkedAt
    ? new Date(directory.checkedAt).toLocaleDateString("en-GB", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" })
    : "";

  const body = `      ${directoryCards ? `<section class="data-panel"><p class="muted-copy">Squads were last checked on ${escapeHtml(checkedOn)}. Clubs, ratings and season numbers stay hidden until the next check; every profile below is open.</p></section>
      ` : ""}<section class="grid two" aria-label="Süper Lig players">
${cards || directoryCards || `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}
      </section>
      <section class="data-panel"><p class="muted-copy">A metric that has been deliberately withheld is shown as “—” rather than zero: an unmeasured value must not read as a measured one.</p></section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "playerRadar",
    trPath: "oyuncu-radari.html",
    enPath: "en/player-radar.html",
    heroKicker: "Players",
    heroTitle: "Turkish Süper Lig Player Radar",
    heroLead: "Süper Lig players ranked by rating, goal contribution and market value. Only verified records appear.",
    heroMeta: `${roster.length || directory.rows.length} players`,
    body,
    schema: schemaFor("playerRadar", "en/player-radar.html", "CollectionPage")
  });
}

/**
 * GOL/ASİST KRALLIĞI (EN) — `data/league-leaders.json`den, TR tarafla AYNI
 * kaynaktan. `verifiedPlayerCards()`in düz `goals`/`assists` alanları
 * turnuva-toplamıdır (bkz. o fonksiyonun notu); krallık tablosu için burada
 * KULLANILMAZ — Süper Lig dışı gol/asist karışmasın diye.
 */
function leagueLeaderCell(row) {
  const name = escapeHtml(row.name || "");
  // Bağlantı ancak İngilizce sayfa üretilmişse basılır; lider tablosunda
  // adı geçen her oyuncunun İngilizce profili olmak zorunda değil.
  if (!row.slug) return name;
  const profile = playerUrls.enPlayerPagePath(row.slug);
  return fs.existsSync(path.join(process.cwd(), profile))
    ? `<a href="./player/${escapeHtml(playerUrls.slugFor(row.slug))}.html">${name}</a>`
    : name;
}

function leagueLeaderRows(list, metric) {
  return (Array.isArray(list) ? list : []).map((row) => `<tr>
              <td>${escapeHtml(String(row.rank))}</td>
              <th scope="row">${leagueLeaderCell(row)}</th>
              <td>${escapeHtml(statCell(row.team))}</td>
              <td><b>${escapeHtml(String(row[metric] ?? 0))}</b></td>
              <td>${row.appearances ? escapeHtml(String(row.appearances)) : "—"}</td>
            </tr>`).join("");
}

function topScorersPage() {
  const scorers = leagueLeaders.topScorers || [];
  const rows = leagueLeaderRows(scorers, "goals");

  const body = `      <section class="data-panel" aria-labelledby="en-scorers-title">
        <h2 class="panel-title" id="en-scorers-title">Scoring charts</h2>
        ${rows
          ? `<div class="standings-table-wrap"><table class="en-table">
          <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Club</th><th scope="col">Goals</th><th scope="col">Apps</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`
          : `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}
        ${rows ? leadersStampHtml(leagueLeaders, "goals", "en") : ""}
        <p class="muted-copy">Only goals scored in Süper Lig league matches are counted; cup and European competition goals are excluded.</p>
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "topScorers",
    trPath: "gol-kralligi.html",
    enPath: "en/top-scorers.html",
    heroKicker: "Goals",
    heroTitle: "Turkish Süper Lig Top Scorers",
    heroLead: "Süper Lig league-only goals for the 2026/27 season — no cup or European competition goals mixed in.",
    heroMeta: `${scorers.length} scorers`,
    body,
    schema: schemaFor("topScorers", "en/top-scorers.html", "CollectionPage")
  });
}

function topAssistsPage() {
  const assisters = leagueLeaders.topAssists || [];
  const rows = leagueLeaderRows(assisters, "assists");

  const body = `      <section class="data-panel" aria-labelledby="en-assists-title">
        <h2 class="panel-title" id="en-assists-title">Assist charts</h2>
        ${rows
          ? `<div class="standings-table-wrap"><table class="en-table">
          <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Club</th><th scope="col">Assists</th><th scope="col">Apps</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`
          : `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}
        ${rows ? leadersStampHtml(leagueLeaders, "assists", "en") : ""}
        <p class="muted-copy">Only assists made in Süper Lig league matches are counted; cup and European competition assists are excluded.</p>
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "topAssists",
    trPath: "asist-kralligi.html",
    enPath: "en/top-assists.html",
    heroKicker: "Assists",
    heroTitle: "Turkish Süper Lig Top Assists",
    heroLead: "Süper Lig league-only assists for the 2026/27 season — no cup or European competition assists mixed in.",
    heroMeta: `${assisters.length} playmakers`,
    body,
    schema: schemaFor("topAssists", "en/top-assists.html", "CollectionPage")
  });
}

function momentumPage() {
  const rows = sortedStandings()
    .slice()
    .sort((left, right) => Number(right.momentum || 0) - Number(left.momentum || 0));

  const cards = rows.map((team) => `<article class="team-card">
            <header><div><h3><a href="./team/${escapeHtml(teamSlug(team.name))}.html">${escapeHtml(team.name || "")}</a></h3><span>Trendyol Süper Lig</span></div>
            <strong class="momentum-number">${escapeHtml(team.momentum ?? "–")}</strong></header>
            ${formDots(team)}
            <div class="metric-grid compact">
              <span>Attack <b>${escapeHtml(team.attack ?? "–")}</b></span>
              <span>Defence <b>${escapeHtml(team.defense ?? "–")}</b></span>
              <span>Form score <b>${escapeHtml(team.formScore ?? "–")}</b></span>
            </div>
          </article>`).join("");

  const body = `      <section class="grid two" aria-label="Team momentum">
${cards || `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "momentum",
    trPath: "momentum.html",
    enPath: "en/momentum.html",
    heroKicker: "Form",
    heroTitle: "Turkish Süper Lig Team Momentum",
    heroLead: "Which clubs are trending up and which are falling away, measured from recent form, attack and defence signals.",
    heroMeta: `${rows.length} clubs`,
    body,
    schema: schemaFor("momentum", "en/momentum.html", "CollectionPage")
  });
}


function statsHubPage() {
  // İngilizce karşılığı OLAN ekranlar İngilizce sürüme; olmayan iki ekran
  // (oyuncu kıyaslama, takım trendleri) Türkçe sürüme işaretli bağlanır.
  const screens = [
    { href: "./player-radar.html", kicker: "Players", title: "Player Radar", copy: "Süper Lig players by rating, goals and market value." },
    { href: "./top-scorers.html", kicker: "Goals", title: "Top Scorers", copy: "The Süper Lig scoring charts, league goals only." },
    { href: "./top-assists.html", kicker: "Assists", title: "Top Assists", copy: "The Süper Lig assist charts, league assists only." },
    { href: "./momentum.html", kicker: "Form", title: "Team Momentum", copy: "Which clubs are trending up and which are falling away." },
    { href: "./standings.html", kicker: "Table", title: "Standings", copy: "The full Trendyol Süper Lig table." },
    { href: "./teams.html", kicker: "Clubs", title: "Teams", copy: "All 18 clubs with position and form." }
  ];
  const cards = screens.map((screen) => `<article class="card">
            <span class="card-kicker">${escapeHtml(screen.kicker)}</span>
            <h3>${escapeHtml(screen.title)}</h3>
            <p>${escapeHtml(screen.copy)}</p>
            <a class="detail-link" href="${escapeHtml(screen.href)}">Open</a>
          </article>`).join("");

  // Leader tables are embedded at build time by scripts/prerender-statistics-hub.mjs
  // (same data as /istatistik-merkezi.html). The default below is the no-data state.
  const body = `      <section class="data-panel" data-stats-hub-en aria-labelledby="en-stats-leaders-title">
        <h2 class="panel-title" id="en-stats-leaders-title">Statistics leaders</h2>
        <p class="muted-copy">No data available right now.</p>
      </section>
      <section class="data-panel" aria-labelledby="en-stats-title">
        <h2 class="panel-title" id="en-stats-title">Statistics screens</h2>
        <div class="grid">${cards}</div>
      </section>
      <section class="data-panel" aria-labelledby="en-stats-compare-title">
        <h2 class="panel-title" id="en-stats-compare-title">Comparisons</h2>
        <div class="grid">
          <article class="card"><span class="card-kicker">Compare</span><h3>Player comparisons</h3>
            <p>Two players side by side: position, club and attribute ratings.</p>
            <a class="detail-link" href="./player-comparisons.html">Open player comparisons</a></article>
        </div>
      </section>
      <section class="data-panel" aria-labelledby="en-stats-tr-title">
        <h2 class="panel-title" id="en-stats-tr-title">Published in Turkish only</h2>
        <div class="grid">
          <article class="card"><span class="card-kicker">Trends</span><h3>Team trends</h3>
            <p>Longer-run club form and goal trends.</p>
            ${trLink("takim-trendleri.html", "Open team trends")}</article>
        </div>
        <p class="muted-copy">This screen is table-driven and usable in any language, but its labels are published in Turkish; the link says so before you click.</p>
      </section>`;

  return pageShell({
    routeKey: "statsHub",
    trPath: "istatistik-merkezi.html",
    enPath: "en/stats-hub.html",
    heroKicker: "Statistics",
    heroTitle: "Turkish Football Statistics Hub",
    heroLead: "Player leaders, team trends, momentum and comparisons — every statistics screen in one place.",
    heroMeta: `${screens.length} screens`,
    body,
    schema: schemaFor("statsHub", "en/stats-hub.html", "CollectionPage")
  });
}

function archivePage() {
  const doc = readJson("season-archive.json", {});
  const seasons = Object.values(doc.seasons || {})
    .sort((left, right) => String(right.season || "").localeCompare(String(left.season || "")));

  const cards = seasons.map((season) => `<article class="card">
            <span class="card-kicker">Season</span>
            <h3>${escapeHtml(season.season || "")}</h3>
            <p>${escapeHtml(String(season.matchCount ?? (season.matches || []).length))} recorded matches, written to the season they belong to.</p>
            <a class="detail-link" href="./archive/season-${escapeHtml(season.season || "")}.html">Open the season archive</a>
          </article>`).join("");

  const body = `      <section class="data-panel" aria-labelledby="en-archive-title">
        <h2 class="panel-title" id="en-archive-title">Seasons on record</h2>
        <div class="grid">${cards || `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}</div>
        <p class="muted-copy">A finished match is written to the season it belongs to and stays there. Each season page lists its matches, team records, archived squads and head-coach spells.</p>
      </section>
      <section class="data-panel" aria-labelledby="en-archive-what-title">
        <h2 class="panel-title" id="en-archive-what-title">What the archive keeps</h2>
        <div class="grid">
          <article class="card"><span class="card-kicker">Matches</span><h3>Results season by season</h3><p>Every finished match, linked to its report where one exists.</p></article>
          <article class="card"><span class="card-kicker">Squads</span><h3>Squads of the season</h3><p>A squad is captured once per season and stays even if it is trimmed later.</p></article>
          <article class="card"><span class="card-kicker">Managers</span><h3>Managerial spells</h3><p>Start date, recorded match record and source credits. A record without a source produces no page.</p></article>
        </div>
      </section>`;

  return pageShell({
    routeKey: "archive",
    trPath: "arsiv.html",
    enPath: "en/archive.html",
    heroKicker: "Archive",
    heroTitle: "Turkish Football Archive",
    heroLead: "Season by season match archive, archived squads and sourced managerial spells.",
    heroMeta: `${seasons.length} seasons`,
    body,
    schema: schemaFor("archive", "en/archive.html", "CollectionPage")
  });
}

/**
 * KÖŞE YAZILARI — ÇERÇEVE İNGİLİZCE, YAZI KENDİ DİLİNDE.
 *
 * Liste yalnızca İngilizce sürümü YAYINA HAZIR yazılardan oluşur; kural
 * `services/columnService.js`te. Bir yazının İngilizcesi yoksa bu sayfada
 * Türkçe başlıkla görünmez, Türkçe tarafta olduğu gibi kalır.
 */
function columnsPage() {
  // Liste KIRPILMAZ. Sabit bir üst sınır (eski hâli: 24), yeni yazı
  // eklendikçe en eski yazıyı sessizce bağlantısız bırakıyor: sayfa
  // sitemap'te kalıyor ama hiçbir yerden erişilemiyordu. Türkçe liste de
  // yayımlanmış yazıların tamamını gösteriyor.
  const cards = englishColumnList().map((column) => {
    const english = englishColumn(column);
    const href = escapeHtml(english
      ? english.href
      : `${BASE}${String(column.path || "").replace(/^\.?\//, "")}`);
    const published = column.publishedAt || column.date || "";
    return `<article class="column-card" data-card="column">
            <div class="column-card-head"><span class="column-badge">${escapeHtml(column.badge || "Opinion")}</span>
            <span class="column-category">${escapeHtml(column.categoryLabel || "")}</span></div>
            <h3>${escapeHtml(column.title || "")}</h3>
            ${column.excerpt ? `<p>${escapeHtml(column.excerpt)}</p>` : ""}
            <div class="column-card-foot"><span>${escapeHtml(column.author || "FutbolRadar")}</span>
            ${published ? `<time datetime="${escapeHtml(published)}">${escapeHtml(formatDate(published, LOCALE))}</time>` : ""}</div>
            <a class="detail-link" href="${href}">Read the column</a>
            ${columnShareHtml({ url: canonicalFromPath(column.path), title: column.title || "", locale: "en" }, { compact: true })}
          </article>`;
  }).join("");

  const body = `      <section class="data-panel" aria-labelledby="en-columns-title">
        <h2 class="panel-title" id="en-columns-title">Latest columns</h2>
        <p class="muted-copy">Personal assessments by FutbolRadar writers. This section is opinion and is kept separate from the site's verified match data.</p>
        <div class="column-grid">${cards || `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}</div>
        ${cards ? "" : columnShareHtml({ url: "https://www.futbolradar.com/en/columns.html", title: "Turkish Football Columns", locale: "en" })}
        <p class="muted-copy">Every column listed here is published in English. Pieces that have not been prepared in English yet stay on the Turkish site rather than appearing here in Turkish.</p>
      </section>
${sectionLinks()}`;

  return pageShell({
    routeKey: "columns",
    trPath: "kose-yazilari.html",
    enPath: "en/columns.html",
    heroKicker: "Opinion",
    heroTitle: "Turkish Football Columns",
    heroLead: "Commentary from FutbolRadar writers, kept separate from the site's verified match data.",
    heroMeta: `${englishColumnList().length} columns`,
    body,
    schema: schemaFor("columns", "en/columns.html", "CollectionPage")
  });
}

/**
 * Haberler — tamamı İngilizce: çerçeve de, haberin kendisi de.
 *
 * ÜST AKIŞ EDİTORYAL. İnce `discovery` kayıtları noindex şablonlardır;
 * yüzlercesi üst akışa yığılırsa taze editoryal haber görünmez. Üst
 * bölüm indekslenebilir editoryal haberleri `rankEnglishNews` sırasıyla
 * listeler. Tekil keşif URL'leri silinmez: altta ayrı bir arşiv
 * bölümünde durur, böylece mevcut adresler kırılmaz.
 */
function newsPage() {
  const editorial = englishNewsList.filter((item) => !isThinAutomatedNews(item));
  const discovery = englishNewsList.filter((item) => isThinAutomatedNews(item));
  const cardList = editorial.map(englishNewsCard);
  const cards = interleavePollPromo(cardList, pollPromoSection("./polls.html"));
  const discoveryCards = discovery.map(englishNewsCard).join("");
  const columns = englishColumnList()
    .sort((left, right) => String(right.date || "").localeCompare(String(left.date || "")))
    .slice(0, 3);
  const columnCards = columns.map((column) => {
    const english = englishColumn(column);
    const href = escapeHtml(english
      ? english.href
      : `${BASE}${String(column.path || "").replace(/^\.?\//, "")}`);
    const published = column.publishedAt || column.date || "";
    return `<article class="column-card" data-card="column">
        <h3><a href="${href}">${escapeHtml((english && english.title) || column.title || "")}</a></h3>
        ${(english && english.excerpt) || column.excerpt ? `<p>${escapeHtml((english && english.excerpt) || column.excerpt)}</p>` : ""}
        <div class="column-card-meta"><span>${escapeHtml(column.author || "FutbolRadar")}</span>
        ${published ? `<time datetime="${escapeHtml(published)}">${escapeHtml(formatDate(published, LOCALE))}</time>` : ""}</div>
        <a class="detail-link" href="${href}">Read the column</a>
      </article>`;
  }).join("");

  const body = `      <section class="data-panel" aria-labelledby="en-news-title">
        <h2 class="panel-title" id="en-news-title">Football agenda</h2>
        <div class="news-grid">${cards || `<p class="muted-copy">${escapeHtml(label("common.noData"))}</p>`}</div>
        <p class="muted-copy">Every story is published in English and links back to the source it was confirmed against — either written from an English-language source, or from our own Turkish desk. Each one carries a status — Official, In talks, Claim or Reported — so you can see how firm it is.</p>
      </section>
      <section class="data-panel" aria-labelledby="en-news-columns-title">
        <h2 class="panel-title" id="en-news-columns-title">English columns</h2>
        <p class="muted-copy">Opinion from FutbolRadar writers, kept separate from the verified football news above. <a href="./columns.html">All English columns</a></p>
        <div class="column-grid">${columnCards || `<p class="muted-copy">English columns will appear here when a piece is published in English.</p>`}</div>
      </section>
      ${discovery.length ? `<section class="data-panel" aria-labelledby="en-news-discovery-title">
        <h2 class="panel-title" id="en-news-discovery-title">Automated updates</h2>
        <p class="muted-copy">Short sourced updates generated from English-language reports. These pages stay available at their original addresses.</p>
        <details>
          <summary>Show ${discovery.length} automated updates</summary>
          <div class="news-grid">${discoveryCards}</div>
        </details>
      </section>` : ""}
${sectionLinks()}`;

  return pageShell({
    routeKey: "news",
    trPath: "haberler.html",
    enPath: "en/news.html",
    heroKicker: "News",
    heroTitle: "Football News",
    heroLead: "Turkish and world football, written in English with the source and status on every story.",
    heroMeta: `${editorial.length} stories`,
    schema: schemaFor("news", "en/news.html", "CollectionPage"),
    body
  });
}

/**
 * ANKET SAYFASI — TÜRKÇESİYLE BİREBİR AYNI KABUK.
 *
 * Liste istemcide çizilir (`/api/home-poll?scope=all`); burada yalnızca
 * kabuk var ve iki dilde aynı `data-*` kancalarını taşıyor. Tek fark
 * `data-poll-archive-locale` ve çerçeve metinleri.
 */
function pollsPage() {
  const body = `      <section class="poll-archive" data-poll-archive data-poll-archive-source="/api/home-poll" data-poll-archive-locale="en" aria-labelledby="poll-archive-title">
        <h2 class="sr-only" id="poll-archive-title">All polls</h2>
        <p class="poll-archive__status" data-poll-archive-status>Loading polls…</p>
        <div class="poll-archive__list" data-poll-archive-list></div>
      </section>

      <section class="data-panel" aria-labelledby="poll-about-title">
        <h2 class="panel-title" id="poll-about-title">What these polls do and do not say</h2>
        <p>These polls are reader <strong>predictions</strong>, kept separate from the site's verified match data. A club leading the vote does not mean it will win the title — it means readers expect it to.</p>
        <p>Results are calculated from all readers' votes and each browser can vote once. When the vote store cannot be reached, no percentage is shown at all: printing a share without a real count would be an invention.</p>
        <p>Every poll stays open for at least two weeks, then closes and its results become final. A closed poll does not disappear; it stays on this page with its results.</p>
      </section>

      <section class="poll-archive poll-archive--motm" data-motm-archive data-motm-archive-source="/api/motm-week" data-motm-archive-locale="en" aria-labelledby="poll-motm-title">
        <div class="poll-archive__intro">
          <h2 id="poll-motm-title">Man of the Match polls</h2>
          <p>Each match carries its own vote on the match page, and it <strong>closes 24 hours after the final whistle</strong>. Once closed the result is final and stays on the match page.</p>
          <p class="poll-archive__note">Match reports are published in Turkish; the links below say so before you click.</p>
        </div>
        <p class="poll-archive__status" data-motm-archive-status>Loading match polls…</p>
        <div class="poll-archive__list" data-motm-archive-list></div>
        <p class="poll-archive__note"><a class="detail-link" href="./results.html">All match results</a></p>
      </section>`;

  return pageShell({
    routeKey: "polls",
    trPath: "anketler.html",
    enPath: "en/polls.html",
    heroKicker: "Reader Polls",
    heroTitle: "Turkish Football Reader Polls",
    heroLead: "Open votes, final results from closed polls and upcoming questions — all in one place. The poll you can vote in sits at the top.",
    heroMeta: "One vote per browser",
    body,
    schema: schemaFor("polls", "en/polls.html", "CollectionPage")
  });
}

function matchDetailPage() {
  return pageShell({
    routeKey: "matchDetail", trPath: "mac-detay.html", enPath: "en/match-detail.html",
    heroKicker: "Match centre", heroTitle: "Match details", heroLead: "Score, events, line-ups and match statistics.",
    body: '<section class="data-panel" data-en-match-detail aria-live="polite"><p>Loading match details…</p></section><script src="../match-detail-en.js" defer></script>',
    schema: schemaFor("matchDetail", "en/match-detail.html", "WebPage")
  });
}

const PAGE_BUILDERS = {
  home: homePage,
  todaysMatches: todaysMatchesPage,
  liveScores: liveScoresPage,
  standings: standingsPage,
  analysis: analysisPage,
  teams: teamsPage,
  results: resultsPage,
  fixtures: fixturesPage,
  matchCentre: matchCentrePage,
  matchDetail: matchDetailPage,
  playerRadar: playerRadarPage,
  topScorers: topScorersPage,
  topAssists: topAssistsPage,
  momentum: momentumPage,
  statsHub: statsHubPage,
  archive: archivePage,
  columns: columnsPage,
  news: newsPage,
  polls: pollsPage
};

/**
 * BAŞKA BİR ÜRETİCİYE AİT İNGİLİZCE ROTALAR.
 *
 * Aşağıdaki döngü, eşlemedeki her rotanın burada bir kurucusu olmasını
 * ŞART KOŞUYOR — ve bu doğru bir kapı: karşılığı yazılmamış bir rota
 * eklendiğinde dil kutusu 404'e bağlanır, hreflang çifti tek yönlü kalır.
 *
 * Ama her İngilizce sayfa bu dosyada doğmak zorunda değil. Millî takım
 * merkezi kendi üreticisinde (`generate-national-team-pages.mjs`) doğuyor,
 * çünkü iki dili aynı veriden, aynı bölüm sırasıyla basıyor; ikinci bir
 * kopya tutmak iki sayfanın sessizce ayrışmasıyla biterdi (aynı gerekçe
 * scripts/lib/featuredMatchSpotlight.mjs başında da yazılı).
 *
 * Kapı bu yüzden KALDIRILMIYOR, yalnızca sahibi bilinen rotalar muaf
 * tutuluyor — ve muafiyet bedava değil: dosyanın gerçekten üretilmiş
 * olduğu aşağıda DENETLENİYOR.
 *
 * Transfer radarı da kendi üreticisinde doğuyor
 * (`generate-transfer-radar-page.mjs`): iki dil aynı kayıttan basılıyor.
 */
const EXTERNAL_PAGE_OWNERS = {
  nationalTeam: "scripts/generate-national-team-pages.mjs",
  transferRadar: "scripts/generate-transfer-radar-page.mjs",
  turkishCup: "scripts/generate-en-turkish-cup-page.mjs",
  worldStars: "scripts/generate-world-stars-pages.mjs"
};

fs.mkdirSync(OUT_DIR, { recursive: true });

const onlyHome = process.argv.includes("--only-home");
const onlyNews = process.argv.includes("--only-news");
const ONLY_HOME_KEYS = new Set(["home", "todaysMatches"]);
const ONLY_NEWS_KEYS = new Set(["home", "news"]);

let written = 0;
for (const route of ROUTES) {
  const build = PAGE_BUILDERS[route.key];
  if (!build) {
    const owner = EXTERNAL_PAGE_OWNERS[route.key];
    if (onlyHome || onlyNews) continue;
    if (!owner) {
      throw new Error(`Route "${route.key}" has no English page builder; the route map and the generator disagree.`);
    }
    // Sahibi bilinen rota: sayfa başka bir üreticiden gelmek ZORUNDA.
    // Gelmediyse sessizce geçmek, dil kutusunu 404'e bağlamak olurdu.
    if (!fs.existsSync(path.join(root, route.en))) {
      throw new Error(`Route "${route.key}" is owned by ${owner} but ${route.en} was not generated.`);
    }
    continue;
  }
  if (onlyHome && !ONLY_HOME_KEYS.has(route.key)) continue;
  if (onlyNews && !ONLY_NEWS_KEYS.has(route.key)) continue;
  const target = path.join(root, route.en);
  let html = build();
  // `/en` eğik çizgisiz sunulur: göreli href'ler kök dizine düşmesin.
  if (DIRECTORY_LIKE_PAGES.has(route.en)) html = rootAbsoluteLinks(html, DIRECTORY_LIKE_PAGES.get(route.en));
  const previous = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
  if (previous !== html) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, html, "utf8");
    written += 1;
  }
}

// Karşılık denetimi: eşlemedeki her Türkçe sayfa gerçekten var mı? Yoksa dil
// kutusu 404'e bağlanır ve hreflang çifti tek yönlü kalır.
const missingTurkish = onlyHome || onlyNews
  ? []
  : ROUTES.filter((route) => !fs.existsSync(path.join(root, route.tr))).map((route) => route.tr);
if (missingTurkish.length) {
  throw new Error(`Route map points at missing Turkish pages: ${missingTurkish.join(", ")}`);
}

console.log(`English pages: ${written} written, ${ROUTES.length - written} unchanged (${ROUTES.length} routes).`);
console.log(`English pages: today=${TODAY} fixtures=${todaysMatches.length} standings=${standings.length}`);
