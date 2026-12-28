/** Dört büyüklerin transfer sayfaları: ocak bölümü radar verisinden, iddia etiketli, kaynaklı. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { clubDateModified, clubMoves, injectJanuary, januaryAnswer, januarySection, readRadar, JANUARY_START } from "./lib/clubJanuary.mjs";

const root = process.cwd();
const radar = readRadar(root);
const CLUBS = [["galatasaray", "Galatasaray"], ["fenerbahce", "Fenerbahçe"], ["besiktas", "Beşiktaş"], ["trabzonspor", "Trabzonspor"]];
const TOP = ["Son 24 saatte ne oldu?", "Gelenler", "Gidenler", "İddialar"];

for (const [id, name] of CLUBS) {
  const html = januarySection(radar, { id, name });
  const moves = clubMoves(radar, id);
  const rows = [...moves.in, ...moves.out, ...moves.stay];
  for (const title of TOP) assert.ok(html.includes(`>${title}<`), `${id}: ${title}`);
  const positions = TOP.map((title) => html.indexOf(`>${title}<`));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${id}: üst bölüm sırası`);
  assert.ok(html.includes(`datetime="${clubDateModified(radar, id)}"`), `${id}: takım tarihi`);
  for (const row of rows) {
    assert.equal(row.lead.status, row.status, `${id}/${row.player}: rozet ile başlık aynı kayıttan`);
    assert.ok(html.includes(`./transfer-radari.html#${row.lead.id}`), `${id}/${row.player}: radar bağlantısı`);
    assert.ok(html.includes(`<strong>${row.player.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;")}</strong>`), `${id}/${row.player}: satır`);
  }
  for (const row of rows.filter((item) => item.status === "claim")) {
    const at = html.indexOf(`<strong>${row.player.replaceAll("&", "&amp;")}</strong>`);
    assert.ok(html.slice(Math.max(0, at - 80), at).includes("İddia"), `${id}/${row.player}: iddia etiketi`);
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

// Bir takımın tarihi başka takımın kaydından etkilenmez.
const split = {
  dateModified: "2027-01-05",
  items: [
    { id: "gs-1", status: "claim", date: "2027-01-03", headlineTr: "GS", textTr: "GS metin", sourceName: "K", sourceUrl: "https://example.com", moves: [{ team: "galatasaray", direction: "in", player: "Ali" }] },
    { id: "fb-1", status: "claim", date: "2027-01-05", headlineTr: "FB", textTr: "FB metin", sourceName: "K", sourceUrl: "https://example.com", moves: [{ team: "fenerbahce", direction: "in", player: "Veli" }] }
  ]
};
assert.equal(clubDateModified(split, "galatasaray"), "2027-01-03");
assert.equal(clubDateModified(split, "fenerbahce"), "2027-01-05");
assert.match(januarySection(split, { id: "galatasaray", name: "Galatasaray" }), /datetime="2027-01-03"/);
assert.doesNotMatch(januarySection(split, { id: "galatasaray", name: "Galatasaray" }), /datetime="2027-01-05"/);

// "Son 24 saat" bugüne göre: üç günlük kayıt yeni diye sunulmaz.
const recentOf = (at) => januarySection(split, { id: "galatasaray", name: "Galatasaray" }, Date.parse(at)).match(/id="son-24-saat"[\s\S]*?<\/section>/)[0];
assert.match(recentOf("2027-01-04T12:00:00+03:00"), /GS metin/, "dünkü kayıt görünür");
assert.doesNotMatch(recentOf("2027-01-06T12:00:00+03:00"), /GS metin/, "eski kayıt son 24 saatte görünmez");
assert.match(recentOf("2027-01-06T12:00:00+03:00"), /yeni kayıt yok\. Son kayıt/);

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
  for (const title of TOP) assert.ok(html.includes(`>${title}<`), `${file}: ${title}`);
}
console.log("test-club-transfer-pages: ok");
