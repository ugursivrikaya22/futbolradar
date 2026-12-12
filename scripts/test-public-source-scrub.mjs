#!/usr/bin/env node
/**
 * VERİ KAYNAĞINI GİZLEME — sözleşme testleri.
 *
 *   1. Dönüşüm (server/publicScrub.js): kimlik, anahtar, görünen ad, Türkçe
 *      ek, görsel/sağlayıcı adresleri, /data → /veri.
 *   2. Tutarlılık: dönüştürülmüş istemci kodu dönüştürülmüş veriyle, ham kod
 *      ham veriyle AYNI kararı verir (gerçek istemci modülüyle).
 *   3. Yayın çıktısı (scripts/scrub-public-output.mjs): yerinde dönüşüm, iç
 *      klasörlere dokunmama, veri/ kopyası, damga yenileme, denetim.
 *   4. /api yanıt sarmalı (server/publicResponse.js) ve görsel vekili.
 *   5. vercel.json kuralları, sarılmamış API işleyicisi kalmaması, istemcinin
 *      sağlayıcıya doğrudan istek atamaması.
 *   6. Depoda API anahtarı biçiminde değer bulunmaması.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scrub = require("../server/publicScrub.js");
const { scrubPublicOutput } = await import("./scrub-public-output.mjs");
const publicResponse = require("../server/publicResponse.js");
const { handleMedia } = require("../server/mediaProxyRoute.js");

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`✗ ${name}`);
    throw error;
  }
}

// Ham adlar parçalardan kurulur: bu dosya da denetimden geçen depo içinde.
const P = ["api", "football"].join("-");
const PD = ["API", "Football"].join("-");
const MEDIA = ["https://media.", "api-sports", ".io"].join("");
const APIHOST = ["https://v3.football.", "api-sports", ".io"].join("");

/* ── 1. Dönüşüm ─────────────────────────────────────────────────────── */

await check("kimlik değerleri ve anahtarlar tutarlı nötrleşir", () => {
  const raw = JSON.stringify({ source: P, providerName: PD, providerIds: { apiFootball: "7" }, alt: { [P]: "8" }, k: "apifootball", E: "APIFOOTBALL_API_KEY" });
  const out = JSON.parse(scrub.scrubText(raw));
  assert.equal(out.source, "veri-merkezi");
  assert.equal(out.providerName, "veri-merkezi");
  assert.deepEqual(out.providerIds, { veriMerkezi: "7" });
  assert.deepEqual(out.alt, { "veri-merkezi": "8" });
  assert.equal(out.k, "verimerkezi");
  assert.equal(out.E, "VERI_MERKEZI_API_KEY");
});

await check("görünen ad: Türkçe ekler, İngilizce künye, uç nokta adı", () => {
  // Künye services/providerName.js ile aynı ("lisanslı veri sağlayıcı").
  assert.equal(scrub.scrubText(`Veri: ${PD}`), "Veri: lisanslı veri sağlayıcı");
  assert.equal(
    scrub.scrubText(`${PD}'dan gelir, ${PD}'ın kaydı, ${PD}'a sorulur`),
    "Veri sağlayıcıdan gelir, veri sağlayıcının kaydı, veri sağlayıcıya sorulur"
  );
  assert.equal(scrub.scrubText(`x ${PD}&#39;da`, { html: true }), "x veri sağlayıcıda");
  assert.equal(scrub.scrubText(`Data: ${PD}`, { locale: "en" }), "Data: licensed data provider");
  assert.equal(
    scrub.scrubText(`<html lang="en"><p>Data from ${PD}.</p>`, { html: true, locale: "en" }),
    '<html lang="en"><p>Data from a licensed data provider.</p>'
  );
  assert.equal(scrub.scrubText(`Kaynak: ${PD} /players/squads`), "Kaynak: lisanslı veri sağlayıcı");
  // providerName.js'in kapsamadığı yazımlar da düşer.
  assert.equal(scrub.scrubText("api sports ve RapidAPI"), "lisanslı veri sağlayıcı ve lisanslı veri sağlayıcı");
});

