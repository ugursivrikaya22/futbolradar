#!/usr/bin/env node
/**
 * YILIN 11'İ 2026 — OKUR KENDİ 11'İNİ KURAR.
 *
 *   Türkçe:    /yilin-11i-2026.html
 *   İngilizce: /en/team-of-the-year-2026.html
 *
 * Oy SAYILMAZ: okur dizilişini seçer, adaylardan 11'ini kurar ve futbolradar
 * logolu saha görselini indirir ya da paylaşır. Sunucuya hiçbir şey gitmez;
 * seçim yalnızca okurun tarayıcısında saklanır.
 *
 * Adaylar `data/year-xi-2026.json` içinde; her oyuncunun güncel kulübü
 * kaynakla doğrulanmış olmalı (kaynaklar dosyanın başında). Aday listesi
 * HTML'e de basılır: arama motoru ve JavaScript'siz okur listeyi görür.
 *
 * Saha görseli Haftanın 11'i ile AYNI çizimdir (scripts/lib/teamOfWeekPitch.mjs).
 * Tarayıcı kopyası `yilin-11i-pitch.js` buradan üretilir; elle düzenlenmez.
 *
 * Ayrıca anketler sayfasına işaretli, idempotent bir bağlantı kutusu yazar.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteFooter, siteHeader } from "./lib/layout.mjs";
import { ROBOTS_INDEX } from "./lib/robots.mjs";
import { URL_ENTRY_RE, wrapUrlset } from "./lib/sitemap.mjs";

const root = process.env.YEAR_XI_ROOT
  ? path.resolve(process.env.YEAR_XI_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteUrl = "https://www.futbolradar.com";

export const FILES = { tr: "yilin-11i-2026.html", en: "en/team-of-the-year-2026.html" };
export const PITCH_FILE = "yilin-11i-pitch.js";
const PITCH_SOURCE = path.join(root, "scripts", "lib", "teamOfWeekPitch.mjs");
export const LINES = ["GK", "DF", "MF", "FW"];

/** Dizilişler: kaleden hücuma çizgiler. DM/AM adayları orta sahadan seçilir. */
export const FORMATIONS = {
  "4-3-3": [["DF", 4], ["MF", 3], ["FW", 3]],
  "4-4-2": [["DF", 4], ["MF", 4], ["FW", 2]],
  "4-2-3-1": [["DF", 4], ["DM", 2], ["AM", 3], ["FW", 1]],
  "3-5-2": [["DF", 3], ["MF", 5], ["FW", 2]],
  "3-4-3": [["DF", 3], ["MF", 4], ["FW", 3]]
};

const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#039;");

