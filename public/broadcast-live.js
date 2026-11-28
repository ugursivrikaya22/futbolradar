/*
 * YAYIN SATIRI CANLI GÜNCELLEME — "Bugün/Yarın Hangi Maç Hangi Kanalda" sayfaları.
 *
 * Statik HTML derleme anında yazılır. Yayın izleyicisi (Vercel cron, 10 dk)
 * yeni bir kanal bulduğunda `/api/broadcast-status` bunu ≤60 sn içinde döner;
 * bu betik sayfadaki `[data-broadcast-key]` satırlarının YALNIZCA metnini ve
 * durum sınıfını günceller (tasarım/işaretleme değişmez). Hata olursa hiçbir
 * şey yapmaz: statik metin olduğu gibi kalır. Kanal adı yalnızca API'den gelir.
 */
(function () {
  "use strict";
  var rows = document.querySelectorAll("[data-broadcast-key]");
  if (!rows.length || typeof fetch !== "function") return;

  function setText(row, item) {
    var slot = row.querySelector("[data-broadcast-text]");
    if (!slot) return;
    var inBox = row.classList.contains("broadcast-box-row");
    var wrap = inBox ? row.querySelector(".broadcast-box-channel") : row;
    while (slot.firstChild) slot.removeChild(slot.firstChild);
    if (item.channels && item.channels.length) {
      var label = item.channels.join(" / ");
      var unverified = item.state === "unverified";
      var plain = row.hasAttribute("data-broadcast-plain");
      if (inBox) {
        slot.appendChild(document.createTextNode(label + (unverified ? " (doğrulanmamış)" : "")));
      } else if (plain) {
        slot.appendChild(document.createTextNode("Yayın: " + label + (unverified ? " (doğrulanmamış)" : "")));
      } else {
        slot.appendChild(document.createTextNode("Yayın: "));
        var b = document.createElement("b");
        b.textContent = label;
        slot.appendChild(b);
        if (unverified) {
          var small = document.createElement("small");
          small.textContent = "(doğrulanmamış)";
          slot.appendChild(document.createTextNode(" "));
          slot.appendChild(small);
        }
      }
      row.setAttribute("data-broadcast", unverified ? "unverified" : "verified");
      if (wrap) wrap.classList.remove("is-unknown");
    } else if (item.lastChecked) {
      slot.textContent = "Yayıncı kuruluş henüz açıklamadı, son kontrol: " + item.lastChecked;
    }
  }

  fetch("/api/broadcast-status", { headers: { accept: "application/json" } })
    .then(function (response) { return response.ok ? response.json() : null; })
    .then(function (payload) {
      if (!payload || !payload.items) return;
      for (var i = 0; i < rows.length; i += 1) {
        var item = payload.items[rows[i].getAttribute("data-broadcast-key")];
        if (item) setText(rows[i], item);
      }
    })
    .catch(function () { /* statik metin kalır */ });
})();
