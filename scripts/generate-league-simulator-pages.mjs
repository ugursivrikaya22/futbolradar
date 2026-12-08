#!/usr/bin/env node
/**
 * LİG PUAN DURUMU SİMÜLATÖRÜ SAYFALARI — /super-lig-puan-durumu-simulatoru.html
 *
 * Kayıtlar: scripts/lib/leagueSimulatorData.mjs (şimdilik yalnız Süper Lig).
 * Hesap çekirdeği: services/leagueSimulator.js → tarayıcı kopyası
 * `lig-simulator-core.js` buradan üretilir. Arayüz: lig-simulator.js/.css.
 *
 * Veri derlemede sayfaya gömülür (resmî fikstür + oynanmış skorlar); çalışma
 * anında hiçbir ağ isteği yok. Veri doğrulanamazsa simülasyon basılmaz,
 * sayfa noindex boş durumla yayınlanır ve site haritasından çıkar.
 *
 * Ayrıca ilgili sayfalara (puan durumu, fikstür, haftanın maçları) işaretli,
 * idempotent bir bağlantı kutusu yazar. Zincirde ortak yerleşimden ÖNCE
 * koşar (scripts/lib/postprocessChain.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { siteFooter, siteHeader } from "./lib/layout.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";
import { URL_ENTRY_RE, wrapUrlset } from "./lib/sitemap.mjs";
import { SIMULATOR_LEAGUES } from "./lib/leagueSimulatorData.mjs";

const require = createRequire(import.meta.url);
const core = require("../services/leagueSimulator.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteUrl = "https://www.futbolradar.com";
const CORE_SOURCE = path.join(root, "services", "leagueSimulator.js");
export const CORE_FILE = "lig-simulator-core.js";
const CORE_BANNER = "/* ÜRETİLMİŞ DOSYA — kaynak: services/leagueSimulator.js. Elle düzenlemeyin;\n   `node scripts/generate-league-simulator-pages.mjs` ile yeniden üretilir. */\n";

const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");

function trDateTime(iso) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function pageMeta(league, data) {
  const season = data?.season ? data.season.replace("-", "/") : "";
  const shortSeason = data?.season ? data.season.replace(/^20(\d\d)-20(\d\d)$/, "20$1-$2") : "";
  return {
    canonical: `${siteUrl}/${league.file}`,
    title: `${league.name} Puan Durumu Simülatörü ${shortSeason} | FutbolRadar`.replace("  ", " "),
    description: `${league.name}'in kalan maçlarına skor gir ya da 1/X/2 seç; sezon sonu puan durumu TFF kurallarıyla anında hesaplansın, tablonu paylaş.`,
    h1: `${league.name} Puan Durumu Simülatörü`,
    season
  };
}

/** Tarayıcıya gömülen yük: kısa anahtarlar, maç kimliği yerine sezon sırası (g). */
export function compactPayload(league, data, canonical) {
  return {
    v: 1,
    lg: league.id,
    name: league.name,
    season: data.season,
    url: canonical,
    tb: league.tiebreak,
    legs: league.legs,
    zones: league.zones.map(({ key, from, to }) => ({ key, from, to })),
    teams: data.teams.map((t) => [t.id, t.name, t.officialRank, t.deduction]),
    rounds: data.rounds.map((r) => [r.round, r.dates]),
    played: data.played,
    fx: data.fixtures.map((f) => [f.g, f.round, f.home, f.away, f.kickoff ? Math.round(Date.parse(f.kickoff) / 60000) : 0])
  };
}

function simPayload(league, data) {
  return {
    tiebreak: league.tiebreak,
    legs: league.legs,
    zones: league.zones,
    teams: data.teams,
    played: data.played,
    fixtures: data.fixtures.map((f) => ({ ...f, id: String(f.g) }))
  };
}

