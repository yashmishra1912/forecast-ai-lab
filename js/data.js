/* Forecast AI Lab — task generation and scoring.
   Works in the browser (window.FAL) and in Node (module.exports). */
(function (root) {
  "use strict";

  // ---------- seeded random numbers ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normalGen(rand) {
    return function () {
      let u = 0, v = 0;
      while (u === 0) u = rand();
      while (v === 0) v = rand();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
  }
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  // residuals with zero mean and zero linear slope, so the history shows
  // no accidental trend and its average equals the true level
  function cleanResiduals(n, sd, normal) {
    const r = [];
    for (let i = 0; i < n; i++) r.push(normal() * sd);
    const xbar = (n - 1) / 2;
    const rbar = r.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) { sxy += (i - xbar) * (r[i] - rbar); sxx += (i - xbar) * (i - xbar); }
    const b = sxy / sxx;
    return r.map((v, i) => v - rbar - b * (i - xbar));
  }

  // ---------- one task ----------
  // Returns everything needed to show the task and to score answers.
  function buildTask(spec, weeks, seed, cond) {
    const normal = normalGen(mulberry32(seed));
    const t = {
      task_id: spec.id, task_type: spec.type, product: spec.product,
      place: spec.place, unit: spec.unit, weeks: weeks,
      promo_weeks: [], next_is_promo: false,
      shock_direction: "", anchor_condition: "", anchor_value: ""
    };
    let hist = [];
    let tries = 0;
    for (;;) {
      tries++;
      if (spec.type === "stable") {
        const r = cleanResiduals(weeks - 1, spec.sd, normal);
        hist = r.map(v => spec.mu + v);
        const dir = cond.shock === "down" ? -1 : 1;
        hist.push(spec.mu + dir * spec.shock_sd * spec.sd);
        t.shock_direction = cond.shock;
        t.true_mean = spec.mu; t.true_sd = spec.sd;
      } else if (spec.type === "trend") {
        const r = cleanResiduals(weeks, spec.sd, normal);
        hist = r.map((v, i) => spec.start + spec.slope * i + v);
        t.true_mean = spec.start + spec.slope * weeks; t.true_sd = spec.sd;
      } else if (spec.type === "promo") {
        const r = cleanResiduals(weeks, spec.sd, normal);
        hist = r.map((v, i) => {
          const wk = i + 1;
          const base = spec.mu + v;
          return spec.promo_weeks.indexOf(wk) >= 0 ? base * spec.lift : base;
        });
        t.promo_weeks = spec.promo_weeks.slice();
        t.next_is_promo = true;
        t.true_mean = spec.mu * spec.lift; t.true_sd = spec.sd * spec.lift;
      } else if (spec.type === "anchor") {
        const r = cleanResiduals(weeks, spec.sd, normal);
        hist = r.map(v => spec.mu + v);
        t.anchor_condition = cond.anchor;
        t.anchor_value = cond.anchor === "low" ? spec.anchor_low : cond.anchor === "high" ? spec.anchor_high : "";
        t.true_mean = spec.mu; t.true_sd = spec.sd;
      } else {
        throw new Error("Unknown task type " + spec.type);
      }
      // Keep the final week ordinary (except the deliberate shock), so only
      // the stable task tests reaction to an unusual last week.
      const lastIdx = weeks - 1;
      const expectedLast = spec.type === "trend" ? spec.start + spec.slope * lastIdx
        : spec.type === "promo" ? (spec.promo_weeks.indexOf(weeks) >= 0 ? spec.mu * spec.lift : spec.mu)
        : spec.mu;
      const lastOk = spec.type === "stable" || Math.abs(hist[lastIdx] - expectedLast) <= 0.5 * spec.sd;
      if (lastOk || tries > 200) break;
    }
    t.history = hist.map(v => Math.max(0, Math.round(v)));
    t.last_value = t.history[weeks - 1];
    t.true_p05 = t.true_mean - 1.645 * t.true_sd;
    t.true_p95 = t.true_mean + 1.645 * t.true_sd;
    return t;
  }

  // ---------- AI advice shown to the human + AI group ----------
  function aiAdvice(task, wrongDir, design) {
    const size = design.ai_advice.wrong_size_fraction_of_mean;
    const shift = wrongDir === "high" ? size * task.true_mean : wrongDir === "low" ? -size * task.true_mean : 0;
    const f = Math.round(task.true_mean + shift);
    const lo = Math.max(0, Math.round(task.true_p05 + shift));
    const hi = Math.round(task.true_p95 + shift);
    const msg = design.ai_advice.message
      .replace("{f}", f).replace("{lo}", lo).replace("{hi}", hi).replace("{unit}", task.unit);
    return { ai_forecast: f, ai_low: lo, ai_high: hi, ai_correct: wrongDir ? 0 : 1, ai_wrong_direction: wrongDir || "", ai_message: msg };
  }

  // ---------- a full set of tasks for one participant ----------
  function pick(rand, arr) { return arr[Math.floor(rand() * arr.length)]; }
  function shuffle(rand, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }

  function assignConditions(design, seed, overrides) {
    overrides = overrides || {};
    const rand = mulberry32(seed ^ 0x9e3779b9);
    const w = design.conditions.mode_weights;
    const total = Object.values(w).reduce((a, b) => a + b, 0);
    let x = rand() * total, mode = "human";
    for (const k of Object.keys(w)) { if (x < w[k]) { mode = k; break; } x -= w[k]; }
    const cond = {
      mode: mode,
      anchor: pick(rand, design.conditions.anchor),
      shock: pick(rand, design.conditions.shock)
    };
    const order = shuffle(rand, design.tasks.map(t => t.id));
    const wrongTasks = shuffle(rand, design.tasks.map(t => t.id)).slice(0, design.ai_advice.wrong_tasks_per_participant);
    const wrongDirs = {};
    wrongTasks.forEach(id => { wrongDirs[id] = rand() < 0.5 ? "low" : "high"; });
    for (const k of ["mode", "anchor", "shock"]) if (overrides[k]) cond[k] = overrides[k];
    if (overrides.ai === "accurate") { for (const k in wrongDirs) delete wrongDirs[k]; }
    else if (overrides.ai === "low" || overrides.ai === "high") {
      for (const k in wrongDirs) wrongDirs[k] = overrides.ai;
    }
    cond.order = order;
    cond.wrongDirs = wrongDirs;
    return cond;
  }

  function buildSession(design, seed, overrides) {
    const cond = assignConditions(design, seed, overrides);
    const specs = {};
    design.tasks.forEach(s => { specs[s.id] = s; });
    const tasks = cond.order.map((id, i) => {
      const t = buildTask(specs[id], design.weeks, (seed + 7919 * (i + 1) + hashSeed(id)) >>> 0, cond);
      t.task_order = i + 1;
      t.bias = specs[id].bias;
      t.color = specs[id].color || "#1d4ed8";
      t.short_name = specs[id].short_name || specs[id].product;
      if (cond.mode === "human_ai") Object.assign(t, aiAdvice(t, cond.wrongDirs[id], design));
      return t;
    });
    return { cond: cond, tasks: tasks };
  }

  // ---------- scoring ----------
  function normCdf(z) {
    // Abramowitz–Stegun 7.1.26 approximation of erf
    const s = z < 0 ? -1 : 1; const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return 0.5 * (1 + s * y);
  }
  // probability that next week's demand falls inside [lo, hi]
  function coverage(lo, hi, mean, sd) {
    if (lo === "" || hi === "" || lo == null || hi == null || isNaN(lo) || isNaN(hi)) return NaN;
    return normCdf((hi - mean) / sd) - normCdf((lo - mean) / sd);
  }

  const api = { mulberry32, normalGen, hashSeed, buildTask, aiAdvice, assignConditions, buildSession, normCdf, coverage };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FAL = api;
})(typeof window !== "undefined" ? window : this);
