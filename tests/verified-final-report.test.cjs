"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");
const { buildFinalReport } = require("../services/verifiedFinalReport");
const { runPostMatchWatchdog } = require("../services/cron/postMatchWatchdog");

const kickoff = "2026-11-30T21:00:00+03:00";
const fixture = { id: "1584476", competitionId: "super-lig", dataStatus: "provider",
  kickoff, providerStatus: "FT", homeTeam: "Beşiktaş", awayTeam: "Galatasaray", score: {home: 1, away: 0} };
const event = (type, detail, playerName, time, extra = {}) =>
  ({ type, detail, playerName, time, team: {name: "Beşiktaş"}, ...extra });

test("live, uncertain, mock, invalid and awarded results do not start a report", () => {
  for (const patch of [
    {providerStatus: "2H", status: "FINISHED"}, {needsReview: true}, {providerStatus: "AWD"},
    {score: {home: null, away: 0}}, {score: {home: "0", away: 0}}, {score: {home: -1, away: 0}},
  ]) assert.equal(buildFinalReport({...fixture, ...patch}, {verified: true}), null);
  assert.equal(buildFinalReport(fixture), null);
});

test("verified 0–0 result stands on its own: missing sections are empty", () => {
  const result = buildFinalReport({...fixture, score: {home: 0, away: 0}}, {verified: true, locale: "en"});
  assert.deepEqual(result, {summary: "Full time: Beşiktaş 0–0 Galatasaray.", events: [], stats: []});
});

test("verified goal, card, substitute and only two-sided known stats with no fabricated fields", () => {
  const events = [
    event("subst", "Substitution 1", "Oyuncu A", "70'", {relatedPlayerName: "Oyuncu B"}),
    event("Goal", "Normal Goal", "Golcü", "45+2'"),
    event("Goal", "Missed Penalty", "Kaçtı", "42'"),
    event("Goal", "Normal Goal", "Silindi", "63'", {comments: "Goal cancelled"}),
    event("Goal", "Normal Goal", "Dakika yok", ""),
    event("Card", "Yellow Card", "Sarı", "51'"),
    event("Card", "Red Card", "Kırmızı", "90+3'"),
    event("Card", "Red Card", "Kırmızı", "90+3'"),
  ];
  const statistics = [
    {type: "Topla oynama", home: "53%", away: 47},
    {type: "Korner", home: 2, away: 0},
    {type: "Toplam şut", home: 10, away: null},
    {type: "İsabetli şut", home: "", away: 4},
    {type: "Provider arbitrary field", home: 20, away: 33},
  ];
  const result = buildFinalReport({...fixture, events, statistics}, {verified: true});
  assert.equal(result.summary, "Maç sonucu: Beşiktaş 1–0 Galatasaray. Kayda geçen goller: Golcü (45+2′).");
  assert.deepEqual(result.events.map((e) => [e.kind, e.player, e.otherPlayer]), [
    ["goal","Golcü",undefined],["yellow","Sarı",undefined],["substitution","Oyuncu A","Oyuncu B"],["red","Kırmızı",undefined],
  ]);
  assert.deepEqual(result.stats, [{label:"Topla oynama", home:"53%", away:"47%"},{label:"Korner", home:2, away:0}]);
});

test("unattended deadline logs only verified overdue fixtures and handles Istanbul midnight", async () => {
  const logs = [], dates = [];
  const pending = {...fixture, providerStatus: "2H"};
  const result = await runPostMatchWatchdog({
    now: Date.parse("2026-11-30T21:00:00Z"), scheduleFetcher: null,
    fetcher: async (url) => {
      dates.push(url.searchParams.get("date"));
      return {ok: true, json: async () => ({ok: true, data: [
        pending, pending, fixture, {...pending, id: "20", providerStatus: "PST"},
        {...pending, id: "21", kickoff: "2026-11-30T21:01:00+03:00"},
        {...pending, id: "22", kickoff: "2026-11-30T20:45:00+03:00"},
        {...pending, id: "23", needsReview: true},
      ]})};
    },
    log: (...args) => logs.push(args),
  });
  assert.deepEqual(dates, ["2026-11-30"]);
  assert.deepEqual(result, {status:"complete",pending:1,unavailableDays:0});
  assert.deepEqual(logs,[["[post-match] FINAL_RESULT_OVERDUE",{fixtureId:"1584476",kickoff}]]);
  const crossed = [];
  await runPostMatchWatchdog({
    now: Date.parse("2026-12-01T00:00:00Z"), scheduleFetcher: null,
    fetcher: async (url) => {crossed.push(url.searchParams.get("date")); return {ok: true,json:async()=>({ok:true,data:[]})};},
  });
  assert.deepEqual(crossed, ["2026-11-30","2026-12-01"]);
});

