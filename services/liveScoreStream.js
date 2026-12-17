/**
 * Shared live-score poller for one warm server instance.
 *
 * API-Football exposes live fixtures over REST and documents a 15-second
 * refresh cadence. One provider request therefore feeds every connected SSE
 * client in this instance. The provider adapter adds a second single-flight
 * guard, so a simultaneous JSON request joins the same cached provider result.
 */
const { getProvider } = require("./providers");

const PROVIDER_CADENCE_MS = 15000;
const NO_LIVE_CADENCE_MS = 60000;
const LOW_QUOTA_CADENCE_MS = 60000;
const EXHAUSTED_QUOTA_CADENCE_MS = 5 * 60 * 1000;
// Bu süreden uzun aralıkla gelen görüntü karşılaştırılmaz, taban çizgisi olur.
const OBSERVE_GAP_MS = 10 * 60 * 1000;
const LIVE_STATUS_CODES = new Set(["LIVE", "IN_PLAY", "1H", "2H", "HT", "HALFTIME", "ET", "BT", "P", "INT", "PAUSED"]);

function isoOrNull(value) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function isLiveMatch(match) {
  const status = String((match && (match.providerStatus || match.status)) || "").toUpperCase();
  return Boolean(match && (match.live || LIVE_STATUS_CODES.has(status)));
}

function parseElapsedMinutes(value) {
  const match = String(value || "").match(/(\d+)(?:\s*\+\s*(\d+))?/);
  if (!match) return null;
  const base = Number(match[1]);
  const extra = match[2] ? Number(match[2]) : 0;
  return Number.isFinite(base) && Number.isFinite(extra) ? base + extra : null;
}

function estimatedEventTime(kickoff, event) {
  const minutes = parseElapsedMinutes(event && (event.time || event.minute));
  const kickoffMs = kickoff ? Date.parse(kickoff) : NaN;
  if (minutes === null || !Number.isFinite(kickoffMs)) return null;
  return new Date(kickoffMs + minutes * 60000).toISOString();
}

function eventSnapshot(event, kickoff) {
  return {
    id: event && event.id ? String(event.id) : null,
    type: event && event.type ? String(event.type) : null,
    detail: event && event.detail ? String(event.detail) : null,
    time: event && event.time ? String(event.time) : null,
    teamId: event && event.teamId ? String(event.teamId) : null,
    teamName: event && event.team && event.team.name ? String(event.team.name) : null,
    playerId: event && event.playerId ? String(event.playerId) : null,
    player: event && event.player ? String(event.player) : null,
    providerEventAt: isoOrNull(event && event.providerEventAt),
    // API-Football normally supplies only elapsed minute. This is explicitly
    // labelled as an estimate and remains null if either input is absent.
    providerEventTimeEstimated: estimatedEventTime(kickoff, event)
  };
}

function matchSnapshot(match, serverReceivedAt) {
  const score = (match && match.score) || {};
  const events = (Array.isArray(match && match.events) ? match.events : []).map((event) => eventSnapshot(event, match.kickoff));
  const latestActualEvent = events.slice().reverse().find((event) => event.providerEventAt);
  const latestEstimatedEvent = events.slice().reverse().find((event) => event.providerEventTimeEstimated);
  return {
    id: String((match && (match.id || match.providerId)) || ""),
    providerId: String((match && (match.providerId || match.id)) || ""),
    homeTeam: (match && match.homeTeam) || "",
    awayTeam: (match && match.awayTeam) || "",
    homeTeamLogo: (match && match.homeTeamLogo) || null,
    awayTeamLogo: (match && match.awayTeamLogo) || null,
    // Canlı puan durumu maçı doğru takım satırına kimlikle bağlıyor
    // (services/liveStandings.js). Ad eşleşmesi yedek yol; kimlik yoksa
    // alan null kalır.
    homeTeamId: (match && match.homeTeamId) ? String(match.homeTeamId) : null,
    awayTeamId: (match && match.awayTeamId) ? String(match.awayTeamId) : null,
    league: (match && match.league) || "",
    competitionId: (match && match.competitionId) || null,
    providerLeagueId: (match && match.providerLeagueId) || null,
    kickoff: (match && match.kickoff) || null,
    fetchedAt: isoOrNull(match && match.fetchedAt),
    staleAfter: isoOrNull(match && match.staleAfter),
    status: (match && match.status) || null,
    providerStatus: (match && match.providerStatus) || null,
    minute: match && (match.minute ?? match.elapsed) != null ? Number(match.minute ?? match.elapsed) : null,
    live: isLiveMatch(match),
    score: {
      home: score.home ?? null,
      away: score.away ?? null,
      halftimeHome: score.halftimeHome ?? null,
      halftimeAway: score.halftimeAway ?? null
    },
    events,
    timing: {
      providerEventAt: latestActualEvent ? latestActualEvent.providerEventAt : null,
      providerEventTimeEstimated: latestEstimatedEvent ? latestEstimatedEvent.providerEventTimeEstimated : null,
      serverReceivedAt: isoOrNull(match && match.fetchedAt) || serverReceivedAt,
      provider_event_time: latestActualEvent ? latestActualEvent.providerEventAt : null,
      backend_receive_time: isoOrNull(match && match.fetchedAt) || serverReceivedAt
    }
  };
}

