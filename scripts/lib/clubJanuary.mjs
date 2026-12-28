/**
 * TAKIMIN OCAK ARA TRANSFER BÖLÜMÜ.
 *
 * Dört büyüklerin transfer sayfaları (scripts/generate-keyword-hub-pages.mjs)
 * bu bölümü data/transfer-radar.json'daki moves[] kayıtlarından kurar; radar
 * her gün yenilendiği için sayfalar da ayrıca elle dokunulmadan tazelenir.
 * Uydurma yok: her satır kendi kaynağına bağlanır, iddia "İddia" etiketi taşır.
 *
 * Dört sayfanın üst düzeni aynıdır: "Son 24 saatte ne oldu?", "Gelenler",
 * "Gidenler", "İddialar". "Son güncelleme" o takımın kendi kayıtlarından
 * hesaplanır; başka takımın haberi bu tarihi ileri almaz.
 */
import fs from "node:fs";
import path from "node:path";
import { nextWindow, windowCountdown } from "../generate-transfer-radar-page.mjs";

/** Bundan eski iddialar takım sayfasında gösterilmez (radarda kalır). */
export const CLAIM_MAX_AGE_DAYS = 30;
export const JANUARY_START = "<!-- club-january:start -->";
export const JANUARY_END = "<!-- club-january:end -->";
const BLOCK_RE = new RegExp(`${JANUARY_START}[\\s\\S]*?${JANUARY_END}\\n?`, "g");

const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const DATE = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" });
const ISO_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });
const day = (iso) => DATE.format(new Date(iso.length === 10 ? `${iso}T12:00:00+03:00` : iso));
const LABEL = { official: "Resmî", reported: "Haber", claim: "İddia" };
const RANK = { official: 0, reported: 1, claim: 2 };

export function readRadar(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "data", "transfer-radar.json"), "utf8"));
}

function shiftDay(iso, delta) {
  const stamp = Date.parse(`${iso}T12:00:00+03:00`) + delta * 864e5;
  return ISO_DAY.format(new Date(stamp));
}

function teamItems(radar, teamId) {
  return (radar.items || []).filter((item) => (item.moves || []).some((move) => move.team === teamId));
}

/** Takımın kendi kayıtlarındaki en yeni gün. Başka takımın haberi bu tarihi değiştirmez. */
export function clubDateModified(radar, teamId) {
  const dates = teamItems(radar, teamId).map((item) => item.date).filter(Boolean).sort();
  return dates.at(-1) || radar.dateModified;
}

/** Oyuncu başına tek satır; en güçlü durumdaki en yeni kayıt başlığı ve rozeti belirler. */
export function clubMoves(radar, teamId) {
  const limit = Date.parse(`${radar.dateModified}T12:00:00Z`) - CLAIM_MAX_AGE_DAYS * 864e5;
  const groups = { in: new Map(), out: new Map(), stay: new Map() };
  for (const item of radar.items) {
    if (item.status === "claim" && Date.parse(`${item.date}T12:00:00Z`) < limit) continue;
    for (const move of item.moves || []) {
      if (move.team !== teamId || !groups[move.direction]) continue;
      const key = move.player.toLocaleLowerCase("tr");
      const row = groups[move.direction].get(key) || { player: move.player, items: [] };
      row.items.push(item);
      groups[move.direction].set(key, row);
    }
  }
  const finish = (map) => [...map.values()].map((row) => {
    row.items.sort((a, b) => b.date.localeCompare(a.date));
    const status = [...row.items].sort((a, b) => RANK[a.status] - RANK[b.status])[0].status;
    // Rozet ile başlık aynı kayıttan gelir: "Haber" rozeti bir iddianın üstünde durmaz.
    const lead = row.items.find((item) => item.status === status);
    return { player: row.player, items: row.items, status, lead };
  }).sort((a, b) => RANK[a.status] - RANK[b.status] || b.lead.date.localeCompare(a.lead.date));
  return { in: finish(groups.in), out: finish(groups.out), stay: finish(groups.stay) };
}

/** Sayfanın ilk cümlesi: "kim geldi?" sorusunun veriden çıkan kısa cevabı. */
export function januaryAnswer(radar, team) {
  const moves = clubMoves(radar, team.id);
  const official = moves.in.filter((row) => row.status === "official").map((row) => row.player);
  const talked = moves.in.filter((row) => row.status !== "official").slice(0, 3).map((row) => row.player);
  const asOf = clubDateModified(radar, team.id);
  const first = official.length
    ? `${team.name}, ocak ara transfer dönemi için ${official.join(", ")} transferini resmen duyurdu.`
    : `${day(asOf)} itibarıyla kaydımızda ${team.name} için resmen açıklanmış ocak transferi yok.`;
  return `${first}${talked.length ? ` Basında adı geçenler arasında ${talked.join(", ")} var; bunlar iddia, tamamlanmış transfer değil.` : ""}`;
}

function badgeClass(status) {
  return status === "official" ? "kw-official" : status === "reported" ? "kw-reported" : "kw-rumour";
}

function rowsHtml(rows) {
  return `<ul class="kw-list">${rows.map((row) => `<li><span class="kw-badge ${badgeClass(row.status)}">${LABEL[row.status]}</span> <strong>${esc(row.player)}</strong><p>${esc(row.lead.headlineTr)}</p><small><time datetime="${esc(row.lead.date)}">${esc(day(row.lead.date))}</time> · Kaynak: <a href="${esc(row.lead.sourceUrl)}" target="_blank" rel="nofollow noopener noreferrer">${esc(row.lead.sourceName)}</a> · <a href="./transfer-radari.html#${esc(row.lead.id)}">Ayrıntı</a></small></li>`).join("")}</ul>`;
}

