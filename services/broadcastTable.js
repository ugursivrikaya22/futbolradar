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
 * Tablo ücretli bir sağlayıcı isteği gerektirmez. Kaynak adı ("beIN SPORTS
 * resmî yayın hakları duyurusu") maç sayfasının yayın bölümünde görünür.
 *
 * HAKLAR SEZON SEZON DEĞİŞİR — sezon değişince bu tablo güncellenir.
 */
const { resolveCompetitionId, findCompetition } = require("./competitionCatalog.js");

const SEASON = "2026-2027";

/**
 * Lig kimliği (data/competitions.json `id`) → Türkiye yayıncısı.
 *
 * YALNIZCA TÜM MAÇLARI TEK YAYINCIDA OLAN LİG. Trendyol Süper Lig'in
 * 2026-2027 sezonundaki bütün maçları beIN SPORTS'ta (beIN SPORTS'un resmî
 * duyurusu: "Trendyol Süper Lig 3 sezon daha sadece beIN SPORTS'ta"). Bu
 * yüzden maç bazında kanal numarası henüz açıklanmamış bir Süper Lig maçı
 * için "beIN SPORTS" yazmak tahmin değil, yayın hakkı bilgisidir; numara
 * (beIN SPORTS 1, 2 …) ancak yayıncının akışından okunduğunda yazılır.
 *
 * Diğer liglerde (UEFA kupaları, Premier League, LaLiga …) her maç her
 * kanalda yayınlanmıyor; orada kanal YALNIZCA maç bazında resmî akıştan
 * gelir (scripts/scan-broadcast-schedule.mjs). Tabloya lig eklemeden önce
 * "bu ligin bütün maçları bu yayıncıda mı" sorusunun cevabı resmî kaynakla
 * evet olmalı.
 */
const LEAGUE_BROADCASTERS = Object.freeze({
  "super-lig": Object.freeze(["beIN SPORTS"])
});

/** Lig tablosu satırının sitede görünen kaynağı. */
const LEAGUE_SOURCES = Object.freeze({
  "super-lig": Object.freeze({
    name: "beIN SPORTS resmî yayın hakları duyurusu",
    url: "https://beinsports.com.tr/haber/trendyol-super-lig-3-sezon-daha-sadece-bein-sportsta"
  })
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
  return id && LEAGUE_BROADCASTERS[id] ? [...LEAGUE_BROADCASTERS[id]] : [];
}

/** Lig tablosu satırının kaynağı ({ name, url }); tabloda yoksa null. */
function leagueBroadcastSource(match) {
  const id = tableCompetitionId(match);
  return id && LEAGUE_SOURCES[id] ? { ...LEAGUE_SOURCES[id] } : null;
}

module.exports = {
  SEASON,
  LEAGUE_BROADCASTERS,
  LEAGUE_SOURCES,
  leagueBroadcastChannels,
  leagueBroadcastSource,
  tableCompetitionId
};