/**
 * Ardışık iki anlık görüntü arasında gol ve maç başı olaylarını bulur.
 *
 * SOĞUK BAŞLANGIÇTA SESSİZ KALIR — `everPolled` false iken hiç olay
 * üretilmez. Sebep: bu hub tek bir sıcak sunucusuz örnekte yaşıyor;
 * örnek her uyandığında `previousMatchesById` boştur. O anda canlı olan
 * her maçı "az önce başladı" saymak, zaten 60. dakikada olan bir maç için
 * favori takım abonelerine yanlış "maç başladı" bildirimi gönderirdi.
 * Gol karşılaştırması `prev` yokluğunda zaten atlanıyor (skор artışı
 * ancak önceki skor bilinirse ölçülebilir), yalnızca kickoff için ayrı
 * bir bekçi gerekiyordu.
 */
/** Sağlayıcının durum kodu; bildirim geçişleri yalnızca buna bakar. */
function statusCode(match) {
  return String((match && (match.providerStatus || match.status)) || "").toUpperCase();
}

const HALFTIME_STATUSES = new Set(["HT", "HALFTIME", "BT"]);
const FINISHED_STATUSES = new Set(["FT", "FINISHED", "AET", "PEN"]);

/**
 * Olay akışındaki kırmızı kart sayısı. "İkinci sarıdan kırmızı" da kırmızı
 * sayılır — sahada sonucu aynı: takım eksik kalır.
 */
function countRedCards(events) {
  let total = 0;
  for (const event of Array.isArray(events) ? events : []) {
    const detail = String((event && event.detail) || "").toLowerCase();
    if (detail.includes("red card") || detail.includes("second yellow")) total += 1;
  }
  return total;
}

function eventKey(event) {
  return (event && event.id) || [event && event.type, event && event.time, event && event.teamId, event && event.player, event && event.detail].join(":");
}

function isScoredGoalEvent(event) {
  const type = String((event && event.type) || "").toLowerCase();
  const detail = String((event && event.detail) || "").toLowerCase();
  return type === "goal" && !detail.includes("missed");
}

function sideOfEvent(event, match) {
  if (event.teamId && match.homeTeamId && event.teamId === match.homeTeamId) return "home";
  if (event.teamId && match.awayTeamId && event.teamId === match.awayTeamId) return "away";
  const name = String(event.teamName || "").trim().toLocaleLowerCase("tr");
  if (name && name === String(match.homeTeam || "").trim().toLocaleLowerCase("tr")) return "home";
  if (name && name === String(match.awayTeam || "").trim().toLocaleLowerCase("tr")) return "away";
  return null;
}

/**
 * GOLÜ ATAN — YALNIZCA SAĞLAYICININ OLAY AKIŞINDAN.
 *
 * Önceki anlık görüntüde olmayan "Goal" olayları arasından skoru artan
 * tarafa ait olan seçilir. Kendi kalesine gol (`Own Goal`) sağlayıcıda
 * oyuncunun takımı altında da listelenebildiği için taraf eşleşmezse ve
 * yeni tek bir gol olayı varsa o kullanılır. Olay henüz akışa düşmediyse
 * null döner; bildirim golcü adı olmadan gider — ad UYDURULMAZ.
 */