function itemRowsHtml(items) {
  return `<ul class="kw-list">${items.map((item) => `<li data-confidence="${esc(item.status)}"><span class="kw-badge ${badgeClass(item.status)}">${LABEL[item.status]}</span> <strong>${esc(item.headlineTr)}</strong><p>${esc(item.textTr)}</p><small><time datetime="${esc(item.date)}">${esc(day(item.date))}</time> · Kaynak: <a href="${esc(item.sourceUrl)}" target="_blank" rel="nofollow noopener noreferrer">${esc(item.sourceName)}</a> · <a href="./transfer-radari.html#${esc(item.id)}">Ayrıntı</a></small></li>`).join("")}</ul>`;
}

/** "Son 24 saat" bugüne göredir: takımın son kaydı eskiyse bölüm onu yeni diye göstermez. */
function recentItems(radar, teamId, now) {
  const today = ISO_DAY.format(new Date(now));
  const from = shiftDay(today, -1);
  return teamItems(radar, teamId)
    .filter((item) => item.date >= from && item.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

function block(id, title, body) {
  return `<section class="club-january-block" aria-labelledby="${esc(id)}"><h3 id="${esc(id)}">${esc(title)}</h3>${body}</section>`;
}

export function januarySection(radar, team, now = Date.now()) {
  const moves = clubMoves(radar, team.id);
  const win = nextWindow(radar.dateModified);
  const asOf = clubDateModified(radar, team.id);
  const recent = recentItems(radar, team.id, now);
  const confirmedIn = moves.in.filter((row) => row.status !== "claim");
  const confirmedOut = moves.out.filter((row) => row.status !== "claim");
  const claims = [...moves.in, ...moves.out, ...moves.stay].filter((row) => row.status === "claim");
  const stayKept = moves.stay.filter((row) => row.status !== "claim");
  const recentBody = recent.length
    ? itemRowsHtml(recent)
    : `<p>Son 24 saatte bu takım için kaynaklı yeni kayıt yok. Son kayıt: <time datetime="${esc(asOf)}">${esc(day(asOf))}</time>.</p>`;
  const inBody = confirmedIn.length ? rowsHtml(confirmedIn) : "<p>Resmen açıklanmış gelen transfer yok.</p>";
  const outBody = confirmedOut.length ? rowsHtml(confirmedOut) : "<p>Resmen açıklanmış giden transfer yok.</p>";
  const claimBody = claims.length ? rowsHtml(claims) : "<p>Kaynaklı iddia yok.</p>";
  const stayBody = stayKept.length ? `${block("ocak-kalanlar", "Kalması ya da sözleşmesi konuşulanlar", rowsHtml(stayKept))}` : "";
  return `<section class="evergreen-section club-january" aria-labelledby="ocak-transfer"><h2 id="ocak-transfer">${esc(team.name)} ocak transferleri 2027</h2>
<p><strong>${esc(januaryAnswer(radar, team))}</strong></p>
${win ? `<p>Ara transfer dönemi ${esc(day(win.opensAt))} günü açılıyor, ${esc(day(win.closesAt))} günü kapanıyor.</p>${windowCountdown(win, "tr")}` : ""}
<p class="evergreen-note">Son güncelleme: <time datetime="${esc(asOf)}">${esc(day(asOf))}</time>. “İddia” basın haberidir. “Resmî” yalnızca KAP ya da kulüp duyurusudur.</p>
${block("son-24-saat", "Son 24 saatte ne oldu?", recentBody)}
${block("gelenler", "Gelenler", inBody)}
${block("gidenler", "Gidenler", outBody)}
${block("iddialar", "İddialar", claimBody)}
${stayBody}</section>`;
}

export const JANUARY_CSS = "<style>.club-january h3{margin:18px 0 8px}.club-january .kw-list{list-style:none;padding:0;margin:0;display:grid;gap:10px}.club-january .kw-list li{border:1px solid rgba(127,127,127,.25);border-radius:12px;padding:12px}.club-january .kw-list p{margin:6px 0}.club-january .kw-list time{display:inline;font-size:inherit}.club-january .kw-badge{display:inline-block;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:700;color:#fff}.club-january .kw-official{background:#0b7a4c}.club-january .kw-reported{background:#1f5f99}.club-january .kw-rumour{background:#8f5600}.club-january .transfer-countdown{display:inline-block;margin:0 0 6px;padding:8px 14px;border-radius:999px;background:var(--green-soft,#e6f4ed);color:var(--green-text,#086a43);font-weight:800}.club-january .transfer-countdown[hidden]{display:none}.club-january-block{margin-top:8px}</style>";

function stampClubFreshness(html, isoDay) {
  const label = day(isoDay);
  return html
    .replace(/"dateModified"\s*:\s*"[^"]*"/, `"dateModified":"${isoDay}T12:00:00+03:00"`)
    .replace(/<time datetime="[^"]*">Güncelleme:[^<]*<\/time>/, `<time datetime="${esc(isoDay)}T12:00:00+03:00">Güncelleme: ${esc(label)}</time>`);
}

/** Başka üreticinin yazdığı sayfaya (Beşiktaş) aynı bölümü, ilk içerik bölümünden önce koyar. */
export function injectJanuary(html, radar, team) {
  const clean = html.replace(BLOCK_RE, "");
  const stamped = stampClubFreshness(clean, clubDateModified(radar, team.id));
  const h1 = stamped.indexOf("<h1");
  const close = h1 < 0 ? -1 : stamped.indexOf("</header>", h1);
  if (close < 0) return null;
  const end = close + "</header>".length;
  return `${stamped.slice(0, end)}\n${JANUARY_START}${JANUARY_CSS}${januarySection(radar, team)}${JANUARY_END}\n${stamped.slice(end).replace(/^\n/, "")}`;
}
