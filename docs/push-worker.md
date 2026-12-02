# Favori takım bildirimleri

Gol, ilk yarı sonu ve maç sonu bildirimleri (isteğe bağlı olarak kırmızı kart, açıklanan ilk 11 ve maç başı) favori takım ya da takip edilen maç abonelerine gider. Abonelik anonimdir: yalnızca tarayıcının push aboneliği (endpoint + iki şifreleme anahtarı), seçilen takım kimlikleri, bildirim türleri ve kaba platform bilgisi (`ios/safari` gibi) saklanır.

## Akış

1. İstemci (`pwa.js`) 🔔 panelinden "Bildirimleri Aç"a basılınca izin ister, `GET /api/push-subscribe` ile sunucunun hazır olduğunu doğrular, aboneliği `POST /api/push-subscribe` ile kaydeder ve tek bir "Bildirimler açık" onay bildirimi alır. "Bildirimleri Kapat" önce sunucudaki kaydı siler, sonra tarayıcı aboneliğini bırakır.
2. Olaylar sitenin zaten çalışan canlı skor akışından (`services/liveScoreStream.js`, `LiveScoreHub`) algılanır; yeni sağlayıcı isteği atılmaz. Golcü ve dakika aynı yanıttaki olay listesinden okunur. Canlı listeden 85'ten sonra iki ardışık yoklamada düşen maç "bitti" sayılır.
3. `services/pushNotifier.js` takımı sağlayıcı takım kimliğiyle eşleştirir, Türkçe adla mesajı yazar ("⚽ GOL! Beşiktaş 1-1 Galatasaray" / "Vlahović 31'") ve her olay için `push_reminder_log` tablosuna kilit yazar; aynı olayı gören ikinci sunucu örneği göndermez.
4. Push servisi 404/410 döndürürse abonelik hemen silinir.
5. Bildirime tıklanınca `sw.js` maçın kendi sayfasını (`/mac/<slug>`) açar; sayfası olmayan maçta canlı skor listesi açılır.

## Yapılandırma

- `VAPID_PUBLIC_KEY`: depoda `services/pushConfig.js` içinde sabit; ortam değişkeni varsa o kazanır.
- `VAPID_PRIVATE_KEY`: YALNIZCA Vercel ortam değişkeni (Production + Preview). Depoya asla yazılmaz. Yoksa bildirim kapalıdır ve istemci izin istemez.
- `VAPID_SUBJECT`: boşsa `mailto:destek@futbolradar.com`.
- `PUSH_DELIVERY_MODE` tanımsız bırakılmalı (`worker` değeri hub'ın göndermesini kapatır).
- Supabase: `0003_push_subscriptions.sql`, `0015_push_reminder_log.sql`, `20261126093500_push_preferences.sql`. Son migrasyon yoksa abonelik tek takımla kaydedilir, gönderim yine çalışır.

Anahtar çifti yenilemek için: `node scripts/generate-vapid-keys.mjs`.

## iOS

iPhone/iPad'de Web Push yalnızca site Safari'de "Ana Ekrana Ekle" ile eklenip oradan açıldığında çalışır (iOS 16.4+). Panel bunu kısa bir notla söyler; ana ekrana eklenmemiş iOS'ta "Bildirimleri Aç" kurulum adımlarını gösterir.

## Ayrı işçi (opsiyonel, kullanılmıyor)

`scripts/run-push-worker.cjs` ziyaretçi bağlantısından bağımsız çalışan bir işçidir ama sağlayıcıya ek istek atar; varsayılan kurulumda kullanılmaz.