function goalScorer(prev, match, side) {
  const seen = new Set((prev && Array.isArray(prev.events) ? prev.events : []).map(eventKey));
  const fresh = (Array.isArray(match.events) ? match.events : []).filter((event) => event && isScoredGoalEvent(event) && !seen.has(eventKey(event)));
  if (!fresh.length) return null;
  const sided = fresh.filter((event) => {
    const eventSide = sideOfEvent(event, match);
    const ownGoal = /own goal/i.test(String(event.detail || ""));
    return ownGoal ? eventSide !== side : eventSide === side;
  });
  const pick = sided.length ? sided[sided.length - 1] : (fresh.length === 1 ? fresh[0] : null);
  if (!pick || !pick.player) return null;
  return {
    player: pick.player,
    time: pick.time || null,
    ownGoal: /own goal/i.test(String(pick.detail || "")),
    penalty: /^penalty$/i.test(String(pick.detail || "").trim())
  };
}

/**
 * PENALTI OLAYLARI — YALNIZCA SAĞLAYICININ OLAY AKIŞINDAN.
 *
 * - Kaçan penaltı: `Goal` tipinde "Missed Penalty" ayrıntısı.
 * - Verilen penaltı: VAR/olay ayrıntısında "Penalty confirmed" ya da
 *   "Penalty awarded". Gole dönen penaltı zaten "(pen.)" ekiyle gol
 *   bildirimi olarak gidiyor; burada ayrıca sayılmaz.
 * Önceki anlık görüntüde olmayan olaylar alınır; aynı olay iki kez
 * bildirilmez. Oyuncu adı yoksa uydurulmaz.
 */
function penaltyEvents(prev, match) {
  const seen = new Set((prev && Array.isArray(prev.events) ? prev.events : []).map(eventKey));
  const out = [];
  for (const event of Array.isArray(match.events) ? match.events : []) {
    if (!event || seen.has(eventKey(event))) continue;
    const detail = String(event.detail || "").toLowerCase();
    let type = null;
    if (detail.includes("missed penalty") || detail.includes("penalty missed")) type = "penalty-missed";
    else if (detail.includes("penalty confirmed") || detail.includes("penalty awarded")) type = "penalty";
    if (!type) continue;
    out.push({
      type,
      side: sideOfEvent(event, match),
      match,
      penalty: { player: event.player || null, time: event.time || null, key: eventKey(event) }
    });
  }
  return out;
}

