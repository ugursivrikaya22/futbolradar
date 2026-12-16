-- 0018 — X OAuth 2.0 kullanıcı belirteci (yenileme belirteci dönüşümü)
--
-- Yalnızca EKLEMELİ ve tekrar çalıştırılabilir (idempotent). Elle uygulanır
-- (Supabase SQL Editor). Bkz. docs/x-autopost.md → "OAuth 2.0".
--
-- X, 1 Aralık 2026 sonrası açılan uygulamalara OAuth 1.0a kullanıcı anahtarı
-- vermiyor. OAuth 2.0 erişim belirteci kısa ömürlü; her yenilemede X YENİ bir
-- yenileme belirteci verir ve eskisi geçersizleşir. Son belirteç burada tutulur
-- (tek satır, id = 'x-default'). Başlangıç belirteci Vercel'deki
-- X_OAUTH2_REFRESH_TOKEN'dan gelir; ilk yenilemeden sonra bu tablo esas alınır.
create table if not exists x_oauth_tokens (
  id             text primary key,
  refresh_token  text not null,
  access_token   text,
  expires_at     timestamptz,
  updated_at     timestamptz not null default now()
);

-- Yalnızca service_role (cron işlevi) erişir; anon/authenticated için politika yok.
alter table x_oauth_tokens enable row level security;
