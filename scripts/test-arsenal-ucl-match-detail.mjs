import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const providers = require("../services/providers");
const original = providers.getProvider;
let providerSelections = 0;
providers.getProvider = () => {
  providerSelections += 1;
  throw new Error("Arsenal detail must not select an external provider");
};
const handler = require("../api/match-detail.js");
async function request(search) {
  let body;
  const res = { setHeader() {}, end(value) { body = JSON.parse(value); } };
  await handler({ method: "GET", url: `/api/match-detail?${search}&date=2026-12-09`, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].id, "arsenal-real-madrid-2026-12-09");
  return body.data[0];
}

const oldWarn = console.warn;
console.warn = () => {};
try {
  const byFixture = await request("fixtureId=1635610");
  const byNatural = await request("id=arsenal-real-madrid-2026-12-09");
  assert.deepEqual(byFixture.score, byNatural.score);
  assert.equal(providerSelections, 0);
} finally {
  providers.getProvider = original;
  console.warn = oldWarn;
}
console.log("Arsenal match detail: fixture/natural IDs resolve locally without provider selection.");