await check("görsel adresleri kendi alan adına; ipuçları ve sağlayıcı bağlantıları kalkar", () => {
  const html = [
    `<link rel="preconnect" href="${MEDIA}" crossorigin />`,
    `<link rel="dns-prefetch" href="${MEDIA}" />`,
    '<link rel="stylesheet" href="/page.css">',
    `<img src="${MEDIA}/football/teams/645.png"><img src="${MEDIA}/football/players/9.png"><img src="${MEDIA}/football/leagues/203.png"><img src="${MEDIA}/flags/tr.svg">`,
    `Kaynak: <a href="${APIHOST}/standings?league=203&amp;season=2026" rel="nofollow" target="_blank">${PD} /standings</a>`
  ].join("\n");
  const out = scrub.scrubText(html, { html: true });
  assert.ok(!out.includes("preconnect") && !out.includes("dns-prefetch"), out);
  assert.ok(out.includes('<link rel="stylesheet" href="/page.css">'));
  for (const expected of ["/medya/takim/645.png", "/medya/oyuncu/9.png", "/medya/lig/203.png", "/medya/bayrak/tr.svg"]) {
    assert.ok(out.includes(`https://www.futbolradar.com${expected}`), expected);
  }
  assert.ok(out.endsWith("Kaynak: lisanslı veri sağlayıcı"), out);
  assert.equal(scrub.containsSourceName(out), false);
});

await check("JSON içinde kaçışlı adresler ve sağlayıcı API adresleri", () => {
  const raw = JSON.stringify({ logo: `${MEDIA}/football/teams/1.png`, sourceUrl: `${APIHOST}/players/squads?player=1` }).replace(/\//g, "\\/");
  const out = JSON.parse(scrub.scrubText(raw));
  assert.equal(out.logo, "https://www.futbolradar.com/medya/takim/1.png");
  assert.equal(out.sourceUrl, scrub.DATA_NOTE_URL);
});

await check("istemci kodu: izin listesi, taban adres, /data → /veri", () => {
  const js = `var H=["${MEDIA.slice(8)}"];var B="${MEDIA}/football/players";var D="/data/";fetch('/data/x.json');` +
    `fetch(\`/data/${P}-league.json\`);var u="https://www.futbolradar.com/data/a.json";var keep="/api/data/x";`;
  const out = scrub.scrubText(js);
  assert.ok(out.includes('var H=["www.futbolradar.com"]'), out);
  assert.ok(out.includes('var B="https://www.futbolradar.com/medya/oyuncu"'), out);
  assert.ok(out.includes('var D="/veri/"') && out.includes("fetch('/veri/x.json')"), out);
  assert.ok(out.includes("fetch(`/veri/veri-merkezi-league.json`)"), out);
  assert.ok(out.includes('"https://www.futbolradar.com/veri/a.json"'), out);
  assert.ok(out.includes('"/api/data/x"'), "API yolu değişmemeli");
  assert.equal(scrub.scrubPath(`data/${P}-league.json`), "data/veri-merkezi-league.json");
});

await check("görsel vekili yalnızca bilinen tür ve dosya biçimlerini kabul eder", () => {
  assert.equal(scrub.mediaUpstreamUrl("/medya/takim/645.png"), `${MEDIA}/football/teams/645.png`);
  assert.equal(scrub.mediaUpstreamUrl("/api/medya/oyuncu/9.png"), `${MEDIA}/football/players/9.png`);
  assert.equal(scrub.mediaUpstreamUrl("/medya/bayrak/gb-eng.svg"), `${MEDIA}/flags/gb-eng.svg`);
  for (const bad of ["/medya/takim/../x.png", "/medya/takim/abc.png", "/medya/x/1.png", "/medya/takim/1.png/2", "/medya/bayrak/<x>.svg"]) {
    assert.equal(scrub.mediaUpstreamUrl(bad), null, bad);
  }
});

/* ── 2. Tutarlılık: gerçek istemci modülü ───────────────────────────── */

function loadUmd(source) {
  const sandbox = { module: { exports: {} }, console };
  sandbox.exports = sandbox.module.exports;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { timeout: 2000 });
  return sandbox.module.exports;
}

