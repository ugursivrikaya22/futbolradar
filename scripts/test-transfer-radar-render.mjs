/** Radar verisi iki dilde de sayfaya dönüşüyor mu? Diske yazmaz; günlük iş akışı kullanır. */
import assert from "node:assert/strict";
import { readData, renderPage } from "./generate-transfer-radar-page.mjs";

const data = readData();
assert.equal(new Set(data.items.map((item) => item.id)).size, data.items.length, "yinelenen kimlik");
for (const locale of ["tr", "en"]) {
  const html = renderPage(data, locale);
  for (const item of data.items) assert.ok(html.includes(`id="${item.id}"`), `${locale}: ${item.id}`);
  assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ""), /\b(?:undefined|NaN)\b/, locale);
}
console.log(`test-transfer-radar-render: ok (${data.items.length} kayıt)`);