const FAQ = [
  ["Puan eşitliğinde sıralama nasıl yapılıyor?", "TFF Futbol Müsabaka Talimatı'nın 9. maddesi uygulanır. Önce eşit puanlı takımların kendi aralarındaki maçlara bakılır: iki takımda ikili puan, sonra ikili averaj; üç veya daha fazla takımda yalnızca bu takımların maçlarından kurulan mini puan cetvelinde puan, averaj ve atılan gol. Deplasman golü üstünlük sağlamaz. Bunlar da eşitse genel averaj, sonra genel atılan gol gelir."],
  ["İkili averaj ne zaman devreye giriyor?", "TFF puan cetvelinde olduğu gibi, eşit puanlı takımların birbirleriyle oynayacağı maçların hepsi tamamlandığında. Biri henüz oynanmadıysa sıra genel averaj ve atılan golle belirlenir. Senin girdiğin skorlar da oynanmış maç sayılır."],
  ["Skor girmeden 1 / X / 2 seçersem ne olur?", "Ev sahibi galibiyeti 1-0, beraberlik 0-0, deplasman galibiyeti 0-1 sayılır. Averajı ve atılan golü etkilemek istersen iki kutuya skoru yaz."],
  ["Bölgeler neye göre renklendiriliyor?", "1. sıra şampiyonluk, 2-4. sıralar Avrupa kupaları, son üç sıra küme düşme hattıdır; sitedeki diğer Süper Lig puan durumu tablolarıyla aynı bölgelendirme. Türkiye Kupası sonucu Avrupa kupası haklarını değiştirebilir."],
  ["Tahminlerim kaydediliyor mu?", "Tahminlerin yalnızca bu tarayıcıda saklanır, sunucuya gönderilmez. Sayfaya döndüğünde kaldığın yerden devam edersin. Oynanan maçların gerçek skoru, o maça verdiğin tahminin yerine geçer."],
  ["Tablomu nasıl paylaşırım?", "\"Tablomu paylaş\" düğmesi tablonun FutbolRadar logolu bir görselini hazırlar; telefonda cihazının paylaşım menüsü açılır. Ayrıca tahminlerini taşıyan bir link oluşur: linki açan kişi aynı tabloyu görür."]
];

function staticTable(league, data) {
  const out = core.simulate(simPayload(league, data), {});
  return `<table class="ls-table">
                <caption class="sr-only">${escapeHtml(league.name)} tahmini puan durumu</caption>
                <thead><tr><th scope="col" class="c-rank">#</th><th scope="col" class="c-team">Takım</th><th scope="col"><abbr title="Oynanan">O</abbr></th><th scope="col" class="c-x"><abbr title="Galibiyet">G</abbr></th><th scope="col" class="c-x"><abbr title="Beraberlik">B</abbr></th><th scope="col" class="c-x"><abbr title="Mağlubiyet">M</abbr></th><th scope="col"><abbr title="Atılan gol">AG</abbr></th><th scope="col" class="c-x"><abbr title="Yenilen gol">YG</abbr></th><th scope="col"><abbr title="Averaj">Av</abbr></th><th scope="col" class="c-pts"><abbr title="Puan">P</abbr></th></tr></thead>
                <tbody data-ls-table>${core.tableRowsHtml(out.rows)}</tbody>
              </table>
              <ul class="ls-ties" data-ls-ties>${core.tieNotesHtml(out.rows)}</ul>`;
}

function staticRound(data) {
  const first = data.fixtures[0];
  if (!first) return { label: "", html: '<p class="ls-note">Sezonun kalan maçı yok.</p>' };
  const names = data.teams.map((t) => t.name);
  const round = data.rounds.find((r) => r.round === first.round);
  const items = data.fixtures.filter((f) => f.round === first.round).map((f) => core.matchItemHtml({ ...f, id: String(f.g) }, names, null)).join("");
  return { round: first.round, label: `${first.round}. Hafta${round?.dates ? ` · ${round.dates}` : ""}`, html: `<ul class="ls-matches">${items}</ul>` };
}

function relatedLinks(league) {
  const links = [
    [`./${league.standingsPage.replace(/\.html$/, "")}`, `${league.name} puan durumu`],
    [`./${league.fixturePage}`, `${league.name} fikstürü`],
    ["./super-lig-bu-hafta.html", "Süper Lig'de bu hafta"],
    ["./super-lig-kume-dusme-ve-averaj.html", "Küme düşme ve averaj kuralları"],
    ["./puan-durumu.html", "Tüm ligler puan durumu"],
    ["./tahmin-ligi", "Tahmin Ligi"]
  ];
  return `<aside class="evergreen-related" aria-labelledby="ls-related"><h2 id="ls-related">Puan durumundan devam et</h2><div class="evergreen-link-grid">${links.map(([href, label]) => `<a href="${href}">${escapeHtml(label)}</a>`).join("")}</div></aside>`;
}