function detectMatchEvents(previousById, matches, everPolled) {
  const events = [];
  for (const match of matches) {
    const prev = previousById.get(match.id);

    if (everPolled && prev && /^(NS|SCHEDULED|TIMED|NOT_STARTED)$/.test(statusCode(prev)) && match.live) {
      events.push({ type: "kickoff", match });
    }

    if (prev) {
      const teams = (match.lineupTeams || []).filter(team => !(prev.lineupTeams || []).includes(team));
      if (teams.length) events.push({type:"lineup", teams, match});
      const prevHome = Number.isFinite(prev.score && prev.score.home) ? prev.score.home : null;
      const prevAway = Number.isFinite(prev.score && prev.score.away) ? prev.score.away : null;
      const nextHome = Number.isFinite(match.score && match.score.home) ? match.score.home : null;
      const nextAway = Number.isFinite(match.score && match.score.away) ? match.score.away : null;

      if (prevHome !== null && nextHome !== null && nextHome > prevHome) {
        events.push({ type: "goal", side: "home", match, scorer: goalScorer(prev, match, "home") });
      }
      if (prevAway !== null && nextAway !== null && nextAway > prevAway) {
        events.push({ type: "goal", side: "away", match, scorer: goalScorer(prev, match, "away") });
      }

      // DEVRE ARASI VE MAÇ SONU — DURUM GEÇİŞİNDEN, SAATTEN DEĞİL.
      //
      // Dakikaya bakarak "45 oldu, devre arasıdır" demek uzatma dakikalarında
      // yanlış olurdu. Sağlayıcının kendi durum kodu tek doğru kaynak ve
      // yalnızca GEÇİŞ anında olay üretilir: aynı durumda kalan her yoklama
      // yeni bir bildirim göndermez.
      const wasHalftime = HALFTIME_STATUSES.has(statusCode(prev));
      const isHalftime = HALFTIME_STATUSES.has(statusCode(match));
      if (!wasHalftime && isHalftime) {
        events.push({ type: "halftime", match });
      }

      const wasFinished = FINISHED_STATUSES.has(statusCode(prev));
      const isFinished = FINISHED_STATUSES.has(statusCode(match));
      if (!wasFinished && isFinished) {
        events.push({ type: "fulltime", match });
      }

      // KIRMIZI KART — OLAY AKIŞINDAKİ SAYIM ARTIŞINDAN.
      //
      // Skor gibi tek bir sayı yok; kırmızı kart olaylarının SAYISI
      // karşılaştırılıyor. Sağlayıcı aynı kartı iki kez listelerse sayı
      // artmaz, yani tekrar bildirim gitmez.
      events.push(...penaltyEvents(prev, match));

      const prevReds = countRedCards(prev.events);
      const nextReds = countRedCards(match.events);
      if (nextReds > prevReds) {
        // Kartın kendisi (oyuncu, dakika, taraf) olay akışındaki önceki
        // anlık görüntüde olmayan en son kırmızı kart; `ordinal` maçtaki
        // kaçıncı kırmızı kart olduğu — sunucu örnekleri arasında aynı kartı
        // aynı kimlikle tekilleştirmeye yarar.
        const seen = new Set((Array.isArray(prev.events) ? prev.events : []).map(eventKey));
        const fresh = (Array.isArray(match.events) ? match.events : []).filter((event) => event && !seen.has(eventKey(event)) && countRedCards([event]) > 0);
        const card = fresh.length ? fresh[fresh.length - 1] : null;
        events.push({
          type: "red-card",
          match,
          side: card ? sideOfEvent(card, match) : null,
          ordinal: nextReds,
          card: card ? { player: card.player || null, time: card.time || null } : null
        });
      }
    }
  }
  return events;
}

/**
 * MAÇ SONU — CANLI LİSTEDEN DÜŞEN MAÇ.
 *
 * Hub yalnızca canlı maçları (`live=all`) yokluyor; sağlayıcı bitmiş maçı bu
 * listeden çıkarır, "FT" durumu çoğu zaman hiç görünmez. Bu yüzden ikinci
 * yarının sonunda (85'+), uzatmada ya da penaltılarda olan bir maç listeden
 * İKİ ARDIŞIK yoklamada eksikse bitmiş sayılır. Tek yoklamalık boşluk
 * (sağlayıcının geçici eksik yanıtı) yanlış "maç sonu" üretmesin diye
 * ilk eksiklikte yalnızca beklemeye alınır. Skor son görülen skordur.
 *
 * Dönüş: `{ events, pending }` — `pending` bir sonraki çağrıya verilir.
 */
const LATE_STAGE_STATUSES = new Set(["2H", "ET", "P", "BT"]);

function isLateStage(match) {
  const status = statusCode(match);
  if (!LATE_STAGE_STATUSES.has(status)) return false;
  if (status === "2H") return Number.isFinite(match.minute) && match.minute >= 85;
  return true;
}

function detectFinishedByDisappearance(previousById, matches, pending = new Map()) {
  const present = new Set((Array.isArray(matches) ? matches : []).map((match) => match.id));
  const nextPending = new Map();
  const events = [];
  for (const [id, entry] of pending) {
    if (present.has(id)) continue;
    events.push({ type: "fulltime", match: entry.match, inferred: true });
  }
  for (const [id, prev] of previousById) {
    if (present.has(id) || pending.has(id)) continue;
    if (isLateStage(prev)) nextPending.set(id, { match: prev });
  }
  return { events, pending: nextPending };
}

function snapshotSignature(matches) {
  return JSON.stringify((Array.isArray(matches) ? matches : []).map((match) => [
    match.id,
    match.status,
    match.providerStatus,
    match.minute,
    match.score && match.score.home,
    match.score && match.score.away,
    (match.events || []).map((event) => event.id || [event.type, event.time, event.teamId, event.playerId].join(":"))
  ]));
}

