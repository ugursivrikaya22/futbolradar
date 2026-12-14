-- =====================================================================
-- MAÇ BAZLI PUSH ABONELİKLERİ.
-- =====================================================================
--
-- KURAL: telefon bildirimi YALNIZCA okurun favoriye aldığı (★) VE bildirimini
-- açtığı (🔔) maçlardan gelir. Takım bazlı abonelik (`push_subscriptions`)
-- artık bildirim almaz; bu tablo tek gönderim listesidir.
--
-- Bir satır = bir tarayıcı aboneliği × bir maç. Aynı cihaz aynı maça iki kez
-- abone olamaz (`unique (endpoint, match_key)`), böylece aynı olay aynı
-- cihaza iki kez gitmez.
--
-- match_key biçimi (services/matchPushIdentity.js):
--   page:<maç sayfası slug'ı>  — sitede kalıcı maç sayfası olan maçlar
--   pid:<canlı skor maç kimliği> — sayfası olmayan maçlar
--
-- KENDİLİĞİNDEN SİLİNME:
--   * Canlı skor akışı maçın bittiğini gördüğünde o maçın tüm satırları silinir.
--   * Yedek: `expires_at` (başlama + 4 saat) geçen satırlar saatlik temizlikte
--     ve her yeni abonelikte silinir.
--   * Push servisi 404/410 dönerse o cihazın satırları silinir.
--
-- RLS AÇIK, POLİTİKA YOK: tarayıcı bu tabloya hiç dokunmaz; yalnızca
-- `/api/match-push` servis anahtarıyla yazar.
create table if not exists push_match_subscriptions (
  id          bigserial primary key,
  endpoint    text not null,
  p256dh      text not null,
  auth        text not null,
  match_key   text not null,
  match_url   text,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  constraint push_match_subscriptions_unique unique (endpoint, match_key)
);

create index if not exists push_match_subscriptions_match_idx on push_match_subscriptions (match_key);
create index if not exists push_match_subscriptions_expires_idx on push_match_subscriptions (expires_at);

alter table push_match_subscriptions enable row level security;
alter table push_match_subscriptions force row level security;
revoke all on push_match_subscriptions from anon, authenticated;
grant select, insert, update, delete on push_match_subscriptions to service_role;
grant usage, select on sequence push_match_subscriptions_id_seq to service_role;

-- Olay tekilleştirmesi mevcut `push_reminder_log` tablosunu kullanır
-- (0015): anahtar `mpush:<olay kimliği>`, ilk INSERT kazanır.