await check("matchday-summary: ham kod + ham veri ≡ nötr kod + nötr veri", () => {
  const source = fs.readFileSync(path.join(root, "matchday-summary.js"), "utf8");
  const rawModule = loadUmd(source);
  const neutralSource = scrub.scrubText(source);
  assert.equal(scrub.containsSourceName(neutralSource), false);
  const neutralModule = loadUmd(neutralSource);
  const rawPredicate = Object.entries(rawModule).find(([name]) => /match$/i.test(name) && name.startsWith("is"))[1];
  const neutralPredicate = neutralModule.isVeriMerkeziMatch;
  assert.equal(typeof neutralPredicate, "function");
  const fixtures = [
    { source: P, id: "1" },
    { providerName: PD, id: "2" },
    { providerIds: { apiFootball: "3" }, source: "thesportsdb" },
    { providerId: "4" },
    { source: "thesportsdb", id: "5" },
    { source: "futbolradar", id: "6" }
  ];
  for (const fixture of fixtures) {
    const neutralFixture = JSON.parse(scrub.scrubText(JSON.stringify(fixture)));
    assert.equal(neutralPredicate(neutralFixture), rawPredicate(fixture), JSON.stringify(fixture));
  }
});

/* ── 3. Yayın çıktısı ───────────────────────────────────────────────── */

function write(dir, rel, content) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

await check("yayın çıktısı: yerinde dönüşüm, iç klasörler ham, veri/ kopyası, yeni damga", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fr-scrub-"));
  try {
    const appJs = `var CREDIT="Veri: ${PD}";var D="/data/";`;
    write(dir, "app.js", appJs);
    write(dir, "sw.js", 'const SW_VERSION = "v2";');
    write(dir, "index.html", `<html lang="tr"><head><link rel="preconnect" href="${MEDIA}"></head><body><script src="./app.js?v=11111111"></script><img src="${MEDIA}/football/teams/1.png"><p>Veri: ${PD}</p></body></html>`);
    write(dir, "en/club/x.html", `<html lang="en"><p>${PD} player lists for the season</p></html>`);
    write(dir, "data/matches.json", JSON.stringify({ source: P, providerIds: { apiFootball: "1" } }));
    write(dir, `data/${P}-league.json`, JSON.stringify({ source: P }));
    write(dir, "services/x.js", `// ${PD}`);
    write(dir, "package.json", JSON.stringify({ name: P }));
    write(dir, "assets/logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe]));

    const report = scrubPublicOutput({ root: dir, log: () => {} });
    assert.deepEqual(report.leaks, []);
    const servedApp = fs.readFileSync(path.join(dir, "app.js"), "utf8");
    assert.equal(servedApp, 'var CREDIT="Veri: lisanslı veri sağlayıcı";var D="/veri/";');
    const stamp = crypto.createHash("sha256").update(servedApp).digest("hex").slice(0, 8);
    const index = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    assert.ok(index.includes(`./app.js?v=${stamp}`), index);
    assert.ok(!index.includes("preconnect") && index.includes("/medya/takim/1.png") && index.includes("Veri: lisanslı veri sağlayıcı"), index);
    assert.ok(fs.readFileSync(path.join(dir, "en/club/x.html"), "utf8").includes("Player lists from the licensed data provider"), fs.readFileSync(path.join(dir, "en/club/x.html"), "utf8"));
    assert.equal(fs.readFileSync(path.join(dir, "sw.js"), "utf8"), 'const SW_VERSION = "v2-vm";');
    // Ham veri ve iç klasörler dokunulmadan kalır; işlevler ve cron onları okuyor.
    assert.ok(fs.readFileSync(path.join(dir, "data/matches.json"), "utf8").includes(P));
    assert.ok(fs.readFileSync(path.join(dir, "services/x.js"), "utf8").includes(PD));
    assert.ok(fs.readFileSync(path.join(dir, "package.json"), "utf8").includes(P));
    // Nötr kopya.
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "veri/matches.json"), "utf8")), { source: "veri-merkezi", providerIds: { veriMerkezi: "1" } });
    assert.ok(fs.existsSync(path.join(dir, "veri/veri-merkezi-league.json")));
    assert.deepEqual([...fs.readFileSync(path.join(dir, "assets/logo.png"))], [0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe]);

    // Denetim: işlenmeyen bir iz (kaynak haritası, dosya adında ad) yakalanır.
    write(dir, "app.js.map", "{}");
    write(dir, "kose-yazilari/x.html", `<p>${PD}</p>`);
    const audit = scrubPublicOutput({ root: dir, auditOnly: true, log: () => {} });
    assert.deepEqual(audit.leaks.map((leak) => leak.file).sort(), ["app.js.map", "kose-yazilari/x.html"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ── 4. /api sarmalı ve görsel vekili ───────────────────────────────── */

function fakeRes() {
  const headers = new Map();
  const res = {
    statusCode: 200,
    headersSent: false,
    chunks: [],
    setHeader(name, value) { headers.set(String(name).toLowerCase(), value); },
    getHeader(name) { return headers.get(String(name).toLowerCase()); },
    write(chunk) { this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); return true; },
    end(chunk) { if (chunk != null && typeof chunk !== "function") this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); this.ended = true; return this; },
    body() { return Buffer.concat(this.chunks).toString("utf8"); },
    headers
  };
  return res;
}

