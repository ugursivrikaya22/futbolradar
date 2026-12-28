import assert from "node:assert/strict";
import { mergeRadar } from "./merge-daily-transfer-radar.mjs";

const base = { league: "super-lig", status: "claim", date: "2026-12-26", headlineTr: "a", headlineEn: "a", textTr: "Metin.", textEn: "Text.", sourceName: "Fanatik", sourceUrl: "https://www.fanatik.com.tr/x" };
const current = { dateModified: "2026-12-26", leagues: [{ id: "super-lig" }], teams: [{ id: "galatasaray" }], retiredIds: ["eski-iddia-1"], items: [{ ...base, id: "duzeltilmis-kayit", headlineTr: "elle düzeltildi" }] };
const run = (items) => mergeRadar(current, { items }, "2026-12-27");

const ok = run([{ ...base, id: "yeni-kayit-1", moves: [{ team: "galatasaray", direction: "in", player: "X" }] }, { ...base, id: "duzeltilmis-kayit" }, { ...base, id: "eski-iddia-1" }]);
assert.deepEqual(ok.added.map((item) => item.id), ["yeni-kayit-1"]);
assert.equal(ok.data.items.find((item) => item.id === "duzeltilmis-kayit").headlineTr, "elle düzeltildi");
assert.equal(ok.data.dateModified, "2026-12-27");

const bad = {
  "beyaz-liste-disi": { sourceUrl: "https://example.com/x" },
  "http-kaynak-1": { sourceUrl: "http://www.fanatik.com.tr/x" },
  "gelecek-tarih": { date: "2027-05-01" },
  "eksik-metin-1": { textEn: "" },
  "bilinmeyen-lig": { league: "x" },
  "resmi-rozeti-bottan-gelmez": { status: "official" },
  "kesin-gibi-yazilmis": { status: "reported", textTr: "Kadrosuna kattı. Resmi açıklamanın kısa süre içinde yapılması bekleniyor." }
};
for (const [id, patch] of Object.entries(bad)) {
  const result = run([{ ...base, ...patch, id }]);
  assert.equal(result.added.length, 0, id);
  assert.equal(result.skipped.length, 1, id);
  assert.equal(result.data, current, "yeni kayıt yoksa dosya ve tarih değişmez");
}
console.log("test-merge-daily-transfer-radar: ok");
