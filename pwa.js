/**
 * FUTBOLRADAR PWA DENETLEYİCİSİ.
 *
 * Sitede tek bir yerde yaşayan dört sorumluluk:
 *   1. Service worker kaydı (`/sw.js`).
 *   2. "Ana ekrana ekle" bandı — etkileşim sonrası (2. sayfa, %40 kaydırma
 *      ya da 25 sn), kapatılırsa 14 gün sessiz.
 *      Android/masaüstü Chrome `beforeinstallprompt` olayını kullanır;
 *      iOS Safari bu olayı hiç ateşlemediği için ayrı, adım adım bir
 *      talimat kartı gösterir (bkz. `showIosInstallCard`).
 *   3. Favori takım seçimi — service worker'a hangi sayfaların önbelleğe
 *      alınacağını söyler (bildirim açmaz).
 *   4. Maç bazlı push aboneliği (`window.FutbolRadarMatchPush`) — yalnızca
 *      favoriye alınıp 🔔 ile bildirimi açılan maçlar. VAPID genel anahtarı
 *      sayfaya gömülmez; `/api/match-push` GET yanıtından alınır.
 *
 * iOS KURALI: Web Push, Safari'de yalnızca sayfa ana ekrana eklenip
 * (`display-mode: standalone`) açıldıktan SONRA çalışır. Bu yüzden iOS'ta
 * hem genel bandın hem de push aboneliği denemesinin ilk durağı her zaman
 * kurulum talimatıdır — bildirim izni hiç istenmeden önce.
 */
