const crypto = require("crypto");
const {
  enforceRateLimit,
  getClientIp,
  sendError,
  sendSuccess,
  setCachePolicy
} = require("../api/_utils");
const {
  configurationHint,
  findVote,
  isConfigured,
  readTally,
  recordVote,
  voterKeyFor
} = require("../services/homePollVoteStore");
const { VOTER_COOKIE } = require("./homePollRoute");

/**
 * FENERBAHÇE - BEŞİKTAŞ DERBİSİ (05.09.2026): "KİM KAZANIR" TAHMİN ANKETİ.
 *
 * Ana sayfa anketi (`services/homePoll.js`) 14 gün açık kalan sezonluk bir
 * kampanya için tasarlandı; TEK bir maçlık bir tahmin o modele girmez
 * (pencere saatle ölçülür, günle değil). Bu yüzden takvim/doğrulama katmanı
 * hiç ÇAĞRILMIYOR — yalnızca oy deposu (`services/homePollVoteStore.js`,
 * `home_poll_votes` tablosu) paylaşılıyor. Tablodaki `poll_id` düz bir metin
 * sütunu ve 14 gün kuralını hiç bilmiyor; benzersiz kısıt yalnızca
 * `(poll_id, voter_key)` çiftinde olduğu için sabit ve farklı bir `POLL.id`
 * kampanya anketiyle asla çakışmaz.
 *
 * Seçmen çerezi KASITLI olarak home-poll ile AYNI (`VOTER_COOKIE`,
 * `./homePollRoute`tan alınıyor): ikisi de aynı tabloya aynı seçmen anahtarı
 * üretimiyle yazıyor; ayrı bir çerez icat etmek aynı kişiye iki kimlik
 * vermek olurdu.
 *
 * PENCERE: yalnızca bir KAPANIŞ saati var, açılış yok — bu uç nokta yayına
 * girdiği an anket zaten açık. Maç bitince (`POLL.closesAt`) sunucu oyu
 * `POLL_CLOSED` (409) ile reddeder; istemci de bölümü TAMAMEN gizler (bkz.
 * site.js) — kilitli sonuç göstermek değil, yayından kaldırmak amaç.
 * Maç tekil ve saati bilindiği için pencere burada SABİT yazılır;
 * `data/home-polls.json`daki gibi bir takvime gerek yok.
 *
 *   GET  /api/match-winner-vote   → mevcut sayım
 *   POST /api/match-winner-vote   → oy ver, güncel sayımı döndür
 *
 * DOSYA `api/` ALTINDA DEĞİL (aynı gerekçe: motmVoteRoute.js, homePollRoute.js
 * — Vercel Hobby'nin 12 işlev sınırı). Yönlendirme `api/[...route].js`.
 */

const SOURCE = "match-winner-vote";

const POLL = Object.freeze({
  id: "fb-bjk-derby-2026-09-05",
  question: "Fenerbahçe - Beşiktaş: Sence kim kazanır?",
  subtitle:
    "Okuyucu tahminidir; sitenin doğrulanmış maç verisinden ayrı bir topluluk beklentisidir. Her tarayıcı bir kez oy kullanabilir.",
  closesAt: "2026-09-05T22:30:00+03:00",
  options: Object.freeze([
    Object.freeze({ id: "fenerbahce", label: "Fenerbahçe kazanır" }),
    Object.freeze({ id: "berabere", label: "Beraberlik" }),
    Object.freeze({ id: "besiktas", label: "Beşiktaş kazanır" })
  ])
});

/**
 * BEŞİKTAŞ - GALATASARAY DERBİSİ (30.11.2026): "DERBİYİ KİM KAZANIR" ANKETİ.
 *
 * Fenerbahçe-Beşiktaş anketiyle AYNI uç nokta, AYNI oy deposu, AYNI seçmen
 * anahtarı; yalnızca ankete özel değerler farklı. `?poll=<anahtar>` ile
 * seçilir; parametre yoksa eski (Fenerbahçe-Beşiktaş) anket döner — eski
 * istemci değişmeden çalışır. Oy `home_poll_votes` tablosuna, ankete özel
 * `poll_id` ile yazılır; yeni tablo/göç/ortam değişkeni GEREKMEZ.
 *
 * İki fark var: (1) etiketler TR/EN birlikte tutulur (İngilizce sayfa
 * `?locale=en` ile İngilizce etiket alır); (2) KAPANIŞTAN SONRA sonuçlar
 * gösterilmeye DEVAM eder — sunucu yalnızca oyu reddeder (409 POLL_CLOSED).
 * Yüzdeler en büyük kalan yöntemiyle toplamı tam 100 olacak şekilde yuvarlanır.
 */
