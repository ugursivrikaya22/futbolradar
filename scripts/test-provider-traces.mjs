#!/usr/bin/env node
/** Sağlayıcı izi temizleyicisi: görünen ad, belge bağlantısı, görsel adresi. */
import assert from "node:assert/strict";
import { scrubHtml, scrubMedia, hasTrace } from "./scrub-provider-traces.mjs";

const html = `<html lang="tr"><head><link rel="preconnect" href="https://media.api-sports.io" crossorigin />
<script type="application/ld+json">{"name":"Data from API-Football","provider":"api-football"}</script>
<script>var m={source:"api-football",providerName:"API-Football"};if(/api-football/i.test(m.source)){}</script></head>
<body><span>API-Football · FutbolRadar Player Data Layer</span>
<p class="profile-note">API-Football kadro uç noktasından senkronlandı.</p>
<p>Veri: <a href="https://www.api-football.com/documentation-v3" rel="nofollow">API-Football</a></p>
<p>Kaynak: <a href="https://v3.football.api-sports.io/standings?league=203">API-Football /standings</a></p>
<p class="p-source">Kaynak: api-football</p><div data-source="api-football-squad"></div>
<img src="https://media.api-sports.io/football/teams/645.png" alt="Galatasaray logosu"></body></html>`;

const out = scrubHtml(html);
assert.ok(!/api-sports|API-Football|api-football\.com/.test(out.replace(/<script>[\s\S]*?<\/script>/, "")), out);
assert.match(out, /<img src="\/media\/football\/teams\/645\.png"/);
assert.match(out, /FutbolRadar Player Data Layer<\/span>/);
assert.match(out, /veri sağlayıcı kadro uç noktasından senkronlandı\./i);
assert.match(out, /Kaynak: lisanslı veri sağlayıcı<\/p>/);
assert.match(out, /data-source="provider-squad"/);
assert.ok(!out.includes("preconnect"), "görsel sunucusu preconnect kaldırılmalı");
// Satır içi betikte istemci mantığının okuduğu küçük harfli değer korunur.
assert.match(out, /source:"api-football"/);
assert.match(out, /\/api-football\/i\.test/);
assert.ok(!hasTrace(out, "html"), "temizlenmiş HTML iz taşımamalı");
assert.equal(scrubMedia('"https://media.api-sports.io/football/players/276.png"'), '"/media/football/players/276.png"');
assert.equal(scrubHtml(out), out, "temizleyici idempotent olmalı");
console.log("provider traces: ok");
