/**
 * Yayındaki HTML'den veri sağlayıcısının adını ve medya adresini çıkarır.
 * Başlık, H1 ve JSON-LD'nin geri kalanına dokunulmaz; yalnızca sağlayıcı
 * adı, o adı taşıyan bağlantı ve arma/fotoğraf adresi değişir.
 */

export const CREDIT_TR = "doğrulanmış maç verisi";
export const CREDIT_EN = "verified match data";

const FORBIDDEN = /api-sports|api[-\s]football/i;

export function pageCredits(html) {
  return /<html[^>]*\blang=["']en/i.test(String(html || ""))
    ? { phrase: CREDIT_EN, other: CREDIT_TR }
    : { phrase: CREDIT_TR, other: CREDIT_EN };
}

export function containsProviderName(value) {
  const text = String(value || "");
  return FORBIDDEN.test(text) || /doğrulanmış maç verisi\.io|verified match data\.io/i.test(text);
}

export function stripProviderFromHtml(html) {
  const { phrase } = pageCredits(html);
  let out = String(html);

  out = out.replace(/https?:\/\/media\.api-sports\.io\/football\/teams\/(\d+)\.png/gi, "/public/img/teams/$1.png");
  out = out.replace(/https?:\/\/media\.api-sports\.io\/football\/players\/(\d+)\.png/gi, "/public/img/players/$1.png");
  out = out.replace(/^[ \t]*<link rel="(?:preconnect|dns-prefetch)" href="https:\/\/media\.api-sports\.io"[^>]*>\r?\n?/gm, "");
  out = out.replace(/[ \t]*<!-- preconnect:start -->\s*<!-- preconnect:end -->\r?\n?/g, "");

  out = out.replace(/<a\b[^>]*\bhref=["'][^"']*(?:api-sports\.io|api-football\.com|doğrulanmış maç verisi\.io|verified match data\.io)[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, phrase);
  out = out.replace(/https?:\/\/[^"'\\\s>)]*(?:api-sports\.io|api-football\.com|doğrulanmış maç verisi\.io|verified match data\.io)[^"'\\\s>)]*/gi, phrase);

  out = out.replace(/data-source="api-football-leaders"/g, 'data-source="verified-leaders"');
  out = out.replace(/data-source="api-football-squad"/g, 'data-source="verified-squad"');

  out = out.replace(/Kaynak: API-Football maç reytingleri ve doğrulanmış sezon istatistikleri\./g, CREDIT_TR);
  out = out.replace(/Source: API-Football match ratings and verified season statistics\./g, CREDIT_EN);
  out = out.replace(/Sezon reytingi \(API-Football maç reytingi ortalaması\)/g, `Sezon reytingi (${CREDIT_TR})`);
  out = out.replace(/Season rating \(average API-Football match rating\)/g, `Season rating (${CREDIT_EN})`);
  out = out.replace(/Veri: API-Football ve FutbolRadar maç sonu raporları/g, `${CREDIT_TR} ve FutbolRadar maç sonu raporları`);
  out = out.replace(/FutbolRadar özeti, veriler API-Football/g, `FutbolRadar özeti, ${CREDIT_TR}`);
  out = out.replace(/FutbolRadar summary, data from API-Football/g, `FutbolRadar summary, ${CREDIT_EN}`);
  out = out.replace(/Data: API-Football/g, CREDIT_EN);
  out = out.replace(/Veri: API-Football/g, CREDIT_TR);
  out = out.replace(/API-Football kadro verisinden/g, CREDIT_TR);
  out = out.replace(/API-Football verisi/g, CREDIT_TR);
  out = out.replace(/API-Football data/g, CREDIT_EN);

  out = out.replace(/api-football/gi, phrase);
  out = out.replace(/api-sports/gi, phrase);
  out = out.replace(/api football/gi, phrase);
  return out;
}