const ICON = {
  dice: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="8.5" r="1.4"/><circle cx="15.5" cy="15.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/></svg>',
  reset: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

export function renderPage(league, result) {
  const ok = Boolean(result && result.ok);
  const data = ok ? result.data : null;
  const meta = pageMeta(league, data);
  const dataDate = (data?.verifiedAt ? new Date(data.verifiedAt) : new Date()).toISOString().slice(0, 10);
  const standingsUrl = `${siteUrl}/${league.standingsPage.replace(/\.html$/, "")}`;
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebApplication", "@id": `${meta.canonical}#app`, name: meta.h1, url: meta.canonical, applicationCategory: "SportsApplication", operatingSystem: "Web", browserRequirements: "JavaScript", inLanguage: "tr-TR", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "TRY" }, description: meta.description, dateModified: dataDate, publisher: { "@type": "Organization", name: "FutbolRadar", url: `${siteUrl}/` } },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Ana Sayfa", item: `${siteUrl}/` }, { "@type": "ListItem", position: 2, name: `${league.name} Puan Durumu`, item: standingsUrl }, { "@type": "ListItem", position: 3, name: "Puan Durumu Simülatörü", item: meta.canonical }] },
      ...(ok ? [{ "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] : [])
    ]
  };
  const round = ok ? staticRound(data) : null;
  const zonesLegend = league.zones.map((z) => {
    const from = z.from < 0 ? `son ${-z.from}` : z.from === z.to ? `${z.from}.` : `${z.from}-${z.to}.`;
    return `<li><i class="z-${z.key}" aria-hidden="true"></i>${escapeHtml(z.label)} <small>(${from})</small></li>`;
  }).join("");
  const body = ok
    ? `<div class="ls-toolbar" role="toolbar" aria-label="Simülatör işlemleri">
            <button type="button" class="ls-btn" data-ls-random disabled>${ICON.dice}<span>Kalan maçları rastgele doldur</span></button>
            <button type="button" class="ls-btn ghost" data-ls-reset disabled>${ICON.reset}<span>Sıfırla</span></button>
            <button type="button" class="ls-btn primary" data-ls-share disabled>${ICON.share}<span>Tablomu paylaş</span></button>
          </div>
          <div class="ls-banner" data-ls-banner hidden></div>
          <div class="ls-grid">
            <section class="ls-card ls-fixtures" aria-labelledby="ls-fixtures-h">
              <div class="ls-card-head"><h2 id="ls-fixtures-h">Kalan maçlar</h2><span class="ls-count" data-ls-count role="status" aria-live="polite">${data.fixtures.length} maç kaldı</span></div>
              <div class="ls-round-nav"><button type="button" class="ls-btn icon" data-ls-prev aria-label="Önceki hafta" disabled>‹</button><label class="sr-only" for="ls-round">Hafta seç</label><select id="ls-round" data-ls-round disabled><option>${escapeHtml(round.label)}</option></select><button type="button" class="ls-btn icon" data-ls-next aria-label="Sonraki hafta" disabled>›</button></div>
              <div data-ls-matches>${round.html}</div>
              <p class="ls-note">1 = ev sahibi kazanır (1-0), X = beraberlik (0-0), 2 = deplasman kazanır (0-1). Skor kutuları averajı ve atılan golü değiştirir.</p>
            </section>
            <section class="ls-card ls-standings" aria-labelledby="ls-table-h">
              <div class="ls-card-head"><h2 id="ls-table-h">Senin tablon</h2><span class="ls-count" data-ls-applied></span></div>
              <div class="ls-table-wrap">${staticTable(league, data)}</div>
              <ul class="ls-legend">${zonesLegend}</ul>
            </section>
          </div>
          <dialog class="ls-dialog" data-ls-dialog aria-labelledby="ls-dialog-h">
            <div class="ls-dialog-head"><h2 id="ls-dialog-h">Tablomu paylaş</h2><button type="button" class="ls-btn icon ghost" data-ls-close aria-label="Kapat">×</button></div>
            <div class="ls-preview" data-ls-preview><p class="ls-note">Görsel hazırlanıyor…</p></div>
            <div class="ls-share-actions">
              <button type="button" class="ls-btn primary" data-ls-native hidden>${ICON.share}<span>Paylaş…</span></button>
              <a class="ls-btn" data-ls-download download="futbolradar-${league.id}-tahminim.png" href="#">Görseli indir</a>
            </div>
            <div class="ls-social" aria-label="Sosyal ağda paylaş">
              <a class="ls-social-btn is-x" data-ls-social="x" target="_blank" rel="noopener" href="#">X'te paylaş</a>
              <a class="ls-social-btn is-fb" data-ls-social="facebook" target="_blank" rel="noopener" href="#">Facebook</a>
              <a class="ls-social-btn is-wa" data-ls-social="whatsapp" target="_blank" rel="noopener" href="#">WhatsApp</a>
            </div>
            <label class="ls-label" for="ls-link">Tahmin linkin</label>
            <div class="ls-linkrow"><input id="ls-link" data-ls-link readonly><button type="button" class="ls-btn" data-ls-copy>Kopyala</button></div>
            <p class="ls-note" data-ls-share-status role="status" aria-live="polite">Linki açan kişi aynı tahminleri ve aynı tabloyu görür.</p>
          </dialog>
          <script type="application/json" id="ls-data">${JSON.stringify(compactPayload(league, data, meta.canonical)).replaceAll("<", "\\u003c")}</script>
          <noscript><p class="ls-note">Simülatör JavaScript ile çalışır. Yukarıda güncel puan durumu ve sıradaki hafta okunabilir.</p></noscript>
          <section class="ls-card ls-faq" aria-labelledby="ls-faq-h"><h2 id="ls-faq-h">Nasıl hesaplanıyor?</h2>${FAQ.map(([q, a]) => `<details><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join("")}</section>`
    : `<div class="standings-empty" data-card="simulator-unavailable"><strong>Simülatör şu an kapalı</strong><p>Resmî fikstür ve sonuç listesi doğrulanamadığı için simülasyon gösterilmiyor. Veri tutarlı hâle geldiğinde sayfa kendiliğinden açılır.</p><a class="detail-link" href="./${escapeHtml(league.standingsPage.replace(/\.html$/, ""))}">Güncel puan durumunu gör</a></div>`;
  const freshness = ok
    ? `<p class="evergreen-freshness">Başlangıç tablosu: TFF fikstür ve sonuç listesi, <time datetime="${escapeHtml(data.verifiedAt || "")}">${escapeHtml(trDateTime(data.verifiedAt))}</time> (TSİ) · ${data.played.length} maç oynandı, ${data.fixtures.length} maç kaldı.</p>`
    : "";
  return `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(meta.title)}</title>
    <meta name="description" content="${escapeHtml(meta.description)}" />
    <meta name="robots" content="${ok ? ROBOTS_INDEX : ROBOTS_NOINDEX_FOLLOW}" />
    <link rel="canonical" href="${meta.canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="tr_TR" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${escapeHtml(meta.title)}" />
    <meta property="og:description" content="${escapeHtml(meta.description)}" />
    <meta property="og:url" content="${meta.canonical}" />
    <meta property="og:image" content="${siteUrl}/assets/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(meta.title)}" />
    <meta name="twitter:description" content="${escapeHtml(meta.description)}" />
    <meta name="twitter:image" content="${siteUrl}/assets/og-image.png" />
    <link rel="icon" href="./favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="./page.css" />
    <link rel="stylesheet" href="./lig-simulator.css" />
    <script type="application/ld+json">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>
  </head>
  <body>
    <div class="site-shell">
      ${siteHeader({ base: "./" })}
      <main class="evergreen-page ls-page" id="lig-simulator">
        <div class="container">
          <nav class="evergreen-breadcrumb" aria-label="İçerik yolu"><a href="./">Ana Sayfa</a><span aria-hidden="true">/</span><a href="./${escapeHtml(league.standingsPage.replace(/\.html$/, ""))}">${escapeHtml(league.name)} Puan Durumu</a><span aria-hidden="true">/</span><span aria-current="page">Simülatör</span></nav>
          <header class="evergreen-hero ls-hero">
            <span class="section-kicker">${escapeHtml(league.name)}${meta.season ? ` · ${escapeHtml(meta.season)}` : ""}</span>
            <h1>${escapeHtml(meta.h1)}</h1>
            <p>Kalan maçlara skor gir ya da hızlıca 1 / X / 2 seç; sezon sonu puan durumu puan, averaj ve atılan golle anında yeniden hesaplanır. Eşitlikte TFF'nin resmî sıralama kuralları uygulanır.</p>
            ${freshness}
          </header>
          ${body}
          ${relatedLinks(league)}
        </div>
      </main>
      ${siteFooter({ base: "./" })}
    </div>
    <script src="./site.js" defer></script>
