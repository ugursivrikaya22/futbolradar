/*
 * Birleşik paylaşım çubuğu (X, WhatsApp, Telegram, Facebook, Linki kopyala).
 *
 * Statik HTML bağlantıları sunucuda doğru adresle basılır; bu dosya yalnızca
 * iyileştirir:
 *  - Paylaşım metnini tıklama anında yeniden kurar. Maç canlıysa
 *    "Ev 1-0 Dep (dk 34') – canlı takip futbolradar'da", değilse sayfa
 *    başlığı. Metnin sonuna sayfanın kanonik adresi eklenir.
 *  - Dokunmatik cihazda tarayıcı `navigator.share` sunuyorsa tek "Paylaş"
 *    düğmesi telefonun kendi menüsünü açar; destek yoksa ya da paylaşım
 *    başarısızsa platform düğmeleri görünür.
 *  - "Linki kopyala" panoya yazar; pano yoksa seçili metin alanı açılır.
 *
 * Canlı skor kartları da (`[data-share-card]`) aynı çubuğu kullanır: kart
 * kendi maç adresini, takım adlarını, skorunu ve dakikasını veri
 * özniteliklerinde taşır.
 */
(function () {
  "use strict";

  var EN = (document.documentElement.lang || "").toLowerCase().indexOf("en") === 0;
  var T = EN ? {
    live: "follow live on futbolradar",
    halftime: "HT",
    minute: "",
    copied: "Link copied.",
    copyFailed: "Could not copy automatically. Select the link below and copy it.",
    native: "Share"
  } : {
    live: "canlı takip futbolradar'da",
    halftime: "Devre arası",
    minute: "dk ",
    copied: "Bağlantı kopyalandı.",
    copyFailed: "Otomatik kopyalanamadı. Aşağıdaki bağlantıyı seçip kopyalayın.",
    native: "Paylaş"
  };

  function clean(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function canonicalUrl() {
    var link = document.querySelector('link[rel="canonical"]');
    var href = link && link.getAttribute("href");
    try {
      return new URL(href || window.location.href, window.location.href).href;
    } catch (error) {
      return window.location.href;
    }
  }

  function pageTitle() {
    var og = document.querySelector('meta[property="og:title"]');
    return clean((og && og.getAttribute("content")) || document.title);
  }

  /** Maç sayfasının o anki canlı durumu; canlı değilse null. */
  function liveStateFromMatchPage() {
    var root = document.querySelector("[data-msp-state]");
    if (!root) return null;
    var state = root.getAttribute("data-msp-state");
    if (state !== "live") return null;
    var home = clean(root.getAttribute("data-msp-home"));
    var away = clean(root.getAttribute("data-msp-away"));
    var homeLabel = root.querySelector(".msp-team.is-home .msp-team-name");
    var awayLabel = root.querySelector(".msp-team.is-away .msp-team-name");
    if (homeLabel && clean(homeLabel.textContent)) home = clean(homeLabel.textContent);
    if (awayLabel && clean(awayLabel.textContent)) away = clean(awayLabel.textContent);
    var hs = root.querySelector("[data-msp-score-home]");
    var as = root.querySelector("[data-msp-score-away]");
    var minuteEl = root.querySelector("[data-msp-minute]");
    var statusEl = root.querySelector("[data-msp-status]");
    var minute = minuteEl && !minuteEl.hidden ? clean(minuteEl.textContent).replace(/'$/, "") : "";
    var halftime = !minute && statusEl && /devre|half/i.test(statusEl.textContent || "");
    if (!home || !away || !hs || !as) return null;
    return { home: home, away: away, hs: clean(hs.textContent), as: clean(as.textContent), minute: minute, halftime: halftime };
  }

  function liveStateFromCard(card) {
    if (!card || card.getAttribute("data-share-live") !== "1") return null;
    var home = clean(card.getAttribute("data-share-home"));
    var away = clean(card.getAttribute("data-share-away"));
    var hs = clean(card.getAttribute("data-share-hs"));
    var as = clean(card.getAttribute("data-share-as"));
    if (!home || !away || hs === "" || as === "") return null;
    var minute = clean(card.getAttribute("data-share-minute")).replace(/'$/, "");
    return { home: home, away: away, hs: hs, as: as, minute: minute, halftime: card.getAttribute("data-share-halftime") === "1" };
  }

  function liveText(s) {
    var clock = s.minute ? " (" + T.minute + s.minute + "')" : s.halftime ? " (" + T.halftime + ")" : "";
    return s.home + " " + s.hs + "-" + s.as + " " + s.away + clock + " – " + T.live;
  }

  /** Çubuğun paylaşacağı metin ve adres. */
  function payload(bar) {
    var card = bar.closest("[data-share-card]");
    var url = canonicalUrl();
    var title = pageTitle();
    var live = null;
    if (card) {
      var cardUrl = card.getAttribute("data-share-url");
      if (cardUrl) {
        try { url = new URL(cardUrl, window.location.href).href; } catch (error) { /* sayfa adresi kalır */ }
      }
      title = clean(card.getAttribute("data-share-title")) || title;
      live = liveStateFromCard(card);
    } else {
      live = liveStateFromMatchPage();
    }
    var text = live ? liveText(live) : title;
    return { url: url, text: text, title: title };
  }

  function enc(value) {
    return encodeURIComponent(value).replace(/[!'()*]/g, function (c) {
      return "%" + c.charCodeAt(0).toString(16).toUpperCase();
    });
  }

  function targetHref(platform, p) {
    switch (platform) {
      case "x": return "https://twitter.com/intent/tweet?text=" + enc(p.text) + "&url=" + enc(p.url);
      case "whatsapp": return "https://wa.me/?text=" + enc(p.text + " " + p.url);
      case "telegram": return "https://t.me/share/url?url=" + enc(p.url) + "&text=" + enc(p.text);
      case "facebook": return "https://www.facebook.com/sharer/sharer.php?u=" + enc(p.url);
      default: return "";
    }
  }

  function refresh(bar) {
    var p = payload(bar);
    bar.querySelectorAll("[data-share-platform]").forEach(function (a) {
      var href = targetHref(a.getAttribute("data-share-platform"), p);
      if (href) a.setAttribute("href", href);
    });
    var copy = bar.querySelector("[data-share-copy]");
    if (copy) copy.setAttribute("data-share-copy", p.url);
    var input = bar.querySelector("[data-share-fallback] input");
    if (input) input.value = p.url;
    return p;
  }

  function status(bar, message) {
    var el = bar.querySelector("[data-share-status]");
    if (el) el.textContent = message;
  }

  async function copyLink(bar) {
    var p = refresh(bar);
    var fallback = bar.querySelector("[data-share-fallback]");
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(p.url);
      if (fallback) fallback.hidden = true;
      status(bar, T.copied);
    } catch (error) {
      if (fallback) {
        fallback.hidden = false;
        var input = fallback.querySelector("input");
        if (input) { input.focus(); input.select(); }
      }
      status(bar, T.copyFailed);
    }
  }

  function prefersNative() {
    if (typeof navigator.share !== "function") return false;
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    return !!coarse || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  }

  function showButtons(bar) {
    bar.classList.remove("is-native");
    var actions = bar.querySelector("[data-share-actions]");
    if (actions) actions.hidden = false;
  }

  function enhance(bar) {
    if (bar.getAttribute("data-share-ready") === "1") return;
    bar.setAttribute("data-share-ready", "1");
    var copyButton = bar.querySelector("[data-share-copy]");
    if (copyButton) copyButton.hidden = false;
    var nativeButton = bar.querySelector("[data-share-native]");
    if (nativeButton && prefersNative()) {
      bar.classList.add("is-native");
      nativeButton.hidden = false;
      var actions = bar.querySelector("[data-share-actions]");
      if (actions) actions.hidden = true;
    }

    bar.addEventListener("pointerdown", function () { refresh(bar); }, true);
    bar.addEventListener("focusin", function () { refresh(bar); });
    bar.addEventListener("click", function (event) {
      var target = event.target.closest("[data-share-platform],[data-share-copy],[data-share-native]");
      if (!target || !bar.contains(target)) return;
      if (target.hasAttribute("data-share-copy")) {
        event.preventDefault();
        copyLink(bar);
        return;
      }
      if (target.hasAttribute("data-share-native")) {
        event.preventDefault();
        var p = refresh(bar);
        navigator.share({ title: p.title, text: p.text, url: p.url }).catch(function (error) {
          if (!error || error.name !== "AbortError") showButtons(bar);
        });
        return;
      }
      var href = targetHref(target.getAttribute("data-share-platform"), payload(bar));
      if (!href) return;
      target.setAttribute("href", href);
      event.preventDefault();
      var win = window.open(href, "_blank", "noopener,noreferrer,width=640,height=560");
      if (!win) window.location.href = href;
    });
    refresh(bar);
  }

  var ICON = {
    native: '<path fill="currentColor" d="M18 16.1c-.8 0-1.4.3-2 .8l-7.1-4.2c.1-.2.1-.5.1-.7s0-.5-.1-.7L16 7.2c.5.5 1.2.8 2 .8a3 3 0 1 0-3-3c0 .2 0 .5.1.7L8 9.8A3 3 0 1 0 8 14.2l7.1 4.2c-.1.2-.1.4-.1.6a2.9 2.9 0 1 0 3-2.9Z"/>',
    x: '<path fill="currentColor" d="M14.7 3h3.1l-6.8 7.8L19 21h-5.2l-4.1-5.3L5.2 21H2.1l7.3-8.3L2 3h5.3l3.7 4.9L14.7 3Zm-1.1 16.2h1.7L7.5 4.7H5.7l7.9 14.5Z"/>',
    whatsapp: '<path fill="currentColor" d="M12 3a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.8-1.2A8.5 8.5 0 1 0 12 3Zm4.7 12.1c-.2.6-1.1 1-1.6 1.1-.4 0-.9.2-1.5 0-.3-.1-.8-.2-1.4-.5-2.4-1-3.9-3.5-4-3.7-.1-.2-.9-1.2-.9-2.3s.6-1.6.8-1.8c.2-.2.4-.3.6-.3h.4c.2 0 .3 0 .5.4.2.4.6 1.5.6 1.6.1.1.1.3 0 .4-.1.2-.2.3-.3.4l-.2.2c-.1.1-.2.2-.1.4.2.3.7 1.1 1.5 1.8.8.7 1.5.9 1.7 1 .2.1.3.1.4 0 .2-.2.6-.6.7-.8.2-.2.3-.2.5-.1l1.3.6c.2.1.3.2.4.3.1.2 0 .6-.2.9Z"/>',
    telegram: '<path fill="currentColor" d="M21.4 3.6 2.9 10.7c-1.3.5-1.2 1.3-.2 1.6l4.7 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.4-1.5ZM9.3 13.4l8.9-5.6c.4-.3.8-.1.5.2l-7.6 6.9-.3 3.2-1.5-4.7Z"/>',
    facebook: '<path fill="currentColor" d="M14 8.5V6.2c0-.7.5-1.2 1.2-1.2H17V2h-2.2C12.1 2 10 4.1 10 6.8v1.7H8V12h2v10h4v-10h2.6l.4-3.5H14Z"/>',
    copy: '<path fill="currentColor" d="M10.6 13.4a1 1 0 0 1 0-1.4l3.4-3.4a1 1 0 1 1 1.4 1.4L12 13.4a1 1 0 0 1-1.4 0Zm-2.8 5.7a4 4 0 0 1-2.9-6.8l2.1-2.1a1 1 0 0 1 1.4 1.4l-2.1 2.1a2 2 0 1 0 2.8 2.8l2.1-2.1a1 1 0 0 1 1.4 1.4l-2.1 2.1a4 4 0 0 1-2.7 1.2Zm7.8-6.2a1 1 0 0 1-.7-1.7l2.1-2.1a2 2 0 1 0-2.8-2.8l-2.1 2.1a1 1 0 0 1-1.4-1.4l2.1-2.1a4 4 0 0 1 5.6 5.6l-2.1 2.1a1 1 0 0 1-.7.3Z"/>'
  };
  var LABEL = EN
    ? { section: "Share this match", label: "Share", x: "Share on X", whatsapp: "Share on WhatsApp", telegram: "Share on Telegram", facebook: "Share on Facebook", copy: "Copy link", fallback: "Select the link and copy it" }
    : { section: "Bu maçı paylaş", label: "Paylaş", x: "X'te paylaş", whatsapp: "WhatsApp'ta paylaş", telegram: "Telegram'da paylaş", facebook: "Facebook'ta paylaş", copy: "Linki kopyala", fallback: "Bağlantıyı seçip kopyalayın" };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function symbol(name) {
    return '<span class="column-share-symbol" aria-hidden="true"><svg class="column-share-icon" viewBox="0 0 24 24" width="18" height="18" focusable="false">' + ICON[name] + "</svg></span>";
  }

  /** Canlı skor kartı için çubuk işaretlemesi (sunucudaki blokla aynı yapı). */
  function cardBarHtml() {
    var links = ["x", "whatsapp", "telegram", "facebook"].map(function (platform) {
      return '<a class="column-share-button column-share-' + platform + '" href="#" target="_blank" rel="noopener noreferrer" data-share-platform="' + platform + '" aria-label="' + esc(LABEL[platform]) + '" title="' + esc(LABEL[platform]) + '">' + symbol(platform) + "<span>" + esc(LABEL[platform]) + "</span></a>";
    }).join("");
    return '<div class="column-share is-card" data-share-bar role="group" aria-label="' + esc(LABEL.section) + '">' +
      '<button type="button" class="column-share-button column-share-native" data-share-native hidden>' + symbol("native") + "<span>" + esc(LABEL.label) + "</span></button>" +
      '<div class="column-share-actions" data-share-actions>' + links +
      '<button type="button" class="column-share-button column-share-copy" data-share-copy="" title="' + esc(LABEL.copy) + '" aria-label="' + esc(LABEL.copy) + '">' + symbol("copy") + "<span>" + esc(LABEL.copy) + "</span></button></div>" +
      '<p class="column-share-status" data-share-status role="status" aria-live="polite"></p>' +
      '<label class="column-share-fallback" data-share-fallback hidden>' + esc(LABEL.fallback) + '<input type="text" readonly value=""></label>' +
      "</div>";
  }

  function scan(root) {
    var scope = root || document;
    scope.querySelectorAll("[data-share-card]").forEach(function (card) {
      if (card.querySelector("[data-share-bar]")) return;
      var slot = card.querySelector("[data-share-slot]");
      (slot || card).insertAdjacentHTML("beforeend", cardBarHtml());
    });
    scope.querySelectorAll("[data-share-bar]").forEach(enhance);
  }

  window.FutbolRadarShare = { scan: scan, payload: payload, liveText: liveText };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { scan(); });
  else scan();

  // Canlı kartlar sonradan çizilir; yeni çubukları iyileştir.
  if (typeof MutationObserver === "function") {
    var pending = false;
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      (window.requestAnimationFrame || setTimeout)(function () { pending = false; scan(); });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
}());