export const COPY = {
  tr: {
    lang: "tr", htmlLang: "tr", ogLocale: "tr_TR", inLanguage: "tr-TR",
    title: "Yılın 11'i 2026: Kendi 11'ini Kur ve Paylaş | FutbolRadar",
    description: "2026'nın en iyi 11'ini sen seç: Süper Lig yıldızları ve Avrupa'daki Türk futbolcular arasından dizilişini kur, futbolradar logolu görselini X ve WhatsApp'ta paylaş.",
    kicker: "Yıl sonu · 2026",
    h1: "Yılın 11'i 2026: Kendi 11'ini Kur",
    intro: "2026'da Süper Lig'de ve Avrupa'da Türk futbolcular arasında kimler parladı? Dizilişini seç, her mevkiye bir oyuncu koy, 11'in tamamlanınca futbolradar logolu görselini indir ya da doğrudan paylaş.",
    freshness: (date, count) => `${count} aday · kulüpler ${date} tarihinde doğrulandı. Oy sayılmaz; seçimin yalnızca bu tarayıcıda saklanır.`,
    breadcrumbHome: "Ana Sayfa", breadcrumbPolls: "Anketler", breadcrumbSelf: "Yılın 11'i 2026",
    pollsHref: "/anketler.html",
    formation: "Diziliş", reset: "Sıfırla", build: "Görselimi oluştur",
    progress: "{n}/11 oyuncu seçildi",
    lines: { GK: "Kaleci", DF: "Defans", DM: "Ön libero", MF: "Orta saha", AM: "Ofansif orta saha", FW: "Hücum" },
    linesShort: { GK: "KL", DF: "DF", DM: "DOS", MF: "OS", AM: "OOS", FW: "HÜC" },
    groups: { "super-lig": "Süper Lig", avrupa: "Avrupa'daki Türkler" },
    pickTitle: "Oyuncu seç", search: "Oyuncu ya da kulüp ara", allLines: "Tüm mevkileri göster", remove: "Bu mevkiyi boşalt", close: "Kapat",
    shareTitle: "11'ini paylaş", preparing: "Görsel hazırlanıyor…", native: "Paylaş…", download: "Görseli indir",
    x: "X'te paylaş", whatsapp: "WhatsApp", copied: "Görsel indirildi. X'te gönderine görseli eklemeyi unutma.",
    shareText: (names) => `2026'nın 11'i benim için bu: ${names}. Seninki hangisi?`,
    shareShort: "2026'nın 11'imi kurdum. Seninki hangisi?",
    hashtags: "#futbolradar #Yılın11i",
    imageTitle: ["Yılın 11'i"], imageLabel: "2026 · Benim seçimim",
    candidatesTitle: "Adaylar", candidatesLead: "Süper Lig'de oynayan yıldızlar ve Avrupa'daki Türk futbolcular, mevkilerine göre.",
    noscript: "11'ini kurmak için JavaScript gerekir. Aday listesi aşağıda.",
    faq: [
      ["Oyum sayılıyor mu?", "Hayır. Bu bir oylama değil: herkes kendi 11'ini kurar ve paylaşır. Seçimin sunucuya gönderilmez, yalnızca bu tarayıcıda saklanır; sayfaya döndüğünde kaldığın yerden devam edersin."],
      ["Adaylar nasıl belirlendi?", "Süper Lig'de bu yıl öne çıkan oyuncular (gol krallığı, futbolradar Haftanın 11'i ve büyük kulüplerin kadroları) ile Avrupa'nın büyük liglerinde oynayan Türk futbolcular. Her oyuncunun güncel kulübü kaynakla doğrulandı."],
      ["Bir oyuncuyu kendi mevkisi dışında oynatabilir miyim?", "Evet. Oyuncu seçerken \"Tüm mevkileri göster\" kutusunu işaretlersen bütün adaylar listelenir."],
      ["Görseli X'te nasıl paylaşırım?", "Telefonda \"Paylaş…\" düğmesi görseli doğrudan X'e, WhatsApp'a ya da Instagram'a gönderir. Bilgisayarda görseli indir, \"X'te paylaş\" ile açılan gönderiye ekle."]
    ]
  },
  en: {
    lang: "en", htmlLang: "en", ogLocale: "en_US", inLanguage: "en",
    title: "Team of the Year 2026: Build and Share Your XI | FutbolRadar",
    description: "Pick your best XI of 2026 from Süper Lig stars and Turkish players in Europe's top leagues, then share a FutbolRadar pitch graphic on X and WhatsApp.",
    kicker: "Year in review · 2026",
    h1: "Team of the Year 2026: Build Your XI",
    intro: "Who shone in 2026 in the Turkish Süper Lig and among Turkish players across Europe? Choose a formation, fill every position and, once your XI is complete, download or share your FutbolRadar pitch graphic.",
    freshness: (date, count) => `${count} candidates · clubs verified on ${date}. No votes are counted; your picks stay in this browser.`,
    breadcrumbHome: "Home", breadcrumbPolls: "Polls", breadcrumbSelf: "Team of the Year 2026",
    pollsHref: "/en/",
    formation: "Formation", reset: "Reset", build: "Create my graphic",
    progress: "{n}/11 players picked",
    lines: { GK: "Goalkeeper", DF: "Defence", DM: "Defensive midfield", MF: "Midfield", AM: "Attacking midfield", FW: "Attack" },
    linesShort: { GK: "GK", DF: "DF", DM: "DM", MF: "MF", AM: "AM", FW: "FW" },
    groups: { "super-lig": "Süper Lig", avrupa: "Turkish players in Europe" },
    pickTitle: "Pick a player", search: "Search player or club", allLines: "Show all positions", remove: "Clear this position", close: "Close",
    shareTitle: "Share your XI", preparing: "Preparing the graphic…", native: "Share…", download: "Download graphic",
    x: "Share on X", whatsapp: "WhatsApp", copied: "Graphic downloaded. Attach it to your post on X.",
    shareText: (names) => `My 2026 Team of the Year: ${names}. What's yours?`,
    shareShort: "I built my 2026 Team of the Year. What's yours?",
    hashtags: "#futbolradar #TeamOfTheYear",
    imageTitle: ["Team of", "the Year"], imageLabel: "2026 · My picks",
    candidatesTitle: "Candidates", candidatesLead: "Süper Lig stars and Turkish players in Europe, by position.",
    noscript: "Building your XI needs JavaScript. The candidate list is below.",
    faq: [
      ["Is my pick counted as a vote?", "No. This is not a poll: everyone builds and shares their own XI. Your picks are not sent anywhere; they stay in this browser so you can pick up where you left off."],
      ["How were the candidates chosen?", "Players who stood out in the Süper Lig this year (top scorers, FutbolRadar Team of the Week and the big clubs' squads) and Turkish players in Europe's major leagues. Every player's current club was checked against a source."],
      ["Can I play someone out of position?", "Yes. Tick \"Show all positions\" when picking and every candidate is listed."],
      ["How do I share the graphic on X?", "On a phone, \"Share…\" sends the graphic straight to X, WhatsApp or Instagram. On a computer, download the graphic and attach it to the post that \"Share on X\" opens."]
    ]
  }
};