${ok ? `    <script src="./${CORE_FILE}" defer></script>
    <script src="./lig-simulator.js" defer></script>
` : ""}  </body>
</html>\n`;
}

/* ---------------- İlgili sayfalara bağlantı kutusu ---------------- */
const LINK_START = "<!-- league-simulator-link:start -->";
const LINK_END = "<!-- league-simulator-link:end -->";

export function linkBlock(league) {
  return `${LINK_START}<aside class="container evergreen-related ls-promo" aria-label="${escapeHtml(league.name)} puan durumu simülatörü"><h2>Sezon sonu tablosunu sen belirle</h2><p>Kalan maçlara skor gir, ${escapeHtml(league.name)} puan durumu TFF eşitlik kurallarıyla anında yeniden hesaplansın; tablonu paylaş.</p><div class="evergreen-link-grid"><a href="./${league.file}">${escapeHtml(league.name)} puan durumu simülatörü</a></div></aside>${LINK_END}`;
}

export function injectLink(html, block) {
  const stripped = html.replace(new RegExp(`${LINK_START}[\\s\\S]*?${LINK_END}\\n?`, "g"), "");
  if (!block) return stripped;
  const at = stripped.lastIndexOf("</main>");
  if (at === -1) return stripped;
  return `${stripped.slice(0, at)}${block}\n${stripped.slice(at)}`;
}

export const LINK_PAGES = {
  "super-lig": ["super-lig-puan-durumu.html", "puan-durumu.html", "super-lig-fikstur.html", "super-lig-bu-hafta.html", "haftanin-maclari.html"]
};

function updateSitemap(file, canonical, include, lastmod) {
  if (!fs.existsSync(file)) return;
  const xml = fs.readFileSync(file, "utf8");
  const existing = (xml.match(URL_ENTRY_RE) || []).filter((entry) => !entry.includes(`<loc>${canonical}</loc>`));
  const fresh = include ? [`  <url>\n    <loc>${canonical}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>`] : [];
  const next = wrapUrlset([...existing, ...fresh]);
  const strip = (text) => text.replace(/<lastmod>[^<]*<\/lastmod>/g, "");
  if (strip(next) !== strip(xml)) fs.writeFileSync(file, next, "utf8");
}

function writeIfChanged(target, content) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const previous = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
  if (previous !== content) fs.writeFileSync(target, content, "utf8");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const coreText = `${CORE_BANNER}${fs.readFileSync(CORE_SOURCE, "utf8")}`;
  for (const outputRoot of [root, path.join(root, "public")]) writeIfChanged(path.join(outputRoot, CORE_FILE), coreText);
  for (const league of SIMULATOR_LEAGUES) {
    const result = league.load(root);
    const html = renderPage(league, result);
    for (const outputRoot of [root, path.join(root, "public")]) writeIfChanged(path.join(outputRoot, league.file), html);
    const meta = pageMeta(league, result.ok ? result.data : null);
    const lastmod = (result.ok && result.data.verifiedAt ? new Date(result.data.verifiedAt) : new Date()).toISOString().slice(0, 10);
    for (const sitemap of [path.join(root, "sitemap.xml"), path.join(root, "public", "sitemap.xml")]) updateSitemap(sitemap, meta.canonical, result.ok, lastmod);
    const block = result.ok ? linkBlock(league) : "";
    for (const page of LINK_PAGES[league.id] || []) {
      const file = path.join(root, page);
      if (!fs.existsSync(file)) continue;
      const before = fs.readFileSync(file, "utf8");
      const after = injectLink(before, block);
      if (after !== before) fs.writeFileSync(file, after, "utf8");
    }
    if (result.ok) console.log(`[league-simulator] ${league.file}: ${result.data.teams.length} takım, ${result.data.played.length} oynanmış, ${result.data.fixtures.length} kalan maç`);
    else console.warn(`[league-simulator] ${league.file}: simülasyon basılmadı (noindex boş durum): ${result.reason}`);
  }
}
