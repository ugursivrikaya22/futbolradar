/**
 * BUGÜN / YARIN — Europe/Istanbul takvim günü, kickoff ANINDAN.
 *
 * Statik HTML derleme anının etiketini taşır ("yarın"). Okuyucu sayfayı
 * ertesi gün açtığında o kelime yalan olur. Karar, kickoff zaman damgasının
 * İstanbul günü ile saatin İstanbul gününü karşılaştırır. UTC tarih öneki
 * kullanılmaz: 29 Kasım 23:30Z, İstanbul'da 30 Kasım'dır.
 *
 * Türkiye 2016'dan beri yaz saati uygulamıyor (UTC+3, yıl boyu).
 */
const TZ = "Europe/Istanbul";

const DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

const CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

function asDate(value) {
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** YYYY-MM-DD in Europe/Istanbul. Date-only strings stay as written. */
function istanbulDay(value) {
  if (value instanceof Date) return DAY.format(value);
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (!raw.includes("T")) return raw.slice(0, 10);
  const parsed = asDate(raw);
  return parsed ? DAY.format(parsed) : "";
}

function istanbulClock(value) {
  const parsed = asDate(value);
  return parsed ? CLOCK.format(parsed) : "";
}

function shiftDay(dayIso, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayIso || ""))) return "";
  const stamp = Date.parse(`${dayIso}T12:00:00Z`);
  if (!Number.isFinite(stamp)) return "";
  return new Date(stamp + days * 86400000).toISOString().slice(0, 10);
}

const WORDS = {
  tr: { today: "bugün", tomorrow: "yarın" },
  en: { today: "today", tomorrow: "tomorrow" }
};

/**
 * @returns {"today"|"tomorrow"|""}
 */
function relativeDayKey(kickoff, now) {
  const kickDay = istanbulDay(kickoff);
  const today = istanbulDay(now == null ? new Date() : now);
  if (!kickDay || !today) return "";
  if (kickDay === today) return "today";
  if (kickDay === shiftDay(today, 1)) return "tomorrow";
  return "";
}

function relativeDayWord(kickoff, now, locale) {
  const key = relativeDayKey(kickoff, now);
  if (!key) return "";
  return WORDS[locale === "en" ? "en" : "tr"][key];
}

/**
 * Metindeki bugün/yarın (veya today/tomorrow) kelimesini saate göre yeniler.
 * Kelime yoksa metin olduğu gibi kalır — sunucunun bastığı yedek.
 */
function applyRelativeDayWord(text, kickoff, now, locale) {
  const word = relativeDayWord(kickoff, now, locale);
  if (!word) return String(text ?? "");
  const copy = WORDS[locale === "en" ? "en" : "tr"];
  const pattern = new RegExp(`\\b(?:${copy.today}|${copy.tomorrow})\\b`, "gi");
  return String(text ?? "").replace(pattern, word);
}

/** İstanbul günü `now` ile aynı olan kayıtlar. Başka gün bugünün listesi olmaz. */
function matchesOnIstanbulDay(matches, now) {
  const today = istanbulDay(now == null ? new Date() : now);
  return (Array.isArray(matches) ? matches : []).filter((match) => {
    const kick = match && (match.kickoff || match.date || match.utcDate);
    return Boolean(kick) && istanbulDay(kick) === today;
  });
}

module.exports = {
  istanbulDay,
  istanbulClock,
  shiftDay,
  relativeDayKey,
  relativeDayWord,
  applyRelativeDayWord,
  matchesOnIstanbulDay
};
