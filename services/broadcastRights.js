/**
 * YAYIN AKIŞI TARAMA HARİTASI — EKRANA YAZILMAZ.
 *
 * Bu harita yalnızca `scripts/scan-broadcast-schedule.mjs`in bir maç için
 * HANGİ yayıncının akışını okuyacağını söyler. Akışta maç bulunursa oradaki
 * kanal adı (ör. "beIN SPORTS 2") maç bazında kayıt olarak yazılır.
 *
 * Ekranda görünen lig düzeyindeki yayıncı ayrı bir yerde, sabit tabloda
 * durur: services/broadcastTable.js (2026-2027). Maç bazında kayıt yoksa
 * o tablo kullanılır; tabloda olmayan ligde yayın kutusu hiç çizilmez.
 */

/**
 * Yayıncılar ve resmî yayın akışı adresleri.
 *
 * `match` alanı akıştan okunan bir satırın hangi kanala ait olduğunu
 * anlamak için kullanılır; `label` ise akış kanal adı vermediğinde
 * kullanılacak en dar, en güvenli addır (ör. akış "beIN SPORTS" diyorsa
 * numara uydurulmaz).
 */
const BROADCASTERS = Object.freeze({
  "bein-sports": Object.freeze({
    key: "bein-sports",
    label: "beIN Sports",
    scheduleUrl: "https://www.beinsports.com.tr/yayin-akisi",
    channelPattern: /beIN\s*SPORTS?\s*(?:HABER|MAX\s*)?(\d)?/i
  }),
  trt: Object.freeze({
    key: "trt",
    label: "TRT 1",
    scheduleUrl: "https://www.trt1.com.tr/yayin-akisi",
    // Akış "TRT SPOR" büyük harfle yazar; "Yıldız"daki noktasız ı /i ile
    // "YILDIZ"a eşleşmediği için iki yazım da açıkça listelenir.
    channelPattern: /TRT\s*(1|SPOR(?:\s*(?:YILDIZ|YıLDıZ|Yıldız))?)/i
  }),
  tabii: Object.freeze({
    key: "tabii",
    label: "Tabii",
    scheduleUrl: "https://www.tabii.com/",
    channelPattern: /tabii(?:\s*spor)?/i
  }),
  "s-sport": Object.freeze({
    key: "s-sport",
    label: "S Sport",
    scheduleUrl: "https://www.ssportplus.com/yayin-akisi",
    channelPattern: /S\s*Sport(?:\s*(?:Plus|2))?/i
  }),
  exxen: Object.freeze({
    key: "exxen",
    label: "Exxen",
    scheduleUrl: "https://www.exxen.com/",
    channelPattern: /Exxen/i
  })
});

/**
 * Turnuva → o turnuvada akışı taranacak yayıncılar.
 *
 * Sıra önemlidir: tarama listedeki ilk yayıncıdan başlar ve maçı bulan ilk
 * akış kazanır. Aynı maç iki akışta birden görünürse (TV + dijital) ikisi
 * de yayımlanır — okuyucu için "TRT 1 / Tabii" tek bir kanaldan daha
 * kullanışlıdır.
 */
const COMPETITION_RIGHTS = Object.freeze({
  "super-lig": Object.freeze(["bein-sports", "trt"]),
  "1-lig": Object.freeze(["bein-sports", "trt"]),
  "turkiye-kupasi": Object.freeze(["bein-sports", "trt", "tabii"]),
  "sampiyonlar-ligi": Object.freeze(["trt", "tabii", "s-sport"]),
  "avrupa-ligi": Object.freeze(["trt", "tabii", "s-sport"]),
  "konferans-ligi": Object.freeze(["trt", "tabii", "s-sport"]),
  "premier-league": Object.freeze(["s-sport", "bein-sports"]),
  "la-liga": Object.freeze(["s-sport"]),
  "serie-a": Object.freeze(["s-sport", "tabii"]),
  bundesliga: Object.freeze(["s-sport", "tabii"]),
  "ligue-1": Object.freeze(["s-sport", "bein-sports"])
});

/** Bu turnuvada hangi yayıncıların akışı taranacak? Bilinmiyorsa boş dizi. */
function broadcastersForCompetition(competitionId) {
  const keys = COMPETITION_RIGHTS[String(competitionId || "")] || [];
  return keys.map((key) => BROADCASTERS[key]).filter(Boolean);
}

/** Tarama yapılacak tüm yayıncılar (akış indirme adımı için tekilleştirilmiş). */
function allBroadcasters() {
  return Object.values(BROADCASTERS);
}

function findBroadcaster(key) {
  return BROADCASTERS[String(key || "")] || null;
}

/**
 * Akıştan yakalanan kanal parçasını okunur, tek biçimli bir etikete çevirir.
 * - Rakam yakalandıysa ve etiket zaten o rakamla bitiyorsa ("TRT 1" + "1")
 *   ikinci kez eklenmez; çift rakam böyle oluşuyordu.
 * - TRT kanalları "TRT 1", "TRT Spor", "TRT Spor Yıldız" olarak yazılır.
 */
function normalizeChannelLabel(broadcaster, captured) {
  const label = broadcaster && broadcaster.label ? broadcaster.label : "";
  const part = String(captured || "").trim().replace(/\s+/g, " ");
  if (!part) return label;
  if (/^\d$/.test(part)) {
    if (new RegExp(`\\b${part}$`).test(label)) return label;
    return `${label.replace(/\s+\d$/, "")} ${part}`;
  }
  const lower = part.toLocaleLowerCase("tr-TR").replace(/^trt\s*/, "");
  if (/^spor\s*y[ıi]ld[ıi]z$/.test(lower)) return "TRT Spor Yıldız";
  if (lower === "spor") return "TRT Spor";
  if (lower === "1") return "TRT 1";
  return `TRT ${part}`.replace(/^TRT TRT/i, "TRT");
}

function channelFromSchedule(broadcaster, rawHtml) {
  if (!broadcaster) return "";
  const match = String(rawHtml || "").match(broadcaster.channelPattern);
  if (!match) return broadcaster.label;
  return normalizeChannelLabel(broadcaster, match[1]);
}

module.exports = {
  channelFromSchedule,
  normalizeChannelLabel,
  BROADCASTERS,
  COMPETITION_RIGHTS,
  allBroadcasters,
  broadcastersForCompetition,
  findBroadcaster
};
