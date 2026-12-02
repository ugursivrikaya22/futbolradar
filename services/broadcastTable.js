/**
 * SABİT YAYINCI TABLOSU — 2026-2027 SEZONU.
 *
 * Yayın satırının tek kuralı:
 *
 *   1. Maç bazında ÖZEL KAYIT varsa o yazılır
 *      (data/broadcast-match-overrides.json → elle doğrulama → günlük tarama
 *      → maç kaydının kendi Türkiye kanalı; bkz. services/broadcastSchedule.js).
 *   2. Yoksa maçın ligi aşağıdaki tabloda mı diye bakılır; varsa ligin
 *      yayıncısı yazılır.
 *   3. İkisi de yoksa yayın kutusu HİÇ çizilmez. "Bekleniyor" gibi bir
 *      yer tutucu ya da tahmini kanal yazılmaz.
 *
 * Tablo ücretli bir sağlayıcı isteği gerektirmez ve sitede kaynak/bağlantı
 * olarak gösterilmez; yalnızca kanal adı görünür.
 *
 * HAKLAR SEZON SEZON DEĞİŞİR — sezon değişince bu tablo güncellenir.
 */
const { resolveCompetitionId, findCompetition } = require("./competitionCatalog.js");

const SEASON = "2026-2027";

/**
 * Lig kimliği (data/competitions.json `id`) → Türkiye yayıncısı.
 * Kanal listesi " / " ile birleştirilerek tek satırda gösterilir.
 */
const LEAGUE_BROADCASTERS = Object.freeze({
  "super-lig": Object.freeze(["beIN Sports"]),
  "1-lig": Object.freeze(["beIN Sports"]),
  "premier-league": Object.freeze(["beIN Sports"]),
  "ligue-1": Object.freeze(["beIN Sports"]),
  "la-liga": Object.freeze(["S Sport"]),
  "serie-a": Object.freeze(["S Sport"]),
  bundesliga: Object.freeze(["S Sport"]),
  "sampiyonlar-ligi": Object.freeze(["TRT", "tabii"]),
  "avrupa-ligi": Object.freeze(["TRT", "tabii"]),
  "konferans-ligi": Object.freeze(["TRT", "tabii"]),
  "uefa-super-kupa": Object.freeze(["TRT", "tabii"]),
  "fa-cup": Object.freeze(["TRT", "tabii"])
});

/**
 * Katalogda kaydı olmayan iki kupa için tanıyıcılar. API-Football kimlikleri
 * (UEFA Süper Kupa 531, FA Cup 45) ve yalnızca bu kupalara ait, belirsiz
 * olmayan adlar. "Süper Kupa" tek başına KABUL EDİLMEZ — Turkcell Süper
 * Kupa ile karışır.
 */
const EXTRA_COMPETITIONS = Object.freeze([
  Object.freeze({
    id: "uefa-super-kupa",
    providerLeagueIds: Object.freeze(["531"]),
    names: Object.freeze(["uefa super cup", "uefa super kupa", "uefa super kupasi"])
  }),
  Object.freeze({
    id: "fa-cup",
    providerLeagueIds: Object.freeze(["45"]),
    names: Object.freeze(["fa cup", "the fa cup", "emirates fa cup", "ingiltere federasyon kupasi", "ingiltere fa kupasi", "fa kupasi"])
  })
]);

function plainKey(value) {
  return String(value || "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function present(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

/**
 * Maçın tablo anahtarı. Sağlayıcı lig numarası varsa o numaranın
 * katalogdaki BEKLENEN numarayla eşleşmesi zorunludur: Uganda "Premier
 * League"i ya da Cezayir "Ligue 1"i İngiltere/Fransa yayıncısını almaz.
 */
function tableCompetitionId(match) {
  if (!match || typeof match !== "object") return "";
  const providerLeagueId = present(match.providerLeagueId) ? String(match.providerLeagueId).trim() : "";

  for (const extra of EXTRA_COMPETITIONS) {
    if (providerLeagueId && extra.providerLeagueIds.includes(providerLeagueId)) return extra.id;
    if (!providerLeagueId) {
      const name = plainKey(match.league || match.competition);
      const declared = plainKey(match.competitionId).replace(/ /g, "-");
      if (declared === extra.id || (name && extra.names.includes(name))) return extra.id;
    }
  }

  const id = resolveCompetitionId(match);
  if (!id || !LEAGUE_BROADCASTERS[id]) return "";
  if (!providerLeagueId) return id;
  const competition = findCompetition(id);
  const expected = competition && competition.providers && competition.providers.apiFootball;
  if (!present(expected)) return id;
  return String(expected) === providerLeagueId ? id : "";
}

/** Ligin yayıncı kanalları (dizi). Tabloda yoksa boş dizi. */
function leagueBroadcastChannels(match) {
  const id = tableCompetitionId(match);
  return id ? [...LEAGUE_BROADCASTERS[id]] : [];
}

module.exports = {
  SEASON,
  LEAGUE_BROADCASTERS,
  leagueBroadcastChannels,
  tableCompetitionId
};