function quotaAwareCadence(provider) {
  const configured=require('../data/operations-policy.json').mode;
  if(configured==='protected') return EXHAUSTED_QUOTA_CADENCE_MS;
  if(configured==='saving') return LOW_QUOTA_CADENCE_MS;
  if (!provider || typeof provider.getProviderRateLimit !== "function") return PROVIDER_CADENCE_MS;
  const rate = provider.getProviderRateLimit();
  if (!rate || !Number.isFinite(rate.remaining)) return PROVIDER_CADENCE_MS;
  if (rate.remaining <= 0) return EXHAUSTED_QUOTA_CADENCE_MS;
  if (rate.remaining <= 10 || (Number.isFinite(rate.limit)&&rate.limit>0&&rate.remaining/rate.limit<0.15)) return LOW_QUOTA_CADENCE_MS;
  return PROVIDER_CADENCE_MS;
}

function nextPollCadence(provider, hasLiveMatches) {
  return Math.max(
    hasLiveMatches ? PROVIDER_CADENCE_MS : NO_LIVE_CADENCE_MS,
    quotaAwareCadence(provider)
  );
}

class LiveScoreHub {
  constructor(options = {}) {
    this.provider = options.provider || getProvider("matches");
    this.fetchMatches = options.fetchMatches || ((query) => this.provider.getMatches(query));
    this.now = options.now || Date.now;
    this.setTimer = options.setTimer || setTimeout;
    this.clearTimer = options.clearTimer || clearTimeout;
    this.subscribers = new Set();
    this.timer = null;
    this.inFlight = null;
    this.lastSignature = null;
    this.lastPacket = null;
    this.hasLiveMatches = false;
    // Gol/maç başı bildirimi kancası — bkz. `detectMatchEvents`. Varsayılan
    // yok: testler ve `subscribe()`in kendisi bunu tetiklemesin, yalnızca
    // üretim tekil örneği (`getLiveScoreHub`) `services/pushNotifier.js`i bağlar.
    this.onMatchEvents = typeof options.onMatchEvents === "function" ? options.onMatchEvents : null;
    this.previousMatchesById = new Map();
    this.pendingFinish = new Map();
    this.everPolled = false;
    this.lastObservedAt = 0;
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    if (this.lastPacket) listener(this.lastPacket);
    if (!this.inFlight && !this.timer) this.poll();
    return () => {
      this.subscribers.delete(listener);
      if (!this.subscribers.size) this.stop();
    };
  }

  emit(packet) {
    this.subscribers.forEach((listener) => {
      try { listener(packet); } catch (error) { /* closed clients are isolated */ }
    });
  }

  async poll() {
    if (!this.subscribers.size) return null;
    if (this.inFlight) return this.inFlight;

    const startedMs = this.now();
    this.inFlight = Promise.resolve()
      .then(() => this.fetchMatches({ live: "all" }))
      .then((rows) => {
        const receivedMs = this.now();
        const serverReceivedAt = new Date(receivedMs).toISOString();
        const allRows = Array.isArray(rows) ? rows : [];
        const matches = allRows.filter(isLiveMatch).map((match) => matchSnapshot(match, serverReceivedAt));
        // Sağlayıcı bitmiş bir maçı yanıtta tutuyorsa gerçek "FT" geçişi
        // bildirim için kullanılır (skor kesin); listeye eklenmez.
        const finished = allRows
          .filter((match) => !isLiveMatch(match) && FINISHED_STATUSES.has(statusCode(match)))
          .map((match) => matchSnapshot(match, serverReceivedAt))
          .filter((match) => this.previousMatchesById.has(match.id));
        this.hasLiveMatches = matches.length > 0;
        const providerDataReceivedAt = matches
          .map((match) => match.timing && match.timing.serverReceivedAt)
          .filter(Boolean)
          .sort((left, right) => Date.parse(right) - Date.parse(left))[0] || serverReceivedAt;
        const signature = snapshotSignature(matches);
        const packet = {
          type: "snapshot",
          id: `${receivedMs}-${signature.length}`,
          matches,
          source: this.provider && (this.provider.name || this.provider.source) || null,
          timing: {
            // `fetchedAt` is stamped immediately after the provider response.
            // It stays unchanged on an in-process cache hit, which makes cache
            // age visible instead of pretending cached data just arrived.
            serverReceivedAt: providerDataReceivedAt,
            hubObservedAt: serverReceivedAt,
            providerFetchDurationMs: Math.max(0, receivedMs - startedMs),
            provider_event_time: matches.map((match) => match.timing.provider_event_time).filter(Boolean).sort().slice(-1)[0] || null,
            backend_receive_time: providerDataReceivedAt
          }
        };

        this.lastPacket = packet;
        if (signature !== this.lastSignature) {
          this.lastSignature = signature;
          this.emit(packet);

        }
        const delivery = this.dispatchMatchEvents(matches, finished, receivedMs);
        if (delivery && typeof delivery.catch === "function") delivery.catch(() => {});
        return packet;
      })
      .catch((error) => {
        const packet = {
          type: "provider-state",
          state: "degraded",
          code: error && error.code ? error.code : "LIVE_PROVIDER_ERROR",
          timing: { serverReceivedAt: new Date(this.now()).toISOString() }
        };
        this.emit(packet);
        return packet;
      })
      .finally(() => {
        this.inFlight = null;
        if (this.subscribers.size) {
          const cadence = nextPollCadence(this.provider, this.hasLiveMatches);
          this.timer = this.setTimer(() => {
            this.timer = null;
            this.poll();
          }, cadence);
          if (this.timer && typeof this.timer.unref === "function") this.timer.unref();
        }
      });

    return this.inFlight;
  }

