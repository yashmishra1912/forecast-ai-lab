/* Forecast AI Lab — live results dashboard */
(function () {
  "use strict";
  const CFG = window.FAL_CONFIG || {}, M = window.FALMetrics, C = window.FALCSV, S = window.FALStats;
  const KEY_STORE = "fal_read_key";
  const $ = s => document.querySelector(s);
  const GROUP_COLORS = { human: "var(--g-human)", ha_before: "var(--g-before)", ha_after: "var(--g-after)" };
  const EXTRA = ["var(--g-ai)", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  let sheetRows = [], fileRows = {}, design = null, lastLoad = null;

  const fmt = (v, d) => isFinite(v) ? (+v).toFixed(d == null ? 1 : d) : "–";
  const fmtP = p => !isFinite(p) ? "–" : p < 0.001 ? "<0.001" : p.toFixed(3);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = v => v === "" || v == null ? NaN : Number(v);

  // ---------- key handling ----------
  function getKey() {
    const m = location.hash.match(/key=([^&]+)/);
    if (m) {
      try { localStorage.setItem(KEY_STORE, decodeURIComponent(m[1])); } catch (e) { /* ignore */ }
      history.replaceState(null, "", location.pathname + location.search);
      return decodeURIComponent(m[1]);
    }
    try { return localStorage.getItem(KEY_STORE) || ""; } catch (e) { return ""; }
  }
  function status(kind, text) {
    $("#status").className = "dash-status " + (kind || "");
    $("#statusText").textContent = text;
  }

  // ---------- loading ----------
  async function loadSheet() {
    const key = getKey();
    if (!CFG.SHEET_URL) { status("err", "No sheet configured"); return; }
    if (!key) { $("#connect").classList.remove("hidden"); status("", "Not connected"); return; }
    status("", "Loading…");
    try {
      const r = await fetch(CFG.SHEET_URL + "?key=" + encodeURIComponent(key) + "&t=" + Date.now());
      const text = await r.text();
      let j = null; try { j = JSON.parse(text); } catch (e) { j = null; }
      if (!j || !j.ok) {
        $("#connect").classList.remove("hidden");
        $("#keyErr").textContent = "That key wasn't accepted. Check it and try again.";
        status("err", "Key not accepted");
        return;
      }
      $("#connect").classList.add("hidden");
      sheetRows = j.rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? "" : String(v)])));
      lastLoad = new Date();
      status("live", "Live · updated " + lastLoad.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      $("#filters").classList.remove("hidden");
      render();
    } catch (e) {
      status("err", "Couldn't reach the sheet. Retrying in a minute.");
    }
  }

  $("#keyGo").addEventListener("click", () => {
    const k = $("#keyInput").value.trim();
    if (!k) { $("#keyErr").textContent = "Enter the access key."; return; }
    try { localStorage.setItem(KEY_STORE, k); } catch (e) { /* ignore */ }
    $("#keyErr").textContent = "";
    loadSheet();
  });
  $("#refresh").addEventListener("click", loadSheet);
  $("#excludeDemo").addEventListener("change", render);
  $("#excludeOM").addEventListener("change", render);
  $("#files").addEventListener("change", e => {
    const files = Array.from(e.target.files);
    Promise.all(files.map(f => f.text())).then(texts => {
      texts.forEach((t, i) => { fileRows[files[i].name] = C.parseCSV(t); });
      $("#results").classList.remove("hidden");
      render();
    });
  });

  fetch("design.json?v=" + Date.now()).then(r => r.json()).then(d => { design = d; render(); }).catch(() => {});
  loadSheet();
  setInterval(loadSheet, 60000);

  // ---------- data ----------
  function allRows() {
    const seen = {}, out = [];
    sheetRows.concat(...Object.values(fileRows)).forEach(r => {
      if (!r.participant_id || !r.task_id) return;
      const k = [r.participant_id, r.task_id, r.mode, r.provider, r.model, r.effort].join("|");
      if (!seen[k]) { seen[k] = 1; out.push(r); }
    });
    let rows = out;
    if ($("#excludeDemo").checked) rows = rows.filter(r => String(r.is_demo) !== "1");
    if ($("#excludeOM").checked) rows = rows.filter(r => r.background_om !== "yes");
    return rows;
  }
  function productTask(name) { return design && design.tasks.find(t => name.indexOf(t.product) === 0); }
  function productColor(name) { const t = productTask(name); return t ? t.color : "var(--text-2)"; }
  function productShort(name) { const t = productTask(name); return t ? (t.short_name + name.slice(t.product.length)) : name; }

  // ---------- render ----------
  function render() {
    const rows = allRows();
    const people = rows.filter(r => r.mode !== "ai_only");
    if (!rows.length) {
      $("#results").classList.add("hidden");
      if (lastLoad) $("#empty").classList.remove("hidden");
      return;
    }
    $("#empty").classList.add("hidden");
    $("#results").classList.remove("hidden");
    const R = M.compute(rows);
    const g = k => R.groups.find(x => x.key === k);
    const color = {}; let ex = 0;
    R.groups.forEach(x => { color[x.key] = GROUP_COLORS[x.key] || EXTRA[ex++ % EXTRA.length]; });

    kpis(R, rows, people, g);
    facets(R, color);
    reduction(g);
    woa(R, rows);
    taskTable(R, color);
    sample(people);
    timeline(people);
    timing(rows);
    summary(R);
    window.__lastResult = { R, rows };
  }

  function tile(k, lbl, val, unit, sub) {
    return `<div class="kpi-tile" style="--k:${k}"><div class="lbl">${lbl}</div><div class="val">${val}${unit ? `<small>${unit}</small>` : ""}</div><div class="sub">${sub}</div></div>`;
  }
  function agoText(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return new Date(t).toLocaleDateString();
  }

  function kpis(R, rows, people, g) {
    const pids = m => new Set(people.filter(r => r.mode === m).map(r => r.participant_id)).size;
    const nH = pids("human"), nA = pids("human_ai");
    const aiRuns = new Set(rows.filter(r => r.mode === "ai_only").map(r => r.participant_id)).size;
    const last = people.map(r => Date.parse(r.submitted_at)).filter(isFinite).sort((a, b) => b - a)[0];
    const h = g("human"), a = g("ha_after");
    const maeH = h ? h.v.mae : NaN, maeA = a ? a.v.mae : NaN;
    const cut = isFinite(maeH) && isFinite(maeA) && maeH > 0 ? (maeH - maeA) / maeH * 100 : NaN;
    const w = R.woa;
    const best = a && h ? M.METRICS.filter(m => m.key !== "mae").map(m => ({ m, r: a.red[m.key] })).filter(x => isFinite(x.r)).sort((x, y) => y.r - x.r)[0] : null;
    const medT = S.median(people.map(r => num(r.initial_time_ms) / 1000).filter(isFinite));

    $("#kpis").innerHTML = [
      tile("var(--accent)", "Participants", nH + nA, "",
        `<b>${nH}</b> alone · <b>${nA}</b> with AI${aiRuns ? ` · <b>${aiRuns}</b> AI-only runs` : ""}<br>Last response ${last ? agoText(last) : "–"}`),
      tile("var(--g-human)", "Forecast error, alone", fmt(maeH), isFinite(maeH) ? "%" : "",
        isFinite(maeH) ? `Average miss vs. true demand${isFinite(maeA) ? `<br>With AI advice: <b>${fmt(maeA)}%</b>` : ""}` : "Needs answers from the alone group"),
      tile("var(--g-after)", "Error cut by AI advice", isFinite(cut) ? (cut >= 0 ? "−" : "+") + fmt(Math.abs(cut), 0) : "–", isFinite(cut) ? "%" : "",
        isFinite(cut) ? `<span class="${cut >= 0 ? "good" : "bad"}">${cut >= 0 ? "Forecasts with AI advice are more accurate" : "Forecasts with AI advice are less accurate"}</span>` : "Needs answers from both groups"),
      tile("var(--ai)", "Accurate advice followed", isFinite(w.accurate.median) ? fmt(w.accurate.median * 100, 0) : "–", isFinite(w.accurate.median) ? "%" : "",
        isFinite(w.accurate.median) ? `Median move toward the AI<br><b>${fmt(w.accurate.share_half, 0)}%</b> moved at least halfway` : "Needs AI-advice answers"),
      tile("var(--danger)", "Followed wrong advice", isFinite(w.wrong.share_half) ? fmt(w.wrong.share_half, 0) : "–", isFinite(w.wrong.share_half) ? "%" : "",
        isFinite(w.wrong.share_half) ? `Moved ≥ halfway to 25%-wrong advice<br>Error <b>${fmt(w.wrong.before)}%</b> → <b class="${w.wrong.after > w.wrong.before ? "bad" : "good"}">${fmt(w.wrong.after)}%</b>` : "Automation bias: needs AI-advice answers"),
      tile("var(--g-before)", "90% range coverage, alone", fmt(h ? h.v.coverage : NaN, 0), h && isFinite(h.v.coverage) ? "%" : "",
        `Ideal 90%; lower = over-confident${a && isFinite(a.v.coverage) ? `<br>With AI advice: <b>${fmt(a.v.coverage, 0)}%</b>` : ""}`),
      tile("#10b981", "Biggest bias drop with AI", best ? fmt(best.r, 0) : "–", best ? "%" : "",
        best ? `<b>${best.m.label}</b>` : "Needs answers from both groups"),
      tile("#64748b", "Time per round", fmt(medT, 0), isFinite(medT) ? "s" : "", "Median time to the first answer")
    ].join("");
  }

  // small multiples, one per bias measure
  function facets(R, color) {
    $("#legendMain").innerHTML = R.groups.map(x => `<span><i style="background:${color[x.key]}"></i>${esc(x.label)} (n=${x.n})</span>`).join("");
    const box = $("#facets"); box.innerHTML = "";
    M.METRICS.forEach(m => {
      const div = document.createElement("div");
      div.className = "facet";
      div.innerHTML = `<h3>${m.label}</h3><div class="fsub">${m.sub}</div>`;
      const vals = R.groups.map(x => x.v[m.key]).filter(isFinite);
      const W = 320, H = 180, pad = { l: 6, r: 6, t: 20, b: 18 };
      let lo = Math.min(0, m.ideal, ...vals), hi = Math.max(0, m.ideal, ...vals);
      if (m.key === "coverage") { lo = 0; hi = 100; }
      if (hi === lo) hi = lo + 1;
      const span = hi - lo; if (lo < 0) lo -= span * 0.12; hi += span * 0.14;
      const y = v => pad.t + (H - pad.t - pad.b) * (hi - v) / (hi - lo);
      const n = R.groups.length, slot = (W - pad.l - pad.r) / n, bw = Math.min(46, slot * 0.62);
      const d = m.unit === "index" ? 2 : 1;
      let s = `<line class="base" x1="${pad.l}" x2="${W - pad.r}" y1="${y(0)}" y2="${y(0)}"/>`;
      R.groups.forEach((x, i) => {
        const v = x.v[m.key], cx = pad.l + slot * (i + 0.5);
        if (!isFinite(v)) { s += `<text x="${cx}" y="${y(0) - 6}" text-anchor="middle">n/a</text>`; return; }
        const y0 = y(0), y1 = y(v), top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0)), r = Math.min(4, h / 2);
        const x0 = cx - bw / 2, x1 = cx + bw / 2;
        const path = v >= 0
          ? `M${x0},${y0} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r} V${y0} Z`
          : `M${x0},${y0} V${top + h - r} Q${x0},${top + h} ${x0 + r},${top + h} H${x1 - r} Q${x1},${top + h} ${x1},${top + h - r} V${y0} Z`;
        s += `<path d="${path}" style="fill:${color[x.key]}"><title>${esc(x.label)}: ${fmt(v, d)} ${m.unit} (n=${x.cnt[m.key]})</title></path>`;
        s += `<text class="val" x="${cx}" y="${v >= 0 ? y1 - 6 : y1 + 15}" text-anchor="middle">${fmt(v, d)}</text>`;
      });
      if (m.ideal !== 0) s += `<line class="ref" x1="${pad.l}" x2="${W - pad.r}" y1="${y(m.ideal)}" y2="${y(m.ideal)}"/><text x="${W - pad.r}" y="${y(m.ideal) - 5}" text-anchor="end">${m.ideal} = ideal</text>`;
      else s += `<text x="${W - pad.r}" y="${pad.t - 8}" text-anchor="end">0 = no bias</text>`;
      div.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${m.label} by group">${s}</svg>`);
      box.appendChild(div);
    });
  }

  function reduction(g) {
    const h = g("human"), a = g("ha_after");
    if (!h || !a) { $("#reduction").innerHTML = `<p class="muted small" style="margin-top:12px">Appears once both the alone and the AI-advice groups have answers.</p>`; return; }
    $("#reduction").innerHTML = `<div class="hbars">` + M.METRICS.map(m => {
      const r = a.red[m.key], p = a.p[m.key];
      const c = Math.max(-100, Math.min(100, isFinite(r) ? r : 0));
      const bar = c >= 0 ? `left:50%;width:${c / 2}%;background:#10b981` : `left:${50 + c / 2}%;width:${-c / 2}%;background:var(--danger)`;
      return `<div class="hbar"><span>${m.label}</span><div class="track"><span class="mid"></span><b style="${bar}"></b></div>
        <span class="num ${isFinite(r) ? (r >= 0 ? "good" : "bad") : ""}">${isFinite(r) ? (r >= 0 ? "−" : "+") + fmt(Math.abs(r), 0) + "%" : "–"}<small>p ${fmtP(p)}</small></span></div>`;
    }).join("") + `</div><p class="muted small" style="margin-top:12px">Green = the bias shrank with AI advice; red = it grew. For anchoring, p tests whether a gap remains within the AI-advice group.</p>`;
  }

  function woa(R, rows) {
    const w = R.woa;
    if (!rows.some(r => r.mode === "human_ai")) { $("#woa").innerHTML = `<p class="muted small" style="margin-top:12px">Appears once AI-advice participants have answered.</p>`; return; }
    const box = (title, d, col) => `<div class="woa-box"><h3>${title}</h3>
      <div class="big">${isFinite(d.median) ? fmt(d.median * 100, 0) + "%" : "–"}</div>
      <div class="meter"><b style="width:${isFinite(d.mean01) ? Math.max(0, Math.min(100, d.mean01 * 100)) : 0}%;background:${col}"></b></div>
      <dl><dt>Answers</dt><dd>${d.n}</dd><dt>Moved ≥ halfway</dt><dd>${fmt(d.share_half, 0)}%</dd>
      <dt>Error before advice</dt><dd>${fmt(d.before)}%</dd><dt>Error after advice</dt><dd class="${d.after > d.before ? "bad" : "good"}">${fmt(d.after)}%</dd>
      <dt>p (change)</dt><dd>${fmtP(d.p_change)}</dd></dl></div>`;
    $("#woa").innerHTML = `<div class="woa-row">${box("Accurate advice", w.accurate, "#10b981")}${box("Deliberately wrong advice", w.wrong, "var(--danger)")}</div>
      <p class="muted small" style="margin-top:12px">Big number = median weight of advice. Automation bias shows as a high number on the right and an error that grows after advice.</p>`;
  }

  function taskTable(R, color) {
    $("#taskTable").innerHTML = `<table><thead><tr><th>Product</th><th class="num">Expected</th>${R.groups.map(x => `<th class="num"><span class="prod-dot" style="background:${color[x.key]}"></span>${esc(x.label)}</th>`).join("")}</tr></thead><tbody>` +
      R.taskTable.map(t => `<tr><td><span class="prod-dot" style="background:${productColor(t.label)}"></span>${esc(productShort(t.label))}</td><td class="num"><b>${fmt(t.mu, 0)}</b></td>${R.groups.map(x => {
        const c = t.by[x.key]; if (!c) return `<td class="num">–</td>`;
        const dev = (c.mean - t.mu) / t.mu * 100;
        return `<td class="num">${fmt(c.mean, 0)} <span class="small ${Math.abs(dev) > 10 ? "bad" : "muted"}">${dev >= 0 ? "+" : ""}${fmt(dev, 0)}%</span><br><span class="muted small">n=${c.n}</span></td>`;
      }).join("")}</tr>`).join("") + `</tbody></table>`;
  }

  function stack(title, counts, palette) {
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const keys = Object.keys(counts);
    return `<div class="mini-h">${title}</div><div class="stack">${keys.map((k, i) => `<span title="${esc(k)}: ${counts[k]}" style="width:${counts[k] / total * 100}%;background:${palette[i % palette.length]}"></span>`).join("")}</div>
      <div class="stack-legend">${keys.map((k, i) => `<span><i style="background:${palette[i % palette.length]}"></i>${esc(k)} ${counts[k]} (${fmt(counts[k] / total * 100, 0)}%)</span>`).join("")}</div>`;
  }
  function sample(people) {
    const by = {}; people.forEach(r => { by[r.participant_id] = r; });
    const ps = Object.values(by);
    if (!ps.length) { $("#sample").innerHTML = `<p class="muted small">No participants yet.</p>`; return; }
    const count = (f, order) => {
      const c = {}; (order || []).forEach(o => { c[o] = 0; });
      ps.forEach(p => { const v = f(p) || "Not given"; c[v] = (c[v] || 0) + 1; });
      Object.keys(c).forEach(k => { if (!c[k]) delete c[k]; });
      return c;
    };
    const pal = ["#1d4ed8", "#0f766e", "#f59e0b", "#e11d48", "#6d28d9", "#64748b"];
    const cap = s => s ? s[0].toUpperCase() + s.slice(1) : "";
    $("#sample").innerHTML =
      stack("Group", count(p => p.mode === "human_ai" ? "With AI advice" : "Alone", ["Alone", "With AI advice"]), ["var(--g-human)", "var(--g-after)"]) +
      stack("Studied OM / forecasting", count(p => p.background_om === "yes" ? "Yes" : p.background_om === "no" ? "No" : "", ["No", "Yes"]), ["#0f766e", "#f59e0b"]) +
      stack("Forecasts at work", count(p => cap(p.forecasting_experience), ["Never", "Sometimes", "Regularly"]), pal) +
      stack("Age", count(p => p.age_band, ["18–22", "23–27", "28–35", "36–50", "Over 50"]), pal);
  }

  function timeline(people) {
    const by = {}; people.forEach(r => { by[r.participant_id] = r.submitted_at || r.started_at; });
    const days = {};
    const dayKey = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    Object.values(by).forEach(t => { const d = new Date(t); if (isNaN(d)) return; const k = dayKey(d); days[k] = (days[k] || 0) + 1; });
    const keys = Object.keys(days).sort();
    if (!keys.length) { $("#timeline").innerHTML = `<p class="muted small">No dated responses yet.</p>`; return; }
    const start = new Date(keys[0] + "T00:00"), end = new Date();
    const all = []; for (let d = new Date(start); d <= end && all.length < 60; d.setDate(d.getDate() + 1)) all.push(dayKey(d));
    if (!all.length) all.push(keys[0]);
    const W = 520, H = 150, pad = { l: 26, r: 6, t: 10, b: 24 };
    const max = Math.max(1, ...all.map(k => days[k] || 0));
    const bw = (W - pad.l - pad.r) / Math.max(all.length, 7);
    let total = 0;
    let s = `<line x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}" stroke="var(--border)"/>`;
    s += `<text x="${pad.l - 6}" y="${pad.t + 4}" text-anchor="end">${max}</text><text x="${pad.l - 6}" y="${H - pad.b}" text-anchor="end">0</text>`;
    all.forEach((k, i) => {
      const v = days[k] || 0; total += v;
      const h = (H - pad.t - pad.b) * v / max, x = pad.l + i * bw;
      s += `<rect class="bar" x="${x + bw * 0.15}" y="${H - pad.b - h}" width="${bw * 0.7}" height="${Math.max(0, h)}" rx="${Math.min(4, bw * 0.3)}"/>`;
      s += `<rect class="hit" data-t="${k}: ${v} participant${v === 1 ? "" : "s"}" x="${x}" y="${pad.t}" width="${bw}" height="${H - pad.t - pad.b}"/>`;
      if (i === 0 || i === all.length - 1 || (all.length > 6 && i % Math.ceil(all.length / 5) === 0))
        s += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${new Date(k + "T00:00").toLocaleDateString([], { day: "numeric", month: "short" })}</text>`;
    });
    $("#timeline").innerHTML = `<p class="muted small">${total} participant${total === 1 ? "" : "s"} over ${all.length} day${all.length === 1 ? "" : "s"}</p><div class="tl"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Participants per day">${s}</svg></div>`;
    let tip = document.querySelector(".tip"); if (!tip) { tip = document.createElement("div"); tip.className = "tip"; document.body.appendChild(tip); }
    $("#timeline").querySelectorAll("rect.hit").forEach(r => {
      r.addEventListener("mousemove", e => { tip.textContent = r.dataset.t; tip.style.left = (e.clientX + 12) + "px"; tip.style.top = (e.clientY - 30) + "px"; tip.classList.add("show"); });
      r.addEventListener("mouseleave", () => tip.classList.remove("show"));
    });
  }

  function timing(rows) {
    const med = f => S.median(rows.map(f).filter(isFinite));
    const hInit = med(r => r.mode === "human" ? num(r.initial_time_ms) / 1000 : NaN);
    const aInit = med(r => r.mode === "human_ai" ? num(r.initial_time_ms) / 1000 : NaN);
    const aFin = med(r => r.mode === "human_ai" ? num(r.final_time_ms) / 1000 : NaN);
    $("#timing").innerHTML = `<div class="mini-h">Median seconds per round</div>
      <div class="woa-box" style="margin-top:6px"><dl>
        <dt>Alone</dt><dd>${fmt(hInit, 0)} s</dd>
        <dt>With AI: first answer</dt><dd>${fmt(aInit, 0)} s</dd>
        <dt>With AI: deciding after advice</dt><dd>${fmt(aFin, 0)} s</dd>
      </dl></div>`;
  }

  function summary(R) {
    $("#summaryTable").innerHTML = `<table><thead><tr><th>Measure</th><th class="num">Ideal</th>${R.groups.map(x => `<th class="num">${esc(x.label)}</th>`).join("")}</tr></thead><tbody>` +
      M.METRICS.map(m => `<tr><td>${m.label} <span class="muted small">(${m.unit})</span></td><td class="num">${m.ideal}</td>${R.groups.map(x => `<td class="num">${fmt(x.v[m.key], m.unit === "index" ? 2 : 1)} <span class="muted small">n=${x.cnt[m.key]}</span></td>`).join("")}</tr>`).join("") +
      `</tbody></table>`;
  }

  $("#exportRows").addEventListener("click", () => {
    const rows = M.enrich(allRows());
    const extra = ["initial_err_pct", "initial_coverage_pct", "initial_chase_index", "final_err_pct", "final_coverage_pct", "final_chase_index", "woa"];
    const cols = C.COLUMNS.concat(extra);
    const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    C.download("forecast_analysis_rows.csv", [cols.join(",")].concat(rows.map(r => cols.map(c => q(r[c])).join(","))).join("\n"));
  });
  $("#exportSummary").addEventListener("click", () => {
    const L = window.__lastResult; if (!L) return;
    const g = L.R.groups;
    const lines = [["measure", "unit", "ideal"].concat(g.map(x => x.label)).map(v => `"${v}"`).join(",")];
    M.METRICS.forEach(m => lines.push([m.label, m.unit, m.ideal].concat(g.map(x => isFinite(x.v[m.key]) ? x.v[m.key].toFixed(3) : "")).map(v => `"${v}"`).join(",")));
    C.download("forecast_summary.csv", lines.join("\n"));
  });
})();