const vercelEnv = { VERCEL_ENV: "production" };
await check("sarmal: yalnızca gerçek Vercel isteğinde ve ham istenmediğinde dönüştürür", () => {
  const live = { url: "/api/matches", headers: { "x-vercel-id": "fra1::abc" } };
  assert.equal(publicResponse.shouldScrub(live, vercelEnv), true);
  assert.equal(publicResponse.shouldScrub(live, {}), false, "yerel/CI");
  assert.equal(publicResponse.shouldScrub({ url: "/api/matches", headers: {} }, vercelEnv), false, "derleme içi çağrı");
  assert.equal(publicResponse.shouldScrub({ ...live, url: "/api/matches?ham=1" }, vercelEnv), false, "iç denetim");
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "s3cret";
  try {
    assert.equal(publicResponse.shouldScrub({ ...live, headers: { ...live.headers, authorization: "Bearer s3cret" } }, vercelEnv), false, "cron");
    assert.equal(publicResponse.shouldScrub({ ...live, headers: { ...live.headers, authorization: "Bearer yanlis" } }, vercelEnv), true);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous;
  }
});

await check("sarmal: JSON gövdesi, Content-Length, SSE akışı ve ikili gövde", () => {
  const res = fakeRes();
  publicResponse.installScrub(res);
  const payload = JSON.stringify({ ok: true, meta: { provider: P }, data: [{ logo: `${MEDIA}/football/teams/1.png`, providerIds: { apiFootball: "1" } }] });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", String(Buffer.byteLength(payload)));
  res.end(payload);
  const body = res.body();
  assert.equal(scrub.containsSourceName(body), false, body);
  assert.equal(JSON.parse(body).meta.provider, "veri-merkezi");
  assert.equal(Number(res.getHeader("content-length")), Buffer.byteLength(body));

  const sse = fakeRes();
  publicResponse.installScrub(sse);
  sse.setHeader("Content-Type", "text/event-stream");
  sse.write(`data: ${JSON.stringify({ source: P })}\n\n`);
  sse.write(Buffer.from(`data: ${JSON.stringify({ note: `Veri: ${PD}` })}\n\n`));
  sse.end();
  assert.equal(scrub.containsSourceName(sse.body()), false, sse.body());

  const image = fakeRes();
  publicResponse.installScrub(image);
  image.setHeader("Content-Type", "image/png");
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  image.end(bytes);
  assert.deepEqual([...Buffer.concat(image.chunks)], [...bytes]);
});

await check("sarmal: işleyicinin ek alanları (config) korunur", () => {
  const handler = async () => {};
  handler.config = { maxDuration: 300 };
  const wrapped = publicResponse.withPublicResponse(handler);
  assert.deepEqual(wrapped.config, { maxDuration: 300 });
});

