const { installColumnShare, installContentShareFromDocument, shareSurface } = require('./columnShare');
const origin = 'https://www.futbolradar.com';
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decode = value => value.replace(/&(?:amp|quot|apos|lt|gt|#39|#(\d+)|#x([0-9a-f]+));/gi, (all, decimal, hex) => {
  if (decimal || hex) {
    const point = parseInt(decimal || hex, hex ? 16 : 10);
    return point <= 0x10ffff ? String.fromCodePoint(point) : all;
  }
  return ({'&amp;':'&','&quot;':'"','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>'})[all.toLowerCase()] || all;
});

function columnArticleTitle(html) {
  const article = html.match(/<article\b[^>]*class="[^"]*\bcolumn-article\b[^"]*"[^>]*>([\s\S]*?)<\/article>/);
  if (!article) return '';
  const heading = article[1].match(/<h1>([^<]*)<\/h1>/);
  return heading ? decode(heading[1]).trim() : '';
}

function stripUnusedPageShareAssets(html) {
  if (html.includes('data-page-share')) return html;
  return html
    .replace(/\n?[ \t]*<link rel="stylesheet" href="\/page-share\.css(?:\?[^"]*)?"\s*\/?>/g, '')
    .replace(/\n?[ \t]*<script src="\/page-share\.js(?:\?[^"]*)?" defer><\/script>/g, '');
}

function upgradeShareMetadata(html, title) {
  html = html.replace(/(content="https:\/\/www\.futbolradar\.com\/assets\/og-image)\.svg"/g, '$1.png"');
  if (html.includes('content="https://www.futbolradar.com/assets/og-image.png"')) html = html.replace(/(property="og:image:type" content=")image\/svg\+xml"/g, '$1image/png"');
  for (const [attribute, name] of [['property','og:image:alt'],['name','twitter:image:alt']]) {
    if (!html.includes(`${attribute}="${name}"`)) html = html.replace('</head>', `<meta ${attribute}="${name}" content="${escape(title)} — FutbolRadar paylaşım görseli" />\n</head>`);
  }
  return html;
}

const X_SITE_HANDLE = '@Futbolradarcom';
// Canlı skor kartlarını taşıyan liste sayfaları da aynı kart etiketlerini alır.
const LIVE_LISTING = /^\/(?:canli-skor|bugunun-maclari|canli-maclar|canli-mac-sonuclari|en\/live-football-scores|en\/todays-matches)(?:\.html)?$/;
function pathOf(canonical) {
  try { const parsed = new URL(decode(canonical || '')); return parsed.origin === origin ? parsed.pathname : ''; } catch { return ''; }
}
const DEFAULT_CARD = /^https:\/\/www\.futbolradar\.com\/assets\/og-(?:image|poll)\.png$/;

function metaContent(html, attribute, name) {
  const tag = html.match(new RegExp(`<meta\\b[^>]*${attribute}="${name}"[^>]*>`, 'i'))?.[0];
  return tag ? (tag.match(/content="([^"]*)"/i)?.[1] ?? null) : null;
}

/**
 * X kartı ve Open Graph etiketlerini tamamlar. Yalnızca EKSİK etiket eklenir;
 * başlık, açıklama, kanonik adres, H1 ve JSON-LD'ye dokunulmaz. X bağlantıyı
 * büyük görselli kartla göstersin diye `summary_large_image`, görsel boyutu
 * (varsayılan paylaşım görseli 1200×630) ve sitenin X hesabı yazılır.
 */
function completeSocialMeta(html, title, locale) {
  const add = [];
  const has = (attribute, name) => new RegExp(`<meta\\b[^>]*${attribute}="${name}"`, 'i').test(html);
  const ogTitle = metaContent(html, 'property', 'og:title');
  const ogDescription = metaContent(html, 'property', 'og:description')
    ?? metaContent(html, 'name', 'description');
  const ogImage = metaContent(html, 'property', 'og:image');
  if (!ogImage) return html;
  if (!has('name', 'twitter:card')) add.push(`<meta name="twitter:card" content="summary_large_image" />`);
  if (!has('name', 'twitter:site')) add.push(`<meta name="twitter:site" content="${X_SITE_HANDLE}" />`);
  if (!has('name', 'twitter:title') && ogTitle) add.push(`<meta name="twitter:title" content="${ogTitle}" />`);
  if (!has('name', 'twitter:description') && ogDescription) add.push(`<meta name="twitter:description" content="${ogDescription}" />`);
  if (!has('name', 'twitter:image')) add.push(`<meta name="twitter:image" content="${ogImage}" />`);
  if (DEFAULT_CARD.test(decode(ogImage))) {
    if (!has('property', 'og:image:width')) add.push(`<meta property="og:image:width" content="1200" />`);
    if (!has('property', 'og:image:height')) add.push(`<meta property="og:image:height" content="630" />`);
    if (!has('property', 'og:image:type')) add.push(`<meta property="og:image:type" content="image/png" />`);
  }
  const alt = locale === 'en' ? `${title} — FutbolRadar share image` : `${title} — FutbolRadar paylaşım görseli`;
  if (!has('property', 'og:image:alt')) add.push(`<meta property="og:image:alt" content="${escape(alt)}" />`);
  if (!has('name', 'twitter:image:alt')) add.push(`<meta name="twitter:image:alt" content="${escape(alt)}" />`);
  if (!add.length || !html.includes('</head>')) return html;
  return html.replace('</head>', add.join('\n') + '\n</head>');
}

// Shared by static builds and server-rendered news: links are in the initial HTML.
function improveOrganicSharing(html) {
  const next = improveOrganicSharingBody(html);
  const turkish = /<html\b[^>]*lang="tr(?:-TR)?"/i.test(next);
  const english = /<html\b[^>]*lang="en(?:-[A-Za-z]+)?"/i.test(next);
  if (!turkish && !english) return next;
  const canonical = next.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1];
  let surface = '';
  try { const parsed = new URL(decode(canonical || '')); surface = parsed.origin === origin ? shareSurface(parsed.pathname) : ''; } catch { surface = ''; }
  if (!surface && !LIVE_LISTING.test(pathOf(canonical))) return next;
  const rawTitle = metaContent(next, 'property', 'og:title') || next.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
  return completeSocialMeta(next, decode(rawTitle), english ? 'en' : 'tr');
}

function improveOrganicSharingBody(html) {
  const turkish = /<html\b[^>]*lang="tr(?:-TR)?"/i.test(html);
  const english = /<html\b[^>]*lang="en(?:-[A-Za-z]+)?"/i.test(html);
  if (!turkish && !english) return html;
  const canonical = html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1];
  const rawTitle = html.match(/<meta\b[^>]*property="og:title"[^>]*content="([^"]+)"/i)?.[1]
    || html.match(/<title>([^<]+)<\/title>/i)?.[1];
  if (canonical && rawTitle && html.includes('</main>')) {
    let parsed;
    try { parsed = new URL(decode(canonical)); } catch { parsed = null; }
    const surface = parsed && parsed.origin === origin ? shareSurface(parsed.pathname) : '';
    if (surface === 'column') {
      const title = columnArticleTitle(html) || decode(rawTitle);
      html = stripUnusedPageShareAssets(installColumnShare(html, {
        url: parsed.href,
        title,
        locale: turkish ? 'tr' : 'en'
      }));
      return turkish ? upgradeShareMetadata(html, decode(rawTitle)) : html;
    }
    if (surface) {
      html = stripUnusedPageShareAssets(installContentShareFromDocument(html));
      return turkish ? upgradeShareMetadata(html, decode(rawTitle)) : html;
    }
  }
  if (!turkish) return html;
  if (!canonical || !rawTitle || !html.includes('</main>')) return html;
  let url;
  try { url = new URL(decode(canonical)); } catch { return html; }
  if (url.origin !== origin || /\/(?:mac|takim)-detay(?:\.html)?$/.test(url.pathname)) return html;
  const title = decode(rawTitle);
  const shareUrl = url.href;
  const facebook = /class="column-share"/.test(html) || /data-page-share-facebook/.test(html);
  const links = [
    ['WhatsApp ile paylaş', 'https://wa.me/?text=' + encodeURIComponent(title + '\n' + shareUrl)],
    ['X üzerinden paylaş', 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(title) + '&url=' + encodeURIComponent(shareUrl)]
  ];
  const section = `<section class="page-share" data-page-share aria-label="Bu sayfayı paylaş">
  <strong>Bu sayfayı paylaş</strong>
  <div class="page-share-actions">${links.map(([label, href]) => `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join('')}${facebook ? `<a data-page-share-facebook href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer">Facebook'ta paylaş</a>` : ''}
  <button type="button" data-page-share-copy="${escape(shareUrl)}" hidden>Bağlantıyı kopyala</button></div>
  <p data-page-share-status role="status" aria-live="polite"></p>
  <label data-page-share-fallback hidden>Bağlantıyı seçip kopyalayın<input type="text" readonly value="${escape(shareUrl)}" aria-label="Paylaşılacak bağlantı"></label>
