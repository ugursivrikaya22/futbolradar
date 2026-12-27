/** Dört büyüklerin transfer sayfaları: ocak bölümü radar verisinden, iddia etiketli, kaynaklı. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { clubMoves, injectJanuary, januaryAnswer, januarySection, readRadar, JANUARY_START } from "./lib/clubJanuary.mjs";

const root = process.cwd();
const radar = readRadar(root);
const CLUBS = [["galatasaray", "Galatasaray"], ["fenerbahce", "Fenerbahçe"], ["besiktas", "Beşiktaş"], ["trabzonspor", "Trabzonspor"]];

for (const [id, name] of CLUBS) {
  const html = januarySection(radar, { id, name });
  const moves = clubMoves(radar, id);
  const rows = [...moves.in, ...moves.out, ...moves.stay];
  assert.equal((html.match(/<li>/g) || []).length, rows.length, `${id}: satır sayısı`);
  for (const row of rows) {
    assert.equal(row.lead.status, row.status, `${id}/${row.player}: rozet ile başlık aynı kayıttan`);
    assert.ok(html.includes(`./transfer-radari.html#${row.lead.id}`), `${id}/${row.player}: radar bağlantısı`);
  }
  assert.doesNotMatch(html, /undefined|NaN|API-Football/, id);
}

// Resmî kayıt yokken "resmen duyurdu" denmez; iddia hiçbir zaman resmî sayılmaz.
const fake = (status) => ({ dateModified: "2027-01-02", items: [{ id: "x-1", status, date: "2027-01-02", headlineTr: "Deneme", sourceName: "K", sourceUrl: "https://example.com", moves: [{ team: "galatasaray", direction: "in", player: "Ali Veli" }] }] });
const team = { id: "galatasaray", name: "Galatasaray" };
assert.match(januaryAnswer(fake("claim"), team), /resmen açıklanmış ocak transferi yok/);
assert.match(januaryAnswer(fake("official"), team), /Ali Veli transferini resmen duyurdu/);
const old = fake("claim"); old.items[0].date = "2026-11-01";
assert.equal(clubMoves(old, "galatasaray").in.length, 0, "bayat iddia takım sayfasına girmez");

// Beşiktaş enjeksiyonu yinelenmez.
const once = injectJanuary("<main><header><h1>B</h1></header><section></section></main>", radar, { id: "besiktas", name: "Beşiktaş" });
const twice = injectJanuary(once, radar, { id: "besiktas", name: "Beşiktaş" });
assert.equal(twice.split(JANUARY_START).length - 1, 1);
assert.equal(twice, once);

for (const file of ["galatasaray-transfer.html", "fenerbahce-transfer.html", "trabzonspor-transfer.html", "besiktas-yeni-transferleri-2026-2027.html"]) {
  const html = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(html, /<title>[^<]*Transfer Haberleri: Ocak 2027/, file);
  assert.equal((html.match(/id="ocak-transfer"/g) || []).length, 1, file);
  assert.equal((html.match(/<h1/g) || []).length, 1, file);
}
console.log("test-club-transfer-pages: ok");