export function loadData(base = root) {
  const data = JSON.parse(fs.readFileSync(path.join(base, "data", "year-xi-2026.json"), "utf8"));
  const seen = new Set();
  for (const player of data.players) {
    if (!player.id || !player.name || !player.club) throw new Error(`year-xi: eksik alan: ${JSON.stringify(player)}`);
    if (!LINES.includes(player.line)) throw new Error(`year-xi: geçersiz mevki ${player.line}: ${player.id}`);
    if (!["super-lig", "avrupa"].includes(player.group)) throw new Error(`year-xi: geçersiz grup ${player.group}: ${player.id}`);
    if (seen.has(player.id)) throw new Error(`year-xi: tekrar eden oyuncu ${player.id}`);
    seen.add(player.id);
  }
  for (const line of LINES) {
    const need = Math.max(...Object.values(FORMATIONS).map((rows) => rows
      .filter(([key]) => (key === "DM" || key === "AM" ? "MF" : key) === line)
      .reduce((sum, [, count]) => sum + count, line === "GK" ? 1 : 0)));
    const have = data.players.filter((player) => player.line === line).length;
    if (have < need) throw new Error(`year-xi: ${line} için en az ${need} aday gerekir, ${have} var`);
  }
  return data;
}

/** Saha çizimi kütüphanesinin tarayıcı kopyası: `export` kaldırılır, window.FRPitch'e bağlanır. */
export function browserPitchSource(source) {
  const body = source.replace(/^export\s+(?=(const|function)\b)/gm, "");
  return "/* ÜRETİLMİŞ DOSYA — kaynak: scripts/lib/teamOfWeekPitch.mjs. Elle düzenlemeyin;\n" +
    "   `node scripts/generate-year-xi-pages.mjs` ile yeniden üretilir. */\n" +
    "(function () {\n" + body +
    "\nwindow.FRPitch = { teamOfWeekPitchSvg: teamOfWeekPitchSvg, normalizeTeamOfWeek: normalizeTeamOfWeek, LINES: LINES };\n})();\n";
}

