# FutbolRadar mobil uygulaması (Android ve iOS)

Uygulama, canlı siteyi (https://futbolradar.com) yerel bir kabuk içinde açan bir
[Capacitor](https://capacitorjs.com) projesidir. İçerik, canlı skor, bildirimler ve
favoriler sitede yönetilir; siteye gelen her güncelleme uygulamada da anında görünür,
mağazaya yeni sürüm göndermek yalnızca yerel kabuk değiştiğinde gerekir.

Kod `mobile/` klasöründedir. Bu klasör sitenin parçası değildir: `.vercelignore` ile
yayına yüklenmez, `scripts/scrub-public-output.mjs` ve `scripts/test-source-links.mjs`
de onu taramaz.

## Yapı

| Yol | İçerik |
| --- | --- |
| `mobile/capacitor.config.json` | Uygulama kimliği (`com.futbolradar.app`), açılan adres, açılış ekranı ve durum çubuğu ayarları |
| `mobile/www/index.html` | Yerel giriş sayfası (doğrudan siteye yönlendirir) |
| `mobile/www/offline.html` | İnternet yokken gösterilen Türkçe sayfa (`server.errorPath`) |
| `mobile/assets/` | İkon ve açılış ekranı kaynak görselleri (1024 px ikon, 2732 px açılış) |
| `mobile/android/` | Android Studio projesi |
| `mobile/ios/` | Xcode projesi (Swift Package Manager; CocoaPods gerekmez) |
| `mobile/scripts/test-mobile-config.mjs` | Yapılandırma testi (`npm test`) |

Uygulamanın kullanıcı aracısına `FutbolRadarApp` eklenir; site gerektiğinde uygulama
içinden açıldığını buradan anlayabilir. `futbolradar.com` dışındaki bağlantılar
sistem tarayıcısında açılır.

## Gereksinimler

- Node.js 24 veya üstü (Capacitor CLI 9 bunu şart koşar; site Node 22 ile derlenmeye devam eder)
- Android: Android Studio (ya da JDK 21 + Android SDK, platform 37)
- iOS: macOS üzerinde Xcode ve bir Apple Developer hesabı

## Geliştirme

```bash
cd mobile
npm install
npm test                 # yapılandırma testi
npx cap sync             # yapılandırma/eklenti değişikliklerini yerel projelere aktarır
npm run android          # Android Studio'da açar
npm run ios              # Xcode'da açar (yalnızca macOS)
npm run build:android    # komut satırından debug APK: android/app/build/outputs/apk/debug/
```

İkon ya da açılış ekranı değişirse `mobile/assets/` altındaki görselleri güncelleyip
şunu çalıştırın:

```bash
npx capacitor-assets generate --android --ios \
  --iconBackgroundColor '#071017' --iconBackgroundColorDark '#071017' \
  --splashBackgroundColor '#071017' --splashBackgroundColorDark '#071017'
```

## Mağazaya çıkış

**Google Play**

1. Bir yükleme anahtarı (keystore) oluşturun. Anahtarı ve şifrelerini **repoya koymayın**.
2. Android Studio'da *Build → Generate Signed App Bundle* ile `.aab` üretin.
3. Play Console'da uygulamayı `com.futbolradar.app` kimliğiyle oluşturup paketi yükleyin;
   gizlilik politikası adresi olarak https://futbolradar.com/gizlilik.html kullanılabilir.

**App Store**

1. Xcode'da *Signing & Capabilities* altında ekibinizi seçin; paket kimliği `com.futbolradar.app`.
2. *Product → Archive* ile arşivleyip App Store Connect'e yükleyin.
3. Apple, yalnızca bir web sitesini saran uygulamaları "asgari işlev" kuralı (Yönerge 4.2)
   gereği reddedebilir. iOS başvurusundan önce yerel bildirimler gibi uygulamaya özgü en az
   bir özellik eklemek önerilir (bkz. sonraki adımlar).

## Sonraki adımlar

- Yerel anlık bildirimler (`@capacitor/push-notifications` + Firebase Cloud Messaging / APNs),
  sitedeki maç bildirimi altyapısına (`match-notifications-core.js`) bağlanarak
- Derin bağlantılar: paylaşılan futbolradar.com linklerinin uygulamada açılması (Android App Links / iOS Universal Links)
- Mağaza görselleri ve açıklama metinleri