await check("görsel vekili: kendi başlıkları, sağlayıcı izi yok", async () => {
  const calls = [];
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const fetcher = async (url) => {
    calls.push(url);
    if (url.endsWith("/404.png") || url.endsWith("/999.png")) return new Response("not found", { status: 404 });
    if (url.endsWith(".svg")) return new Response("<svg/>", { status: 200, headers: { "content-type": "image/svg+xml", "x-upstream": "x" } });
    return new Response(png, { status: 200, headers: { "content-type": "image/png", server: "upstream", "x-upstream": "x" } });
  };
  const ok = fakeRes();
  await handleMedia({ method: "GET", url: "/medya/takim/645.png" }, ok, { fetcher });
  assert.equal(ok.statusCode, 200);
  assert.equal(calls[0], `${MEDIA}/football/teams/645.png`);
  assert.equal(ok.getHeader("content-type"), "image/png");
  assert.match(String(ok.getHeader("cdn-cache-control")), /max-age=31536000/);
  assert.deepEqual([...Buffer.concat(ok.chunks)], [...png]);
  for (const [name, value] of ok.headers) assert.ok(!scrub.containsSourceName(`${name}: ${value}`) && name !== "x-upstream" && name !== "server", name);

  const svg = fakeRes();
  await handleMedia({ method: "GET", url: "/api/medya/bayrak/tr.svg" }, svg, { fetcher });
  assert.equal(svg.getHeader("content-type"), "image/svg+xml");
  assert.match(String(svg.getHeader("content-security-policy")), /sandbox/);

  const missing = fakeRes();
  await handleMedia({ method: "GET", url: "/medya/oyuncu/999.png" }, missing, { fetcher });
  assert.equal(missing.statusCode, 404);
  assert.equal(scrub.containsSourceName(missing.body()), false);

  const invalid = fakeRes();
  const before = calls.length;
  await handleMedia({ method: "GET", url: "/medya/takim/x.png" }, invalid, { fetcher });
  assert.equal(invalid.statusCode, 404);
  assert.equal(calls.length, before, "geçersiz yol sağlayıcıya gitmemeli");

  const down = fakeRes();
  await handleMedia({ method: "GET", url: "/medya/lig/1.png" }, down, { fetcher: async () => { throw new Error("timeout"); } });
  assert.equal(down.statusCode, 504);
  assert.equal(down.getHeader("cache-control"), "no-store");
});