function candidatesHtml(data, copy) {
  return LINES.map((line) => {
    const rows = data.players.filter((player) => player.line === line);
    const items = rows.map((player) =>
      `<li data-group="${player.group}"><strong>${escapeHtml(player.name)}</strong><span>${escapeHtml(player.club)}</span>${player.group === "avrupa" ? `<em>${escapeHtml(copy.groups.avrupa)}</em>` : ""}</li>`
    ).join("");
    return `<section class="yxi-cand-line" aria-labelledby="yxi-cand-${line}"><h3 id="yxi-cand-${line}">${escapeHtml(copy.lines[line])} <small>(${rows.length})</small></h3><ul class="yxi-cand-list">${items}</ul></section>`;
  }).join("");
}

export function payload(data, locale) {
  const copy = COPY[locale];
  return {
    v: 1,
    locale,
    year: data.year,
    url: `${siteUrl}/${FILES[locale]}`,
    storageKey: "fr-yilin-11i-2026",
    formations: FORMATIONS,
    players: data.players.map((p) => [p.id, p.name, p.club, p.line, p.group]),
    t: {
      progress: copy.progress, lines: copy.lines, linesShort: copy.linesShort, groups: copy.groups,
      pickTitle: copy.pickTitle, search: copy.search, allLines: copy.allLines, remove: copy.remove,
      preparing: copy.preparing, copied: copy.copied, shareText: copy.shareText("{names}"), shareShort: copy.shareShort,
      hashtags: copy.hashtags, imageTitle: copy.imageTitle, imageLabel: copy.imageLabel
    }
  };
}