(function () {
  "use strict";

  var LS_BANNER_SHOWN = "fr_pwa_banner_shown";
  var LS_FAVORITE_TEAM = "fr_favorite_team";
  var LS_PUSH_SUBSCRIBED_TEAM = "fr_push_subscribed_team";
  // Maç bazlı telefon bildirimi: { kartKimliği: { ids, href, expiresAt } } — bu cihazda
  // hem favoride (★) hem bildirimi açık (🔔) olan maçlar.
  var LS_MATCH_PUSH = "futbolradar:match-push:v1";
  var IOS_NOTE = "iPhone/iPad'de bildirimler yalnızca siteyi Safari'de Paylaş → \"Ana Ekrana Ekle\" ile ekleyip oradan açınca çalışır.";
  
  var TEAMS_WITH_DEDICATED_PAGES = ["besiktas", "fenerbahce", "galatasaray", "trabzonspor"];

  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  }

  function isIos() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent || "") && !window.MSStream;
  }

  function readLocal(key) {
    try { return window.localStorage.getItem(key) || ""; } catch (error) { return ""; }
  }

  function writeLocal(key, value) {
    try { window.localStorage.setItem(key, value); } catch (error) { /* gizli sekme vb. */ }
  }

  function favoriteTeamPaths(slug) {
    if (TEAMS_WITH_DEDICATED_PAGES.indexOf(slug) !== -1) {
      return ["/" + slug + "-maclari.html", "/" + slug + "-puan-durumu.html", "/" + slug + "-form-durumu.html"];
    }
    // 18 Süper Lig takımından 14'ünün özel bir sayfası yok; en yakın karşılık
    // genel takım ve puan durumu sayfalarıdır.
    return ["/takimlar.html", "/puan-durumu.html"];
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(function () { /* çevrimdışı destek olmadan devam */ });
  }

  // ---------------------------------------------------------------------
  // Stil (tek seferlik enjeksiyon, page.css'e dokunmaz)
  // ---------------------------------------------------------------------

  function injectStyles() {
    if (document.getElementById("fr-pwa-style")) return;
    var style = document.createElement("style");
    style.id = "fr-pwa-style";
    style.textContent =
      ".fr-pwa-toast{position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;background:#0b1520;color:#fff;" +
      "border-radius:12px;padding:14px 16px;box-shadow:0 8px 24px rgba(0,0,0,.35);font:14px/1.45 -apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;" +
      "display:flex;gap:12px;align-items:flex-start;max-width:420px;margin:0 auto}" +
      ".fr-pwa-toast p{margin:0 0 4px}" +
      ".fr-pwa-toast>div{flex:1;min-width:0}" +
      ".fr-pwa-toast button{border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer;white-space:nowrap}" +
      ".fr-pwa-primary{background:#0b8f5a;color:#fff;margin-top:8px}" +
      ".fr-pwa-dismiss{background:transparent;color:#9fb0c0;padding:4px 6px !important;font-size:16px;line-height:1}" +
      ".fr-pwa-steps{margin:6px 0 0;padding-left:18px}" +
      ".fr-pwa-note{color:#9fb0c0;font-size:12px;margin:8px 0 0}" +
      ".fr-pwa-fab{position:fixed;right:16px;bottom:16px;z-index:9998;width:52px;height:52px;border-radius:50%;" +
      "clip-path:circle(50%);background:#0b8f5a;color:#fff;border:0;font-size:22px;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer}" +
      ".fr-pwa-panel{position:fixed;right:16px;bottom:78px;z-index:9998;background:#101b26;color:#fff;border-radius:14px;" +
      "padding:16px;width:min(260px,calc(100vw - 32px));box-shadow:0 12px 32px rgba(0,0,0,.4);font:14px/1.4 -apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif}" +
      ".fr-pwa-panel select{width:100%;padding:8px;border-radius:8px;margin:8px 0;background:#1a2732;color:#fff;border:1px solid #2c3e4f}" +
      ".fr-pwa-panel button{width:100%;border:0;border-radius:8px;padding:9px;background:#0b8f5a;color:#fff;font-weight:600;cursor:pointer}" +
      ".fr-pwa-panel .fr-pwa-unsubscribe{background:transparent;color:#e57373;margin-top:6px}" +
      ".fr-pwa-fab,.fr-pwa-panel{z-index:65}.fr-pwa-panel{max-height:calc(100dvh - 170px);overflow:auto}" +
      "@media(max-width:900px){.fr-pwa-fab{bottom:calc(76px + env(safe-area-inset-bottom))}.fr-pwa-panel{bottom:calc(136px + env(safe-area-inset-bottom))}.fr-pwa-toast{bottom:calc(76px + env(safe-area-inset-bottom))}}";
    document.head.appendChild(style);
  }

  function showToast(innerHtml, buttons) {
    injectStyles();
    var toast = document.createElement("div");
    toast.className = "fr-pwa-toast";
    toast.innerHTML = innerHtml;
    document.body.appendChild(toast);
    buttons.forEach(function (entry) {
      var el = toast.querySelector(entry.selector);
      if (el) el.addEventListener("click", entry.onClick);
    });
    return toast;
  }

  // ---------------------------------------------------------------------
  // "Ana ekrana ekle" bandı
  // ---------------------------------------------------------------------
  //
  // UX / GOOGLE KURALLARI: sayfa açılır açılmaz içeriği örten bir pencere
  // (intrusive interstitial) YOK. Bant yalnızca kullanıcı siteyle gerçekten
  // ilgilendikten sonra (ikinci sayfa görüntüleme, sayfanın %40'ını kaydırma
  // ya da 25 sn) altta, içeriği örtmeyen ince bir şerit olarak çıkar. Kapatılınca
  // 14 gün boyunca tekrar gösterilmez; kurulum yapılırsa bir daha hiç çıkmaz.

  var LS_BANNER_DISMISSED_AT = "fr_pwa_banner_dismissed_at";
  var LS_PAGEVIEWS = "fr_pwa_pageviews";
  var LS_INSTALLED = "fr_pwa_installed";
  var DISMISS_DAYS = 14;
  var ENGAGEMENT_FALLBACK_MS = 25000;

  var deferredPrompt = null;
  var engagementElapsed = false;
  var activeBanner = null;

  function dismissedRecently(key) {
    var at = Number(readLocal(key) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86400000;
  }

  function bannerAlreadyShown() {
    // Eski sürüm "bir kere gösterildi" bayrağını yazıyordu; onu da bir kapatma
    // sayıp 14 günlük sayacı bugünden başlatıyoruz (kullanıcının seçimine saygı).
    if (readLocal(LS_BANNER_SHOWN) === "1" && !readLocal(LS_BANNER_DISMISSED_AT)) {
      writeLocal(LS_BANNER_DISMISSED_AT, String(Date.now()));
    }
    return readLocal(LS_INSTALLED) === "1" || dismissedRecently(LS_BANNER_DISMISSED_AT);
  }

  function markBannerShown() {
    /* Gösterim artık kalıcı bir yasak yazmaz; yalnızca kapatma sayılır. */
  }

  function dismissBanner(toast) {
    writeLocal(LS_BANNER_DISMISSED_AT, String(Date.now()));
    if (toast) toast.remove();
    activeBanner = null;
  }

  function showGenericInstallBanner() {
    var toast = showToast(
      "<div><p><strong>FutbolRadar uygulamasını yükle</strong></p><p>Canlı skorlar tek dokunuşla; favori takımının maç başı, gol ve devre arası bildirimleri.</p>" +
      '<button class="fr-pwa-primary" data-action="install">Ana ekrana ekle</button></div>' +
      '<button class="fr-pwa-dismiss" data-action="dismiss" aria-label="Kapat">✕</button>',
      [
        {
          selector: '[data-action="install"]',
          onClick: function () {
            toast.remove();
            activeBanner = null;
            if (deferredPrompt) {
              deferredPrompt.prompt();
              deferredPrompt.userChoice.then(function (choice) {
                if (choice && choice.outcome === "accepted") writeLocal(LS_INSTALLED, "1");
                else writeLocal(LS_BANNER_DISMISSED_AT, String(Date.now()));
              }).finally(function () { deferredPrompt = null; });
            }
          }
        },
        { selector: '[data-action="dismiss"]', onClick: function () { dismissBanner(toast); } }
      ]
    );
    toast.setAttribute("role", "dialog");
    toast.setAttribute("aria-label", "Uygulamayı yükle");
    activeBanner = toast;
  }

  /**
   * iOS Safari `beforeinstallprompt` ateşlemez; bu kart onun yerine geçer.
   * İki ayrı bağlamdan çağrılır: etkileşim sonrası genel bant VE bir
   * kullanıcı henüz ana ekrana eklemeden bildirim açmaya çalıştığında
   * (bkz. `enableMatchPush`).
   */
  function showIosInstallCard() {
    var toast = showToast(
      "<div><p><strong>FutbolRadar'ı ana ekrana ekle</strong></p>" +
      '<ol class="fr-pwa-steps">' +
      "<li>Safari'de alttaki paylaş simgesine (kare ve yukarı ok) dokun</li>" +
      '<li>"Ana Ekrana Ekle" seçeneğini seç</li>' +
      '<li>Sağ üstten "Ekle"ye dokun</li>' +
      "</ol>" +
      '<p class="fr-pwa-note">Maç bildirimleri (gol, kırmızı kart, penaltı) iPhone\'da (iOS 16.4+) yalnızca ana ekrana eklendikten sonra çalışır.</p></div>' +
      '<button class="fr-pwa-dismiss" data-action="dismiss" aria-label="Kapat">✕</button>',
      [{ selector: '[data-action="dismiss"]', onClick: function () { dismissBanner(toast); } }]
    );
    toast.setAttribute("role", "dialog");
    toast.setAttribute("aria-label", "Ana ekrana ekleme adımları");
    activeBanner = toast;
    return toast;
  }

  function maybeShowEngagementBanner() {
    if (activeBanner || bannerAlreadyShown() || isStandalone() || !engagementElapsed) return;
    if (isIos()) {
      showIosInstallCard();
    } else if (deferredPrompt) {
      showGenericInstallBanner();
    }
    // Ne iOS ne de hazır bir `beforeinstallprompt` varsa hiçbir şey
    // gösterilmez; hak sonraki bir sayfa görüntülemesinde hâlâ kullanılabilir.
  }

  function markEngaged() {
    if (engagementElapsed) return;
    engagementElapsed = true;
    maybeShowEngagementBanner();
  }

  function armInstallBanner() {
    window.addEventListener("appinstalled", function () {
      writeLocal(LS_INSTALLED, "1");
      if (activeBanner) activeBanner.remove();
      activeBanner = null;
    });
    if (isStandalone()) {
      writeLocal(LS_INSTALLED, "1");
      return;
    }

    var views = Number(readLocal(LS_PAGEVIEWS) || 0) + 1;
    writeLocal(LS_PAGEVIEWS, String(views));

    window.addEventListener("beforeinstallprompt", function (event) {
      if (bannerAlreadyShown()) return;
      event.preventDefault();
      deferredPrompt = event;
      maybeShowEngagementBanner();
    });

    if (views >= 2) {
      // İkinci sayfa: kısa bir gecikmeyle (içerik önce görünsün).
      window.setTimeout(markEngaged, 4000);
    }
    window.addEventListener("scroll", function onScroll() {
      var doc = document.documentElement;
      var max = (doc.scrollHeight || 0) - window.innerHeight;
      if (max > 0 && window.scrollY / max >= 0.4) {
        window.removeEventListener("scroll", onScroll);
        markEngaged();
      }
    }, { passive: true });
    window.setTimeout(markEngaged, ENGAGEMENT_FALLBACK_MS);
  }

  // ---------------------------------------------------------------------
  // MAÇ BAZLI TELEFON BİLDİRİMİ (Web Push)
  //
  // KURAL: bildirim YALNIZCA okurun favoriye aldığı (★) VE bildirimini açtığı
  // (🔔) maçlardan gelir. 🔔 açılınca maç favoriye de eklenir; ★ kaldırılınca
  // ya da 🔔 kapatılınca o maçın sunucudaki aboneliği silinir. Maç bitince
  // sunucu aboneliği kendisi siler. Takım bazlı telefon bildirimi yoktur.
  //
  // Bu modül her sayfada yüklü (pwa.js), böylece favori "Takip Ettiklerim"
  // sayfasında kaldırılsa da sunucudaki abonelik düşer.
  // ---------------------------------------------------------------------

  var EN_PAGE = (document.documentElement.lang || "").toLowerCase().indexOf("en") === 0;
  function t(trText, enText) { return EN_PAGE ? enText : trText; }

  function urlBase64ToUint8Array(base64) {
    var padding = "=".repeat((4 - (base64.length % 4)) % 4);
    var normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = window.atob(normalized);
    var output = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
    return output;
  }

  function sameKey(buffer, key) {
    if (!buffer) return false;
    var a = new Uint8Array(buffer);
    var b = urlBase64ToUint8Array(key);
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  function pushSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined";
  }

  function readPushState() {
    try {
      var raw = JSON.parse(readLocal(LS_MATCH_PUSH) || "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch (error) { return {}; }
  }

  function writePushState(state) {
    writeLocal(LS_MATCH_PUSH, JSON.stringify(state));
    try { document.dispatchEvent(new CustomEvent("futbolradar:match-push-change", { detail: { matchIds: Object.keys(state) } })); } catch (error) { /* eski tarayıcı */ }
  }

  /** Sunucu hazır mı (VAPID ortam değişkeni + abonelik deposu)? Genel anahtar buradan gelir. */
  var serverStatusPromise = null;
  function pushServerStatus() {
    if (!serverStatusPromise) {
      serverStatusPromise = fetch("/api/match-push", { headers: { Accept: "application/json" } })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (json) {
          var data = json && json.data;
          return { configured: Boolean(data && data.configured && data.publicKey), publicKey: (data && data.publicKey) || "" };
        })
        .catch(function () { serverStatusPromise = null; return { configured: false, publicKey: "" }; });
    }
    return serverStatusPromise;
  }

  function serviceWorkerRegistration() {
    return navigator.serviceWorker.getRegistration("/").then(function (registration) {
      return registration || navigator.serviceWorker.register("/sw.js");
    }).then(function () { return navigator.serviceWorker.ready; });
  }

  /** Mevcut tarayıcı aboneliğini yeniden kullan; anahtar değişmişse yenisini aç. */
  function ensureSubscription(registration, key) {
    return registration.pushManager.getSubscription().then(function (existing) {
      if (existing && sameKey(existing.options && existing.options.applicationServerKey, key)) return existing;
      var drop = existing ? existing.unsubscribe().catch(function () { return false; }) : Promise.resolve(false);
      return drop.then(function () {
        return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
      });
    });
  }

  function currentSubscription() {
    if (!pushSupported()) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration("/").then(function (registration) {
      return registration ? registration.pushManager.getSubscription() : null;
    }).catch(function () { return null; });
  }

  function sendJson(method, body) {
    return fetch("/api/match-push", { method: method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }

  function favoritesStore() { return window.FutbolRadarFavorites || null; }

  function cleanIds(record) {
    var ids = [String(record && record.id || "")].concat(Array.isArray(record && record.aliases) ? record.aliases.map(String) : []);
    return ids.filter(function (id, index) { return id && ids.indexOf(id) === index; }).slice(0, 10);
  }

  /**
   * 🔔 açıldı: maçı favoriye ekle, izin iste, aboneliği sunucuya yaz.
   * Kullanıcı tıklamasının içinde ÇAĞRILMALI (izin penceresi ancak öyle açılır).
   * Dönüş: Promise<{ ok, reason }>.
   */
  function enableMatchPush(record) {
    var id = String(record && record.id || "");
    if (!id) return Promise.resolve({ ok: false, reason: "invalid" });
    var store = favoritesStore();
    if (store && !store.hasMatch(id)) {
      store.toggleMatch({ id: id, home: record.homeTeam, away: record.awayTeam, href: record.href });
    }
    if (isIos() && !isStandalone()) {
      if (!activeBanner) showIosInstallCard();
      return Promise.resolve({ ok: false, reason: "ios-install" });
    }
    if (!pushSupported()) return Promise.resolve({ ok: false, reason: "unsupported" });
    var permission = Notification.permission === "granted" ? Promise.resolve("granted") : Notification.requestPermission();
    return Promise.all([permission, pushServerStatus()]).then(function (results) {
      if (results[0] !== "granted") return { ok: false, reason: "denied" };
      var status = results[1];
      if (!status.configured) return { ok: false, reason: "unavailable" };
      return serviceWorkerRegistration()
        .then(function (registration) { return ensureSubscription(registration, status.publicKey); })
        .then(function (subscription) {
          return sendJson("POST", { subscription: subscription.toJSON(), matchIds: cleanIds(record), href: record.href || location.pathname });
        })
        .then(function (response) {
          return response.json().catch(function () { return null; }).then(function (json) {
            if (!response.ok) {
              var code = json && json.error && json.error.code;
              return { ok: false, reason: code === "MATCH_OVER" ? "over" : (code === "MATCH_UNKNOWN" ? "unknown" : "failed") };
            }
            // Bu arada favoriden çıkarıldıysa (yarış) aboneliği hemen geri al.
            if (store && !store.hasMatch(id)) { disableMatchPush(id, cleanIds(record)); return { ok: false, reason: "not-favourite" }; }
            var state = readPushState();
            state[id] = { ids: cleanIds(record), href: record.href || "", expiresAt: (json && json.data && json.data.expiresAt) || null };
            writePushState(state);
            return { ok: true };
          });
        });
    }).catch(function () { return { ok: false, reason: "failed" }; });
  }

  /** 🔔 kapandı ya da ★ kaldırıldı: bu maçın telefon bildirimi durur. */
  function disableMatchPush(id, ids) {
    id = String(id || "");
    var state = readPushState();
    var entry = state[id];
    if (entry) { delete state[id]; writePushState(state); }
    var matchIds = (entry && entry.ids) || ids || [id];
    return currentSubscription().then(function (subscription) {
      if (!subscription) return true;
      return sendJson("DELETE", { endpoint: subscription.endpoint, matchIds: matchIds }).then(function (response) { return response.ok; });
    }).catch(function () { return false; });
  }

  function isMatchPushOn(id) {
    return Object.prototype.hasOwnProperty.call(readPushState(), String(id || ""));
  }

  /** Favori listesinden düşen maçların aboneliğini sil (başka sayfa/sekme dahil). */
  function dropUnfavourited(matches) {
    var favourites = {};
    (matches || []).forEach(function (m) { if (m && m.id) favourites[String(m.id)] = true; });
    Object.keys(readPushState()).forEach(function (id) { if (!favourites[id]) disableMatchPush(id); });
  }

  /**
   * Açılışta eşitleme: süresi geçen maçlar yerelden düşer; sunucudaki liste
   * bu cihazın gerçek durumuna indirilir (PUT keep). Eski takım bazlı abonelik
   * kaydı varsa sunucudan silinir — takım bazlı telefon bildirimi artık yok.
   */
  function reconcileMatchPush() {
    var state = readPushState();
    var changed = false;
    var now = Date.now();
    var store = favoritesStore();
    var favourites = store ? store.getState().matches.map(function (m) { return String(m.id); }) : null;
    Object.keys(state).forEach(function (id) {
      var expires = Date.parse(state[id] && state[id].expiresAt || "");
      if ((Number.isFinite(expires) && expires < now) || (favourites && favourites.indexOf(id) < 0)) { delete state[id]; changed = true; }
    });
    if (changed) writePushState(state);
    var legacyTeam = readLocal(LS_PUSH_SUBSCRIBED_TEAM);
    if (!legacyTeam && !Object.keys(state).length && (typeof Notification === "undefined" || Notification.permission !== "granted")) return;
    currentSubscription().then(function (subscription) {
      if (!subscription) return;
      if (legacyTeam) {
        fetch("/api/push-subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) })
          .then(function (response) { if (response.ok) writeLocal(LS_PUSH_SUBSCRIBED_TEAM, ""); }).catch(function () {});
      }
      var keep = Object.keys(state).map(function (id) { return { matchIds: state[id].ids || [id] }; });
      sendJson("PUT", { endpoint: subscription.endpoint, keep: keep }).catch(function () {});
    });
  }

  window.FutbolRadarMatchPush = {
    enable: enableMatchPush,
    disable: disableMatchPush,
    isOn: isMatchPushOn,
    supported: pushSupported,
    needsHomeScreen: function () { return isIos() && !isStandalone(); },
    isIos: isIos,
    IOS_NOTE: t("iPhone'da bildirim yalnızca siteyi ana ekrana ekleyince çalışır.", "On iPhone, notifications only work after adding the site to the Home Screen.")
  };

  function notifyServiceWorkerOfFavoriteTeam(slug) {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(function (registration) {
      if (registration.active) {
        registration.active.postMessage({ type: "SET_FAVORITE_TEAM", slug: slug, paths: favoriteTeamPaths(slug) });
      }
    }).catch(function () { /* SW hiç kaydolamadıysa favori sayfa önbelleklemesi sessizce atlanır */ });
  }

  function setPanelNote(panel, text) {
    var note = panel.querySelector(".fr-pwa-note");
    if (note) note.textContent = text;
  }

  function loadTeams() {
    return fetch("/data/teams.json", { headers: { Accept: "application/json" } })
      .then(function (response) { return response.ok ? response.json() : []; })
      .catch(function () { return []; });
  }

  function buildFavoritePanel(teams) {
    injectStyles();
    var panel = document.createElement("div");
    panel.className = "fr-pwa-panel";

    var currentFavorite = readLocal(LS_FAVORITE_TEAM);
    var options = teams.map(function (team) {
      var selected = team.id === currentFavorite ? " selected" : "";
      return '<option value="' + team.id + '"' + selected + ">" + team.name + "</option>";
    }).join("");

    // Takım seçimi yalnızca sayfa kişiselleştirmesi ve çevrimdışı önbellek
    // içindir. TELEFON BİLDİRİMİ TAKIM BAZLI DEĞİL: yalnızca favoriye alınıp
    // bildirimi açılan maçlardan gelir.
    panel.innerHTML =
      "<strong>Favori Takımın</strong>" +
      "<select>" + options + "</select>" +
      '<button type="button" data-action="save">Kaydet</button>' +
      '<p class="fr-pwa-note" role="status">Telefon bildirimi maç bazlıdır: maçı ★ Favori\'ye ekle, yanındaki 🔔 ile bildirimini aç. Gol, kırmızı kart ve penaltıda bildirim gelir.</p>' +
      '<p class="fr-pwa-note">' + IOS_NOTE + "</p>";

    var select = panel.querySelector("select");
    panel.querySelector('[data-action="save"]').addEventListener("click", function () {
      var slug = select.value;
      if (!slug) return;
      writeLocal(LS_FAVORITE_TEAM, slug);
      // Ana sayfa kutusu ve "Takip Ettiklerim" aynı seçimi görsün (tek favori deposu).
      if (window.FutbolRadarFavorites) window.FutbolRadarFavorites.setPrimaryTeam(slug);
      notifyServiceWorkerOfFavoriteTeam(slug);
      setPanelNote(panel, "Favori takım kaydedildi.");
    });

    return panel;
  }

  function setupFavoriteTeamWidget() {
    injectStyles();
    var en = document.documentElement.lang.indexOf("en") === 0;
    var fab = document.createElement("button");
    fab.type = "button";
    fab.className = "fr-pwa-fab";
    fab.setAttribute("aria-label", en ? "Favourite team and notifications" : "Favori takım ve bildirimler");
    fab.setAttribute("aria-expanded", "false");
    fab.setAttribute("aria-controls", "fr-favourite-panel");
    fab.textContent = "★";
    document.body.appendChild(fab);

    var openPanel = null;
    function closePanel(restoreFocus) {
      if (openPanel) openPanel.remove();
      openPanel = null;
      fab.setAttribute("aria-expanded", "false");
      if (restoreFocus) fab.focus();
    }
    fab.addEventListener("click", function () {
      if (openPanel) {
        closePanel(true);
        return;
      }
      var pending = document.createElement("div");
      pending.className = "fr-pwa-panel";
      pending.id = "fr-favourite-panel";
      pending.setAttribute("role", "status");
      pending.textContent = en ? "Loading teams…" : "Takımlar yükleniyor…";
      openPanel = pending;
      document.body.appendChild(pending);
      fab.setAttribute("aria-expanded", "true");
      loadTeams().then(function (teams) {
        if (openPanel !== pending) return;
        if (!Array.isArray(teams) || !teams.length) {
          pending.textContent = en ? "Teams could not be loaded. Close and try again." : "Takımlar yüklenemedi. Kapatıp yeniden deneyin.";
          return;
        }
        openPanel = buildFavoritePanel(teams);
        openPanel.id = "fr-favourite-panel";
        openPanel.setAttribute("role", "region");
        openPanel.setAttribute("aria-label", fab.getAttribute("aria-label"));
        pending.replaceWith(openPanel);
        openPanel.querySelector("select").setAttribute("aria-label", en ? "Favourite team" : "Favori takım");
        openPanel.querySelector("select").focus();
      });
    });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape" && openPanel) closePanel(true); });
    document.addEventListener("click", function (event) { if (openPanel && !fab.contains(event.target) && !openPanel.contains(event.target)) closePanel(false); });

    var existingFavorite = readLocal(LS_FAVORITE_TEAM);
    if (existingFavorite) notifyServiceWorkerOfFavoriteTeam(existingFavorite);
  }

  function watchFavorites() {
    // ★ kaldırılan maçın telefon bildirimi durur (bu sekme ya da başka sekme).
    document.addEventListener("futbolradar:favorites-change", function (event) {
      var state = event.detail || {};
      if (Array.isArray(state.matches)) dropUnfavourited(state.matches);
    });
  }

  /**
   * BİLDİRİM TANITIM KUTUSU — yalnız ana sayfada (TR ve EN), yalnız sunucu
   * bildirimleri gerçekten açıkken (VAPID anahtarı + depo hazır) ve tarayıcı
   * destekliyorsa görünür. Kapatılınca bu tarayıcıda bir daha çıkmaz. Kutu
   * bir şey açmaz: okuru maç kartındaki "☆ Takibe Al" düğmesine yönlendirir.
   */
  var LS_PUSH_PROMO_DISMISSED = "futbolradar:push-promo-dismissed:v1";
  function isHomePage() {
    var path = location.pathname.replace(/index\.html$/, "");
    return path === "/" || path === "/en/" || path === "/en";
  }
  function showPushPromo() {
    if (!isHomePage() || readLocal(LS_PUSH_PROMO_DISMISSED) === "1") return;
    if (!pushSupported() && !isIos()) return;
    var enList = document.querySelector("[data-match-list='today-matches']");
    var anchor = document.getElementById("bugunun-maclari-preview") ||
      document.querySelector("[data-api-section='today-matches']") ||
      (enList && enList.closest("section"));
    if (!anchor || document.querySelector("[data-push-promo]")) return;
    pushServerStatus().then(function (status) {
      if (!status || !status.configured || document.querySelector("[data-push-promo]")) return;
      var box = document.createElement("aside");
      box.className = "push-promo";
      box.setAttribute("data-push-promo", "");
      box.setAttribute("aria-label", t("Maç bildirimleri", "Match notifications"));
      box.innerHTML =
        '<span class="push-promo__icon" aria-hidden="true">🔔</span>' +
        '<div class="push-promo__text"><strong>' + t("Maçını takibe al, golü kaçırma", "Follow your match, never miss a goal") + "</strong>" +
        "<p>" + t("Maç kartındaki ☆ Takibe Al düğmesine bas; gol, kırmızı kart ve penaltı anında telefonuna gelsin.",
          "Tap ☆ Follow on a match card and goals, red cards and penalties land on your phone instantly.") +
        (isIos() && !isStandalone() ? " " + t("iPhone'da önce siteyi ana ekrana ekle.", "On iPhone, add the site to your Home Screen first.") : "") +
        "</p></div>" +
        '<button type="button" class="push-promo__close" aria-label="' + t("Kapat", "Close") + '">×</button>';
      box.querySelector(".push-promo__close").addEventListener("click", function () {
        writeLocal(LS_PUSH_PROMO_DISMISSED, "1");
        (box.parentNode && box.parentNode.classList.contains("push-promo-wrap") ? box.parentNode : box).remove();
      });
      // Bölümün içi canlı yenilemede yeniden çiziliyor; kutu bu yüzden
      // bölümün hemen önüne, kendi kapsayıcısında durur.
      var wrap = document.createElement("div");
      wrap.className = "container push-promo-wrap";
      wrap.appendChild(box);
      anchor.parentNode.insertBefore(wrap, anchor);
    });
  }

  function boot() {
    watchFavorites();
    registerServiceWorker();
    reconcileMatchPush();
    armInstallBanner();
    setupFavoriteTeamWidget();
    showPushPromo();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
