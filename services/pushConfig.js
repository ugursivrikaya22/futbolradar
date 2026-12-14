"use strict";

/**
 * WEB PUSH (VAPID) YAPILANDIRMASI — TEK KAYNAK.
 *
 * ANAHTARLAR YALNIZCA ORTAM DEĞİŞKENİNDE. Depo herkese açık; ne genel ne özel
 * anahtar hiçbir dosyaya yazılmaz:
 *   VAPID_PUBLIC_KEY   — tarayıcı `/api/match-push` GET yanıtından alır
 *   VAPID_PRIVATE_KEY  — yalnızca sunucuda, bildirim imzalamak için
 *   VAPID_SUBJECT      — iletişim adresi (isteğe bağlı)
 * İkisinden biri eksikse `hasVapidKeys()` false döner, uç nokta
 * `configured:false` yanıtı verir ve istemci izin istemez.
 *
 * Yeni çift: `node scripts/generate-vapid-keys.mjs` (anahtarları ekrana basar,
 * dosyaya yazmaz) → Vercel ortam değişkenlerine eklenir.
 */

/** RFC 8292 iletişim adresi; push servisi aşırı kullanımda buraya yazar. */
const DEFAULT_VAPID_SUBJECT = "mailto:destek@futbolradar.com";

function vapidConfig(env = process.env) {
  return {
    publicKey: String(env.VAPID_PUBLIC_KEY || "").trim(),
    privateKey: String(env.VAPID_PRIVATE_KEY || "").trim(),
    subject: String(env.VAPID_SUBJECT || "").trim() || DEFAULT_VAPID_SUBJECT
  };
}

function hasVapidKeys(env = process.env) {
  const vapid = vapidConfig(env);
  return Boolean(vapid.publicKey && vapid.privateKey && vapid.subject);
}

module.exports = {
  DEFAULT_VAPID_SUBJECT,
  hasVapidKeys,
  vapidConfig
};
