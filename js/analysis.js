/* Forecast AI Lab — results dashboard (headline numbers + one bias chart) */
(function () {
  "use strict";
  const CFG = window.FAL_CONFIG || {}, M = window.FALMetrics, C = window.FALCSV;
  const KEY_STORE = "fal_read_key";
  const $ = s => document.querySelector(s);
  let sheetRows = [], fileRows = {}, lastLoad = null;

  const fmt = (v, d) => isFinite(v) ? (+v).toFixed(d == null ? 1 : d) : "–";
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // The four biases, measured as "how far from unbiased" (0 = no bias)
  const BIASES = [
    { key: "noise_chasing", name: "Noise chasing", what: "Over-reacting to one unusual week (masala chai)", show: v => fmt(v, 2), size: v => Math.abs(v) },
    { key: "trend_err", name: "Trend under-reaction", what: "Forecast too low for a growing product (protein bars)", show: v => fmt(v, 1) + "%", size: v => Math.abs(v) },
    { key: "promo_err", name: "Promotion optimism", what: "Over-estimating a promotion's boost (noodles)", show: v => fmt(v, 1) + "%", size: v => Math.abs(v) },
    { key: "anchor_gap", name: "Anchoring", what: "Pulled by an irrelevant number: high minus low anchor (LED bulbs)", show: v => fmt(v, 1) + " pts", size: v => Math.abs(v) }
  ];

  // ---------- key + loading ----------
  function getKey() {
    const m = location.hash.match(/key=([^&]+)/);
    if (m) {
      try { localStorage.setItem(KEY_STORE, decodeURIComponent(m[1])); } catch (e) { /* ignore */ }
      history.replaceState(null, "", location.pathname + location.search);
      return decodeURIComponent(m[1]);
    }
    try { return localStorage.getItem(KEY_STORE) || ""; } catch (e) { return ""; }
  }
  function status(kind, text) { $("#status").className = "dash-status " + (kind || ""); $("#statusText").textContent = text; }

  async function load() {
    const key = getKey();
    if (!CFG.SHEET_URL) { status("err", "No sheet configured"); return; }
    try {
      const r = await fetch(CFG.SHEET_URL + "?read=1" + (key ? "&key=" + encodeURIComponent(key) : "") + "&t=" + Date.now());
      let j = null; try { j = JSON.parse(await r.text()); } catch (e) { j = null; }
      if (!j || !j.ok) {
        $("#connect").classList.remove("hidden");
        if (key) $("#keyErr").textContent = "That key wasn't accepted. Check it and try again.";
        status("err", key ? "Key not accepted" : "Access key needed");
        return;
      }
      $("#connect").classList.add("hidden");
      sheetRows = j.rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? "" : String(v)])));
      lastLoad = new Date();
      status("live", CFG.STUDY_CLOSED ? "Final results · collection closed 29 Nov 2026" : "Live · " + lastLoad.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      render();
    } catch (e) { status("err", "Couldn't reach the sheet, retrying"); }
  }
  $("#keyGo").addEventListener("click", () => {
    const k = $("#keyInput").value.trim();
    if (!k) { $("#keyErr").textContent = "Enter the access key."; return; }
    try { localStorage.setItem(KEY_STORE, k); } catch (e) { /* ignore */ }
    $("#keyErr").textContent = ""; load();
  });
  $("#excludeOM").addEventListener("change", render);
  $("#includeImplausible").addEventListener("change", render);
  $("#files").addEventListener("change", e => {
    const files = Array.from(e.target.files);
    Promise.all(files.map(f => f.text())).then(texts => { texts.forEach((t, i) => { fileRows[files[i].name] = C.parseCSV(t); }); render(); });
  });
  load();
  if (!CFG.STUDY_CLOSED) setInterval(load, 60000);

  // ---------- data ----------
  function rowsNow() {
    const seen = {}, out = [];
    sheetRows.concat(...Object.values(fileRows)).forEach(r => {
      if (!r.participant_id || !r.task_id || String(r.is_demo) === "1") return;
      const k = [r.participant_id, r.task_id, r.mode, r.provider, r.model, r.effort].join("|");
      if (!seen[k]) { seen[k] = 1; out.push(r); }
    });
    let rows = out;
    // Rule: leave out anyone with a final forecast below 50% or above 200% of the true demand
    const bad = new Set(rows.filter(r => r.mode !== "ai_only" && !implausibleOk(r)).map(r => r.participant_id));
    excludedCount = bad.size;
    if (!$("#includeImplausible").checked) rows = rows.filter(r => !bad.has(r.participant_id));
    return $("#excludeOM").checked ? rows.filter(r => r.background_om !== "yes") : rows;
  }
  let excludedCount = 0;
  function implausibleOk(r) {
    const f = Number(r.final_forecast), mu = Number(r.true_mean);
    return isFinite(f) && isFinite(mu) && f >= 0.5 * mu && f <= 2 * mu;
  }
  // Like-for-like forecast error: average |error %| per product, then average across products,
  // so both groups are weighted equally across the four products.
  function balancedError(rows, group) {
    const by = {};
    rows.forEach(r => {
      const inGroup = group === "alone" ? r.mode === "human" : (r.mode === "human_ai" && Number(r.ai_correct) !== 0);
      if (!inGroup) return;
      const f = Number(r.final_forecast), mu = Number(r.true_mean);
      if (!isFinite(f)) return;
      (by[r.task_id] = by[r.task_id] || []).push(Math.abs(f - mu) / mu * 100);
    });
    const per = Object.values(by).map(a => a.reduce((x, y) => x + y, 0) / a.length);
    return per.length ? per.reduce((x, y) => x + y, 0) / per.length : NaN;
  }

  // ---------- render ----------
  function render() {
    const rows = rowsNow();
    if (!rows.length) { $("#results").classList.add("hidden"); if (lastLoad) $("#empty").classList.remove("hidden"); return; }
    $("#empty").classList.add("hidden");
    $("#results").classList.remove("hidden");

    const R = M.compute(rows);
    const alone = R.groups.find(g => g.key === "human");
    const withAI = R.groups.find(g => g.key === "ha_after");
    const bots = R.groups.filter(g => g.key.indexOf("ai:") === 0);
    const series = [
      { g: alone, name: "Alone", color: "var(--g-alone)" },
      { g: withAI, name: "With AI advice", color: "var(--g-ai)" }
    ].concat(bots.map(b => ({ g: b, name: b.label, color: "var(--g-bot)" })));

    headline(rows, alone, withAI, R.woa);
    const nA = alone ? alone.n : 0, nB = withAI ? withAI.n : 0;
    $("#caveat").textContent = Math.min(nA, nB) < 30
      ? `Small sample (${nA} alone, ${nB} with AI). Differences are indicative only; aim for 30+ per group.` : "";
    $("#legend").innerHTML = series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)} <span class="muted">(n=${s.g ? s.g.n : 0})</span></span>`).join("");
    biasRows(series, alone, withAI);
  }

  function tile(lbl, valHtml, sub) {
    return `<div class="kpi-tile"><div class="lbl">${lbl}</div><div class="val">${valHtml}</div><div class="sub">${sub}</div></div>`;
  }
  function headline(rows, alone, withAI, woa) {
    const people = m => new Set(rows.filter(r => r.mode === m).map(r => r.participant_id)).size;
    const nA = people("human"), nB = people("human_ai");
    const eA = balancedError(rows, "alone"), eB = balancedError(rows, "ai");
    const cut = isFinite(eA) && isFinite(eB) && eA > 0 ? (eA - eB) / eA * 100 : NaN;
    const cA = alone ? alone.v.coverage : NaN, cB = withAI ? withAI.v.coverage : NaN;
    const pair = (a, b, unit, d = 0) => `${fmt(a, d)}<small>${isFinite(a) ? unit : ""}</small><span class="arrow">→</span>${fmt(b, d)}<small>${isFinite(b) ? unit : ""}</small>`;
    // Per person (not per answer): only people who were shown AI suggestions count; a person counts once
    // if they changed at least one of their four answers after seeing the AI's suggestion.
    const ai = rows.filter(r => r.mode === "human_ai");
    const aiPeople = [...new Set(ai.map(r => r.participant_id))];
    const changers = new Set(ai.filter(r => Number(r.final_forecast) !== Number(r.initial_forecast)).map(r => r.participant_id));
    // Deliberately wrong advice: one product per person. Count people whose first answer differed from the
    // wrong suggestion, and how many of them moved at least halfway toward it.
    const wrongRows = ai.filter(r => Number(r.ai_correct) === 0 && Number(r.ai_forecast) !== Number(r.initial_forecast));
    const followed = wrongRows.filter(r => (Number(r.final_forecast) - Number(r.initial_forecast)) / (Number(r.ai_forecast) - Number(r.initial_forecast)) >= 0.5);
    const wrongPeople = new Set(wrongRows.map(r => r.participant_id)).size;
    const followedPeople = new Set(followed.map(r => r.participant_id)).size;
    const excl = $("#includeImplausible").checked ? "" : (excludedCount ? `<br>${excludedCount} left out for implausible answers` : "");

    $("#kpis").innerHTML = [
      tile("Participants", `${nA + nB}`, `${nA} alone · ${nB} with AI advice${excl}`),
      tile("Forecast error", pair(eA, eB, "%", 1),
        isFinite(cut) ? `Alone → with AI: <b class="${cut >= 0 ? "good" : "bad"}">${cut >= 0 ? cut.toFixed(0) + "% smaller" : (-cut).toFixed(0) + "% bigger"}</b><br>Same four products, equally weighted` : "Average miss vs. true demand"),
      tile("Changed an answer after seeing AI", aiPeople.length ? `${fmt(changers.size / aiPeople.length * 100, 0)}<small>%</small>` : "–",
        aiPeople.length ? `${changers.size} of ${aiPeople.length} people shown AI suggestions changed at least one answer` +
          (wrongPeople ? `<br>Followed the deliberately wrong advice: <b>${followedPeople} of ${wrongPeople}</b> people` : "") : "Needs AI-advice answers"),
      tile("Over-confidence", pair(cA, cB, "%"), "How often the 90% range catches demand. Ideal 90%")
    ].join("");
  }

  function biasRows(series, alone, withAI) {
    $("#biases").innerHTML = BIASES.map(b => {
      const vals = series.map(s => s.g ? s.g.v[b.key] : NaN);
      const max = Math.max(...vals.filter(isFinite).map(b.size), 1e-9);
      const bars = series.map((s, i) => {
        const v = vals[i];
        return `<div class="bar"><div class="track">${isFinite(v) ? `<b style="width:${b.size(v) / max * 100}%;background:${s.color}"></b>` : ""}</div><span>${isFinite(v) ? b.show(v) : "–"}</span></div>`;
      }).join("");
      const a = alone && alone.v[b.key], w = withAI && withAI.v[b.key];
      // Show the change as a plain difference in bias size (not a % change, which explodes when the
      // "alone" bias is close to zero).
      const diff = isFinite(a) && isFinite(w) ? b.size(w) - b.size(a) : NaN;
      const unit = b.key === "noise_chasing" ? "" : " pts";
      const dtxt = isFinite(diff) ? (b.key === "noise_chasing" ? Math.abs(diff).toFixed(2) : Math.abs(diff).toFixed(1)) + unit : "";
      const change = !isFinite(diff)
        ? `<div class="change na">–<small>needs both groups</small></div>`
        : Math.abs(diff) < (b.key === "noise_chasing" ? 0.005 : 0.05)
          ? `<div class="change">No change<small>bias with AI advice</small></div>`
          : `<div class="change ${diff < 0 ? "good" : "bad"}">${dtxt} ${diff < 0 ? "less" : "more"}<small>bias with AI advice</small></div>`;
      return `<div class="bias-row"><div><h3>${b.name}</h3><div class="what">${b.what}</div></div><div class="bars">${bars}</div>${change}</div>`;
    }).join("");
  }

  $("#exportRows").addEventListener("click", () => {
    const rows = M.enrich(rowsNow());
    const extra = ["initial_err_pct", "initial_coverage_pct", "initial_chase_index", "final_err_pct", "final_coverage_pct", "final_chase_index", "woa"];
    const cols = C.COLUMNS.concat(extra);
    const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    C.download("forecast_results.csv", [cols.join(",")].concat(rows.map(r => cols.map(c => q(r[c])).join(","))).join("\n"));
  });
})();