test("unavailable feed is logged separately from a fixture's missing final", async () => {
  const logs = [];
  const result = await runPostMatchWatchdog({
    now: Date.parse("2026-11-30T21:00:00Z"), scheduleFetcher: null, fetcher: async () => ({ok: false, status: 503}),
    log: (...args) => logs.push(args),
  });
  assert.equal(result.status, "partial");
  assert.equal(result.pending, 0);
  assert.match(logs[0][0], /FIXTURE_CHECK_UNAVAILABLE/);
});

test("existing open match page updates automatically at full-time, safely fills late stats", async () => {
  const attrs = new Map([
    ["data-msp-query", "fixtureId=1584476&date=2026-11-30"],
    ["data-msp-home", fixture.homeTeam], ["data-msp-away", fixture.awayTeam],
    ["data-msp-state", "pre"], ["data-msp-kickoff", kickoff],
  ]);
  const panel = {innerHTML: "", hidden: true, removeAttribute() { this.hidden = false; }};
  const root = {
    getAttribute: (k) => attrs.get(k),
    setAttribute: (k,v) => attrs.set(k,v),
    querySelector: (k) => k === "[data-msp-final-report]" ? panel : null,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  let now = Date.parse("2026-11-30T19:50:00Z");
  let requests = 0;
  const timers = [];
  const responses = [
    {...fixture, providerStatus:"2H"},
    {...fixture, finalReport:buildFinalReport(fixture,{verified:true})},
    {...fixture, finalReport:buildFinalReport({...fixture,
      events:[event("Goal","Normal Goal","<b>Golcü</b>","30'")],
      statistics:[{type:"Korner",home:2,away:0}]},{verified:true})},
  ];
  const fakeWindow = {fetch: true};
  vm.runInNewContext(fs.readFileSync(require.resolve("../match-center.js"), "utf8"), {
    window: fakeWindow, document: {querySelector: () => root, addEventListener() {}},
    setTimeout: (fn, delay) => {timers.push({fn, delay});return timers.length;}, clearTimeout() {},
    Date: class extends Date {static now() { return now; }},
    fetch: async (url) => {assert.match(url,/\/api\/match-detail\?fixtureId=1584476/); return {ok:true,json:async()=>({data:[responses[requests++]]})};},
  });
  const advance = async (ms) => {
    const timer = timers.shift();
    assert.equal(timer.delay, ms);
    now += ms;
    timer.fn();
    await new Promise(setImmediate);
  };
  await advance(250);
  assert.equal(panel.hidden, true);
  await advance(30000);
  assert.equal(panel.hidden,false);
  assert.match(panel.innerHTML, /Beşiktaş 1–0 Galatasaray/);
  assert.doesNotMatch(panel.innerHTML, /Maç olayları|Maç istatistikleri/);
  await advance(120000);
  assert.match(panel.innerHTML, /&lt;b&gt;Golcü&lt;\/b&gt;/);
  assert.match(panel.innerHTML, /Maç istatistikleri/);
  assert.doesNotMatch(panel.innerHTML, /<b>Golcü<\/b>/);
  assert.equal(requests, 3);
});

test("a mismatched goals ledger is hidden until it reconciles with the verified score", () => {
  const result = buildFinalReport({...fixture, events: [
    event("Goal","Normal Goal","Extra","65'"),
    event("Goal","Normal Goal","Another","70'"),
    event("Card","Yellow Card","Sarı","75'"),
  ]}, {verified:true});
  assert.doesNotMatch(result.summary, /Extra|Another/);
  assert.deepEqual(result.events.map((row) => row.kind),["yellow"]);
});

test("watchdog is scheduled every 15 minutes and requires existing cron auth", async () => {
  const { handleCron } = require("../server/cronRoute");
  const config = JSON.parse(fs.readFileSync(require.resolve("../vercel.json"), "utf8"));
  const url = "/api/cron/post-match-watchdog";
  assert.equal(config.crons.find((entry) => entry.path === url).schedule, "*/15 * * * *");
  const result = [];
  const res = {
    setHeader() {},
    status(code) { result.push(code); return this; },
    json(body) { result.push(body); return this; },
  };
  let ran = false;
  const runners = { "post-match-watchdog": async () => { ran = true; return {status:"complete"}; }};
  const env = {CRON_SECRET: "fake-local-value"};
  await handleCron({url, headers:{}}, res, {env,runners});
  assert.equal(ran,false);
  assert.equal(result[0],401);
  await handleCron({url, headers:{authorization:"Bearer fake-local-value"}}, res, {env,runners});
  assert.equal(ran,true);
  assert.equal(result[2],200);
});

test("fresh static page schedule avoids an upstream miss between match slots; stale source fails open", async () => {
  const now = Date.parse("2026-11-30T21:00:00Z");
  const opts = {now, log() {}};
  const reportFixture = {...fixture, providerIds:{apiFootball:"1584476"}};
  const calls = [];
  const publicFetch = async (url) => {
    calls.push(url.pathname);
    return {ok:true,json:async()=>({ok:true,data:[fixture]})};
  };
  function scheduleFetch(pages, hoursAgo = 5) {
    return async (url) => {
      assert.equal(url.pathname,"/data/match-seo-pages.json");
      return {ok:true,json:async()=>({updatedAt:new Date(now - hoursAgo*3600000).toISOString(),pages})};
    };
  }
  await runPostMatchWatchdog({...opts,fetcher:publicFetch,scheduleFetcher:scheduleFetch([
    {...reportFixture,kickoff:"2026-11-30T19:00:00+03:00"},
  ])});
  assert.equal(calls.length,0);
  await runPostMatchWatchdog({...opts,fetcher:publicFetch,scheduleFetcher:scheduleFetch([reportFixture])});
  assert.equal(calls.length,1);
  await runPostMatchWatchdog({...opts,fetcher:publicFetch,scheduleFetcher:scheduleFetch([
    {...reportFixture,kickoff:"2026-11-30T19:00:00+03:00"},
  ],25)});
  assert.equal(calls.length,2);
  await runPostMatchWatchdog({...opts,fetcher:publicFetch,scheduleFetcher:async()=>({ok:false,status:404})});
  assert.equal(calls.length,3);
});

test("a fresh direct page load after full time does not need a preceding live poll", async () => {
  const now = Date.parse("2026-11-30T20:00:00Z");
  const attrs = {
    "data-msp-query":"fixtureId=1584476&date=2026-11-30","data-msp-home":fixture.homeTeam,
    "data-msp-away":fixture.awayTeam,"data-msp-state":"post","data-msp-kickoff":kickoff,
  };
  const panel = {hidden:true,removeAttribute() {this.hidden=false;}};
  const root = {getAttribute:(k)=>attrs[k], setAttribute(){}, querySelectorAll:()=>[],
    querySelector:(k)=> k === "[data-msp-final-report]" ? panel:null, addEventListener(){}};
  const timers = [];
  vm.runInNewContext(fs.readFileSync(require.resolve("../match-center.js"),"utf8"),{
    window:{fetch:true}, document:{querySelector:()=>root, addEventListener(){}},
    Date:class extends Date {static now(){return now;}},
    setTimeout:(fn,delay)=>{timers.push([fn,delay]);return timers.length;},
    fetch:async()=>({ok:true,json:async()=>({data:[{...fixture,finalReport:buildFinalReport(fixture,{verified:true})}]})}),
  });
  assert.equal(timers[0][1],250);
  timers[0][0]();
  await new Promise(setImmediate);
  assert.equal(panel.hidden,false);
  assert.match(panel.innerHTML,/Maç sonucu: Beşiktaş 1–0 Galatasaray/);
});