</section>`;
  if (html.includes('data-page-share aria-label=')) {
    html = html.replace(/<section class="page-share" data-page-share[\s\S]*?<\/section>/, section);
  } else if (/class="column-share"/.test(html)) {
    html = html.replace(/<section class="column-share"[\s\S]*?<\/section>/, section);
  } else html = html.replace('</main>', section + '\n</main>');
  if (!/src="\/page-share\.js(?:\?[^"]*)?"/.test(html)) html = html.replace('</body>', '<script src="/page-share.js" defer></script>\n</body>');
  if (!/href="\/page-share\.css(?:\?[^"]*)?"/.test(html)) html = html.replace('</head>', '<link rel="stylesheet" href="/page-share.css" />\n</head>');
  // Preserve editorial images; only upgrade the existing generic SVG card.
  html = html.replace(/(content="https:\/\/www\.futbolradar\.com\/assets\/og-image)\.svg"/g, '$1.png"');
  if (html.includes('content="https://www.futbolradar.com/assets/og-image.png"')) html = html.replace(/(property="og:image:type" content=")image\/svg\+xml"/g, '$1image/png"');
  for (const [attribute, name] of [['property','og:image:alt'],['name','twitter:image:alt']]) {
    if (!html.includes(`${attribute}="${name}"`)) html = html.replace('</head>', `<meta ${attribute}="${name}" content="${escape(title)} — FutbolRadar paylaşım görseli" />\n</head>`);
  }
  return html;
}

module.exports = { improveOrganicSharing, completeSocialMeta };
