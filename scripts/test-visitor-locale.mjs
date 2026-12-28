// Yurt dışından gelen ziyaretçi: İngilizce bandı ve kendi saati.
import assert from "node:assert/strict";
import fs from "node:fs";
const block = fs.readFileSync("site.js", "utf8").match(/\/\/ visitor-locale:start([\s\S]*?)\/\/ visitor-locale:end/)[1];
const { visitorLocale, visitorKickoffText } = new Function(`${block}\nreturn { visitorLocale, visitorKickoffText };`)();

assert.deepEqual(visitorLocale(["en-US", "en"], "America/New_York", "tr"), { offerEnglish: true, localTime: true });
assert.deepEqual(visitorLocale(["de-DE", "tr"], "Europe/Berlin", "tr"), { offerEnglish: false, localTime: true }, "Almanya'daki Türk okura bant çıkmaz");
assert.deepEqual(visitorLocale(["tr-TR"], "Europe/Istanbul", "tr"), { offerEnglish: false, localTime: false });
assert.equal(visitorLocale(["en-US"], "America/New_York", "en").offerEnglish, false, "İngilizce sayfada bant yok");
assert.equal(visitorLocale([], "", "tr").offerEnglish, false);

const kickoff = Date.parse("2026-12-26T23:00:00+03:00");
assert.match(visitorKickoffText(kickoff, "America/New_York", true), /^0?3:00\sPM your time$/);
assert.equal(visitorKickoffText(kickoff, "Europe/Berlin", false), "21:00 (senin saatin)");
assert.match(visitorKickoffText(Date.parse("2027-02-20T04:00:00+03:00"), "America/New_York", true), /Feb 19.*0?8:00\sPM your time$/, "gün değişiyorsa yazılır");
assert.equal(visitorKickoffText(kickoff, "Asia/Riyadh", false), "", "saat aynıysa tekrar yazılmaz");
console.log("PASS visitor-locale");
