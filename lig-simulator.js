/* Lig puan durumu simülatörü — tarayıcı arayüzü. Hesap ve işaretleme:
   lig-simulator-core.js (kaynak services/leagueSimulator.js). Ağ isteği yok. */
(function () {
  "use strict";
  var S = window.FutbolRadarLeagueSimulator;
  var node = document.getElementById("ls-data");
  if (!S || !node) return;
  var P;
  try { P = JSON.parse(node.textContent); } catch (e) { return; }

  var teams = P.teams.map(function (t) { return { id: t[0], name: t[1], officialRank: t[2], deduction: t[3] }; });
  var names = teams.map(function (t) { return t.name; });
  var fixtures = P.fx.map(function (f) {
    return { id: String(f[0]), g: f[0], round: f[1], home: f[2], away: f[3], kickoff: f[4] ? new Date(f[4] * 60000).toISOString() : null };
  });
  var payload = { tiebreak: P.tb, legs: P.legs, zones: P.zones, teams: teams, played: P.played, fixtures: fixtures };
  var roundDates = {};
  P.rounds.forEach(function (r) { roundDates[r[0]] = r[1]; });
  var rounds = [];
  fixtures.forEach(function (f) { if (rounds.indexOf(f.round) === -1) rounds.push(f.round); });
  var known = {};
  fixtures.forEach(function (f) { known[f.id] = f; });

  var KEY = "fr-sim:" + P.lg + ":" + P.season;
  var $ = function (sel) { return document.querySelector(sel); };
  var els = {
    matches: $("[data-ls-matches]"), table: $("[data-ls-table]"), ties: $("[data-ls-ties]"), round: $("[data-ls-round]"),
    count: $("[data-ls-count]"), applied: $("[data-ls-applied]"), banner: $("[data-ls-banner]"), dialog: $("[data-ls-dialog]")
  };

  function clean(raw) {
    var out = {};
    Object.keys(raw || {}).forEach(function (id) { if (known[id] && S.normalizePick(raw[id])) out[id] = raw[id]; });
    return out;
  }
  function loadOwn() {
    try { var s = JSON.parse(localStorage.getItem(KEY) || "null"); return clean(s && s.p); } catch (e) { return {}; }
  }
  function saveOwn() { try { localStorage.setItem(KEY, JSON.stringify({ p: picks })); } catch (e) { /* depolama kapalı */ } }

  var picks = loadOwn();
  var shared = null;
  var params = new URLSearchParams(location.search);
  if (params.get("t")) {
    var decoded = clean(S.decodePicks(fixtures, params.get("t")));
    if (Object.keys(decoded).length) { shared = decoded; }
  }
  var active = function () { return shared || picks; };

  // Açılışta ilk tahmin edilmemiş maçın haftası.
  var current = rounds[0];
  for (var i = 0; i < fixtures.length; i += 1) { if (!active()[fixtures[i].id]) { current = fixtures[i].round; break; } }

  function adoptShared() {
    if (!shared) return;
    picks = shared;
    shared = null;
    saveOwn();
    history.replaceState(null, "", location.pathname);
    renderBanner();
  }
  function commit(id, value) {
    adoptShared();
    if (value == null) delete picks[id]; else picks[id] = value;
    saveOwn();
  }

  function renderBanner() {
    if (!shared) { els.banner.hidden = true; els.banner.innerHTML = ""; return; }
    els.banner.hidden = false;
    els.banner.innerHTML = '<p><strong>Paylaşılan bir tahmin tablosuna bakıyorsun.</strong> Bir maçı değiştirirsen bu tahminler senin tahminlerin olarak kaydedilir.</p><button type="button" class="ls-btn ghost" data-ls-own>Kendi tahminlerime dön</button>';
  }

  function renderRoundSelect() {
    els.round.innerHTML = rounds.map(function (r) {
      var done = fixtures.filter(function (f) { return f.round === r && active()[f.id]; }).length;
      var total = fixtures.filter(function (f) { return f.round === r; }).length;
      return '<option value="' + r + '">' + r + ". Hafta" + (roundDates[r] ? " · " + roundDates[r] : "") + " (" + done + "/" + total + ")</option>";
    }).join("");
    els.round.value = String(current);
    $("[data-ls-prev]").disabled = rounds.indexOf(current) <= 0;
    $("[data-ls-next]").disabled = rounds.indexOf(current) >= rounds.length - 1;
  }

  function renderMatches() {
    var list = fixtures.filter(function (f) { return f.round === current; });
    var a = active();
    var next = rounds.indexOf(current) < rounds.length - 1;
    els.matches.innerHTML = '<ul class="ls-matches">' + list.map(function (f) { return S.matchItemHtml(f, names, a[f.id]); }).join("") + "</ul>" +
      (next ? '<button type="button" class="ls-btn ghost ls-next-round" data-ls-next-round>' + rounds[rounds.indexOf(current) + 1] + ". Haftaya geç ›</button>" : "");
  }

  function renderTable() {
    var out = S.simulate(payload, active());
    els.table.innerHTML = S.tableRowsHtml(out.rows);
    els.ties.innerHTML = S.tieNotesHtml(out.rows);
    els.count.textContent = out.applied + " / " + fixtures.length + " maç tahmin edildi";
    els.applied.textContent = out.open ? out.open + " maç boş" : "Sezon tamamlandı";
    return out;
  }

  function renderAll() { renderBanner(); renderRoundSelect(); renderMatches(); renderTable(); }

  function syncItem(li) {
    var p = active()[li.getAttribute("data-id")];
    var res = S.normalizePick(p);
    li.classList.toggle("is-set", !!res);
    li.querySelectorAll("[data-pick]").forEach(function (b) { b.setAttribute("aria-pressed", res && res.result === b.getAttribute("data-pick") ? "true" : "false"); });
    li.querySelectorAll("[data-goal]").forEach(function (input) { input.placeholder = res ? String(input.getAttribute("data-goal") === "home" ? res.home : res.away) : "–"; });
  }

  els.matches.addEventListener("click", function (event) {
    if (event.target.closest("[data-ls-next-round]")) { goRound(1); els.round.focus(); return; }
    var button = event.target.closest("[data-pick]");
    if (!button) return;
    var li = button.closest("[data-id]");
    var id = li.getAttribute("data-id");
    var value = button.getAttribute("data-pick");
    var res = S.normalizePick(active()[id]);
    commit(id, res && res.result === value && !Array.isArray(active()[id]) ? null : value);
    li.querySelectorAll("[data-goal]").forEach(function (input) { input.value = ""; });
    syncItem(li);
    renderTable();
    renderRoundSelect();
  });

  els.matches.addEventListener("input", function (event) {
    var input = event.target.closest("[data-goal]");
    if (!input) return;
    input.value = input.value.replace(/\D/g, "").slice(0, 2);
    var li = input.closest("[data-id]");
    var id = li.getAttribute("data-id");
    var h = li.querySelector('[data-goal="home"]').value;
    var a = li.querySelector('[data-goal="away"]').value;
    var prev = active()[id];
    if (h !== "" && a !== "") commit(id, [Number(h), Number(a)]);
    else if (Array.isArray(prev)) commit(id, null);
    else return;
    syncItem(li);
    renderTable();
    renderRoundSelect();
    if (input.getAttribute("data-goal") === "home" && h !== "" && a === "") li.querySelector('[data-goal="away"]').focus();
  });

  els.matches.addEventListener("focusin", function (event) {
    var input = event.target.closest("[data-goal]");
    if (input) input.select();
  });

  function goRound(step) {
    var i = rounds.indexOf(current) + step;
    if (i < 0 || i >= rounds.length) return;
    current = rounds[i];
    renderRoundSelect();
    renderMatches();
  }
  els.round.addEventListener("change", function () { current = Number(els.round.value); renderRoundSelect(); renderMatches(); });
  $("[data-ls-prev]").addEventListener("click", function () { goRound(-1); });
  $("[data-ls-next]").addEventListener("click", function () { goRound(1); });

  $("[data-ls-reset]").addEventListener("click", function () {
    if (Object.keys(active()).length && !window.confirm("Tüm tahminler silinsin mi?")) return;
    shared = null;
    picks = {};
    saveOwn();
    history.replaceState(null, "", location.pathname);
    current = rounds[0];
    renderAll();
  });

  $("[data-ls-random]").addEventListener("click", function () {
    adoptShared();
    var base = S.simulate(payload, {}).rows;
    var byIndex = teams.map(function (t) { return base.filter(function (r) { return r.id === String(t.id); })[0]; });
    fixtures.forEach(function (f) { if (!picks[f.id]) picks[f.id] = S.randomScore(byIndex[f.home], byIndex[f.away]); });
    saveOwn();
    renderAll();
  });

  els.banner.addEventListener("click", function (event) {
    if (!event.target.closest("[data-ls-own]")) return;
    shared = null;
    history.replaceState(null, "", location.pathname);
    renderAll();
  });

  /* ---------------- Paylaşım ---------------- */
  function shareUrl() {
    var code = S.encodePicks(fixtures, active());
    return P.url + (code ? "?t=" + code : "");
  }
  function shareText(rows) {
    var top = rows[0] ? rows[0].name : "";
    return "Benim " + P.name + " tahminimde şampiyon " + top + "! Sezon sonu tablomu gör, sen de kendi tablonu oluştur:";
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  var ZONE_COLOR = { champion: "#e2b84a", europe: "#34d399", relegation: "#fb7185" };

  function drawImage(out) {
    var W = 1080, H = 1350, F = "Inter, \"Inter Fallback\", system-ui, sans-serif";
    var c = document.createElement("canvas");
    c.width = W; c.height = H;
    var ctx = c.getContext("2d");
    var g = ctx.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, "#0a1512"); g.addColorStop(1, "#0b3d2c");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // Logo: sitedeki radar işareti + "FutbolRadar".
    ctx.fillStyle = "#087a4d"; roundRect(ctx, 64, 56, 72, 72, 18); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 6; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(100, 92, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(100, 92); ctx.lineTo(113, 81); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(100, 92, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.textBaseline = "middle";
    ctx.font = "800 44px " + F; ctx.fillStyle = "#fff"; ctx.fillText("Futbol", 156, 93);
    var fw = ctx.measureText("Futbol").width;
    ctx.fillStyle = "#34d399"; ctx.fillText("Radar", 156 + fw, 93);

    ctx.fillStyle = "#e8f2ee"; ctx.font = "800 50px " + F;
    ctx.fillText(P.name + " sezon sonu tahminim", 64, 190);
    ctx.fillStyle = "#8b9e97"; ctx.font = "500 28px " + F;
    ctx.fillText((P.season || "").replace("-", "/") + " · " + out.applied + " maç tahmini · " + (out.open ? out.open + " maç boş" : "tüm sezon"), 64, 240);

    var top = 290, rowH = 48, x0 = 64, x1 = W - 64;
    var cols = [["O", 640], ["AG", 735], ["Av", 840], ["P", 960]];
    ctx.font = "700 24px " + F; ctx.fillStyle = "#8b9e97";
    ctx.textAlign = "left"; ctx.fillText("#", x0 + 18, top + 18); ctx.fillText("Takım", x0 + 84, top + 18);
    ctx.textAlign = "right"; cols.forEach(function (col) { ctx.fillText(col[0], col[1], top + 18); });
    top += 44;
    out.rows.forEach(function (r, i) {
      var y = top + i * rowH;
      if (i % 2 === 0) { ctx.fillStyle = "rgba(255,255,255,0.04)"; ctx.fillRect(x0, y, x1 - x0, rowH); }
      if (ZONE_COLOR[r.zone]) { ctx.fillStyle = ZONE_COLOR[r.zone]; ctx.fillRect(x0, y + 6, 6, rowH - 12); }
      var mid = y + rowH / 2 + 1;
      ctx.textAlign = "left"; ctx.fillStyle = "#b9cbc4"; ctx.font = "700 26px " + F; ctx.fillText(String(r.rank), x0 + 18, mid);
      ctx.fillStyle = "#fff"; ctx.font = "700 28px " + F; ctx.fillText(r.name, x0 + 84, mid);
      ctx.textAlign = "right"; ctx.fillStyle = "#b9cbc4"; ctx.font = "500 26px " + F;
      ctx.fillText(String(r.played), cols[0][1], mid);
      ctx.fillText(String(r.goalsFor), cols[1][1], mid);
      ctx.fillText((r.goalDifference > 0 ? "+" : "") + r.goalDifference, cols[2][1], mid);
      ctx.fillStyle = "#fff"; ctx.font = "800 28px " + F; ctx.fillText(String(r.points), cols[3][1], mid);
    });
    var legendY = top + out.rows.length * rowH + 30;
    ctx.textAlign = "left"; ctx.font = "600 24px " + F;
    var lx = x0;
    [["champion", "Şampiyonluk"], ["europe", "Avrupa kupaları"], ["relegation", "Küme düşme"]].forEach(function (z) {
      ctx.fillStyle = ZONE_COLOR[z[0]]; ctx.fillRect(lx, legendY - 10, 20, 20);
      ctx.fillStyle = "#b9cbc4"; ctx.fillText(z[1], lx + 30, legendY);
      lx += 60 + ctx.measureText(z[1]).width;
    });
    ctx.fillStyle = "#087a4d"; ctx.fillRect(0, H - 92, W, 92);
    ctx.fillStyle = "#fff"; ctx.font = "800 34px " + F; ctx.textAlign = "left";
    ctx.fillText("futbolradar.com", x0, H - 46);
    ctx.textAlign = "right"; ctx.font = "600 26px " + F;
    ctx.fillText("Sen de tablonu oluştur", x1, H - 46);
    return new Promise(function (resolve) { c.toBlob(function (blob) { resolve(blob); }, "image/png"); });
  }

  var shareFile = null;
  var imageUrl = null;
  var socialUrls = {};
  function openShare() {
    var out = S.simulate(payload, active());
    var url = shareUrl();
    var text = shareText(out.rows);
    var link = $("[data-ls-link]");
    link.value = url;
    var enc = encodeURIComponent;
    socialUrls = {
      x: "https://twitter.com/intent/tweet?text=" + enc(text) + "&url=" + enc(url),
      facebook: "https://www.facebook.com/sharer/sharer.php?u=" + enc(url),
      whatsapp: "https://wa.me/?text=" + enc(text + " " + url)
    };
    $("[data-ls-download]").disabled = true;
    $("[data-ls-share-status]").textContent = "Linki açan kişi aynı tahminleri ve aynı tabloyu görür.";
    var preview = $("[data-ls-preview]");
    preview.innerHTML = '<p class="ls-note">Görsel hazırlanıyor…</p>';
    if (typeof els.dialog.showModal === "function") els.dialog.showModal(); else els.dialog.setAttribute("open", "");
    var fontsReady = document.fonts && document.fonts.load ? Promise.all([document.fonts.load("800 44px Inter"), document.fonts.load("500 26px Inter")]).catch(function () {}) : Promise.resolve();
    fontsReady.then(function () { return drawImage(out); }).then(function (blob) {
      if (!blob) { preview.innerHTML = '<p class="ls-note">Görsel oluşturulamadı; linki paylaşabilirsin.</p>'; return; }
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      imageUrl = URL.createObjectURL(blob);
      preview.innerHTML = '<img src="' + imageUrl + '" width="1080" height="1350" alt="' + P.name + ' tahmini puan durumu görseli">';
      $("[data-ls-download]").disabled = false;
      try { shareFile = new File([blob], "futbolradar-" + P.lg + "-tahminim.png", { type: "image/png" }); } catch (e) { shareFile = null; }
      var native = $("[data-ls-native]");
      native.hidden = !(navigator.share && (!shareFile || !navigator.canShare || navigator.canShare({ files: [shareFile] }) || navigator.canShare({ url: url })));
      native.onclick = function () {
        var data = { title: P.name + " puan durumu tahminim", text: text, url: url };
        if (shareFile && navigator.canShare && navigator.canShare({ files: [shareFile] })) data.files = [shareFile];
        navigator.share(data).catch(function () { /* kullanıcı vazgeçti */ });
      };
    });
  }

  $("[data-ls-share]").addEventListener("click", openShare);
  els.dialog.addEventListener("click", function (event) {
    var social = event.target.closest("[data-ls-social]");
    if (social && socialUrls[social.getAttribute("data-ls-social")]) {
      window.open(socialUrls[social.getAttribute("data-ls-social")], "_blank", "noopener");
      return;
    }
    if (event.target.closest("[data-ls-download]") && imageUrl) {
      var a = document.createElement("a");
      a.href = imageUrl;
      a.download = "futbolradar-" + P.lg + "-tahminim.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  });
  $("[data-ls-close]").addEventListener("click", function () { if (els.dialog.close) els.dialog.close(); else els.dialog.removeAttribute("open"); });
  els.dialog.addEventListener("click", function (event) { if (event.target === els.dialog && els.dialog.close) els.dialog.close(); });
  $("[data-ls-copy]").addEventListener("click", function () {
    var link = $("[data-ls-link]");
    var status = $("[data-ls-share-status]");
    var done = function () { status.textContent = "Link kopyalandı."; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link.value).then(done, function () { link.select(); status.textContent = "Seçili linki kopyalayabilirsin."; });
    } else { link.select(); status.textContent = "Seçili linki kopyalayabilirsin."; }
  });

  ["[data-ls-random]", "[data-ls-reset]", "[data-ls-share]", "[data-ls-prev]", "[data-ls-next]", "[data-ls-round]"].forEach(function (sel) { $(sel).disabled = false; });
  renderAll();
  window.FutbolRadarLeagueSimulatorUi = { picks: function () { return active(); }, shareUrl: shareUrl };
})();
