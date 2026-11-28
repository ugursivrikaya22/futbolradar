/**
 * "MAÇA 1 SAAT KALA KANAL YOK" BİLDİRİMİ — site sahibine.
 *
 * VARSAYILAN KURU KOŞU. `BROADCAST_ALERTS_ENABLED=1` olmadan hiçbir şey
 * gönderilmez; uyarı yine de deneme kütüğüne yazılır ve admin panelinde
 * (/admin-yayin-rehberi.html) görünür. Etkinleştirildiğinde iki kanal
 * desteklenir (ikisi de mevcut altyapı):
 *
 *   Telegram  TELEGRAM_BOT_TOKEN (sosyal paylaşımla aynı bot) +
 *             BROADCAST_ALERT_TELEGRAM_CHAT_ID (site sahibinin özel sohbeti;
 *             herkese açık kanal değil)
 *   E-posta   RESEND_API_KEY + NEWSLETTER_FROM (bültenle aynı gönderici) +
 *             BROADCAST_ALERT_EMAIL
 *
 * PWA push bilinçli olarak YOK: push abonelikleri anonim okuyuculara ait,
 * site sahibini hedefleyen bir abonelik yok.
 */
const TIMEOUT_MS = 8000;

function on(value) {
  return /^(1|true|yes|on)$/i.test(String(value || "").trim());
}

function config(env = process.env) {
  const enabled = on(env.BROADCAST_ALERTS_ENABLED);
  const telegram = String(env.TELEGRAM_BOT_TOKEN || "").trim() && String(env.BROADCAST_ALERT_TELEGRAM_CHAT_ID || "").trim()
    ? { token: String(env.TELEGRAM_BOT_TOKEN).trim(), chatId: String(env.BROADCAST_ALERT_TELEGRAM_CHAT_ID).trim() }
    : null;
  const email = String(env.RESEND_API_KEY || "").trim() && String(env.NEWSLETTER_FROM || "").trim() && String(env.BROADCAST_ALERT_EMAIL || "").trim()
    ? { key: String(env.RESEND_API_KEY).trim(), from: String(env.NEWSLETTER_FROM).trim(), to: String(env.BROADCAST_ALERT_EMAIL).trim() }
    : null;
  return { enabled, telegram, email };
}

function messageFor(alerts) {
  const lines = alerts.map((a) => `• ${a.kickoff} ${a.match} (${a.competition || "—"})${a.lastCheckedAt ? ` — son kontrol ${new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(a.lastCheckedAt))}` : ""}`);
  return `FutbolRadar yayın rehberi: maça 1 saatten az kaldı, kanal bilgisi hâlâ yok.\n${lines.join("\n")}\n\nElle girmek için: https://www.futbolradar.com/admin-yayin-rehberi.html`;
}

async function sendBroadcastAlerts(alerts, { env = process.env, fetcher = fetch } = {}) {
  const list = Array.isArray(alerts) ? alerts : [];
  if (!list.length) return { status: "none", sent: [] };
  const cfg = config(env);
  const message = messageFor(list);
  if (!cfg.enabled) return { status: "dry-run", reason: "BROADCAST_ALERTS_ENABLED kapalı", message, sent: [] };
  if (!cfg.telegram && !cfg.email) return { status: "dry-run", reason: "bildirim kanalı yapılandırılmamış", message, sent: [] };
  const sent = [];
  const errors = [];
  if (cfg.telegram) {
    try {
      const res = await fetcher(`https://api.telegram.org/bot${cfg.telegram.token}/sendMessage`, {
        method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: cfg.telegram.chatId, text: message, disable_web_page_preview: true })
      });
      if (res.ok) sent.push("telegram"); else errors.push(`telegram HTTP ${res.status}`);
    } catch (error) { errors.push(`telegram ${String((error && error.name) || error)}`); }
  }
  if (cfg.email) {
    try {
      const res = await fetcher("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "content-type": "application/json", authorization: `Bearer ${cfg.email.key}` },
        body: JSON.stringify({ from: cfg.email.from, to: [cfg.email.to], subject: `Yayın bilgisi eksik: ${list.length} maç`, text: message })
      });
      if (res.ok) sent.push("email"); else errors.push(`email HTTP ${res.status}`);
    } catch (error) { errors.push(`email ${String((error && error.name) || error)}`); }
  }
  return { status: sent.length ? "sent" : "failed", sent, errors };
}

module.exports = { config, messageFor, sendBroadcastAlerts };
