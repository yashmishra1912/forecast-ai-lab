/* Forecast AI Lab — results dashboard */
(function () {
  "use strict";
  const M = window.FALMetrics, C = window.FALCSV;
  const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)",
    "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  let sources = {};   // key -> row (deduplicated)
  let lastResult = null;
  const $ = s => document.querySelector(s);

  function keyOf(r) { return [r.participant_id, r.task_id, r.mode, r.provider, r.model, r.effort].join("¦"); }
  function addRows(rows, label) {
    let added = 0;
    rows.forEach(r => { if (!r.participant_id || !r.task_id) return; const k = keyOf(r); if (!sources[k]) added++; sources[k] = r; });
    $("#loadStatus").textContent = `${label}: ${added} new answers added. Total answers loaded: ${Object.keys(sources).length}.`;
    render();
  }

  $("#files").addEventListener("change", e => {
    const files = Array.from(e.target.files);
    Promise.all(files.map(f => f.text())).then(texts => {
      const rows = [].concat.apply([], texts.map(t => C.parseCSV(t)));
      addRows(rows, files.length + " file(s)");
    });
  });
  $("#loadLocal").addEventListener("click", () => addRows(C.loadStored().map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)]))), "This device"));
  $("#excludeDemo").addEventListener("change", render);
  $("#excludeOM").addEventListener("change", render);

  function refreshLocal() { $("#localCount").textContent = C.loadStored().length + " answers stored"; }
  $("#dlLocal").addEventListener("click", () => C.download("forecast_device_responses.csv", C.toCSV(C.loadStored())));
  $("#clearLocal").addEventListener("click", () => {
    if (confirm("Delete all responses stored in this browser? Download them first if you need them. This cannot be undone.")) { C.clearStored(); refreshLocal(); }
  });
  refreshLocal();

  function fmt(v, d) { return isFinite(v) ? (+v).toFixed(d == null ? 1 : d) : "–"; }
  function fmtP(p) { return !isFinite(p) ? "–" : p < 0.001 ? "<0.001" : p.toFixed(3); }

  function activeRows() {
    let rows = Object.values(sources);
    if ($("#excludeDemo").checked) rows = rows.filter(r => String(r.is_demo) !== "1");
    if ($("#excludeOM").checked) rows = rows.filter(r => r.background_om !== "yes");
    return rows;
  }

  function render() {
    const rows = activeRows();
    if (!rows.length) { $("#results").classList.add("hidden"); return; }
    $("#results").classList.remove("hidden");
    const R = M.compute(rows);
    lastResult = { R, rows };
    const color = {}; R.groups.forEach((g, i) => { color[g.key] = COLORS[i % COLORS.length]; });

    // KPIs
    const modeCount = m => new Set(rows.filter(r => r.mode === m).map(r => r.participant_id)).size;
    $("#kpis").innerHTML = [
      ["Human only participants", modeCount("human")],
      ["Human + AI participants", modeCount("human_ai")],
      ["AI-only runs", modeCount("ai_only")],
      ["Answers loaded", rows.length]
    ].map(([l, v]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("") +
      R.groups.filter(g => isFinite(R.bg[g.key])).map(g => `<div class="kpi"><b>${fmt(R.bg[g.key], 0)}%</b><span>${g.label}: studied OM / forecasting</span></div>`).join("");

    // legend + facets
    $("#legend").innerHTML = R.groups.map(g => `<span><i style="background:${color[g.key]}"></i>${g.label} (n=${g.n})</span>`).join("");
    $("#facets").innerHTML = "";
    M.METRICS.forEach(m => $("#facets").appendChild(facet(m, R.groups, color)));

    // summary table
    $("#summaryTable").innerHTML = `<table><thead><tr><th>Measure</th><th class="num">Unbiased</th>${R.groups.map(g => `<th class="num">${g.label}</th>`).join("")}</tr></thead><tbody>` +
      M.METRICS.map(m => `<tr><td>${m.label} <span class="muted small">(${m.unit})</span></td><td class="num">${m.ideal}</td>${R.groups.map(g => `<td class="num">${fmt(g.v[m.key], m.unit === "index" ? 2 : 1)} <span class="muted small">n=${g.cnt[m.key]}</span></td>`).join("")}</tr>`).join("") +
      `</tbody></table>`;

    const others = R.groups.filter(g => g.key !== "human");
    const hasHuman = R.groups.some(g => g.key === "human");
    $("#reductionTable").innerHTML = !hasHuman || !others.length ? `<p class="muted small">Needs Human-only data and at least one other group.</p>` :
      `<table><thead><tr><th>Measure</th>${others.map(g => `<th class="num">${g.label}<br><span class="muted small">reduction · p</span></th>`).join("")}</tr></thead><tbody>` +
      M.METRICS.map(m => `<tr><td>${m.label}${m.key === "anchor_gap" ? `<br><span class="muted small">p = is the gap different from 0 within that group (Human only: p = ${fmtP((R.groups.find(g => g.key === "human") || {}).anchorP)})</span>` : ""}</td>${others.map(g => `<td class="num">${fmt(g.red[m.key], 0)}% · ${fmtP(g.p[m.key])}</td>`).join("")}</tr>`).join("") +
      `</tbody></table>`;

    // WOA
    const w = R.woa;
    const hasHA = rows.some(r => r.mode === "human_ai");
    $("#woaTable").innerHTML = !hasHA ? `<p class="muted small">No Human + AI responses loaded yet.</p>` :
      `<table><thead><tr><th>AI advice</th><th class="num">Answers</th><th class="num">Median WOA</th><th class="num">Mean WOA (0–1)</th><th class="num">Moved ≥ halfway to AI</th><th class="num">|Error| before advice</th><th class="num">|Error| after advice</th><th class="num">p (change)</th></tr></thead><tbody>` +
      ["accurate", "wrong"].map(k => `<tr><td>${k === "accurate" ? "Accurate" : "Deliberately wrong (±25%)"}</td><td class="num">${w[k].n}</td><td class="num">${fmt(w[k].median, 2)}</td><td class="num">${fmt(w[k].mean01, 2)}</td><td class="num">${fmt(w[k].share_half, 0)}%</td><td class="num">${fmt(w[k].before)}%</td><td class="num">${fmt(w[k].after)}%</td><td class="num">${fmtP(w[k].p_change)}</td></tr>`).join("") +
      `</tbody></table><p class="small muted" style="margin-top:8px">Automation bias shows up as a high WOA on wrong advice and an error that gets bigger after advice.</p>`;

    // tasks
    $("#taskTable").innerHTML = `<table><thead><tr><th>Product (condition)</th><th class="num">Expected demand</th>${R.groups.map(g => `<th class="num">${g.label}</th>`).join("")}</tr></thead><tbody>` +
      R.taskTable.map(t => `<tr><td>${t.label}</td><td class="num">${fmt(t.mu, 1)}</td>${R.groups.map(g => { const c = t.by[g.key]; return `<td class="num">${c ? fmt(c.mean, 1) + ` <span class="muted small">n=${c.n}</span>` : "–"}</td>`; }).join("")}</tr>`).join("") +
      `</tbody></table>`;
  }

  // one small bar chart per measure
  function facet(m, groups, color) {
    const div = document.createElement("div");
    div.className = "facet";
    div.innerHTML = `<h3>${m.label}</h3><div class="sub">${m.sub}</div>`;
    const vals = groups.map(g => g.v[m.key]).filter(isFinite);
    const W = 320, H = 190, pad = { l: 8, r: 8, t: 18, b: 22 };
    let lo = Math.min(0, m.ideal, ...vals), hi = Math.max(0, m.ideal, ...vals);
    if (m.key === "coverage") { lo = 0; hi = 100; }
    if (hi === lo) hi = lo + 1;
    const span = hi - lo; lo -= span * 0.08 * (lo < 0 ? 1 : 0); hi += span * 0.12;
    const y = v => pad.t + (H - pad.t - pad.b) * (hi - v) / (hi - lo);
    const n = groups.length, slot = (W - pad.l - pad.r) / n, bw = Math.min(44, slot * 0.6);
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", m.label + " by group");
    let s = `<line class="base" x1="${pad.l}" x2="${W - pad.r}" y1="${y(0)}" y2="${y(0)}"/>`;
    groups.forEach((g, i) => {
      const v = g.v[m.key]; const cx = pad.l + slot * (i + 0.5);
      if (!isFinite(v)) { s += `<text x="${cx}" y="${y(0) - 6}" text-anchor="middle">n/a</text>`; return; }
      const y0 = y(0), y1 = y(v), top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
      const r = Math.min(4, h / 2);
      // rounded data-end, square at the baseline
      const x0 = cx - bw / 2, x1 = cx + bw / 2;
      const path = v >= 0
        ? `M${x0},${y0} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r} V${y0} Z`
        : `M${x0},${y0} V${top + h - r} Q${x0},${top + h} ${x0 + r},${top + h} H${x1 - r} Q${x1},${top + h} ${x1},${top + h - r} V${y0} Z`;
      s += `<path d="${path}" style="fill:${color[g.key]}"><title>${g.label}: ${fmt(v, m.unit === "index" ? 2 : 1)} ${m.unit} (n=${g.cnt[m.key]})</title></path>`;
      s += `<text class="val" x="${cx}" y="${v >= 0 ? y1 - 6 : y1 + 15}" text-anchor="middle">${fmt(v, m.unit === "index" ? 2 : 1)}</text>`;
    });
    if (m.ideal !== 0) s += `<line class="ref" x1="${pad.l}" x2="${W - pad.r}" y1="${y(m.ideal)}" y2="${y(m.ideal)}"/><text x="${W - pad.r}" y="${y(m.ideal) - 4}" text-anchor="end">${m.ideal} = unbiased</text>`;
    else s += `<text x="${W - pad.r}" y="${pad.t - 6}" text-anchor="end">0 = unbiased</text>`;
    svg.innerHTML = s;
    div.appendChild(svg);
    return div;
  }

  $("#exportRows").addEventListener("click", () => {
    const rows = M.enrich(activeRows());
    const extra = ["initial_err_pct", "initial_coverage_pct", "initial_chase_index", "final_err_pct", "final_coverage_pct", "final_chase_index", "woa"];
    const cols = C.COLUMNS.concat(extra);
    const esc = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    C.download("forecast_analysis_rows.csv", [cols.join(",")].concat(rows.map(r => cols.map(c => esc(r[c])).join(","))).join("\n"));
  });
  $("#exportSummary").addEventListener("click", () => {
    if (!lastResult) return;
    const g = lastResult.R.groups;
    const lines = [["measure", "unit", "unbiased"].concat(g.map(x => x.label)).join(",")];
    M.METRICS.forEach(m => lines.push([m.label, m.unit, m.ideal].concat(g.map(x => isFinite(x.v[m.key]) ? x.v[m.key].toFixed(3) : "")).map(v => `"${v}"`).join(",")));
    C.download("forecast_summary.csv", lines.join("\n"));
  });
})();