await check("catch-all: yeniden yazılmış özgün yol (/medya/…) da vekile gider", async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]), { status: 200, headers: { "content-type": "image/png" } });
  };
  try {
    const handler = require("../api/[...route].js");
    for (const url of ["/medya/takim/645.png", "/api/medya/lig/203.png"]) {
      const res = fakeRes();
      await handler({ method: "GET", url, headers: {} }, res);
      assert.equal(res.statusCode, 200, url);
      assert.equal(res.getHeader("content-type"), "image/png", url);
    }
    assert.deepEqual(seen, [`${MEDIA}/football/teams/645.png`, `${MEDIA}/football/leagues/203.png`]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

/* ── 5. Yapılandırma ────────────────────────────────────────────────── */

await check("vercel.json: görsel yeniden yazması, veri/kopya yönlendirmeleri, iç klasörler kapalı", () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.deepEqual(config.rewrites[0], { source: "/medya/:path*", destination: "/api/medya/:path*" });
  const redirect = (source) => config.redirects.filter((rule) => rule.source === source);
  // Tarayıcı → nötr kopya; tarayıcı dışı (cron motoru, Node betikleri) → ham veri.
  const dataRules = redirect("/data/:path*");
  assert.equal(dataRules.length, 2);
  assert.ok(dataRules.every((rule) => rule.destination === "/veri/:path*" && rule.permanent === false));
  assert.ok(dataRules.some((rule) => rule.has.some((h) => h.key === "sec-fetch-site")));
  assert.ok(dataRules.some((rule) => rule.has.some((h) => h.key === "user-agent" && /Mozilla/.test(h.value))));
  // public/ kopyası hiç kimseye sunulmuyor (koşulsuz kalıcı yönlendirme).
  assert.ok(redirect("/public/:path*").some((rule) => !rule.has && rule.permanent === true));
  const blocked = config.redirects.find((rule) => rule.source.startsWith("/(scripts|services|server|lib|docs|tests|supabase"));
  assert.ok(blocked && blocked.destination === "/404" && !blocked.has);
  assert.ok(config.redirects.some((rule) => rule.source.includes("package\\.json") && rule.destination === "/404"));
  // Tarayıcı sağlayıcıya doğrudan bağlanamaz: CSP connect-src yalnızca kendi alanımız ve analitik.
  const csp = config.headers.flatMap((rule) => rule.headers).find((header) => header.key === "Content-Security-Policy").value;
  assert.equal(scrub.containsSourceName(csp), false);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.match(pkg.scripts.postbuild, /node scripts\/minify-served-assets\.mjs && node scripts\/scrub-public-output\.mjs$/);
  assert.ok(fs.readFileSync(path.join(root, ".gitignore"), "utf8").split(/\r?\n/).includes("veri/"));
});

await check("her herkese açık API işleyicisi sarılı", () => {
  const files = fs.readdirSync(path.join(root, "api")).filter((name) => name.endsWith(".js") && !name.startsWith("_"));
  assert.ok(files.length >= 12);
  for (const name of files) {
    const source = fs.readFileSync(path.join(root, "api", name), "utf8");
    assert.match(source, /module\.exports = require\("\.\.\/server\/publicResponse"\)\.withPublicResponse\(module\.exports\);\s*$/, name);
  }
});

await check("istemci kodu sağlayıcının API adresine istek atmıyor, anahtar adı taşımıyor", () => {
  // İstekleri istemci JS'i atar; HTML'deki kaynak bağlantıları yayın dönüşümünde
  // düz metne çevrilir (yukarıdaki "sağlayıcı bağlantıları kalkar" kontrolü).
  const clientFiles = fs.readdirSync(root).filter((name) => /\.js$/.test(name));
  for (const name of clientFiles) {
    const text = fs.readFileSync(path.join(root, name), "utf8");
    assert.ok(!/football\.api-sports\.io|api-football\.com|rapidapi\.com/i.test(text), name);
    assert.ok(!/x-apisports-key|x-rapidapi-key/i.test(text), name);
  }
});

/* ── 6. Depoda anahtar yok ──────────────────────────────────────────── */

await check("depoda API anahtarı biçiminde değer yok, yalnızca .env.example izleniyor", () => {
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 }).split("\0").filter(Boolean);
  const envFiles = tracked.filter((file) => /(^|\/)\.env(\.|$)/.test(file));
  assert.deepEqual(envFiles, [".env.example"]);
  const example = fs.readFileSync(path.join(root, ".env.example"), "utf8");
  for (const line of example.split(/\r?\n/)) {
    if (/^\s*#/.test(line) || !/=/.test(line)) continue;
    const [key, ...rest] = line.split("=");
    if (/KEY|TOKEN|SECRET/.test(key)) assert.equal(rest.join("=").trim(), "", `${key} .env.example içinde boş olmalı`);
  }
  // Testlerdeki bilinen sahte anahtarlar dışında 32 onaltılık karakterlik değer yok.
  const knownFakes = new Set(["0123456789abcdef0123456789abcdef", "abcdef0123456789abcdef0123456789", "deadbeefdeadbeefdeadbeefdeadbeef"]);
  const keyShaped = /\b[0-9a-f]{32}\b/g;
  const codeFiles = tracked.filter((file) => /\.(?:js|mjs|cjs|ts|json|yml|yaml|md|sh|toml|env|example)$/.test(file) && !/^(?:public\/|mac-raporu\/|karsilastirma\/|data\/|en\/|haber\/)/.test(file) && file !== "package-lock.json");
  for (const file of codeFiles) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const match of text.match(keyShaped) || []) {
      assert.ok(knownFakes.has(match), `${file}: anahtar biçiminde değer (${match.slice(0, 4)}…)`);
    }
  }
});

console.log(`public-source-scrub: ${passed} kontrol geçti`);