const DERBY_POLL = Object.freeze({
  id: "bjk-gs-derby-2026-11-30",
  question: "Derbiyi kim kazanır?",
  questionEn: "Who wins the derby?",
  subtitle:
    "Okuyucu tahminidir; sitenin doğrulanmış maç verisinden ayrı bir topluluk beklentisidir. Her kişi bir kez oy kullanabilir.",
  subtitleEn:
    "A reader prediction, separate from the site's verified match data. One vote per person.",
  // 30 Kasım 2026 21:00 (Europe/Istanbul, UTC+3) = 18:00 UTC.
  closesAt: "2026-11-30T21:00:00+03:00",
  keepResultsAfterClose: true,
  exactPercent: true,
  options: Object.freeze([
    Object.freeze({ id: "besiktas", label: "Beşiktaş", labelEn: "Beşiktaş" }),
    Object.freeze({ id: "draw", label: "Beraberlik", labelEn: "Draw" }),
    Object.freeze({ id: "galatasaray", label: "Galatasaray", labelEn: "Galatasaray" })
  ])
});

const POLLS = Object.freeze({
  "fb-bjk": POLL,
  "bjk-gs-derby": DERBY_POLL
});

function resolvePoll(req) {
  let key = "";
  let locale = "tr";
  try {
    const url = new URL(req.url || "/", "http://localhost");
    key = String(url.searchParams.get("poll") || "").trim();
    locale = url.searchParams.get("locale") === "en" ? "en" : "tr";
  } catch (error) {
    key = "";
  }
  if (!key) return { poll: POLL, locale };
  return Object.prototype.hasOwnProperty.call(POLLS, key) ? { poll: POLLS[key], locale } : { poll: null, locale };
}

function optionLabel(option, locale) {
  return locale === "en" && option.labelEn ? option.labelEn : option.label;
}

function votingOpen(poll = POLL) {
  const closesAt = Date.parse(poll.closesAt);
  return !Number.isFinite(closesAt) || Date.now() < closesAt;
}

function pollPayload(poll = POLL, locale = "tr") {
  const en = locale === "en";
  return {
    id: poll.id,
    question: en && poll.questionEn ? poll.questionEn : poll.question,
    subtitle: en && poll.subtitleEn ? poll.subtitleEn : poll.subtitle,
    closesAt: poll.closesAt,
    options: poll.options.map((option) => ({ id: option.id, label: optionLabel(option, locale) }))
  };
}

/** En büyük kalan yöntemi: yüzdeler tam sayı ve toplamı 100. */
function exactPercents(votes) {
  const total = votes.reduce((sum, value) => sum + value, 0);
  if (!total) return votes.map(() => 0);
  const raw = votes.map((value) => (value / total) * 100);
  const floors = raw.map((value) => Math.floor(value));
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const item of order) {
    if (left <= 0) break;
    floors[item.index] += 1;
    left -= 1;
  }
  return floors;
}

function parseCookies(req) {
  const header = String((req.headers && req.headers.cookie) || "");
  const jar = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name) jar[name] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return jar;
}

function isVoterId(value) {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

function resolveVoter(req, res) {
  const existing = parseCookies(req)[VOTER_COOKIE];
  if (isVoterId(existing)) return { voterId: existing, isNew: false };

  const voterId = crypto.randomBytes(16).toString("hex");
  res.setHeader(
    "Set-Cookie",
    `${VOTER_COOKIE}=${voterId}; Max-Age=${400 * 24 * 60 * 60}; Path=/; SameSite=Lax; HttpOnly; Secure`
  );
  return { voterId, isNew: true };
}

/** Gövdeyi oku. Vercel gövdeyi çözmüş olabilir; olmadıysa akıştan okunur. */
async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch (error) {
      return null;
    }
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) return null;
    chunks.push(chunk);
  }
  if (!chunks.length) return null;

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    return null;
  }
}

/**
 * Sayımı sunum biçimine çevir: en çok oy alan önce, beraberlikte lider yok
 * (iki seçenek eşitken birini "önde" göstermek veride olmayan bir sıra
 * uydurmak olurdu).
 */
