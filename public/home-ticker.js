/* ANA SAYFA KAYAN YAZISI — istemci (bkz. docs/ticker.md).
   Bant derleme anında basılır; bu betik yalnızca (1) "Durdur/Devam" düğmesini
   bağlar, (2) sayfa açıkken süresi dolan öğeyi gizler, (3) hiç öğe kalmazsa
   bandı gizler. Ağdan veri çekmez. */
(function () {
  "use strict";
  var root = document.querySelector("[data-home-ticker]");
  if (!root) return;

  function pruneExpired() {
    var now = Date.now();
    var items = root.querySelectorAll(".home-ticker__item[data-expires]");
    for (var i = 0; i < items.length; i += 1) {
      var expires = Date.parse(items[i].getAttribute("data-expires"));
      if (isFinite(expires) && expires <= now) items[i].parentNode.removeChild(items[i]);
    }
    var first = root.querySelector(".home-ticker__group:not([aria-hidden])");
    if (!first || !first.querySelector(".home-ticker__item")) root.hidden = true;
  }

  var toggle = root.querySelector("[data-home-ticker-toggle]");
  if (toggle) {
    toggle.addEventListener("click", function () {
      var paused = !root.classList.contains("is-paused");
      root.classList.toggle("is-paused", paused);
      toggle.setAttribute("aria-pressed", paused ? "true" : "false");
      var locale = root.getAttribute("data-home-ticker-locale") || "tr";
      var labels = locale === "en"
        ? { resume: "Resume", pause: "Pause", resumeAria: "Resume the ticker", pauseAria: "Pause the ticker" }
        : { resume: "Devam", pause: "Durdur", resumeAria: "Kayan yazıyı sürdür", pauseAria: "Kayan yazıyı durdur" };
      toggle.textContent = paused ? labels.resume : labels.pause;
      toggle.setAttribute("aria-label", paused ? labels.resumeAria : labels.pauseAria);
    });
  }

  /* AYNI HABER İKİ KEZ GÖRÜNMEZ. Sunucu sonsuz döngü için grubu iki kez
     basar (betiksiz yedek). Betik çalışınca ikinci kopya kaldırılır:
       - içerik banda sığıyorsa bant durağandır;
       - sığmıyorsa tek grup sağ kenardan girip soldan tamamen çıkar, yani
         ekranda bir haber aynı anda yalnızca bir kez okunur. */
  var viewport = root.querySelector(".home-ticker__viewport");
  var track = root.querySelector(".home-ticker__track");
  var baseDuration = track ? parseFloat(getComputedStyle(track).getPropertyValue("--home-ticker-duration")) || 40 : 40;
  function layout() {
    var copies = root.querySelectorAll(".home-ticker__group[aria-hidden]");
    for (var i = 0; i < copies.length; i += 1) copies[i].parentNode.removeChild(copies[i]);
    var first = root.querySelector(".home-ticker__group:not([aria-hidden])");
    if (!viewport || !track || !first) return;
    var content = first.scrollWidth;
    var room = viewport.clientWidth;
    if (content <= room) {
      track.classList.add("is-static");
      track.classList.remove("is-single");
      return;
    }
    // Eski döngüde içerik genişliği baseDuration saniyede geçiyordu; hız korunur.
    track.style.setProperty("--home-ticker-start", room + "px");
    track.style.setProperty("--home-ticker-duration", (baseDuration * (room + content) / content).toFixed(1) + "s");
    track.classList.remove("is-static");
    track.classList.add("is-single");
  }

  pruneExpired();
  layout();
  var resizeTimer = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 150);
  });
  setInterval(function () { pruneExpired(); layout(); }, 5 * 60 * 1000);
})();