  /**
   * Önceki anlık görüntüyle karşılaştırır, olayları `onMatchEvents`e verir ve
   * yeni anlık görüntüyü "önceki" yapar. `poll()` (SSE) ve `observe()`
   * (/api/matches) aynı durumu paylaşır. Dönüş: bildirim sözünün kendisi
   * (yoksa null); hata asla fırlatılmaz.
   */
  dispatchMatchEvents(matches, finished, receivedMs) {
    // Uzun bir boşluktan sonra gelen ilk görüntü yalnızca taban çizgisidir:
    // saatler önceki bir durumla karşılaştırmak eski olayları "yeni" sayardı.
    if (this.lastObservedAt && receivedMs - this.lastObservedAt > OBSERVE_GAP_MS) {
      this.previousMatchesById = new Map();
      this.pendingFinish = new Map();
      this.everPolled = false;
    }
    let delivery = null;
    if (this.onMatchEvents && this.everPolled) {
      const events = detectMatchEvents(this.previousMatchesById, matches.concat(finished), this.everPolled);
      const previousWithoutFinished = new Map(this.previousMatchesById);
      finished.forEach((match) => previousWithoutFinished.delete(match.id));
      const gone = detectFinishedByDisappearance(previousWithoutFinished, matches, this.pendingFinish);
      this.pendingFinish = gone.pending;
      events.push(...gone.events);
      if (events.length) {
        try {
          delivery = this.onMatchEvents(events) || null;
        } catch (error) { /* bildirim hatası akışı kesmez */ }
      }
    }
    // Bekleyen (listeden düşmüş, henüz kesinleşmemiş) maçlar bir sonraki
    // karşılaştırmada "önceki" olarak kalmamalı; ayrı haritada tutulur.
    this.previousMatchesById = new Map(matches.map((match) => [match.id, match]));
    this.everPolled = true;
    this.lastObservedAt = receivedMs;
    return delivery;
  }

  /**
   * SSE AÇIK DEĞİLKEN DE OLAY YAKALAMA — YENİ VERİ İSTEĞİ YOK.
   *
   * Hub kendi yoklamasını yalnızca bir okur canlı akışa (SSE) bağlıyken
   * yapar. Okurların çoğu ise maç listesini `/api/matches` ile yoklar; o uç
   * nokta da AYNI önbellekli canlı skor yanıtını okur. Burada o yanıt, hub'ın
   * kendi yoklamasıyla aynı karşılaştırmadan geçirilir: sağlayıcıya tek bir
   * fazladan istek atılmaz, yalnızca zaten alınmış satırlar incelenir.
   *
   * Dönüş: bildirim gönderiminin sözü (yoksa null). Hata fırlatmaz.
   */
  observe(rows) {
    if (!this.onMatchEvents) return null;
    try {
      const receivedMs = this.now();
      const serverReceivedAt = new Date(receivedMs).toISOString();
      const allRows = Array.isArray(rows) ? rows : [];
      const matches = allRows.filter(isLiveMatch).map((match) => matchSnapshot(match, serverReceivedAt));
      const finished = allRows
        .filter((match) => !isLiveMatch(match) && FINISHED_STATUSES.has(statusCode(match)))
        .map((match) => matchSnapshot(match, serverReceivedAt))
        .filter((match) => this.previousMatchesById.has(match.id));
      return this.dispatchMatchEvents(matches, finished, receivedMs);
    } catch (error) {
      return null;
    }
  }

