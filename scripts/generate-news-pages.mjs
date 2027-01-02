import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
// Dış kaynak künyesi `nofollow` taşır; kural services/sourceLinks.js.
const { SOURCE_LINK_REL } = createRequire(import.meta.url)("../services/sourceLinks.js");
// Hangi haberin kalıcı sayfası olduğu kuralı servistedir; ana sayfa kartları
// da aynı listeden besleniyor, böylece "kart var ama sayfa yok" durumu
// (canlıda 404 veren iki bağlantı) yapısal olarak imkânsız.
const { publishableNews } = createRequire(import.meta.url)("../services/newsFeed.js");
const { teamHubFile } = createRequire(import.meta.url)("../services/teamHubLinks.js");
// Haber durumu rozeti — İngilizce tarafla aynı servis, aynı ölçü.
const { columnShareHtml } = createRequire(import.meta.url)("../services/columnShare.js");
const { editorialStatusOf } = createRequire(import.meta.url)("../services/editorialStatus.js");
const { writeDynamicRoutePairs } = createRequire(import.meta.url)("../services/i18n.js");
import { siteHeader, siteFooter, escapeLayoutHtml as escapeHtml } from "./lib/layout.mjs";
import { findTurkish } from "./lib/turkish-detector.mjs";
import { newsCoverPng } from "./lib/articleImage.mjs";
import { writeNewsCard } from "./lib/newsCard.mjs";
import { ROBOTS_INDEX, ROBOTS_NOINDEX_FOLLOW } from "./lib/robots.mjs";
import { NEWS_SITEMAP_FILE, NEWS_SITEMAP_SOURCE_FILE, buildNewsSitemap, columnNewsItems } from "./lib/newsSitemap.mjs";
// Discover: 16:9 öne çıkan görsel + og:image/JSON-LD image (bkz. lib).
import { withDiscoverMedia } from "./lib/discoverMedia.mjs";
// Otomatik keşif kaynaklı, şablon metinli ince haberler indekslenmez (bkz. servis).
const { isThinAutomatedNews } = createRequire(import.meta.url)("../services/newsIndexPolicy.js");
const { publishedColumns } = createRequire(import.meta.url)("../services/columnService.js");
const {
  buildNewsInternalLinks,
  loadPlayerIndex,
  renderNewsInternalLinksHtml
} = createRequire(import.meta.url)("../services/newsInternalLinks.js");
// Yayıncı (logo dahil) ve kurum-yazar düğümü tek tanımdan gelir.
const { DEFAULT_ARTICLE_IMAGE, organizationAuthorNode, publisherNode } = createRequire(import.meta.url)("../services/newsArticleSchema.js");

const root = process.cwd();
const domain = "https://www.futbolradar.com";
const newsPath = path.join(root, "data", "news.json");
const news = JSON.parse(fs.readFileSync(newsPath, "utf8"));
const retryBuffer = new Int32Array(new SharedArrayBuffer(4));

function writeGeneratedFile(file, contents) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      fs.writeFileSync(file, contents, "utf8");
      return;
    } catch (error) {
      const retryable = ["UNKNOWN", "EBUSY", "EPERM"].includes(error && error.code);
      if (!retryable || attempt === 11) throw error;
      Atomics.wait(retryBuffer, 0, 0, 75 * (attempt + 1));
    }
  }
}

