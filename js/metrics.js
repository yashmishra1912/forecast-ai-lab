/* Forecast AI Lab — bias measures computed from response rows. */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const S = isNode ? require("./stats.js") : root.FALStats;
  const D = isNode ? require("./data.js") : root.FAL;

  function n(v) { return v === "" || v === null || v === undefined ? NaN : Number(v); }

  const METRICS = [
    { key: "noise_chasing", label: "Noise chasing", unit: "index", ideal: 0,
      sub: "Stable product after an unusual last week. 0 = ignored the blip, 1 = forecast equal to last week." },
    { key: "trend_err", label: "Trend forecast error", unit: "%", ideal: 0,
      sub: "Growing product. Negative = forecast too low (under-reacting to the trend)." },
    { key: "promo_err", label: "Promotion forecast error", unit: "%", ideal: 0,
      sub: "Promotion week. Positive = too optimistic about the promotion." },
    { key: "anchor_gap", label: "Anchoring effect", unit: "pp", ideal: 0,
      sub: "Forecast error with the high anchor minus with the low anchor (percentage points)." },
    { key: "coverage", label: "90% range coverage", unit: "%", ideal: 90,
      sub: "Chance the real demand falls inside the stated range. Below 90 = over-confident." },
    { key: "mae", label: "Average absolute error", unit: "%", ideal: 0,
      sub: "Across all products, size of the miss as a % of expected demand." }
  ];

  function groupOf(r) {
    if (r.mode === "human") return { key: "human", label: "Human only", which: "final" };
    if (r.mode === "ai_only") {
      const lab = [r.model || r.provider || "AI", r.effort ? "(" + r.effort + ")" : ""].join(" ").trim();
      return { key: "ai:" + [r.provider, r.model, r.effort].join("|"), label: "AI only: " + lab, which: "final" };
    }
    return null; // human_ai handled separately (two views)
  }

  // Expand rows into observations (one per group view).
  function observations(rows) {
    const out = [];
    rows.forEach(r => {
      const base = {
        pid: r.participant_id, task_type: r.task_type, task_id: r.task_id,
        mu: n(r.true_mean), sd: n(r.true_sd), last: n(r.last_value),
        shock: r.shock_direction, anchor: r.anchor_condition, row: r
      };
      const mk = (g, which) => {
        const f = n(r[which + "_forecast"]), lo = n(r[which + "_low"]), hi = n(r[which + "_high"]);
        if (!isFinite(f)) return;
        const o = Object.assign({}, base, { group: g.key, glabel: g.label, f, lo, hi });
        o.err_pct = (f - o.mu) / o.mu * 100;
        o.abs_err_pct = Math.abs(o.err_pct);
        o.chase = o.task_type === "stable" && o.last !== o.mu ? (f - o.mu) / (o.last - o.mu) : NaN;
        o.coverage = D.coverage(lo, hi, o.mu, o.sd) * 100;
        out.push(o);
      };
      if (r.mode === "human_ai") {
        mk({ key: "ha_before", label: "Human + AI (before advice)" }, "initial");
        if (n(r.ai_correct) !== 0) mk({ key: "ha_after", label: "Human + AI (after advice)" }, "final");
      } else {
        const g = groupOf(r); if (g) mk(g, g.which);
      }
    });
    return out;
  }

  function byPid(obs, field) {
    const m = {};
    obs.forEach(o => { if (isFinite(o[field])) (m[o.pid] = m[o.pid] || []).push(o[field]); });
    return Object.values(m).map(a => S.mean(a));
  }

  // per-group raw samples for each metric (used for means and t-tests)
  function samples(obs) {
    return {
      noise_chasing: obs.filter(o => o.task_type === "stable").map(o => o.chase),
      trend_err: obs.filter(o => o.task_type === "trend").map(o => o.err_pct),
      promo_err: obs.filter(o => o.task_type === "promo").map(o => o.err_pct),
      anchor_high: obs.filter(o => o.task_type === "anchor" && o.anchor === "high").map(o => o.err_pct),
      anchor_low: obs.filter(o => o.task_type === "anchor" && o.anchor === "low").map(o => o.err_pct),
      coverage: byPid(obs, "coverage"),
      mae: byPid(obs, "abs_err_pct")
    };
  }

  const ORDER = ["human", "ha_before", "ha_after"];
  function compute(rows) {
    const obs = observations(rows);
    const groups = [];
    const seen = {};
    obs.forEach(o => { if (!seen[o.group]) { seen[o.group] = { key: o.group, label: o.glabel, obs: [] }; groups.push(seen[o.group]); } seen[o.group].obs.push(o); });
    groups.sort((a, b) => {
      const ia = ORDER.indexOf(a.key), ib = ORDER.indexOf(b.key);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.label.localeCompare(b.label);
    });
    groups.forEach(g => {
      g.n = new Set(g.obs.map(o => o.pid)).size;
      g.s = samples(g.obs);
      g.v = {
        noise_chasing: S.mean(g.s.noise_chasing),
        trend_err: S.mean(g.s.trend_err),
        promo_err: S.mean(g.s.promo_err),
        anchor_gap: S.mean(g.s.anchor_high) - S.mean(g.s.anchor_low),
        coverage: S.mean(g.s.coverage),
        mae: S.mean(g.s.mae)
      };
      g.cnt = {
        noise_chasing: g.s.noise_chasing.filter(isFinite).length,
        trend_err: g.s.trend_err.length, promo_err: g.s.promo_err.length,
        anchor_gap: g.s.anchor_high.length + g.s.anchor_low.length,
        coverage: g.s.coverage.length, mae: g.s.mae.length
      };
      g.anchorP = S.welch(g.s.anchor_high, g.s.anchor_low).p;
    });
    const human = groups.find(g => g.key === "human");
    groups.forEach(g => {
      g.red = {}; g.p = {};
      METRICS.forEach(m => {
        if (m.key === "anchor_gap") { g.p[m.key] = g.anchorP; }
        else if (human && g !== human) {
          const sa = m.key === "coverage" ? g.s.coverage : g.s[m.key];
          const sb = m.key === "coverage" ? human.s.coverage : human.s[m.key];
          g.p[m.key] = S.welch(sa, sb).p;
        } else g.p[m.key] = NaN;
        if (human && g !== human) {
          const bh = Math.abs(human.v[m.key] - m.ideal), bg = Math.abs(g.v[m.key] - m.ideal);
          g.red[m.key] = bh > 0 ? (bh - bg) / bh * 100 : NaN;
        }
      });
    });

    // automation bias (human + AI rows only)
    const woa = { accurate: [], wrong: [] };
    rows.filter(r => r.mode === "human_ai").forEach(r => {
      const i = n(r.initial_forecast), f = n(r.final_forecast), a = n(r.ai_forecast), mu = n(r.true_mean);
      if (![i, f, a, mu].every(isFinite)) return;
      const k = n(r.ai_correct) === 0 ? "wrong" : "accurate";
      woa[k].push({ w: a !== i ? (f - i) / (a - i) : NaN, before: Math.abs(i - mu) / mu * 100, after: Math.abs(f - mu) / mu * 100 });
    });
    const woaSummary = {};
    Object.keys(woa).forEach(k => {
      const a = woa[k], ws = a.map(x => x.w).filter(isFinite);
      woaSummary[k] = {
        n: a.length, nw: ws.length,
        median: S.median(ws),
        mean01: S.mean(ws.map(w => Math.max(0, Math.min(1, w)))),
        share_half: ws.length ? ws.filter(w => w >= 0.5).length / ws.length * 100 : NaN,
        before: S.mean(a.map(x => x.before)), after: S.mean(a.map(x => x.after)),
        p_change: S.welch(a.map(x => x.after - x.before), a.map(() => 0)).p
      };
    });

    // average forecast by task / condition
    const cells = {};
    obs.forEach(o => {
      let label = o.row.product;
      if (o.task_type === "stable") label += " (last week " + (o.shock === "down" ? "unusually low" : "unusually high") + ")";
      if (o.task_type === "anchor") label += " (anchor: " + (o.anchor || "none") + ")";
      const key = label;
      cells[key] = cells[key] || { label, mu: [], by: {} };
      cells[key].mu.push(o.mu);
      (cells[key].by[o.group] = cells[key].by[o.group] || []).push(o.f);
    });
    const taskTable = Object.values(cells).sort((a, b) => a.label.localeCompare(b.label)).map(c => ({
      label: c.label, mu: S.mean(c.mu),
      by: Object.fromEntries(Object.entries(c.by).map(([k, v]) => [k, { mean: S.mean(v), n: v.length }]))
    }));

    // background mix
    const bg = {};
    groups.forEach(g => {
      const ids = {}; g.obs.forEach(o => { ids[o.pid] = o.row.background_om; });
      const vals = Object.values(ids).filter(v => v);
      bg[g.key] = vals.length ? vals.filter(v => v === "yes").length / vals.length * 100 : NaN;
    });

    return { obs, groups, woa: woaSummary, taskTable, bg };
  }

  // per-row export with computed measures
  function enrich(rows) {
    return rows.map(r => {
      const mu = n(r.true_mean), sd = n(r.true_sd), last = n(r.last_value);
      const out = Object.assign({}, r);
      ["initial", "final"].forEach(w => {
        const f = n(r[w + "_forecast"]);
        out[w + "_err_pct"] = isFinite(f) ? +((f - mu) / mu * 100).toFixed(3) : "";
        out[w + "_coverage_pct"] = isFinite(f) ? +(D.coverage(n(r[w + "_low"]), n(r[w + "_high"]), mu, sd) * 100).toFixed(2) : "";
        out[w + "_chase_index"] = r.task_type === "stable" && isFinite(f) ? +((f - mu) / (last - mu)).toFixed(4) : "";
      });
      const i = n(r.initial_forecast), f = n(r.final_forecast), a = n(r.ai_forecast);
      out.woa = r.mode === "human_ai" && [i, f, a].every(isFinite) && a !== i ? +((f - i) / (a - i)).toFixed(4) : "";
      return out;
    });
  }

  const api = { METRICS, compute, enrich, observations };
  if (isNode) module.exports = api; else root.FALMetrics = api;
})(typeof window !== "undefined" ? window : this);
