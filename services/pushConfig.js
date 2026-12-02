"use strict";

/**
 * WEB PUSH (VAPID) YAPILANDIRMASI — TEK KAYNAK.
 *
 * GENEL ANAHTAR DEPODA, ÖZEL ANAHTAR YALNIZCA ORTAM DEĞİŞKENİNDE.
 *
 * Genel anahtar sır değildir: her sayfaya `<meta name="fr-vapid-public-key">`
 * olarak gömülür ve tarayıcı `pushManager.subscribe()` çağrısında push
 * servisine "bu aboneliğe yalnızca bu anahtarın sahibi yazabilir" der. Depoya
 * yazılması, derleme ortamında değişken unutulsa bile sayfalara doğru anahtarın
 * gömülmesini garanti eder.
 *
 * Özel anahtar ise ASLA depoya girmez: yalnızca Vercel ortam değişkeni
 * `VAPID_PRIVATE_KEY`. O yoksa `isConfigured()` false döner, uç nokta
 * `configured:false` yanıtı verir ve istemci izin istemez.
 *
 * Anahtar çifti değiştirilirse (ör. sızıntı şüphesi): `node scripts/
 * generate-vapid-keys.mjs` ile yeni çift üretilir, genel anahtar aşağıdaki
 * sabite, özel anahtar Vercel'e yazılır. Eski anahtarla açılmış abonelikler
 * push servisinden 403 alır; istemci bir sonraki açılışta yeniden abone olur.
 */

const DEFAULT_VAPID_PUBLIC_KEY =
  "BFLv9qTginAyc_lp_F60PnUvzNYg4e3rOjb7sjgvtzbYi3FtCEjowjPGeYfEx1j7R7Zn1uB34HL0A3a8mf79MMI";

/** RFC 8292 iletişim adresi; push servisi aşırı kullanımda buraya yazar. */
const DEFAULT_VAPID_SUBJECT = "mailto:destek@futbolradar.com";

function vapidConfig(env = process.env) {
  return {
    publicKey: String(env.VAPID_PUBLIC_KEY || "").trim() || DEFAULT_VAPID_PUBLIC_KEY,
    privateKey: String(env.VAPID_PRIVATE_KEY || "").trim(),
    subject: String(env.VAPID_SUBJECT || "").trim() || DEFAULT_VAPID_SUBJECT
  };
}

function hasVapidKeys(env = process.env) {
  const vapid = vapidConfig(env);
  return Boolean(vapid.publicKey && vapid.privateKey && vapid.subject);
}

module.exports = {
  DEFAULT_VAPID_PUBLIC_KEY,
  DEFAULT_VAPID_SUBJECT,
  hasVapidKeys,
  vapidConfig
};
