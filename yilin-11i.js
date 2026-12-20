/*
 * YILIN 11'İ — okur kendi 11'ini kurar (yilin-11i-2026.html, en/team-of-the-year-2026.html).
 * Veri sayfaya gömülü (#yxi-data); ağ isteği yok, oy yok. Seçim yalnızca bu
 * tarayıcıda saklanır. Saha görseli: window.FRPitch (yilin-11i-pitch.js).
 */
(function () {
  "use strict";
  var dataEl = document.getElementById("yxi-data");
  var root = document.querySelector("[data-yxi-root]");
  if (!dataEl || !root || !window.FRPitch) return;
  var D;
  try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var T = D.t;
  var PLAYERS = {};
  D.players.forEach(function (row) { PLAYERS[row[0]] = { id: row[0], name: row[1], club: row[2], line: row[3], group: row[4] }; });

  var pitchEl = root.querySelector("[data-yxi-pitch]");
  var progressEl = root.querySelector("[data-yxi-progress]");
  var buildBtn = root.querySelector("[data-yxi-build]");
  var picker = document.querySelector("[data-yxi-picker]");
  var shareDlg = document.querySelector("[data-yxi-share]");
  var searchEl = picker.querySelector("[data-yxi-search]");
  var allEl = picker.querySelector("[data-yxi-all]");
  var optionsEl = picker.querySelector("[data-yxi-options]");
  var clearBtn = picker.querySelector("[data-yxi-clear]");
  var pickerTitle = picker.querySelector("[data-yxi-picker-title]");

  var state = { formation: Object.keys(D.formations)[0], picks: {} };
  var activeSlot = null;
  var imageBlob = null;
  var imageUrl = null;

  function load() {
    try {
      var saved = JSON.parse(localStorage.getItem(D.storageKey) || "null");
      if (saved && D.formations[saved.formation]) {
        state.formation = saved.formation;
        Object.keys(saved.picks || {}).forEach(function (slot) {
          if (PLAYERS[saved.picks[slot]]) state.picks[slot] = saved.picks[slot];
        });
      }
    } catch (e) { /* depolama yoksa sorun değil */ }
  }
  function save() {
    try { localStorage.setItem(D.storageKey, JSON.stringify(state)); } catch (e) { /* yok say */ }
  }

  /** Dizilişin yuvaları: [{ key: "DF-0", line: "DF", pool: "DF" }, ...]; kaleci ilk. */
  function slots() {
    var out = [{ key: "GK-0", line: "GK", pool: "GK" }];
    D.formations[state.formation].forEach(function (row) {
      for (var i = 0; i < row[1]; i += 1) {
        out.push({ key: row[0] + "-" + i, line: row[0], pool: row[0] === "DM" || row[0] === "AM" ? "MF" : row[0] });
      }
    });
    return out;
  }
  function pruneToFormation() {
    var valid = {};
    slots().forEach(function (s) { valid[s.key] = true; });
    Object.keys(state.picks).forEach(function (k) { if (!valid[k]) delete state.picks[k]; });
  }
  function count() { return Object.keys(state.picks).length; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  function render() {
    var all = slots();
    // Sahada hücum yukarıda: çizgileri tersten diz.
    var rows = [];
    var order = ["FW", "AM", "MF", "DM", "DF", "GK"];
    order.forEach(function (line) {
      var inLine = all.filter(function (s) { return s.line === line; });
      if (inLine.length) rows.push(inLine);
    });
    pitchEl.innerHTML = rows.map(function (row) {
      return '<div class="yxi-row">' + row.map(function (s) {
        var p = PLAYERS[state.picks[s.key]];
        var label = T.linesShort[s.line];
        return '<button type="button" class="yxi-slot' + (p ? " is-filled" : "") + (s.line === "GK" ? " is-gk" : "") + '" data-slot="' + s.key + '" aria-label="' + esc(T.lines[s.line] + (p ? ": " + p.name : "")) + '">' +
          '<span class="yxi-dot" aria-hidden="true">' + (p ? esc(initials(p.name)) : "+") + "</span>" +
          '<span class="yxi-name">' + (p ? '<span class="yxi-full">' + esc(p.name) + '</span><span class="yxi-short">' + esc(shortName(p.name)) + "</span>" : esc(label)) + "</span>" +
          (p ? '<span class="yxi-club">' + esc(p.club) + "</span>" : "") +
          "</button>";
      }).join("") + "</div>";
    }).join("");
    root.querySelectorAll("[data-yxi-formation]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-yxi-formation") === state.formation ? "true" : "false");
    });
    progressEl.textContent = T.progress.replace("{n}", count());
    buildBtn.disabled = count() !== 11;
  }
  /** Dar sahada soyadı: "Abdülkerim Bardakcı" → "Bardakcı"; tek kelimelik ad olduğu gibi. */
  function shortName(name) {
    var parts = name.split(/\s+/).filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 1] : name;
  }
  function initials(name) {
    var parts = name.replace(/[^\p{L}\s'-]/gu, "").split(/\s+/).filter(Boolean);
    return ((parts[0] || "")[0] || "") + ((parts.length > 1 ? parts[parts.length - 1][0] : "") || "");
  }

  function openPicker(slotKey) {
    activeSlot = slots().filter(function (s) { return s.key === slotKey; })[0];
    if (!activeSlot) return;
    pickerTitle.textContent = T.pickTitle + " · " + T.lines[activeSlot.line];
    searchEl.value = "";
    allEl.checked = false;
    clearBtn.hidden = !state.picks[slotKey];
    renderOptions();
    if (picker.showModal) picker.showModal(); else picker.setAttribute("open", "");
    setTimeout(function () { searchEl.focus(); }, 30);
  }
  function renderOptions() {
    var q = searchEl.value.trim().toLocaleLowerCase(D.locale === "tr" ? "tr-TR" : "en");
    var used = {};
    Object.keys(state.picks).forEach(function (k) { if (k !== activeSlot.key) used[state.picks[k]] = true; });
    var list = D.players.map(function (r) { return PLAYERS[r[0]]; }).filter(function (p) {
      if (!allEl.checked && p.line !== activeSlot.pool) return false;
      if (!q) return true;
      return (p.name + " " + p.club).toLocaleLowerCase(D.locale === "tr" ? "tr-TR" : "en").indexOf(q) !== -1;
    });
    var groups = ["super-lig", "avrupa"];
    var html = groups.map(function (g) {
      var items = list.filter(function (p) { return p.group === g; });
      if (!items.length) return "";
      return '<h3 class="yxi-group">' + esc(T.groups[g]) + "</h3><ul>" + items.map(function (p) {
        var taken = used[p.id];
        var current = state.picks[activeSlot.key] === p.id;
        return '<li><button type="button" class="yxi-option' + (current ? " is-current" : "") + '" data-pick="' + p.id + '"' + (taken ? " disabled" : "") + ">" +
          "<strong>" + esc(p.name) + "</strong><span>" + esc(p.club) + (allEl.checked ? " · " + esc(T.linesShort[p.line]) : "") + "</span></button></li>";
      }).join("") + "</ul>";
    }).join("");
    optionsEl.innerHTML = html || '<p class="yxi-note">—</p>';
  }
  function closeDialog(dlg) { if (dlg.close) dlg.close(); else dlg.removeAttribute("open"); }

  /* ---------- görsel ---------- */
  function teamForImage() {
    var players = slots().map(function (s) {
      var p = PLAYERS[state.picks[s.key]];
      return { name: p.name, team: p.club, line: s.line };
    });
    return { formation: state.formation, title: { tr: T.imageTitle, en: T.imageTitle }, label: { tr: T.imageLabel, en: T.imageLabel }, players: players };
  }
  function drawPng(svg) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      img.onload = function () {
        var c = document.createElement("canvas");
        c.width = 1200; c.height = 630;
        var ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 1200, 630);
        URL.revokeObjectURL(url);
        c.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error("png")); }, "image/png");
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("svg")); };
      img.src = url;
    });
  }
  function fileName() { return D.locale === "tr" ? "futbolradar-yilin-11i-2026.png" : "futbolradar-team-of-the-year-2026.png"; }
  function shareMessage() {
    var names = slots().map(function (s) { return PLAYERS[state.picks[s.key]].name; }).join(", ");
    var text = T.shareText.replace("{names}", names) + " " + T.hashtags;
    // X sınırı 280; bağlantı 23 sayılır.
    if (text.length + 24 > 280) text = T.shareShort + " " + T.hashtags;
    return text;
  }
  function openShare() {
    var preview = shareDlg.querySelector("[data-yxi-preview]");
    var dl = shareDlg.querySelector("[data-yxi-download]");
    var native = shareDlg.querySelector("[data-yxi-native]");
    var status = shareDlg.querySelector("[data-yxi-status]");
    status.textContent = "";
    preview.innerHTML = '<p class="yxi-note">' + esc(T.preparing) + "</p>";
    dl.disabled = true;
    native.hidden = true;
    if (shareDlg.showModal) shareDlg.showModal(); else shareDlg.setAttribute("open", "");
    var svg = window.FRPitch.teamOfWeekPitchSvg(teamForImage(), D.locale);
    drawPng(svg).then(function (blob) {
      imageBlob = blob;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      imageUrl = URL.createObjectURL(blob);
      preview.innerHTML = '<img src="' + imageUrl + '" width="1200" height="630" alt="' + esc(T.imageTitle.join(" ") + " · " + T.imageLabel) + '">';
      dl.disabled = false;
      var file = null;
      try { file = new File([blob], fileName(), { type: "image/png" }); } catch (e) { file = null; }
      native.hidden = !(navigator.share && file && navigator.canShare && navigator.canShare({ files: [file] }));
      native.onclick = function () {
        navigator.share({ files: [file], text: shareMessage() + " " + D.url }).catch(function () { /* vazgeçti */ });
      };
    }).catch(function () {
      // Görsel üretilemezse SVG'yi göster; indirme yine çalışır.
      imageBlob = new Blob([svg], { type: "image/svg+xml" });
      preview.innerHTML = svg;
      dl.disabled = false;
    });
  }
  function download() {
    if (!imageBlob) return;
    var a = document.createElement("a");
    a.href = URL.createObjectURL(imageBlob);
    a.download = imageBlob.type === "image/png" ? fileName() : fileName().replace(/\.png$/, ".svg");
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function social(kind) {
    var text = shareMessage();
    var url = D.url + "?utm_source=" + kind + "&utm_medium=social&utm_campaign=yilin-11i-2026";
    var href = kind === "x"
      ? "https://x.com/intent/tweet?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent(url)
      : "https://wa.me/?text=" + encodeURIComponent(text + " " + url);
    if (kind === "x" && imageBlob) {
      download();
      shareDlg.querySelector("[data-yxi-status]").textContent = T.copied;
    }
    window.open(href, "_blank", "noopener");
  }

  /* ---------- olaylar ---------- */
  root.addEventListener("click", function (e) {
    var f = e.target.closest("[data-yxi-formation]");
    if (f) { state.formation = f.getAttribute("data-yxi-formation"); pruneToFormation(); save(); render(); return; }
    var s = e.target.closest("[data-slot]");
    if (s) { openPicker(s.getAttribute("data-slot")); return; }
    if (e.target.closest("[data-yxi-reset]")) { state.picks = {}; save(); render(); return; }
    if (e.target.closest("[data-yxi-build]") && count() === 11) openShare();
  });
  optionsEl.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pick]");
    if (!b || b.disabled || !activeSlot) return;
    state.picks[activeSlot.key] = b.getAttribute("data-pick");
    save(); render(); closeDialog(picker);
    var next = root.querySelector('[data-slot="' + activeSlot.key + '"]');
    if (next) next.focus();
  });
  clearBtn.addEventListener("click", function () {
    if (activeSlot) delete state.picks[activeSlot.key];
    save(); render(); closeDialog(picker);
  });
  searchEl.addEventListener("input", renderOptions);
  allEl.addEventListener("change", renderOptions);
  [picker, shareDlg].forEach(function (dlg) {
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg || e.target.closest("[data-yxi-close]")) closeDialog(dlg);
    });
  });
  shareDlg.querySelector("[data-yxi-download]").addEventListener("click", download);
  shareDlg.querySelectorAll("[data-yxi-social]").forEach(function (b) {
    b.addEventListener("click", function () { social(b.getAttribute("data-yxi-social")); });
  });

  load();
  pruneToFormation();
  root.hidden = false;
  render();
})();