function presentTally(counts, poll = POLL, locale = "tr") {
  const valid = new Map(poll.options.map((option) => [option.id, option]));
  const rows = [];
  let total = 0;

  for (const [optionId, rawCount] of Object.entries(counts || {})) {
    const option = valid.get(optionId);
    const count = Number(rawCount);
    if (!option || !Number.isFinite(count) || count <= 0) continue;
    total += count;
    rows.push({ optionId, label: optionLabel(option, locale), votes: count });
  }

  if (poll.exactPercent) {
    // Türetilmiş anket: üç seçenek de her zaman listelenir (oy almamış olan
    // %0), yüzdeler toplamı 100 olacak şekilde yuvarlanır ve sıra sabittir
    // (seçenek sırası) — sonuç satırları oy geldikçe zıplamaz.
    const byId = new Map(rows.map((row) => [row.optionId, row]));
    const full = poll.options.map((option) => {
      const known = byId.get(option.id);
      return known || { optionId: option.id, label: optionLabel(option, locale), votes: 0 };
    });
    const percents = exactPercents(full.map((row) => row.votes));
    full.forEach((row, index) => { row.percent = percents[index]; });
    const top = Math.max(...full.map((row) => row.votes));
    const tiedTop = full.filter((row) => row.votes === top).length > 1;
    for (const row of full) row.isLeader = total > 0 && !tiedTop && row.votes === top;
    return { hasVotes: total > 0, results: full.map(({ votes, ...row }) => row) };
  }

  for (const row of rows) {
    row.percent = total ? Math.round((row.votes / total) * 100) : 0;
  }
  rows.sort((left, right) => right.votes - left.votes || left.label.localeCompare(right.label, "tr"));

  const leaderVotes = rows.length ? rows[0].votes : 0;
  const tied = rows.filter((row) => row.votes === leaderVotes).length > 1;
  for (const row of rows) {
    row.isLeader = !tied && row.votes === leaderVotes && leaderVotes > 0;
  }

  // YALNIZCA YÜZDE. Ham oy sayıları ve toplam katılım okuyucuya gönderilmez
  // (yayın kuralı: anket sonuçlarında katılımcı sayısı görünmez). Sayılar
  // veritabanında kalır; istemci yalnızca yüzde ve "sonuç var mı" bilgisi alır.
  const results = rows.map(({ votes, ...row }) => row);
  return { hasVotes: total > 0, results };
}

async function handleMatchWinnerVote(req, res) {
  const method = String(req.method || "GET").toUpperCase();

  if (method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    res.statusCode = 204;
    return res.end();
  }
  if (method !== "GET" && method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return sendError(res, 405, "Bu uc nokta yalnizca GET ve POST kabul eder.", "METHOD_NOT_ALLOWED", SOURCE);
  }

  setCachePolicy(res, "match-winner-vote");
  if (enforceRateLimit(req, res, { windowMs: 60000, limit: method === "POST" ? 20 : 90 })) return undefined;

  const { poll: activePoll, locale } = resolvePoll(req);
  if (!activePoll) {
    return sendError(res, 400, "Bilinmeyen anket.", "UNKNOWN_POLL", SOURCE);
  }
  const open = votingOpen(activePoll);

  if (!isConfigured()) {
    // Depo yoksa anket GÖSTERİLİR ama oy alınmaz: soru statik veriden
    // geliyor, sayım gerçek bir depodan gelmek zorunda.
    return sendSuccess(res, {
      storage: "unavailable", poll: pollPayload(activePoll, locale), votingOpen: open, alreadyVoted: false, choice: null, results: [], hasVotes: false
    }, SOURCE, null, {
      note: "Oy deposu yapilandirilmamis; anket salt okunur.",
      configuration: configurationHint()
    });
  }

  const voter = resolveVoter(req, res);
  const voterKey = voterKeyFor(voter.voterId, getClientIp(req));

  try {
    if (method === "POST") {
      // KAPI — pencere açık mı? Maç bittiyse oy kabul edilmez.
      if (!open) {
        return sendError(res, 409, "Bu anket kapandi; mac sona erdi.", "POLL_CLOSED", SOURCE);
      }

      const body = await readJsonBody(req);
      const optionId = String((body && body.optionId) || "").trim();

      // Seçenek gerçekten bu ankette mi? İstemci HTML'i kurcalasa bile
      // geçerli seçenek kümesi değişmez.
      if (!activePoll.options.some((option) => option.id === optionId)) {
        return sendError(res, 400, "Bu secenek bu ankette yok.", "OPTION_NOT_IN_POLL", SOURCE);
      }

      const outcome = await recordVote(activePoll.id, optionId, voterKey);
      const existing = outcome.counted ? { optionId } : await findVote(activePoll.id, voterKey);

      return sendSuccess(res, {
        storage: "ready",
        poll: pollPayload(activePoll, locale),
        votingOpen: open,
        counted: outcome.counted,
        alreadyVoted: true,
        choice: existing.optionId || optionId,
        ...presentTally(await readTally(activePoll.id), activePoll, locale)
      }, SOURCE, new Date().toISOString());
    }

    const existing = await findVote(activePoll.id, voterKey);

    return sendSuccess(res, {
      storage: "ready",
      poll: pollPayload(activePoll, locale),
      votingOpen: open,
      alreadyVoted: existing.voted,
      choice: existing.optionId || null,
      ...presentTally(await readTally(activePoll.id), activePoll, locale)
    }, SOURCE, new Date().toISOString());
  } catch (error) {
    // Depo arızası anketi KIRMAZ: istemci cihaz-yerel kipe düşer.
    return sendSuccess(res, {
      storage: "unavailable", poll: pollPayload(activePoll, locale), votingOpen: open, alreadyVoted: false, choice: null, results: [], hasVotes: false
    }, SOURCE, null, { note: "Oy deposuna ulasilamadi; anket cihaz-yerel kipte calisiyor." });
  }
}

module.exports = { handleMatchWinnerVote, POLL, DERBY_POLL, POLLS, presentTally, exactPercents };
