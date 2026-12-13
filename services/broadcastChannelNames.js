/**
 * YAYIN KANALI ADLARI — TEK STANDART.
 *
 * Aynı kanal her kaynakta başka yazılıyor: beIN akışı "beIN SPORTS 1",
 * eski elle girilen kayıtlar "beIN Sports 1", TRT akışı "TRT SPOR",
 * S Sport sayfası "S Sport Plus". Sitede kanal adı TEK biçimde görünür:
 *
 *   beIN SPORTS 1 … beIN SPORTS 4, beIN SPORTS HABER, beIN SPORTS MAX 1/2,
 *   beIN SPORTS (numarasız — yalnızca yayın hakkı düzeyinde),
 *   TRT 1, TRT Spor, TRT Spor Yıldız, tabii, tabii Spor,
 *   S Sport, S Sport 2, S Sport Plus, A Spor, ATV, Exxen, ExxenSpor,
 *   Tivibu Spor 1 …
 *
 * Tanınmayan ad olduğu gibi (boşlukları toparlanmış) döner; ad UYDURULMAZ,
 * numara EKLENMEZ.
 */

function fold(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();
}

const RULES = Object.freeze([
  [/^bein (?:sports? )?haber$/, () => "beIN SPORTS HABER"],
  [/^bein (?:sports? )?max (\d)$/, (m) => `beIN SPORTS MAX ${m[1]}`],
  [/^bein (?:sports? )?(\d)(?: hd)?$/, (m) => `beIN SPORTS ${m[1]}`],
  [/^bein (?:sports? )?(\d) 4k$/, (m) => `beIN SPORTS ${m[1]} 4K`],
  [/^bein sports?(?: hd)?$/, () => "beIN SPORTS"],
  [/^bein connect$/, () => "beIN CONNECT"],
  [/^trt ?1(?: hd)?$/, () => "TRT 1"],
  [/^trt spor yildiz$/, () => "TRT Spor Yıldız"],
  [/^trt spor(?: hd)?$/, () => "TRT Spor"],
  [/^tabii spor$/, () => "tabii Spor"],
  [/^tabii$/, () => "tabii"],
  [/^s ?sport ?plus$|^s ?sport ?\+$/, () => "S Sport Plus"],
  [/^s ?sport ?2$/, () => "S Sport 2"],
  [/^s ?sport$/, () => "S Sport"],
  [/^a ?spor$/, () => "A Spor"],
  [/^atv$/, () => "ATV"],
  [/^exxen ?spor ?(\d)?$/, (m) => (m[1] ? `ExxenSpor ${m[1]}` : "ExxenSpor")],
  [/^exxen$/, () => "Exxen"],
  [/^tivibu spor ?(\d)?$/, (m) => (m[1] ? `Tivibu Spor ${m[1]}` : "Tivibu Spor")]
]);

/** Tek bir kanal adını standart yazımına çevirir. */
function normalizeChannelName(value) {
  const raw = String(value || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const key = fold(raw);
  for (const [pattern, build] of RULES) {
    const match = key.match(pattern);
    if (match) return build(match);
  }
  return raw;
}

/**
 * " / " ile birleştirilmiş bir etiketi ya da diziyi standart kanal listesine
 * çevirir; tekrarlar atılır, sıra korunur.
 */
function normalizeChannelList(value) {
  const parts = Array.isArray(value) ? value : String(value || "").split(/\s+\/\s+/);
  const out = [];
  for (const part of parts) {
    const name = normalizeChannelName(part);
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * Kaynak adının sayfa diline göre yazımı ("beIN SPORTS yayın akışı" →
 * "beIN SPORTS TV schedule"). Tanınmayan ad olduğu gibi döner.
 */
function sourceLabel(name, locale) {
  const raw = String(name || "").trim();
  if (!raw || !String(locale || "").toLowerCase().startsWith("en")) return raw;
  return raw
    .replace(/resmî yayın hakları duyurusu/g, "official broadcast rights announcement")
    .replace(/yayın akışı/g, "TV schedule");
}

module.exports = { normalizeChannelName, normalizeChannelList, sourceLabel };
