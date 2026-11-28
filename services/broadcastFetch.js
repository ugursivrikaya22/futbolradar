/**
 * YAYIN AKIŞI İNDİRİCİ — izleyicinin tek ağ kapısı.
 *
 * Kurallar: kimliğini söyleyen bir User-Agent, istek başına 10 sn zaman
 * aşımı, yalnızca izinli yayıncı/basın adresleri (services/sourceLinks.js),
 * robots.txt'nin yasakladığı yollara gidilmez (kullanılan akış sayfalarının
 * hiçbiri yasaklı değil; bkz. docs/yayin-rehberi-otomasyonu.md).
 *
 * BOŞ GÖVDE = BAŞARISIZ. beIN SPORTS'un önbelleği bazı `accept-encoding`
 * birleşimlerine (ör. "gzip, br" ya da sıkıştırmasız) 200 + BOŞ gövde
 * dönüyor. Boş sayfa "maç listelenmiyor" diye okunursa sessiz bir eksik
 * olurdu; bu yüzden tek kodlamayla istenir, boş gelirse diğeriyle bir kez
 * daha denenir, yine boşsa kaynak "alınamadı" sayılır.
 */
const { isAllowedSourceUrl } = require("./sourceLinks.js");

const USER_AGENT = "FutbolRadarBot/1.0 (+https://www.futbolradar.com)";
const TIMEOUT_MS = 10000;
const MIN_BODY_BYTES = 200;

async function once(url, encoding, fetcher, timeoutMs) {
  const response = await fetcher(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-encoding": encoding, "accept-language": "tr-TR,tr;q=0.9" }
  });
  if (!response.ok) return { ok: false, status: response.status, reason: `HTTP ${response.status}`, body: "" };
  const body = await response.text();
  if (body.length < MIN_BODY_BYTES) return { ok: false, status: response.status, reason: "boş yanıt", body: "" };
  return { ok: true, status: response.status, reason: "", body };
}

function createFetchText({ fetcher = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  return async function fetchText(url) {
    if (!isAllowedSourceUrl(url)) return { ok: false, reason: "izinli kaynak listesinde değil", body: "" };
    let last = { ok: false, reason: "alınamadı", body: "" };
    for (const encoding of ["gzip", "br"]) {
      try {
        last = await once(url, encoding, fetcher, timeoutMs);
        if (last.ok || (last.status && last.status !== 200)) return last;
      } catch (error) {
        last = { ok: false, reason: error && error.name === "TimeoutError" ? "zaman aşımı" : String((error && error.message) || error).slice(0, 120), body: "" };
      }
    }
    return last;
  };
}

module.exports = { USER_AGENT, createFetchText };