  stop() {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    this.lastPacket = null;
    this.lastSignature = null;
    // Son aboneyi de kaybettiğimiz an durum sıfırlanır: bir sonraki
    // `poll()` bilinmeyen bir boşluktan sonra başlıyor, önceki anlık
    // görüntüyle karşılaştırmak yanlış bir maç başı/gol olayı üretebilir.
    this.previousMatchesById = new Map();
    this.pendingFinish = new Map();
    this.everPolled = false;
    this.lastObservedAt = 0;
  }
}

function getLiveScoreHub() {
  const key = "__futbolRadarLiveScoreHub";
  if (!globalThis[key]) {
    // Döngüsel require'dan kaçınmak için gecikmeli yüklenir: pushNotifier
    // bu dosyayı değil `getLiveScoreHub`ı hiç import etmiyor, ama ileride
    // etseydi bu satır modül yükleme sırasına bağlı kalmazdı.
    const { notifyMatchEvents } = require("./pushNotifier");
    globalThis[key] = new LiveScoreHub({ onMatchEvents: process.env.PUSH_DELIVERY_MODE === "worker" ? null : notifyMatchEvents });
  }
  return globalThis[key];
}

/**
 * Vercel'in istek bağlamındaki `waitUntil` (yanıt döndükten sonra işin
 * tamamlanmasını bekletir). `@vercel/functions` paketinin kullandığı aynı
 * genel sembol; bağımlılık eklenmez. Yoksa (yerel/test) null.
 */
function platformWaitUntil() {
  try {
    const context = globalThis[Symbol.for("@vercel/request-context")];
    const value = context && typeof context.get === "function" ? context.get() : null;
    return value && typeof value.waitUntil === "function" ? value.waitUntil.bind(value) : null;
  } catch (error) {
    return null;
  }
}

const OBSERVE_AWAIT_MS = 4000;

/**
 * `/api/matches`in zaten aldığı canlı satırları maç bildirimi hattına verir.
 * Bildirim yapılandırılmamışsa ya da olay yoksa hemen döner. Gönderim
 * Vercel'de `waitUntil` ile yanıtı bekletmeden tamamlanır; o yoksa en fazla
 * OBSERVE_AWAIT_MS beklenir. Hiçbir koşulda hata fırlatmaz.
 */
async function observeLiveScoresForPush(rows, { hub, waitUntil = platformWaitUntil(), awaitMs = OBSERVE_AWAIT_MS } = {}) {
  try {
    if (!hub && process.env.PUSH_DELIVERY_MODE === "worker") return false;
    if (!hub && !require("./pushNotifier").isConfigured()) return false;
    const delivery = (hub || getLiveScoreHub()).observe(rows);
    if (!delivery || typeof delivery.then !== "function") return false;
    const settled = Promise.resolve(delivery).catch(() => null);
    if (waitUntil) {
      waitUntil(settled);
      return true;
    }
    let timer;
    await Promise.race([settled, new Promise((resolve) => { timer = setTimeout(resolve, awaitMs); })]);
    clearTimeout(timer);
    return true;
  } catch (error) {
    return false;
  }
}

module.exports = {
  EXHAUSTED_QUOTA_CADENCE_MS,
  observeLiveScoresForPush,
  LIVE_STATUS_CODES,
  LOW_QUOTA_CADENCE_MS,
  NO_LIVE_CADENCE_MS,
  LiveScoreHub,
  PROVIDER_CADENCE_MS,
  detectFinishedByDisappearance,
  detectMatchEvents,
  estimatedEventTime,
  goalScorer,
  eventSnapshot,
  getLiveScoreHub,
  isLiveMatch,
  matchSnapshot,
  nextPollCadence,
  parseElapsedMinutes,
  quotaAwareCadence,
  snapshotSignature
};
