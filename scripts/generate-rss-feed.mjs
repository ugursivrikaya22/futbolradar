#!/usr/bin/env node
/**
 * RSS BESLEMESİ — /rss.xml (Türkçe köşe yazıları + indekslenen haberler).
 *
 * Google Discover'ın "Takip et" özelliği ve haber toplayıcılar sitenin RSS
 * adresini okur; site beslemesizdi. İçerik uydurulmaz: başlık, özet, tarih ve
 * görsel yayımlanan sayfanın verisinden gelir. İnce/otomatik haber girmez
 * (services/newsIndexPolicy.js) — News haritasıyla aynı ölçü.
 *
 * İkinci iş: ana sayfa, haber ve köşe yazısı sayfalarının <head>'ine besleme
 * bağlantısını yazar (idempotent).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { coverPng, newsCoverPng } from "./lib/articleImage.mjs";

const require = createRequire(import.meta.url);
const { publishedColumns } = require("../services/columnService.js");
const { publishableNews } = require("../services/newsFeed.js");
const { isThinAutomatedNews } = require("../services/newsIndexPolicy.js");

export const FEED_FILE = "rss.xml";
export const FEED_MAX = 40;
const DOMAIN = "https://www.futbolradar.com";
const LINK = `<link rel="alternate" type="application/rss+xml" title="FutbolRadar haberler ve köşe yazıları" href="/${FEED_FILE}" />`;
const xml = (value) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

export function feedItems({ columns, articles, now, root }) {
  return [
    ...columns.filter((c) => c.path && c.title && c.date).map((c) => ({ title: c.title, url: `${DOMAIN}/${c.path.replace(/\.html$/, "")}`, date: c.date, summary: c.excerpt || c.metaDescription || "", category: c.categoryLabel, image: coverPng(c, root) })),
    ...articles.filter((a) => a.slug && a.title && a.publishedAt).map((a) => ({ title: a.title, url: `${DOMAIN}/haber/${a.slug}`, date: a.publishedAt, summary: a.spot || a.summary || "", category: a.category, image: newsCoverPng(a, root) }))
  ].filter((item) => Number.isFinite(Date.parse(item.date)) && Date.parse(item.date) <= now)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, FEED_MAX);
}

export function renderFeed(items, root) {
  const entries = items.map((item) => {
    const file = item.image && path.join(root, item.image);
    const enclosure = file && fs.existsSync(file) ? `\n      <enclosure url="${DOMAIN}/${xml(item.image)}" length="${fs.statSync(file).size}" type="image/${/\.jpe?g$/i.test(item.image) ? "jpeg" : "png"}" />` : "";
    return `    <item>
      <title>${xml(item.title)}</title>
      <link>${xml(item.url)}</link>
      <guid isPermaLink="true">${xml(item.url)}</guid>
      <pubDate>${new Date(item.date).toUTCString()}</pubDate>
      <description>${xml(item.summary)}</description>${item.category ? `\n      <category>${xml(item.category)}</category>` : ""}${enclosure}
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>FutbolRadar</title>
    <link>${DOMAIN}/</link>
    <description>Süper Lig ve Avrupa futbolundan haberler ve köşe yazıları.</description>
    <language>tr</language>
    <atom:link href="${DOMAIN}/${FEED_FILE}" rel="self" type="application/rss+xml" />${items.length ? `\n    <lastBuildDate>${new Date(items[0].date).toUTCString()}</lastBuildDate>` : ""}
${entries.join("\n")}
  </channel>
</rss>
`;
}

export function withFeedLink(html) {
  if (html.includes('type="application/rss+xml"')) return html;
  return html.replace(/<\/head>/i, `    ${LINK}\n  </head>`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  const items = feedItems({ columns: publishedColumns(read("columns.json")).columns, articles: publishableNews(read("news.json")).filter((a) => !isThinAutomatedNews(a)), now: Date.now(), root });
  const feed = renderFeed(items, root);
  let linked = 0;
  for (const base of [root, path.join(root, "public")]) {
    if (!fs.existsSync(base)) continue;
    fs.writeFileSync(path.join(base, FEED_FILE), feed);
    const pages = ["index.html", "haberler.html", "kose-yazilari.html"];
    for (const dir of ["haber", "kose-yazilari"]) if (fs.existsSync(path.join(base, dir))) pages.push(...fs.readdirSync(path.join(base, dir)).filter((f) => f.endsWith(".html")).map((f) => `${dir}/${f}`));
    for (const page of pages) {
      const file = path.join(base, page);
      if (!fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, "utf8");
      const next = withFeedLink(html);
      if (next !== html) { fs.writeFileSync(file, next); linked += 1; }
    }
  }
  console.log(`generate-rss-feed: ${items.length} kayıt, ${linked} sayfaya besleme bağlantısı`);
}
