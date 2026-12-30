/**
 * middleware.js KAYNAĞI — TEK ÜRETİCİ.
 *
 * Vercel'in 1024 yönlendirme kuralı sınırı yüzünden iki büyük yönlendirme
 * tablosu vercel.json yerine edge middleware'de duruyor:
 *   • ters kıyas adresleri  → kanonik kıyas adresi (/karsilastirma/…)
 *   • eski özet kodlu haber adresleri → okunur haber adresi (/haber/…, /en/news/…)
 * Tek dosya tek middleware demek; iki üretici birbirinin çıktısını ezmesin
 * diye ikisi de bu fonksiyonu kullanır.
 */
import fs from "node:fs";
import path from "node:path";
import { NEWS_SITEMAP_FILE, NEWS_SITEMAP_SOURCE_FILE, filterFreshNewsSitemap } from "./newsSitemap.mjs";

function indexableEnglishTeamSlugs() {
  const dir = path.join(process.cwd(), "en", "team");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith(".html"))
    .filter((name) => {
      const html = fs.readFileSync(path.join(dir, name), "utf8").slice(0, 2500);
      const robots = /<meta\s+name=["']robots["']\s+content=["']([^"']*)["']/i.exec(html);
      return !(robots && /\bnoindex\b/i.test(robots[1]));
    })
    .map((name) => name.replace(/\.html$/, ""))
    .sort();
}

export function buildMiddlewareSource({ comparison = {}, news = {} } = {}) {
  return `/**
 * Eski/ters adresleri kanonik adrese 301 ile taşır.
 *
 * Çift/haber başına vercel.json yönlendirmesi Vercel'in 1024 kural sınırını
 * aşar (scripts/inject-player-redirects.mjs); bu yüzden tablolar burada.
 *   • CANONICAL: ters kıyas adresi → kanonik kıyas adresi
 *   • NEWS: eski özet kodlu haber adresi → okunur haber adresi
 *     (kaynak: data/news-slug-redirects.json, üretici: scripts/migrate-news-slugs.mjs)
 * Eşleşme yoksa istek statik sayfaya düşer. Tek atlama: zincirleme yok.
 */
const CANONICAL = ${JSON.stringify(comparison, null, 2)};

const NEWS = ${JSON.stringify(news, null, 2)};

export const config = {
  matcher: ["/karsilastirma/:path*", "/haber/:path*", "/en/news/:path*", "/${NEWS_SITEMAP_FILE}"]
};

/*
 * GOOGLE NEWS HARİTASI: 48 SAAT PENCERESİ İSTEK ANINDA.
 *
 * /${NEWS_SITEMAP_FILE} statik bir dosyadır ve pencereyi yalnızca derleme
 * anında uygular; derlemeler arasında süresi dolan kayıt haritada kalır.
 * Bu dal, derlemenin yazdığı kaynak kopyayı (/${NEWS_SITEMAP_SOURCE_FILE})
 * okuyup 48 saati aşan kayıtları ayıklar. Kaynak okunamazsa ya da beklenen
 * biçimde değilse HİÇBİR ŞEY döndürmez: istek statik dosyaya düşer, yani en
 * kötü durum bu dal eklenmeden önceki davranıştır.
 *
 * Aşağıdaki işlev elle yazılmadı: scripts/lib/newsSitemap.mjs içindeki
 * filterFreshNewsSitemap'in kaynak metnidir (birim testi orada).
 */
${filterFreshNewsSitemap.toString()}

async function freshNewsSitemap(request) {
  try {
    const source = new URL("/${NEWS_SITEMAP_SOURCE_FILE}", request.url);
    const upstream = await fetch(source, { headers: { accept: "application/xml" } });
    if (!upstream.ok) return;
    const filtered = filterFreshNewsSitemap(await upstream.text(), Date.now());
    if (!filtered) return;
    return new Response(filtered.xml, {
      status: 200,
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        "x-news-sitemap": \`live; kept=\${filtered.kept}; dropped=\${filtered.dropped}\`
      }
    });
  } catch {
    return;
  }
}

function redirectTo(url, pathname) {
  url.pathname = pathname;
  url.search = "";
  return Response.redirect(url, 301);
}

// Hedef ya okunur haber slug'ı ya da "/" ile başlayan kanonik yoldur.
// İngilizce istek, Türkçe takım/haber hedefini kendi dilindeki adrese çevirir.
const EN_TEAM_PAGES = ${JSON.stringify(indexableEnglishTeamSlugs())};

function newsRedirectPath(target, locale) {
  const value = String(target || "");
  if (!value) return "";
  if (value.charAt(0) === "/") {
    if (locale !== "en") return value;
    if (value === "/haberler.html") return "/en/news.html";
    if (value === "/milli-takim.html") return "/en/turkey-national-team.html";
    const team = value.match(/^\\/takimlar\\/([a-z0-9-]+)$/);
    if (team) return EN_TEAM_PAGES.indexOf(team[1]) >= 0 ? "/en/team/" + team[1] : "/en/news.html";
    const news = value.match(/^\\/haber\\/([a-z0-9-]+)$/);
    if (news) return "/en/news/" + news[1];
    return "/en/news.html";
  }
  return locale === "en" ? "/en/news/" + value : "/haber/" + value;
}

export default function middleware(request) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/${NEWS_SITEMAP_FILE}") return freshNewsSitemap(request);

  if (path.startsWith("/karsilastirma/")) {
    const slug = path.replace(/^\\/karsilastirma\\//, "").replace(/\\.html$/, "");
    const canonical = CANONICAL[slug];
    return canonical ? redirectTo(url, \`/karsilastirma/\${canonical}\`) : undefined;
  }

  if (path.startsWith("/haber/")) {
    const slug = path.replace(/^\\/haber\\//, "").replace(/\\.html$/, "");
    const target = Object.prototype.hasOwnProperty.call(NEWS, slug) ? NEWS[slug] : null;
    const destination = newsRedirectPath(target, "tr");
    return destination ? redirectTo(url, destination) : undefined;
  }

  if (path.startsWith("/en/news/")) {
    const slug = path.replace(/^\\/en\\/news\\//, "").replace(/\\.html$/, "");
    const target = Object.prototype.hasOwnProperty.call(NEWS, slug) ? NEWS[slug] : null;
    const destination = newsRedirectPath(target, "en");
    return destination ? redirectTo(url, destination) : undefined;
  }
}
`;
}

/** Mevcut middleware.js'ten ters kıyas tablosunu okur (JSON biçiminde yazılmıştır). */
export function readComparisonMap(source) {
  const match = /const CANONICAL = (\{[\s\S]*?\n\});/.exec(source);
  return match ? JSON.parse(match[1]) : {};
}
