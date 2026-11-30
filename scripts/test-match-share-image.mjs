import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { matchShareSvg, writeMatchShareImage } from "./lib/matchShareImage.mjs";

const derby = {
  home: "Beşiktaş", away: "Galatasaray", kickoff: "2026-11-30T18:00:00Z",
  confirmedTime: true, state: "pre", score: { home: 0, away: 0 },
  verifiedBroadcast: { turkey: "beIN SPORTS 1", additionalChannels: ["beIN SPORTS 1 4K", "beIN SPORTS 1"] }
};

test("derby artwork embeds two local crests, Istanbul date/time, verified channels and brand", () => {
  const svg = matchShareSvg(process.cwd(), derby);
  assert.match(svg, /width="1200" height="630"/);
  assert.match(svg, /30\.11\.2026  •  21:00 TSİ/);
  assert.match(svg, /beIN SPORTS 1 \/ beIN SPORTS 1 4K</);
  assert.match(svg, /Beşiktaş/);
  assert.match(svg, /Galatasaray/);
  assert.match(svg, /FutbolRadar/);
  assert.equal([...svg.matchAll(/data:image\/png;base64/g)].length, 2);
  assert.doesNotMatch(svg, /0 – 0|api[-.]|provider/i);
});

test("no provisional channel, kickoff or result is printed", () => {
  const svg = matchShareSvg(process.cwd(), {
    ...derby, state: "live", score: { home: 2, away: 1 }, confirmedTime: false,
    verifiedBroadcast: null, broadcast: "Unverified"
  });
  assert.doesNotMatch(svg, /Unverified|beIN|TSİ|2 – 1/);
});

test("completed score changes both PNG contents and cache-safe URL; failures use generic", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "match-share-image-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.cpSync(path.join("assets", "match-share-crests"), path.join(dir, "assets", "match-share-crests"), { recursive: true });
  const pre = writeMatchShareImage(dir, "derby", derby);
  const final = writeMatchShareImage(dir, "derby", { ...derby, state: "post", score: { home: 0, away: 0 } });
  assert.match(pre, /^\/assets\/match-share\/derby-[a-f0-9]{12}\.png$/);
  assert.notEqual(final, pre);
  const files = [pre, final].map((file) => fs.readFileSync(path.join(dir, file)));
  for (const buffer of files) {
    assert.equal(buffer.readUInt32BE(16), 1200);
    assert.equal(buffer.readUInt32BE(20), 630);
    assert.ok(buffer.length > 20_000);
  }
  assert.notDeepEqual(...files);
  assert.equal(writeMatchShareImage(dir, "bad", { ...derby, away: "No Crest" }), null);
  assert.equal(writeMatchShareImage(dir, "bad", derby, { render() { throw Error("broken"); } }), null);
  assert.equal(writeMatchShareImage(dir, "../escape", derby), null);
});