function asArray(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (payload && Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function slugify(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0131/g, "i")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function articleSlug(article) {
  return slugify(article.slug || article.id || article.title);
}

/**
 * SAYFA ÇERÇEVESİ İKİ DİLDE — ŞABLON TEK.
 *
 * İngilizce haber sayfası için ikinci bir şablon yazmak, aynı işaretlemeyi
 * iki yerde bakımda tutmak olurdu. Değişen yalnızca çerçeve metinleri ve
 * göreli yollar; gövde zaten `article.en` üzerinden geliyor.
 */
const PAGE_COPY = {
  tr: {
    lang: "tr", ogLocale: "tr_TR", inLanguage: "tr-TR",
    breadcrumbLabel: "Sayfa yolu", home: "Ana Sayfa",
    indexLabel: "Haberler", indexPath: "haberler.html",
    sources: "Kaynaklar", internalLinks: "İlgili bağlantılar",
    keyPoints: "Kısaca", moreNews: "Bunlar da var",
    updateNote: "Güncellenecek", updatedPrefix: "Güncelleme",
    defaultCategory: "Futbol Gündemi", noDate: "Tarih bekleniyor",
    stripAgenda: "Gündem", stripAll: "Tüm haberler",
    stripTeam: "Takım", stripTeamFallback: "Takım sayfası",
    stripLive: "Canlı", stripLiveLabel: "Canlı skor", livePath: "canli-skor.html",
    timeSuffix: " TSİ"
  },
  en: {
    lang: "en", ogLocale: "en_GB", inLanguage: "en-GB",
    breadcrumbLabel: "Breadcrumb", home: "Home",
    indexLabel: "News", indexPath: "en/news.html",
    sources: "Sources", internalLinks: "Related pages",
    keyPoints: "The short version", moreNews: "More news",
    updateNote: "To be updated", updatedPrefix: "Updated",
    defaultCategory: "Football Agenda", noDate: "Date to be confirmed",
    stripAgenda: "Agenda", stripAll: "All news",
    stripTeam: "Team", stripTeamFallback: "Team page",
    stripLive: "Live", stripLiveLabel: "Live scores", livePath: "en/live-football-scores.html",
    timeSuffix: " Türkiye time"
  }
};

function copyFor(locale) {
  return PAGE_COPY[locale === "en" ? "en" : "tr"];
}

function articleFile(article, locale = "tr") {
  const slug = articleSlug(article);
  return locale === "en" ? `en/news/${slug}.html` : `haber/${slug}.html`;
}

function articleUrl(article, locale = "tr") {
  const slug = articleSlug(article);
  // İngilizce adres de Türkçe gibi uzantısız: site haritası ve
  // generate-en-news-pages.mjs `/en/news/<slug>` bildiriyor, vercel.json
  // `/en/news/:slug` → `.html` yeniden yazıyor. Eskiden burada `.html`
  // vardı; canonical ile haritadaki adres ayrışıyordu (46 sayfa).
  return locale === "en" ? `${domain}/en/news/${slug}` : `${domain}/haber/${slug}`;
}

function articleSources(article) {
  return (Array.isArray(article.sources) ? article.sources : [])
    .filter((source) => source && source.name && /^https?:\/\//i.test(String(source.url || "")));
}

/**
 * KÜNYE ADI — İNGİLİZCE SAYFADA YAYINCI ADI, ORİJİNAL BAŞLIK DEĞİL.
 *
 * Künye "Sporx — <Sporx'in Türkçe başlığı>" olarak saklanıyor. Türkçe
 * sayfada bu doğru: okuyucu hangi habere bakıldığını görüyor. İngilizce
 * sayfada ise sayfanın tek Türkçe cümlesi bu oluyordu.
 *
 * Başlık ATILIYOR, bağlantı KALIYOR: atıf kaybolmuyor, okuyucu tek tıkla
 * orijinal habere gidiyor. Okunamayan bir başlığı basmak atfı
 * güçlendirmiyor; bağlantı zaten kaynağın kendisi.
 */
function sourceLabel(source, locale) {
  const name = String((source && source.name) || "").trim();
  if (locale !== "en") return name;

  // 1) Çevirisi elle verilmişse o kullanılır.
  const explicit = String((source && source.nameEn) || "").trim();
  if (explicit) return explicit;

  // 2) "Sporx — <Türkçe başlık>" biçiminde yayıncı adı ayıklanır.
  const publisher = name.split(/\s+[—–-]\s+/)[0].trim();

  // 3) Ayıklanan ad HÂLÂ Türkçe bir tamlamaysa ("Yüksek Divan Kurulu canlı
  //    yayını") künye olarak adresin ALAN ADINA düşülür. Alan adı dilden
  //    bağımsızdır ve okuyucuyu yine doğru kaynağa götürür; okunamayan bir
  //    Türkçe künye basmaktan iyidir.
  if (publisher && !findTurkish(publisher, { limit: 1 }).length) return publisher;

  try {
    return new URL(String(source.url)).hostname.replace(/^www\./, "");
  } catch {
    return publisher || name;
  }
}

/** İngilizce takım sayfası; yoksa İngilizce takım listesi. */
function teamPageEn(article) {
  const slug = slugify(article.team || "");
  if (slug && fs.existsSync(path.join(root, "en", "team", `${slug}.html`))) {
    return `en/team/${slug}.html`;
  }
  return "en/teams.html";
}

function teamPage(article) {
  const hub = teamHubFile(article.team);
  if (hub) return hub;
  const pages = {
    "Fenerbahçe": "fenerbahce-form-durumu.html",
    "Galatasaray": "galatasaray-form-durumu.html",
    "Trabzonspor": "trabzonspor-form-durumu.html"
  };
  return pages[article.team] || `takimlar.html?team=${encodeURIComponent(article.team || "")}`;
}

function formatDate(value, locale = "tr") {
  const copy = copyFor(locale);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return copy.noDate;

  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date) + copy.timeSuffix;
}

/** Türkçe haber takım kapağını, İngilizce haber mevcut genel kartı kullanır. */
function articleImage(article, locale = "tr") {
  const cover = locale === "tr" ? newsCoverPng(article, root) : null;
  return cover ? `${domain}/${cover}` : DEFAULT_ARTICLE_IMAGE;
}

function publishableArticles() {
  return publishableNews(news);
}

function jsonLd(article, locale = "tr") {
  const copy = copyFor(locale);
  const sources = articleSources(article);
  const newsArticle = {
    "@type": "NewsArticle",
    headline: article.title,
    description: article.spot || article.summary || "",
    datePublished: article.publishedAt || null,
    dateModified: article.updatedAt || article.publishedAt || null,
    // `headline` ve `description` yapısal veride de GÖRÜNEN metindir: arama
    // sonucunda bu alanlar basılır. Dil etiketi metnin diliyle uyuşmalı.
    inLanguage: copy.inLanguage,
    mainEntityOfPage: articleUrl(article, locale),
    image: articleImage(article, locale),
    author: organizationAuthorNode(),
    publisher: publisherNode(),
    keywords: Array.isArray(article.tags) ? article.tags.join(", ") : undefined,
    citation: sources.length ? sources.map((source) => source.url) : undefined
  };
  const breadcrumb = {
    "@type": "BreadcrumbList",
    itemListElement: [
      // BASAMAK, SAYFANIN KENDİ DİLİNDE KALIR.
      //
      // Bu üç basamak Türkçe sabit kodluydu: İngilizce haber sayfası da
      // "Ana Sayfa → Haberler" diyor ve Türkçe sayfalara bağlanıyordu.
      // Breadcrumb arama sonucunda BASILAN metindir; İngilizce sonucun
      // altında Türkçe bir yol görünüyor ve tıklayan okuyucu Türkçe
      // sayfaya düşüyordu. Çerçeve metinleri ve yollar zaten `PAGE_COPY`
      // içinde dile göre duruyor — görünür breadcrumb onları kullanıyordu,
      // yalnızca yapısal veri kullanmıyordu.
      { "@type": "ListItem", position: 1, name: copy.home, item: locale === "en" ? `${domain}/en/index.html` : domain },
      // BASAMAK, LİSTE SAYFASININ CANONICAL'INA GİTMEK ZORUNDA.
      //
      // Burada uzantısız `/haberler` yazılıydı ve o adres canlıda 404
      // veriyordu: `vercel.json` `cleanUrls: false` ile çalışıyor ve
      // uzantısız her rota AYRI AYRI rewrite ister. `/haber/:slug` için
      // böyle bir kayıt var, `/haberler` için yok — bu yüzden her haber
      // sayfası arama motorlarına var olmayan bir üst basamak bildiriyordu.
      //
      // İki çıkış yolu vardı ve rewrite eklemek yanlış olanı: aynı listeyi
      // ikinci bir URL'den de servis etmek, canonical'ı `/haberler.html`
      // olan sayfa için yinelenen içerik üretirdi. Doğrusu basamağı
      // sayfanın KENDİ canonical'ına hizalamak — site haritası ve üst menü
      // de zaten oraya bakıyor.
      { "@type": "ListItem", position: 2, name: copy.indexLabel, item: `${domain}/${copy.indexPath}` },
      // SON BASAMAK SAYFANIN KENDİSİDİR — KARDEŞİ DEĞİL.
      //
      // `articleUrl` locale'siz çağrılıyordu, yani İngilizce sayfa kendi
      // adresi yerine Türkçe `/haber/<slug>` adresini bildiriyordu. Çevrilmiş
      // slug'ı olan haberde o adresin karşılığı yok: sayfa arama motorlarına
      // var olmayan bir basamak veriyordu. Slug'ı Türkçesiyle aynı kalan
      // haberlerde 404 çıkmıyordu ama basamak yine yanlış sayfayı gösteriyordu.
      { "@type": "ListItem", position: 3, name: article.title, item: articleUrl(article, locale) }
    ]
  };
  return { "@context": "https://schema.org", "@graph": [newsArticle, breadcrumb] };
}

/**
 * DURUM ROZETİ. Okur haberin ne kadar kesin olduğunu başlıkla birlikte
 * görür; "Son Dakika" ayrı rozettir, durumun yerine geçmez.
 *
 * Rozet SAYFANIN DİLİNDE basılır. `label` ve `breakingLabel` zaten
 * `{tr, en}` taşıyor; dile bağlanmasaydı İngilizce haber sayfası
 * "İddia" / "Son Dakika" yazardı ve dil denetimi haklı olarak düşerdi.
 */
function statusBadges(article, locale = "tr") {
  const lang = locale === "en" ? "en" : "tr";
  const verdict = editorialStatusOf(article);
  const badges = [
    `<span class="mega-badge mega-badge--status" data-status="${escapeHtml(verdict.status)}">${escapeHtml(verdict.label[lang])}</span>`
  ];
  if (verdict.isBreaking) {
    badges.push(`<span class="mega-badge mega-badge--breaking">${escapeHtml(verdict.breakingLabel[lang])}</span>`);
  }
  return badges.join("");
}

/** Son 45 günün haberi konusuna göre çizilen görseli, arşiv kulüp kapağını taşır. */
const CARD_DAYS = 45;
function newsVisual(article) {
  if (Date.now() - Date.parse(article.publishedAt) <= CARD_DAYS * 864e5) {
    return writeNewsCard(root, { key: articleSlug(article), type: "haber", title: article.title, summary: article.summary || article.spot, teams: [article.team, article.category] });
  }
  return newsCoverPng(article, root)?.replace(/\.png$/, ".svg") || null;
}

/** "Kısaca" kutusu: `keyPoints` alanı olan haberde, sayfanın dilindeki maddeler. */
function keyPointsHtml(article, copy, locale) {
  const points = (locale === "en" ? article.enKeyPoints || article.en?.keyPoints : article.keyPoints) || [];
  if (!points.length) return "";
  return `<aside class="news-brief" aria-labelledby="news-brief-title"><h2 id="news-brief-title">${escapeHtml(copy.keyPoints)}</h2><ul>${points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ul></aside>`;
}

/**
 * Yazının altındaki üç haber. Tarihe en yakın olanlar seçilir, aynı takımın
 * haberi öne geçer; böylece yeni haber eklendiğinde arşivdeki binlerce
 * bağlantı değişmez.
 */
function moreNewsHtml(article, locale, copy) {
  const time = Date.parse(article.publishedAt);
  const distance = (other) => Math.abs(Date.parse(other.publishedAt) - time) + (other.team === article.team ? 0 : 3 * 864e5);
  const picks = publishableNews(news, { locale })
    .filter((other) => other.id !== article.id && Number.isFinite(Date.parse(other.publishedAt)) && !isThinAutomatedNews(other))
    .sort((a, b) => distance(a) - distance(b)).slice(0, 3);
  if (!picks.length || !Number.isFinite(time)) return "";
  return `<section class="news-more" aria-labelledby="news-more-title"><h2 id="news-more-title">${escapeHtml(copy.moreNews)}</h2><ul>${picks.map((other) => `<li><a href="./${escapeHtml(articleSlug(other))}"><img src="${locale === "en" ? "../../" : "../"}${newsVisual(other)}" alt="" width="1200" height="630" loading="lazy" decoding="async" /><strong>${escapeHtml(other.title)}</strong></a></li>`).join("")}</ul></section>`;
}

const NEWS_STYLE = `<style>
.news-cover{margin:0;border-radius:var(--radius-lg,14px);overflow:hidden}.news-cover img{display:block;width:100%;height:auto;aspect-ratio:40/21;object-fit:cover}
.news-brief{padding:16px 18px;border-left:4px solid var(--green,#0b8f5a);border-radius:var(--radius,8px);background:var(--surface-soft,rgba(11,143,90,.08))}
.news-brief h2,.news-more h2{margin:0 0 8px;font-size:1.0625rem}.news-brief ul{margin:0;padding-left:18px;display:grid;gap:6px;line-height:1.5}
.news-more ul{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:16px;margin:0;padding:0;list-style:none}
.news-more a{display:grid;gap:8px;color:inherit;text-decoration:none}.news-more a:hover strong{text-decoration:underline}
.news-more img{width:100%;height:auto;aspect-ratio:40/21;object-fit:cover;border-radius:var(--radius,8px)}.news-more strong{line-height:1.35}
@media(max-width:520px){.news-more a{grid-template-columns:112px 1fr;align-items:center}}
.news-internal-links{max-width:100%;overflow-x:clip}
.news-internal-links ul{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.news-internal-links li{max-width:100%;min-width:0}
.news-internal-links a{display:inline-flex;max-width:100%;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;word-break:break-word}
@media(max-width:390px){.news-internal-links ul{flex-direction:column}.news-internal-links a{width:100%}}
</style>`;

function pageHtml(article, locale = "tr") {
  if (locale === "tr" && article.liveMatchNews === "1584424") {
    return createRequire(import.meta.url)("../services/matchNews.js").renderPage();
  }
  const copy = copyFor(locale);
  const base = locale === "en" ? "../../" : "../";
  const seo = article && typeof article.seo === "object" && article.seo ? article.seo : {};
  // İngilizce sayfada Türkçe `canonical` kullanılamaz: kayıttaki canonical
  // her zaman Türkçe `haber/` yolunu gösteriyor ve İngilizce sürümü kendi
  // Türkçe eşine kanonikleştirmek onu indeksten düşürürdü.
  const url = locale === "en"
    ? articleUrl(article, "en")
    : (/^https?:\/\//i.test(String(seo.canonical || "")) ? String(seo.canonical) : articleUrl(article));
  const title = String(seo.metaTitle || `${article.title} | FutbolRadar`).trim();
  const description = String(seo.metaDescription || article.spot || article.summary || article.title).trim();
  const dateLabel = formatDate(article.publishedAt, locale);
  const updatedLabel = article.updatedAt && article.updatedAt !== article.publishedAt
    ? formatDate(article.updatedAt, locale)
    : "";
  const tags = Array.isArray(article.tags) ? article.tags.filter(Boolean) : [];
  const sources = articleSources(article);
  // İç bağlantılar sayfanın dilinde, diskte duran ve indekslenebilir
  // hedeflere gider. İngilizce sayfada Türkçe `internalLinks` kullanılmaz;
  // futbolcu / köşe / takım eşleri `en/` altından doğrulanır.
  const internalLinks = buildNewsInternalLinks(article, {
    locale,
    root,
    pageFile: articleFile(article, locale),
    cache: targetHtmlCache,
    players: locale === "en" ? englishPlayerIndex : turkishPlayerIndex,
    columns: locale === "en" ? englishColumns : turkishColumns
  });
  const bodyAnchors = Array.isArray(article.bodyAnchors) ? article.bodyAnchors : [];
  const body = article.body
    .map((paragraph, index) => ({
      paragraph: String(paragraph || "").trim(),
      anchor: String(bodyAnchors[index] || "").trim()
    }))
    .filter(({ paragraph }) => Boolean(paragraph))
    .map(({ paragraph, anchor }) => {
      const id = /^[a-z0-9][a-z0-9-]*$/.test(anchor) ? ` id="${anchor}"` : "";
      return `<p${id}>${escapeHtml(paragraph)}</p>`;
    })
    .join("\n        ");
  const tagHtml = tags.length
    ? `<div class="column-tags">${tags.map((tag) => `<span class="column-tag">${escapeHtml(tag)}</span>`).join("")}</div>`
    : "";
  // GÜNCELLEME NOTU EDİTORYAL TÜRKÇE METİNDİR ("… güncellenecektir.").
  // Kutunun başlığı çevrildi ama içindeki cümle Türkçe kalıyordu. İngilizce
  // karşılığı (`updateNoteEn`) varsa basılır, yoksa kutu hiç çizilmez.
  const updateNote = locale === "en"
    ? String(article.updateNoteEn || "").trim()
    : String(article.updateNote || "").trim();
  const updateNoteHtml = updateNote
    ? `<aside class="article-update-note" role="note"><strong>${escapeHtml(copy.updateNote)}</strong><p>${escapeHtml(updateNote)}</p></aside>`
    : "";
  const sourceHtml = sources.length
    ? `<section class="article-sources" aria-labelledby="article-sources-title"><h2 id="article-sources-title">${escapeHtml(copy.sources)}</h2><ul>${sources.map((source) => `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="${SOURCE_LINK_REL}">${escapeHtml(sourceLabel(source, locale))}</a></li>`).join("")}</ul></section>`
    : "";
  const cover = newsVisual(article);
  const internalLinksHtml = renderNewsInternalLinksHtml(internalLinks, {
    heading: copy.internalLinks,
    escapeHtml
  });

  return `<!doctype html>
<html lang="${copy.lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(url)}" />
    <meta name="robots" content="${isThinAutomatedNews(article) ? ROBOTS_NOINDEX_FOLLOW : ROBOTS_INDEX}" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="${copy.ogLocale}" />
    <meta property="og:site_name" content="FutbolRadar" />
    <meta property="og:url" content="${escapeHtml(url)}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:image" content="${articleImage(article, locale)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${articleImage(article, locale)}" />
    <script type="application/ld+json">${JSON.stringify(jsonLd(article, locale))}</script>
    <link rel="icon" href="${base}favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="${base}site.webmanifest" />
    <link rel="stylesheet" href="${base}page.css" />
    ${NEWS_STYLE}
  </head>
  <body class="subpage">
${siteHeader({ base, locale })}
    <main class="container">
      <nav class="breadcrumb" aria-label="${escapeHtml(copy.breadcrumbLabel)}"><a href="${base}${locale === "en" ? "en/index.html" : "index.html"}">${escapeHtml(copy.home)}</a><span>/</span><a href="${base}${copy.indexPath}">${escapeHtml(copy.indexLabel)}</a><span>${escapeHtml(article.title)}</span></nav>
      <article class="column-article">
        <header class="column-article-head">
          <div class="column-article-meta">${statusBadges(article, locale)}<span>${escapeHtml(article.category || copy.defaultCategory)}</span><time datetime="${escapeHtml(article.publishedAt || "")}">${escapeHtml(dateLabel)}</time>${updatedLabel ? `<time datetime="${escapeHtml(article.updatedAt || "")}">${escapeHtml(copy.updatedPrefix)}: ${escapeHtml(updatedLabel)}</time>` : ""}<span>${escapeHtml(article.sourceName || "FutbolRadar")}</span></div>
          <h1>${escapeHtml(article.title)}</h1>
          <p class="lead">${escapeHtml(article.spot || article.summary || description)}</p>
          ${tagHtml}
        </header>
        ${cover ? `<figure class="news-cover"><img src="${base}${cover}" alt="" width="1200" height="630" fetchpriority="high" decoding="async" /></figure>` : ""}
        ${updateNoteHtml}
        ${keyPointsHtml(article, copy, locale)}
        <div class="column-body">
        ${body}
        </div>
        ${internalLinksHtml}
        ${sourceHtml}
      </article>
      ${columnShareHtml({ url, title: article.title, locale })}
      ${moreNewsHtml(article, locale, copy)}
      <section class="source-strip" aria-label="${escapeHtml(copy.breadcrumbLabel)}">
        <div><span>${escapeHtml(copy.stripAgenda)}</span><b><a href="${base}${copy.indexPath}">${escapeHtml(copy.stripAll)}</a></b></div>
        <div><span>${escapeHtml(copy.stripTeam)}</span><b><a href="${base}${escapeHtml(locale === "en" ? teamPageEn(article) : teamPage(article))}">${escapeHtml(article.team || copy.stripTeamFallback)}</a></b></div>
        <div><span>${escapeHtml(copy.stripLive)}</span><b><a href="${base}${copy.livePath}">${escapeHtml(copy.stripLiveLabel)}</a></b></div>
      </section>
    </main>
${siteFooter({ base, locale })}
    <script src="${base}site.js" defer></script>
    <script src="${base}app.js" defer></script>
  </body>
</html>
`;
}

function writeArticle(article, locale = "tr") {
  const file = articleFile(article, locale);
  const html = withDiscoverMedia(root, file, pageHtml(article, locale));
  for (const targetRoot of [root, path.join(root, "public")]) {
    const target = path.join(targetRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    writeGeneratedFile(target, html);
  }
}

function sitemapEntry(article) {
  const lastmod = String(article.publishedAt || "").slice(0, 10) || "2026-08-01";
  return `  <url>
    <loc>${articleUrl(article)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.78</priority>
  </url>`;
}

function updateSitemap(articles) {
  // İnce otomatik haberler site haritasına girmez (noindex ile çelişmesin).
  const entries = articles.filter((article) => !isThinAutomatedNews(article)).map(sitemapEntry);
  for (const sitemapPath of [path.join(root, "sitemap.xml"), path.join(root, "public", "sitemap.xml")]) {
    if (!fs.existsSync(sitemapPath)) continue;
    let xml = fs.readFileSync(sitemapPath, "utf8");
    xml = xml.replace(/  <url>\n    <loc>https:\/\/www\.futbolradar\.com\/haber\/[^<]+(?:\.html)?<\/loc>[\s\S]*?  <\/url>\n?/g, "");
    xml = xml.replace("</urlset>", `${entries.join("\n")}\n</urlset>`);
    writeGeneratedFile(sitemapPath, xml);
  }
}

/**
 * Yayımlanmış Türkçe köşe yazıları → News haritası kayıtları (kural:
 * scripts/lib/newsSitemap.mjs `columnNewsItems`).
 */
function loadColumnNewsItems() {
  const file = path.join(root, "data", "columns.json");
  if (!fs.existsSync(file)) return [];
  try {
    const { columns } = publishedColumns(JSON.parse(fs.readFileSync(file, "utf8")), { locale: "tr" });
    return columnNewsItems(columns, domain);
  } catch (error) {
    console.warn(`[news-sitemap] columns.json okunamadı: ${error.message}`);
    return [];
  }
}

/**
 * Google News haritası: yalnızca son 48 saatin, otomatik üretilmemiş haberleri
 * (News protokolü gereği). Eski haberler normal site haritasında kalmaya devam
 * eder. Kurallar ve sınır değerleri: scripts/lib/newsSitemap.mjs.
 */
function updateNewsSitemap(articles) {
  // Köşe yazıları editörün elle yayımladığı özgün metinlerdir; ince-haber
  // kuralı (otomatik keşif haberleri) onlara uygulanmaz.
  const items = [...articles, ...loadColumnNewsItems()];
  const { xml, count } = buildNewsSitemap(items, {
    urlFor: (item) => (item.kind === "column" ? item.url : articleUrl(item)),
    isExcluded: (item) => item.kind !== "column" && isThinAutomatedNews(item)
  });
  // İki ad, aynı içerik. `news-sitemap.xml` arama motorunun istediği adres;
  // `news-sitemap-source.xml` ise edge middleware'in istek anında okuyup 48
  // saati aşan kayıtları ayıkladığı kaynak kopya (bkz. lib/newsSitemap.mjs
  // `filterFreshNewsSitemap`). Middleware kendi adresini okuyamaz — okusaydı
  // kendini çağırırdı — bu yüzden kaynak ayrı bir adreste durur.
  for (const dir of [root, path.join(root, "public")]) {
    for (const name of [NEWS_SITEMAP_FILE, NEWS_SITEMAP_SOURCE_FILE]) {
      writeGeneratedFile(path.join(dir, name), xml);
    }
  }
  return count;
}

const selectedId = process.argv.find(arg => arg.startsWith('--id='))?.slice(5);
const newsSitemapOnly = process.argv.includes("--news-sitemap-only");
const targetHtmlCache = new Map();
const turkishPlayerIndex = newsSitemapOnly ? [] : loadPlayerIndex(root, "tr");
const englishPlayerIndex = newsSitemapOnly ? [] : loadPlayerIndex(root, "en");
const turkishColumns = newsSitemapOnly ? [] : publishedColumns(JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8")), { locale: "tr" }).columns;
const englishColumns = newsSitemapOnly ? [] : publishedColumns(JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8")), { locale: "en" }).columns;
const articles = publishableArticles().filter(article => !selectedId || article.id === selectedId);
if (!newsSitemapOnly) {
  for (const article of articles) {
    writeArticle(article, "tr");
  }
}

// ── İNGİLİZCE HABER SAYFALARI ──────────────────────────────────────────────
//
// Yalnızca İngilizce sürümü olan haberler. `publishableNews` zaten eliyor;
// burada ayrıca sayfa yazılmayan bir habere İngilizce kart bağlanmasının
// önüne geçilmiş oluyor — İngilizce liste ile İngilizce sayfa kümesi
// TANIM GEREĞİ aynı süzgeçten geçiyor.
const englishArticles = newsSitemapOnly ? [] : publishableNews(news, { locale: "en" }).filter(article => !selectedId || article.id === selectedId);
if (!newsSitemapOnly) {
  for (const article of englishArticles) {
    writeArticle(article, "en");
  }
}

/*
 * TR ↔ EN HABER EŞLEMESİ.
 *
 * İngilizce haber sayfası yazılıyordu ama Türkçe eşine bağlanmıyordu:
 * iki sayfada da hreflang yoktu ve dil düğmesi haberin İngilizcesine değil
 * ana sayfaya gidiyordu (748 haberin 747'si). Çiftler rota haritasına
 * yazılınca `inject-hreflang` iki tarafa alternatifi, `apply-shared-layout`
 * da dil düğmesine doğru adresi koyuyor. Yalnızca tam üretimde yazılır;
 * tek haber (`--id`) ya da yalnız site haritası koşusu haritayı daraltmaz.
 */
if (!selectedId && !newsSitemapOnly) {
  const turkishById = new Map(articles.map((article) => [article.id, article]));
  const pairs = [];
  for (const english of englishArticles) {
    const turkish = turkishById.get(english.id);
    if (!turkish) continue;
    const seo = turkish.seo && typeof turkish.seo === "object" ? turkish.seo : {};
    pairs.push({
      tr: articleFile(turkish, "tr"),
      en: articleFile(english, "en"),
      trUrl: /^https?:\/\//i.test(String(seo.canonical || "")) ? String(seo.canonical) : articleUrl(turkish),
      enUrl: articleUrl(english, "en")
    });
  }
  writeDynamicRoutePairs("news", pairs);
}

/**
 * ESKİ ÖZET KODLU ADRESLERİN DOSYALARINI TEMİZLE.
 *
 * Haber adresi okunur slug'a taşındığında (scripts/migrate-news-slugs.mjs)
 * eski adresin sayfası artık üretilmez; ama önceki build'den kalan dosya
 * yayında kalırsa aynı haber iki adreste durur. 301 middleware'de
 * (middleware.js) olduğundan eski dosya zaten sunulmaz — burada yalnızca
 * dağıtım paketinden çıkarılır. Yalnızca yönlendirme tablosunda adı geçen
 * ve artık bir haber kaydına karşılık gelmeyen dosyalar silinir.
 */
function pruneMovedNewsPages(currentArticles) {
  let redirects = {};
  try {
    redirects = JSON.parse(fs.readFileSync(path.join(root, "data", "news-slug-redirects.json"), "utf8")).redirects || {};
  } catch {
    return 0;
  }
  const live = new Set(currentArticles.map((article) => articleSlug(article)));
  let removed = 0;
  for (const oldSlug of Object.keys(redirects)) {
    if (live.has(oldSlug)) continue;
    for (const targetRoot of [root, path.join(root, "public")]) {
      for (const rel of [`haber/${oldSlug}.html`, `en/news/${oldSlug}.html`]) {
        const target = path.join(targetRoot, rel);
        if (fs.existsSync(target)) {
          fs.rmSync(target);
          removed += 1;
        }
      }
    }
  }
  return removed;
}

if (!selectedId && !newsSitemapOnly) pruneMovedNewsPages(articles);
if (!selectedId && !newsSitemapOnly) updateSitemap(articles);
const freshCount = selectedId ? 0 : updateNewsSitemap(articles);

console.log(newsSitemapOnly
  ? `news-sitemap only: ${freshCount} taze kayıt (haber sayfaları yeniden yazılmadı)`
  : `Generated ${articles.length} news article page${articles.length === 1 ? "" : "s"} + ${englishArticles.length} English (news-sitemap: ${freshCount} taze haber)`);
