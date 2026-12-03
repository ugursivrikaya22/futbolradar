/**
 * DIŞ VERİ KAYNAĞI ANAHTARI — "bu kaynağa istek gider mi?"
 *
 * Site ücretsiz ve kullanım koşulu doğrulanmış kaynaklarla çalışır (TFF).
 * Aşağıdaki kaynaklara giden İSTEKLER kapalıdır; kod ve ortam değişkenleri
 * (API anahtarı dahil) YERİNDE DURUR — yalnızca devre dışıdır:
 *
 *   paidProvider — ücretli maç verisi servisi. Zamanlanmış güncellemeler
 *                  durdurulmuştu ama ziyaretçi isteğiyle çalışan uçlar
 *                  (/api/matches, canlı skor akışı, maç detayı, kadro…)
 *                  anahtar tanımlı olduğu sürece ücretli istek atmaya devam
 *                  ediyordu. Bu anahtar hepsini tek yerden kapatır.
 *   footballData — ikinci sıradaki sağlayıcı. Üretimde anahtarı tanımlı;
 *                  planının ücretsiz olup olmadığı ve kullanım koşulları bu
 *                  depodan doğrulanamadı. Birincil kaynak kapanınca
 *                  kendiliğinden birinci sıraya geçmesin diye kapalı.
 *   theSportsDb  — günlük fikstür yedeği. Ücretsiz anahtarla halka açık bir
 *                  sitede kullanım koşulu doğrulanamadı; doğrulanana kadar kapalı.
 *   imageCdn     — arma/bayrak görsellerinin herkese açık CDN'i
 *                  (media.api-sports.io). Veri isteği değildir; yalnızca
 *                  armaları assets/logos altına bir kez indiren betik
 *                  (scripts/download-club-logos.mjs) kullanır ve elle
 *                  açılmadıkça kapalıdır.
 *
 * Kapalıyken uçlar depoda saklanan son doğrulanmış kaydı sunar; tazelik
 * bilgisi yanıtta bildirilir ve arayüz eski veriyi canlı gibi göstermez
 * (services/matchStatus.js → liveVerdict, services/dataFreshness.js).
 *
 * YENİDEN AÇMAK (site sahibinin kararıyla): data/operations-policy.json
 * içindeki `externalSources.<ad>` değerini "enabled" yapın; ya da ilgili
 * ortam değişkenini "enabled" olarak tanımlayın. Ortam değişkeni dosyayı ezer.
 */
const POLICY = require("../data/operations-policy.json");

const ENV_NAMES = Object.freeze({
  paidProvider: "FUTBOLRADAR_PAID_PROVIDER_REQUESTS",
  footballData: "FUTBOLRADAR_FOOTBALL_DATA_REQUESTS",
  theSportsDb: "FUTBOLRADAR_THESPORTSDB_REQUESTS",
  imageCdn: "FUTBOLRADAR_IMAGE_CDN_REQUESTS"
});

const DISABLED_MESSAGE = "Bu veri kaynağına giden istekler kapalı; saklanan son doğrulanmış veri kullanılıyor.";

/**
 * @param {"paidProvider"|"footballData"|"theSportsDb"|"imageCdn"} name
 * @param {Object} [env] Test edilebilirlik için; varsayılan process.env.
 */
function externalSourceEnabled(name, env) {
  const source = env || process.env;
  const override = String(source[ENV_NAMES[name]] || "").trim().toLowerCase();
  if (override === "enabled") return true;
  if (override === "disabled") return false;
  const configured = POLICY && POLICY.externalSources ? POLICY.externalSources[name] : undefined;
  // Bilinen bir kaynak için açıkça "enabled" yazmıyorsa KAPALIDIR: eksik ya
  // da bozuk bir ayar ücretli isteği sessizce yeniden başlatmamalı.
  return configured === "enabled";
}

module.exports = { DISABLED_MESSAGE, ENV_NAMES, externalSourceEnabled };
