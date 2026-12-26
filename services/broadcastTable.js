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
 * Lig / kupa yayıncıları tek dosyada: data/broadcast-rights-intl.json.
 * Türkiye `tr`, ABD `us`, İngiltere `uk`. Kaynak adresi, verifiedAt ve
 * validUntil sitede gösterilmez. Süresi dolan ya da kaynaksız satır yok sayılır.
 *
 * Maç bazında kanal (özel kayıt, elle doğrulama, yayın akışı) bu tablonun
 * önündedir. Tabloda olmayan ligde satır çizilmez.
 */
const rightsTable = require("../data/broadcast-rights-intl.json");

function entryIsLive(entry, now = new Date(), maxAgeDays = Number(rightsTable.maxAgeDays) || 45) {
  if (!entry || entry.status !== "verified") return null;
  const channels = (Array.isArray(entry.channels) ? entry.channels : []).map((value) => String(value || "").trim()).filter(Boolean);
  if (!channels.length) return null;
  const sources = (Array.isArray(entry.sources) ? entry.sources : []).filter((source) => source && /^https:\/\//.test(String(source.url || "").trim()));
  if (!sources.length || !entry.verifiedAt || Number.isNaN(Date.parse(entry.verifiedAt))) return null;
  const clock = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(clock.getTime())) return null;
  if (entry.validUntil) {
    const until = Date.parse(`${String(entry.validUntil).slice(0, 10)}T23:59:59Z`);
    if (!Number.isFinite(until) || clock.getTime() > until) return null;
  }
  if ((clock.getTime() - Date.parse(entry.verifiedAt)) / 86400000 > maxAgeDays) return null;
  return { channels, sources };
}

function liveRegionEntry(competitionId, region, now = new Date()) {
  const row = rightsTable.competitions && rightsTable.competitions[competitionId];
  const live = entryIsLive(row && row[region], now);
  if (!live) return null;
  return { channels: live.channels, sources: live.sources, entry: row[region] };
}

function verifiedTrRows(now = new Date()) {
  return Object.entries(rightsTable.competitions || {}).flatMap(([id, row]) => {
    const live = entryIsLive(row && row.tr, now);
    return live ? [[id, live]] : [];
  });
}

const LEAGUE_BROADCASTERS = Object.freeze(Object.fromEntries(
  verifiedTrRows(new Date()).map(([id, live]) => [id, Object.freeze([...live.channels])])
));

const LEAGUE_SOURCES = Object.freeze(Object.fromEntries(
  verifiedTrRows(new Date()).map(([id, live]) => {
    const source = live.sources[0];
    return [id, Object.freeze({ name: String(source.name || "").trim(), url: String(source.url || "").trim() })];
  })
));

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

/** Ligin yayıncı kanalları (dizi). Tabloda yoksa veya satırın süresi dolduysa boş dizi. */
function leagueBroadcastChannels(match, now = new Date()) {
  const id = tableCompetitionId(match);
  const live = id ? liveRegionEntry(id, "tr", now) : null;
  return live ? [...live.channels] : [];
}

/** Lig tablosu satırının kaynağı ({ name, url }); tabloda yoksa null. Adres sitede basılmaz. */
function leagueBroadcastSource(match, now = new Date()) {
  const id = tableCompetitionId(match);
  const live = id ? liveRegionEntry(id, "tr", now) : null;
  const source = live && live.sources[0];
  return source ? { name: String(source.name || "").trim(), url: String(source.url || "").trim() } : null;
}

module.exports = {
  SEASON,
  LEAGUE_BROADCASTERS,
  LEAGUE_SOURCES,
  entryIsLive,
  liveRegionEntry,
  leagueBroadcastChannels,
  leagueBroadcastSource,
  tableCompetitionId
};
