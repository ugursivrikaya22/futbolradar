#!/usr/bin/env node
/** X tek seferlik zamanlı gönderi — ağsız testler. */
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const s = require("../services/socialAutopost/xScheduled.js");
const { weightedLength, MAX_WEIGHT } = require("../services/xAutopost/compose.js");
const file = JSON.parse(fs.readFileSync("data/x-scheduled-posts.json", "utf8"));
for (const p of file.posts) {
  assert.ok(weightedLength(p.text) <= MAX_WEIGHT, `${p.key} çok uzun: ${weightedLength(p.text)}`);
  assert.ok(Date.parse(p.notBefore) < Date.parse(p.notAfter));
  assert.match(p.text, /#futbolradar/);
}
const env = { X_NEWS_ENABLED: "1", X_API_KEY: "a", X_API_SECRET: "b", X_ACCESS_TOKEN: "c", X_ACCESS_TOKEN_SECRET: "d" };
const data = { posts: [{ key: "k", text: "Merhaba #futbolradar", notBefore: "2026-12-25T19:29:00+03:00", notAfter: "2026-12-25T23:30:00+03:00", requireUrl: "https://x.test/p", requireText: "OK" }] };
const fakeStore = () => { const rows = new Map(); return { rows, existing: async (k) => new Set(k.filter((x) => rows.has(x))), claim: async ({ key }) => !rows.has(key) && Boolean(rows.set(key, "pending")), finish: async ({ key, status }) => { rows.set(key, status); }, release: async (key) => { rows.delete(key); } }; };
const run = async ({ at = "2026-12-25T19:30:00+03:00", page = [200, "OK"], tweet = 201, store = fakeStore(), e = env } = {}) => {
  let tweets = 0;
  const fetcher = async (url) => {
    if (String(url).includes("api.x.com")) { tweets += 1; return new Response(JSON.stringify(tweet === 201 ? { data: { id: "1" } } : { title: "x" }), { status: tweet }); }
    return new Response(page[1], { status: page[0] });
  };
  const r = await s.runXScheduled({ env: e, now: new Date(at), data, store, fetcher, log() {} });
  return { r, tweets, store };
};
assert.equal((await run({ at: "2026-12-25T19:00:00+03:00" })).tweets, 0, "erken gönderilmez");
assert.equal((await run({ at: "2026-12-26T08:00:00+03:00" })).tweets, 0, "pencere sonrası gönderilmez");
assert.equal((await run({ page: [404, ""] })).tweets, 0, "sayfa yoksa gönderilmez");
assert.equal((await run({ page: [200, "başka"] })).tweets, 0, "içerik yoksa gönderilmez");
assert.equal((await run({ e: { ...env, X_NEWS_ENABLED: "0" } })).tweets, 0, "bayrak kapalıysa gönderilmez");
assert.equal((await run({ e: { ...env, X_SCHEDULED_ENABLED: "0" } })).tweets, 0);
const first = await run();
assert.equal(first.tweets, 1); assert.equal(first.r.posted.length, 1);
assert.equal((await run({ store: first.store })).tweets, 0, "ikinci kez gönderilmez");
const limited = await run({ tweet: 429 });
assert.equal(limited.store.rows.size, 0, "kota hatasında anahtar bırakılır");
const broken = await run({ tweet: 500 });
assert.equal((await run({ store: broken.store })).tweets, 0, "belirsiz hatada çift gönderi olmaz");
console.log("test-x-scheduled: geçti");
