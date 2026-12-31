#!/usr/bin/env node
/**
 * Tarihte Bugün: veri doğruluğu, /tarihte-bugun/<gün>-<ay> sayfaları, cron güvenliği,
 * göç dosyası ve menü bağlantısı. Ağ yok; yazma yalnız geçici dizine.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  allDays, daySlug, daySlugEn, dayLabelLocative, dayPath, eventsFor, itemListJsonLd, loadEvents, publicEvent,
  renderDayPage, renderDayPageEn, validateEvent, createLinkResolver, CATEGORIES
} from "./generate-on-this-day-pages.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let failed = 0;
const esc = (v) => String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const check = (name, ok, detail = "") => { if (ok) console.log(`  ok  ${name}`); else { failed += 1; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`); } };

// 1) Veri: her kayıt doğrulanmış ve kaynaklı.
const doc = JSON.parse(fs.readFileSync(path.join(root, "data", "on-this-day.json"), "utf8"));
const events = doc.events || [];
check("tohum dosyasında en az 8 olay", events.length >= 8, String(events.length));
const invalid = events.filter((e) => validateEvent(e).length);
check("her olay doğrulanmış + https kaynaklı + geçerli kategori", !invalid.length, invalid.map((e) => e.id).join(", "));
check("id'ler benzersiz", new Set(events.map((e) => e.id)).size === events.length);
check("kategori kümesi göçle aynı", JSON.stringify(CATEGORIES) === JSON.stringify(["mac", "gol", "transfer", "rekor", "dogum", "olum"]));
check("doğrulanmamış kayıt yayından düşer", loadEvents({ events: [{ ...events[0], verified: false }] }).length === 0);
check("kaynaksız kayıt yayından düşer", loadEvents({ events: [{ ...events[0], source_url: "" }] }).length === 0);
check("Trabzonspor 1985 uydurma iddiası veride yok", !events.some((e) => e.year === 1985 && /trabzon/i.test(JSON.stringify(e))));

// 2) Gün listesi ve slug.
const days = allDays();
check("366 gün", days.length === 366);
check("slug biçimi 26-ekim", daySlug(10, 26) === "26-ekim" && daySlug(2, 29) === "29-subat");
check("slug'lar benzersiz", new Set(days.map((d) => daySlug(d.month, d.day))).size === 366);

// 3) Dolu gün sayfası (TR).
const loaded = loadEvents(doc);
const dec8 = eventsFor(loaded, 12, 8);
check("8 Aralık: 5–8 olay", dec8.length >= 5 && dec8.length <= 8, String(dec8.length));
const fakeExists = (rel) => ["takimlar/fenerbahce.html", "takimlar/galatasaray.html", "milli-takim.html", "en/team/fenerbahce.html"].includes(rel);
const resolve = createLinkResolver(fakeExists);
const html = renderDayPage({ month: 12, day: 8, events: dec8, matches: [], canonicalPath: dayPath(12, 8), base: "../", resolve });
check("URL biçimi /tarihte-bugun/8-aralik", dayPath(12, 8) === "tarihte-bugun/8-aralik" && dayLabelLocative(10, 26) === "26 Ekim'de" && dayLabelLocative(4, 1) === "1 Nisan'da");
check("başlık biçimi", html.includes("<title>8 Aralık&#039;ta Futbol Tarihinde Bugün | futbolradar</title>"));
check("tek H1", (html.match(/<h1\b/g) || []).length === 1);
check("meta description", /<meta name="description" content="[^"]{50,170}"/.test(html));
check("kanonik /tarihte-bugun/8-aralik", html.includes('<link rel="canonical" href="https://www.futbolradar.com/tarihte-bugun/8-aralik" />'));
check("dolu gün index", /<meta name="robots" content="index/.test(html));
check("BreadcrumbList var", html.includes('"@type":"BreadcrumbList"'));
const articleRaw = (html.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"Article".*?)<\/script>/) || [])[1];
const article = articleRaw ? JSON.parse(articleRaw) : null;
check("Article JSON-LD: imza futbolradar", article && article.author.name === "futbolradar" && article.publisher.name === "futbolradar" && /^\d{4}-\d{2}-\d{2}$/.test(article.datePublished) && article.mainEntityOfPage["@id"].endsWith("/tarihte-bugun/8-aralik"));
check("görünür imza", html.includes("Hazırlayan: <strong>futbolradar</strong>"));
const list = itemListJsonLd({ name: "x", url: "https://www.futbolradar.com/tarihte-bugun/8-aralik", events: dec8, matches: [] });
check("ItemList öğeleri yalnız sayfa içi çapa", list.itemListElement.every((it) => it.url.startsWith("https://www.futbolradar.com/tarihte-bugun/8-aralik#")));
const allSources = loaded.flatMap((e) => [e.source_url, ...(e.sources || [])]);
check("hiçbir kaynak bağlantısı/adı sayfada yok", allSources.every((u) => !html.includes(u.replaceAll("&", "&amp;"))) && !/Kaynak|kaynak:/.test(html) && !/api-football|api-sports/i.test(html));
check("iç link: takım + millî takım sayfası", html.includes('href="../takimlar/fenerbahce.html"') && html.includes('href="../milli-takim.html"'));
check("olmayan sayfaya iç link yok", !html.includes('href="../takimlar/manchester-united.html"'));
check("önceki/sonraki gün yeni adreste", html.includes('href="../tarihte-bugun/7-aralik"') && html.includes('href="../tarihte-bugun/9-aralik"') && !html.includes("/tarih/"));
check("ortak üst bilgi + alt bilgi", html.includes('data-shared-layout="footer"') && html.includes('class="nav-toggle"'));
check("viewport meta (mobil)", html.includes('name="viewport" content="width=device-width, initial-scale=1"'));
check("dokunma hedefleri ≥24px (44px min-height)", /\.breadcrumb a,\.otd-item a,\.otd-days a,\.otd-cal a\{[^}]*min-height:44px/.test(html));
check("PWA dosyalarına dokunulmuyor (sw/manifest bağlantısı yok)", !/sw\.js|manifest/.test(html));
check("publicEvent kaynak alanlarını atar", dec8.every((e) => { const p = publicEvent(e); return !("source_url" in p) && !("sources" in p) && !("source_name" in p); }));

// 3b) İngilizce eş.
check("EN slug december-8", daySlugEn(12, 8) === "december-8" && daySlugEn(2, 29) === "february-29");
const en = renderDayPageEn({ month: 12, day: 8, events: dec8, matches: [], canonicalPath: `en/on-this-day/${daySlugEn(12, 8)}`, base: "../../", resolve });
check("EN başlık 'football' + imza", en.includes("<title>On This Day in Football History: December 8 | futbolradar</title>"));
check("EN kanonik", en.includes('<link rel="canonical" href="https://www.futbolradar.com/en/on-this-day/december-8" />'));
check("EN tek H1 + Article", (en.match(/<h1\b/g) || []).length === 1 && en.includes('"@type":"Article"') && en.includes('"inLanguage":"en"'));
check("EN kaynak bağlantısı yok", allSources.every((u) => !en.includes(u.replaceAll("&", "&amp;"))) && !/Source:/.test(en));
check("EN sayfada Türkçe olay metni yok", dec8.every((e) => !en.includes(esc(e.title_tr)) || e.title_tr === e.title_en));

// 3c) Bugün sayfası kendini günceller.
const today = renderDayPage({ month: 12, day: 8, events: dec8, matches: [], canonicalPath: "tarihte-bugun", base: "./", isToday: true, resolve, filled: new Set(["12-08"]) });
check("bugün sayfası: ayrışık başlık + kalıcı bağlantı + takvim", today.includes("<title>Tarihte Bugün: Futbolda 8 Aralık | futbolradar</title>") && today.includes('href="./tarihte-bugun/8-aralik"') && today.includes('class="otd-cal"'));
check("bugün sayfası: gün değişince o günün sayfasını çeken betik", today.includes("data-otd-body") && today.includes("'./tarihte-bugun/'+d+'-'+M[m-1]") && today.includes("timeZone:'Europe/Istanbul'"));

// 3d) Yeni kayıtlar çok kaynaklı.
const multi = events.filter((e) => e.sources !== undefined);
check("yeni kayıtların hepsi ≥2 farklı alan adından doğrulanmış", multi.every((e) => !validateEvent(e).includes("sources")) && multi.length >= 7);
check("tek kaynaklı eski kayıt sayısı artmadı (≤107)", events.filter((e) => e.sources === undefined).length <= 107);
check("tek kaynaklı yeni kayıt reddedilir", validateEvent({ ...dec8[0], sources: ["https://a.example/x", "https://a.example/y"] }).includes("sources"));
check("8 Aralık'ta Türk futbolu olayı var", dec8.some((e) => /Fenerbahçe|Galatasaray|Beşiktaş|Trabzonspor|Başakşehir|Türkiye/.test(JSON.stringify(e.teams))));

// 4) Boş gün sayfası.
const empty = renderDayPage({ month: 1, day: 2, events: [], matches: [], canonicalPath: dayPath(1, 2), base: "../", resolve });
check("boş gün noindex,follow", empty.includes('<meta name="robots" content="noindex,follow" />'));
check("boş günde ItemList/Article yok", !empty.includes('"@type":"ItemList"') && !empty.includes('"@type":"Article"'));

// 5) Cron: yetkisiz istek reddedilir, yazma yok, JSON'a düşer.
const cron = require("../server/onThisDayCronRoute.js");
function fakeRes() { return { statusCode: 0, headers: {}, body: "", setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } }; }
const saved = { ...process.env };
for (const k of ["SUPABASE_URL", "HOME_POLL_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "ON_THIS_DAY_DEPLOY_HOOK_URL"]) delete process.env[k];
delete process.env.CRON_SECRET;
let r = fakeRes(); await cron.handleOnThisDayCron({ method: "GET", headers: {} }, r);
check("CRON_SECRET yoksa 503", r.statusCode === 503);
process.env.CRON_SECRET = "test-secret";
r = fakeRes(); await cron.handleOnThisDayCron({ method: "GET", headers: { authorization: "Bearer wrong" } }, r);
check("yanlış gizli anahtar 401", r.statusCode === 401);
const calls = [];
const spyFetch = async (url, opts = {}) => { calls.push({ url, method: opts.method || "GET" }); return { ok: false, status: 500, json: async () => [] }; };
r = fakeRes(); await cron.handleOnThisDayCron({ method: "GET", headers: { authorization: "Bearer test-secret" } }, r, { fetch: spyFetch, today: { month: 10, day: 26 } });
const body = JSON.parse(r.body || "{}");
const oct26 = eventsFor(loaded, 10, 26);
check("geçerli istek 200 + JSON yedeği", r.statusCode === 200 && body.source === "seed-json" && body.count === oct26.length, r.body.slice(0, 120));
check("hook yokken ağ çağrısı yok, yazma yok", calls.length === 0);
check("hook yokken durum açıkça bildiriliyor", body.rebuild && body.rebuild.mode === "none");
check("doğrulanmamış kayıt cron'dan da düşer", cron.fromSeed(10, 26, { events: [{ ...events[0], verified: false }] }).length === 0);
process.env.SUPABASE_URL = "https://example.supabase.co"; process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.ON_THIS_DAY_DEPLOY_HOOK_URL = "https://api.vercel.com/v1/integrations/deploy/prj_x/abc";
calls.length = 0;
r = fakeRes(); await cron.handleOnThisDayCron({ method: "GET", headers: { authorization: "Bearer test-secret" } }, r, { fetch: spyFetch, today: { month: 10, day: 26 } });
check("Supabase yalnız GET ile okunur, tek POST deploy hook'a", calls.filter((c) => c.method !== "GET").every((c) => c.url.startsWith("https://api.vercel.com/v1/integrations/deploy/")) && calls.some((c) => c.url.includes("/rest/v1/on_this_day") && c.method === "GET"));
process.env = saved;

// 6) Göç, vercel.json, menü.
const sql = fs.readFileSync(path.join(root, "supabase", "migrations", "0012_on_this_day.sql"), "utf8");
check("göç: source_url NOT NULL", /source_url\s+text not null/i.test(sql));
check("göç: kategori kısıtı", sql.includes("('mac', 'gol', 'transfer', 'rekor', 'dogum', 'olum')"));
check("göç: RLS + yalnız select politikası", /enable row level security/i.test(sql) && /for select/i.test(sql) && !/for (insert|update|delete|all)/i.test(sql) && !/grant (insert|update|delete|all)/i.test(sql));
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
check("vercel cron 00:00 UTC", (vercel.crons || []).some((c) => c.path === "/api/cron-on-this-day" && c.schedule === "0 0 * * *"));
check("/tarihte-bugun/:slug rewrite", (vercel.rewrites || []).some((r2) => r2.source === "/tarihte-bugun/:slug" && r2.destination === "/tarihte-bugun/:slug.html"));
check("eski /tarih/:slug → /tarihte-bugun/:slug 301", ["/tarih/:slug", "/tarih/:slug.html"].every((src) => (vercel.redirects || []).some((r2) => r2.source === src && r2.destination === "/tarihte-bugun/:slug" && r2.permanent === true)));
check("eski EN /en/on-this-day/8-december → december-8 301", (vercel.redirects || []).some((r2) => r2.source.startsWith("/en/on-this-day/:day(") && r2.destination === "/en/on-this-day/:month-:day" && r2.permanent === true));
const { siteFooter, siteHeader } = await import("./lib/layout.mjs");
check("ortak menüde Tarihte Bugün bağlantısı", (siteHeader({ base: "./" }) + siteFooter({ base: "./" })).includes('href="./tarihte-bugun.html"'));

console.log(failed ? `\non-this-day: ${failed} başarısız` : "\non-this-day passed");
process.exit(failed ? 1 : 0);