export function renderPage(data, locale) {
  const copy = COPY[locale];
  const canonical = `${siteUrl}/${FILES[locale]}`;
  const trUrl = `${siteUrl}/${FILES.tr}`;
  const enUrl = `${siteUrl}/${FILES.en}`;
  const altHref = locale === "tr" ? `/${FILES.en}` : `/${FILES.tr}`;
  const base = locale === "tr" ? "./" : "../";
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebApplication", "@id": `${canonical}#app`, name: copy.h1, url: canonical, applicationCategory: "SportsApplication", operatingSystem: "Web", browserRequirements: "JavaScript", inLanguage: copy.inLanguage, isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "TRY" }, description: copy.description, dateModified: data.verifiedAt, publisher: { "@type": "Organization", name: "FutbolRadar", url: `${siteUrl}/` } },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: copy.breadcrumbHome, item: locale === "tr" ? `${siteUrl}/` : `${siteUrl}/en/` }, { "@type": "ListItem", position: 2, name: copy.breadcrumbSelf, item: canonical }] },
      { "@type": "FAQPage", mainEntity: copy.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }
    ]
  };
  const formations = Object.keys(FORMATIONS).map((key, index) =>
    `<button type="button" class="yxi-chip" data-yxi-formation="${key}" aria-pressed="${index === 0 ? "true" : "false"}">${key}</button>`).join("");
  const json = JSON.stringify(payload(data, locale)).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="${copy.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(copy.title)}</title>
    <meta name="description" content="${escapeHtml(copy.description)}" />
    <meta name="robots" content="${ROBOTS_INDEX}" />
    <link rel="canonical" href="${canonical}" />
    <link rel="alternate" hreflang="tr-TR" href="${trUrl}" />
    <link rel="alternate" hreflang="en" href="${enUrl}" />
    <link rel="alternate" hreflang="x-default" href="${trUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="${copy.ogLocale}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:title" content="${escapeHtml(copy.title)}" />
    <meta property="og:description" content="${escapeHtml(copy.description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${siteUrl}/assets/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(copy.title)}" />
    <meta name="twitter:description" content="${escapeHtml(copy.description)}" />
    <meta name="twitter:image" content="${siteUrl}/assets/og-image.png" />
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="${base}page.css" />
    <link rel="stylesheet" href="${base}yilin-11i.css" />
    <script type="application/ld+json">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>
  </head>
  <body>
    <div class="site-shell">
      ${siteHeader({ base, locale, altHref })}
      <main class="evergreen-page yxi-page" id="yilin-11i">
        <div class="container">
          <nav class="evergreen-breadcrumb" aria-label="${locale === "tr" ? "İçerik yolu" : "Breadcrumb"}"><a href="${locale === "tr" ? "./" : "./"}">${escapeHtml(copy.breadcrumbHome)}</a><span aria-hidden="true">/</span><span aria-current="page">${escapeHtml(copy.breadcrumbSelf)}</span></nav>
          <header class="evergreen-hero yxi-hero">
            <span class="section-kicker">${escapeHtml(copy.kicker)}</span>
            <h1>${escapeHtml(copy.h1)}</h1>
            <p>${escapeHtml(copy.intro)}</p>
            <p class="evergreen-freshness">${escapeHtml(copy.freshness(data.verifiedAt, data.players.length))}</p>
          </header>
          <section class="yxi-builder" aria-label="${escapeHtml(copy.h1)}" data-yxi-root hidden>
            <div class="yxi-toolbar">
              <div class="yxi-formations" role="group" aria-label="${escapeHtml(copy.formation)}"><span class="yxi-label">${escapeHtml(copy.formation)}</span>${formations}</div>
              <span class="yxi-progress" data-yxi-progress role="status" aria-live="polite"></span>
            </div>
            <div class="yxi-pitch" data-yxi-pitch></div>
            <div class="yxi-actions">
              <button type="button" class="yxi-btn ghost" data-yxi-reset>${escapeHtml(copy.reset)}</button>
              <button type="button" class="yxi-btn primary" data-yxi-build disabled>${escapeHtml(copy.build)}</button>
            </div>
          </section>
          <noscript><p class="yxi-note">${escapeHtml(copy.noscript)}</p></noscript>
          <dialog class="yxi-dialog" data-yxi-picker aria-labelledby="yxi-picker-h">
            <div class="yxi-dialog-head"><h2 id="yxi-picker-h" data-yxi-picker-title>${escapeHtml(copy.pickTitle)}</h2><button type="button" class="yxi-btn icon ghost" data-yxi-close aria-label="${escapeHtml(copy.close)}">×</button></div>
            <label class="sr-only" for="yxi-search">${escapeHtml(copy.search)}</label>
            <input id="yxi-search" class="yxi-search" type="search" placeholder="${escapeHtml(copy.search)}" autocomplete="off" data-yxi-search />
            <label class="yxi-check"><input type="checkbox" data-yxi-all /> ${escapeHtml(copy.allLines)}</label>
            <div class="yxi-options" data-yxi-options></div>
            <button type="button" class="yxi-btn ghost" data-yxi-clear hidden>${escapeHtml(copy.remove)}</button>
          </dialog>
          <dialog class="yxi-dialog yxi-share" data-yxi-share aria-labelledby="yxi-share-h">
            <div class="yxi-dialog-head"><h2 id="yxi-share-h">${escapeHtml(copy.shareTitle)}</h2><button type="button" class="yxi-btn icon ghost" data-yxi-close aria-label="${escapeHtml(copy.close)}">×</button></div>
            <div class="yxi-preview" data-yxi-preview><p class="yxi-note">${escapeHtml(copy.preparing)}</p></div>
            <div class="yxi-share-actions">
              <button type="button" class="yxi-btn primary" data-yxi-native hidden>${escapeHtml(copy.native)}</button>
              <button type="button" class="yxi-btn" data-yxi-download disabled>${escapeHtml(copy.download)}</button>
              <button type="button" class="yxi-btn is-x" data-yxi-social="x">${escapeHtml(copy.x)}</button>
              <button type="button" class="yxi-btn is-wa" data-yxi-social="whatsapp">${escapeHtml(copy.whatsapp)}</button>
            </div>
            <p class="yxi-note" data-yxi-status role="status" aria-live="polite"></p>
          </dialog>
          <section class="evergreen-section yxi-candidates" aria-labelledby="yxi-cand-h">
            <h2 id="yxi-cand-h">${escapeHtml(copy.candidatesTitle)}</h2>
            <p class="yxi-lead">${escapeHtml(copy.candidatesLead)}</p>
            <div class="yxi-cand-grid">${candidatesHtml(data, copy)}</div>
          </section>
          <section class="evergreen-section yxi-faq" aria-labelledby="yxi-faq-h"><h2 id="yxi-faq-h">${locale === "tr" ? "Sık sorulanlar" : "FAQ"}</h2>${copy.faq.map(([q, a]) => `<details><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join("")}</section>
          <script type="application/json" id="yxi-data">${json}</script>
        </div>
      </main>
      ${siteFooter({ base, locale })}
    </div>
    <script src="${base}site.js" defer></script>
    <script src="${base}${PITCH_FILE}" defer></script>
    <script src="${base}yilin-11i.js" defer></script>
  </body>
</html>
`;
}

/* ---------- Anketler sayfasına bağlantı kutusu ---------- */
const LINK_START = "<!-- year-xi-link:start -->";
const LINK_END = "<!-- year-xi-link:end -->";
export function linkBlock() {
  return `${LINK_START}<aside class="container evergreen-related yxi-promo" aria-label="Yılın 11'i 2026"><h2>Yılın 11'i 2026: kendi 11'ini kur</h2><p>Süper Lig yıldızları ve Avrupa'daki Türkler arasından 2026'nın 11'ini seç, futbolradar logolu görselini paylaş.</p><div class="evergreen-link-grid"><a href="./${FILES.tr}">Yılın 11'ini kur</a></div></aside>${LINK_END}`;
}
export function injectLink(html, block) {
  const stripped = html.replace(new RegExp(`${LINK_START}[\\s\\S]*?${LINK_END}\\n?`, "g"), "");
  if (!block) return stripped;
  const at = stripped.lastIndexOf("</main>");
  if (at === -1) return stripped;
  return `${stripped.slice(0, at)}${block}\n${stripped.slice(at)}`;
}
export const LINK_PAGES = ["anketler.html"];

function updateSitemap(file, canonical, lastmod) {
  if (!fs.existsSync(file)) return;
  const xml = fs.readFileSync(file, "utf8");
  const existing = (xml.match(URL_ENTRY_RE) || []).filter((entry) => !entry.includes(`<loc>${canonical}</loc>`));
  const fresh = `  <url>\n    <loc>${canonical}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`;
  const next = wrapUrlset([...existing, fresh]);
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
  const data = loadData();
  const outputs = [root, path.join(root, "public")].filter((dir) => dir === root || fs.existsSync(dir));
  const pitch = browserPitchSource(fs.readFileSync(PITCH_SOURCE, "utf8"));
  for (const out of outputs) writeIfChanged(path.join(out, PITCH_FILE), pitch);
  for (const locale of ["tr", "en"]) {
    const html = renderPage(data, locale);
    for (const out of outputs) writeIfChanged(path.join(out, FILES[locale]), html);
  }
  for (const sitemap of [path.join(root, "sitemap.xml"), path.join(root, "public", "sitemap.xml")]) {
    for (const locale of ["tr", "en"]) updateSitemap(sitemap, `${siteUrl}/${FILES[locale]}`, data.verifiedAt);
  }
  for (const page of LINK_PAGES) {
    for (const out of outputs) {
      const file = path.join(out, page);
      if (!fs.existsSync(file)) continue;
      const before = fs.readFileSync(file, "utf8");
      const after = injectLink(before, linkBlock());
      if (after !== before) fs.writeFileSync(file, after, "utf8");
    }
  }
  console.log(`[year-xi] ${FILES.tr} + ${FILES.en}: ${data.players.length} aday`);
}
