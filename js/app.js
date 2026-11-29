/* Forecast AI Lab — participant flow */
(function () {
  "use strict";
  const CFG = window.FAL_CONFIG || {};
  const app = document.getElementById("app");
  const stepsEl = document.getElementById("steps");
  const params = new URLSearchParams(location.search);
  const isDemo = params.get("demo") === "1";
  if (isDemo) document.getElementById("demoBanner").classList.remove("hidden");

  const state = { design: null, session: null, pid: "", seed: 0, startedAt: "", background: {}, rows: [], idx: 0 };

  const $ = sel => app.querySelector(sel);
  function h(html) { app.innerHTML = html; window.scrollTo({ top: 0 }); }
  function num(v) { const n = Number(v); return v === "" || v == null || isNaN(n) ? null : n; }
  function randId() {
    const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "P-";
    for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)];
    return s;
  }
  function setProductColour(c) { document.documentElement.style.setProperty("--p", c || "#1d4ed8"); }
  function weeks() { return state.design.weeks; }
  function nextWeek() { return state.design.weeks + 1; }

  // progress: one bar per product, in that product's colour
  function steps(current) {
    if (!state.session) { stepsEl.innerHTML = ""; return; }
    stepsEl.innerHTML = state.session.tasks.map((t, i) =>
      `<i class="${i < current ? "done" : i === current ? "now" : ""}" style="--c:${t.color}"></i>`).join("");
  }

  fetch("design.json?v=" + Date.now(), { cache: "no-store" })
    .then(r => r.json())
    .then(d => { state.design = d; (CFG.STUDY_CLOSED && !isDemo) ? closed() : welcome(); })
    .catch(() => h('<div class="card"><h2>The study could not load</h2><p class="muted">Refresh the page. If you opened the file from your computer, open it from the website link instead.</p></div>'));

  // ---------- closed ----------
  function closed() {
    setProductColour("#1d4ed8");
    h(`
    <div class="card hero">
      <div class="tag">${CFG.INSTITUTION_LINE || ""}</div>
      <h1>This study is now closed</h1>
      <p class="lede">Thank you to everyone who took part. ${CFG.CLOSED_LINE || ""} New answers are no longer being collected.</p>
      <div class="row end" style="margin-top:18px"><a class="primary btn-link" href="analysis.html">See the results</a></div>
    </div>`);
  }

  // ---------- welcome ----------
  function welcome() {
    setProductColour("#1d4ed8");
    const tiles = state.design.tasks.map(t => `<div style="--c:${t.color}"><span>${t.short_name || t.product}</span><span style="opacity:.85;font-weight:500;font-size:13px">${t.place}</span></div>`).join("");
    h(`
    <div class="card hero">
      <div class="tag">${CFG.INSTITUTION_LINE || ""}</div>
      <h1>Can you predict next week's demand?</h1>
      <p class="lede">You're the store manager. For four products you'll see the last ${weeks()} weeks of sales and decide how many
      units customers will want in week ${nextWeek()}.</p>
      <div class="hero-shelf">${tiles}</div>
      <div class="facts">
        <div><b>About ${CFG.ESTIMATED_MINUTES || 8} minutes</b>No prior knowledge needed</div>
        <div><b>Anonymous</b>No name or email collected</div>
        <div><b>Some get AI help</b>Use it or ignore it, it's your call</div>
      </div>
      <p class="small muted">We record your answers and how long each one takes. You can stop any time by closing the page; nothing is saved until you finish. ${CFG.CONTACT_LINE || ""}</p>
      <label class="check"><input type="checkbox" id="consent"> I am 18 or older and I agree to take part.</label>
      <div class="row end" style="margin-top:18px"><button id="go" class="primary" disabled>Start</button></div>
    </div>`);
    $("#consent").addEventListener("change", e => { $("#go").disabled = !e.target.checked; });
    $("#go").addEventListener("click", background);
  }

  // ---------- background ----------
  function background() {
    h(`
    <div class="card">
      <h2>A little about you</h2>
      <p class="muted small">This helps us compare groups. It can't be used to identify you.</p>
      <div class="field">
        <label for="om">Have you studied operations management, supply chain or demand forecasting in a course?</label>
        <select id="om"><option value="">Choose…</option><option value="yes">Yes</option><option value="no">No</option></select>
      </div>
      <div class="field">
        <label for="fx">Have you made sales or demand forecasts at work?</label>
        <select id="fx"><option value="">Choose…</option><option value="never">Never</option><option value="sometimes">Sometimes</option><option value="regularly">Regularly</option></select>
      </div>
      <div class="grid2">
        <div class="field">
          <label for="wx">Work experience</label>
          <select id="wx"><option value="">Choose…</option><option>None</option><option>Less than 2 years</option><option>2–5 years</option><option>More than 5 years</option></select>
        </div>
        <div class="field">
          <label for="age">Age</label>
          <select id="age"><option value="">Choose…</option><option>18–22</option><option>23–27</option><option>28–35</option><option>36–50</option><option>Over 50</option></select>
        </div>
      </div>
      <div class="err" id="err"></div>
      <div class="row end"><button id="go" class="primary">Continue</button></div>
    </div>`);
    $("#go").addEventListener("click", () => {
      const b = { background_om: $("#om").value, forecasting_experience: $("#fx").value, work_experience: $("#wx").value, age_band: $("#age").value };
      if (Object.values(b).some(v => !v)) { $("#err").textContent = "Answer all four questions to continue."; return; }
      state.background = b;
      startSession();
      instructions();
    });
  }

  function startSession() {
    state.pid = randId();
    state.seed = params.get("seed") ? (Number(params.get("seed")) >>> 0) : (Math.floor(Math.random() * 4294967295) >>> 0);
    const ov = {};
    if (params.get("mode") === "human" || params.get("mode") === "human_ai") ov.mode = params.get("mode");
    if (["low", "high", "none"].indexOf(params.get("anchor")) >= 0) ov.anchor = params.get("anchor");
    if (["up", "down"].indexOf(params.get("shock")) >= 0) ov.shock = params.get("shock");
    if (["accurate", "low", "high"].indexOf(params.get("ai")) >= 0) ov.ai = params.get("ai");
    state.session = FAL.buildSession(state.design, state.seed, ov);
    state.startedAt = new Date().toISOString();
    state.rows = []; state.idx = 0;
  }

  // ---------- instructions ----------
  function instructions() {
    steps(-1);
    const ai = state.session.cond.mode === "human_ai";
    h(`
    <div class="card">
      <h2>How each round works</h2>
      <div class="howto">
        <div><span class="n">1</span><p>Study the chart of weekly demand for weeks 1 to ${weeks()}. Hover over a point to see its number, or open <b>Show the numbers</b>.</p></div>
        <div><span class="n">2</span><p>Enter your <b>best single estimate</b> for week ${nextWeek()}.</p></div>
        <div><span class="n">3</span><p>Enter a <b>range you're 90% sure about</b>: wide enough that you'd be surprised only 1 time in 10 if the real number fell outside it.
          Your answer appears on the chart as you type.</p></div>
        ${ai ? `<div><span class="n ai">4</span><p>An <b>AI forecasting assistant</b> then shows its suggestion. Keep your answer or change it; your final answer is the one that counts.</p></div>` : ""}
      </div>
      <div class="context small">Unless a round says otherwise, week ${nextWeek()} is an ordinary week: no holidays, no price changes, no new competitors.
        Each product is separate; one product's sales tell you nothing about another's.</div>
      <div class="row end" style="margin-top:18px"><button id="go" class="primary">Start round 1</button></div>
    </div>`);
    $("#go").addEventListener("click", () => showTask(0));
  }

  // ---------- one round ----------
  function noteFor(t) {
    if (t.task_type === "promo")
      return `<div class="note promo"><b>Promotion:</b> weeks ${t.promo_weeks.join(", ")} had a promotion (shaded on the chart).
        <b>Week ${nextWeek()} has the same promotion again</b>: same discount, same in-store display.</div>`;
    return `<div class="note plain">Nothing unusual is planned for week ${nextWeek()}.</div>`;
  }
  function numbersGrid(t) {
    return `<details class="numbers"><summary>Show the numbers</summary><div class="numgrid">` +
      t.history.map((v, i) => `<div class="${(t.promo_weeks || []).indexOf(i + 1) >= 0 ? "promo" : ""}"><small>Week ${i + 1}</small>${v}</div>`).join("") +
      `</div></details>`;
  }
  function answerBlock(prefix, t, title, vals) {
    vals = vals || {};
    return `
      <h3>${title}</h3>
      <div class="grid2" style="align-items:end">
        <div class="field big">
          <label for="${prefix}f">Week ${nextWeek()} forecast (${t.unit})</label>
          <input type="number" inputmode="numeric" min="0" step="1" id="${prefix}f" value="${vals.f ?? ""}">
        </div>
        <div class="field">
          <label>I'm 90% sure it will be between</label>
          <div class="range">
            <input type="number" inputmode="numeric" min="0" step="1" id="${prefix}lo" aria-label="lower end of your range" value="${vals.lo ?? ""}">
            <span>and</span>
            <input type="number" inputmode="numeric" min="0" step="1" id="${prefix}hi" aria-label="upper end of your range" value="${vals.hi ?? ""}">
          </div>
        </div>
      </div>`;
  }
  function readInputs(prefix) {
    const f = num($("#" + prefix + "f").value), lo = num($("#" + prefix + "lo").value), hi = num($("#" + prefix + "hi").value);
    if (f === null || lo === null || hi === null) return { error: "Fill in your forecast and both ends of the range." };
    if (f < 0 || lo < 0 || hi < 0) return { error: "Numbers can't be negative." };
    if (!(lo <= f && f <= hi)) return { error: "Your forecast needs to sit inside your range (lower ≤ forecast ≤ upper)." };
    return { f, lo, hi };
  }
  function liveLink(prefix, chart) {
    const upd = () => chart.setMine(num($("#" + prefix + "f").value), num($("#" + prefix + "lo").value), num($("#" + prefix + "hi").value));
    ["f", "lo", "hi"].forEach(k => $("#" + prefix + k).addEventListener("input", upd));
    upd();
  }

  function showTask(i) {
    state.idx = i;
    const t = state.session.tasks[i];
    const total = state.session.tasks.length;
    const ai = state.session.cond.mode === "human_ai";
    setProductColour(t.color);
    steps(i);
    const hasAnchor = t.task_type === "anchor" && t.anchor_condition !== "none";
    const last = i + 1 === total;
    h(`
    <div class="card task">
      <div class="shelf">
        <span class="count">Round ${i + 1} of ${total}</span>
        <div class="where">${t.place.charAt(0).toUpperCase() + t.place.slice(1)}</div>
        <h2>${t.short_name}</h2>
        <div class="q">How many ${t.unit} will customers want in week ${nextWeek()}?</div>
      </div>
      <div class="task-body">
        ${noteFor(t)}
        <div id="chart"></div>
        <div class="legend"><span>Weekly demand</span>${t.promo_weeks.length ? '<span class="promo">Promotion week</span>' : ""}<span class="mine">Your forecast</span>${ai ? '<span class="ai">AI suggestion</span>' : ""}</div>
        ${numbersGrid(t)}
        ${hasAnchor ? `
        <div class="anchor-box" id="anchorBox">
          <p class="small">Before you forecast: head office's annual plan has a placeholder figure of <b>${t.anchor_value} ${t.unit} a week</b>.
          It was typed in before the shop opened and isn't based on any sales data.</p>
          <p style="margin-bottom:10px"><b>Will week ${nextWeek()} be higher or lower than ${t.anchor_value}?</b></p>
          <div class="row"><button class="choice" data-a="higher">Higher</button><button class="choice" data-a="lower">Lower</button></div>
        </div>` : ""}
        <div id="step1" class="answer ${hasAnchor ? "hidden" : ""}">
          ${answerBlock("a", t, ai ? "Your first answer" : "Your answer")}
          <div class="err" id="err1"></div>
          <div class="row end"><button id="submit1" class="${ai ? "ai-btn" : "primary"}">${ai ? "Show the AI suggestion" : (last ? "Finish" : "Next round")}</button></div>
        </div>
        <div id="step2" class="hidden"></div>
      </div>
    </div>`);
    const chart = FALChart.salesChart($("#chart"), t);
    liveLink("a", chart);

    const row = baseRow(t);
    const tStart = performance.now();

    if (hasAnchor) {
      app.querySelectorAll("#anchorBox .choice").forEach(btn => btn.addEventListener("click", () => {
        app.querySelectorAll("#anchorBox .choice").forEach(b => b.classList.remove("selected"));
        btn.classList.add("selected");
        row.anchor_answer = btn.dataset.a;
        $("#step1").classList.remove("hidden");
      }));
    }

    $("#submit1").addEventListener("click", () => {
      const v = readInputs("a");
      if (v.error) { $("#err1").textContent = v.error; return; }
      row.initial_forecast = v.f; row.initial_low = v.lo; row.initial_high = v.hi;
      row.initial_time_ms = Math.round(performance.now() - tStart);
      if (!ai) {
        row.final_forecast = v.f; row.final_low = v.lo; row.final_high = v.hi; row.final_time_ms = "";
        finishTask(row);
        return;
      }
      $("#step1").classList.add("locked");
      $("#submit1").classList.add("hidden");
      app.querySelectorAll("#step1 input").forEach(x => { x.readOnly = true; });
      chart.setAI(t.ai_forecast, t.ai_low, t.ai_high);
      const s2 = $("#step2");
      s2.classList.remove("hidden");
      s2.innerHTML = `
        <div class="ai-card"><div>
          <div class="who"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>AI forecasting assistant</div>
          <div class="big">${t.ai_forecast} <small>${t.unit} · 90% range ${t.ai_low}–${t.ai_high}</small></div>
          <p class="small" style="margin:8px 0 0">${t.ai_message}</p>
        </div></div>
        <div class="answer">
          ${answerBlock("b", t, "Your final answer", v)}
          <p class="hint">Keep your first answer or change it. This is the answer that counts.</p>
          <div class="err" id="err2"></div>
          <div class="row end"><button id="submit2" class="primary">${last ? "Finish" : "Next round"}</button></div>
        </div>`;
      liveLink("b", chart);
      s2.scrollIntoView({ behavior: "smooth", block: "start" });
      const t2 = performance.now();
      $("#submit2").addEventListener("click", () => {
        const w = readInputs("b");
        if (w.error) { $("#err2").textContent = w.error; return; }
        row.final_forecast = w.f; row.final_low = w.lo; row.final_high = w.hi;
        row.final_time_ms = Math.round(performance.now() - t2);
        finishTask(row);
      });
    });
  }

  function baseRow(t) {
    const c = state.session.cond;
    return Object.assign({
      study_version: state.design.version, participant_id: state.pid, is_demo: isDemo ? 1 : 0,
      mode: c.mode, provider: "", model: "", effort: "", session_seed: state.seed,
      task_order: t.task_order, task_id: t.task_id, task_type: t.task_type, bias: t.bias,
      product: t.product, unit: t.unit, history: t.history.join(" "), last_value: t.last_value,
      promo_weeks: (t.promo_weeks || []).join(", "),  // comma-separated so Google Sheets keeps it as text, not a date shock_direction: t.shock_direction,
      anchor_condition: t.anchor_condition, anchor_value: t.anchor_value, anchor_answer: "",
      true_mean: t.true_mean, true_sd: t.true_sd, true_p05: +t.true_p05.toFixed(2), true_p95: +t.true_p95.toFixed(2),
      ai_forecast: t.ai_forecast ?? "", ai_low: t.ai_low ?? "", ai_high: t.ai_high ?? "",
      ai_correct: t.ai_correct ?? "", ai_wrong_direction: t.ai_wrong_direction ?? "",
      ai_reason: "", started_at: state.startedAt
    }, state.background);
  }

  function finishTask(row) {
    state.rows.push(row);
    if (state.idx + 1 < state.session.tasks.length) showTask(state.idx + 1);
    else done();
  }

  // ---------- end ----------
  function done() {
    steps(state.session.tasks.length);
    setProductColour("#0ea5e9");
    const now = new Date().toISOString();
    state.rows.forEach(r => { r.submitted_at = now; });
    FALCSV.appendStored(state.rows);
    const ai = state.session.cond.mode === "human_ai";
    const wrong = state.rows.filter(r => r.ai_correct === 0);
    const byId = {}; state.session.tasks.forEach(t => { byId[t.task_id] = t; });
    const fb = CFG.SHOW_FEEDBACK_AT_END ? `
      <h3 style="margin-top:22px">Your forecasts</h3>
      <div class="result-list">
      ${state.rows.map(r => `<div style="--c:${byId[r.task_id].color}"><i></i><span>${byId[r.task_id].short_name}</span>
        <span><small>you</small><b>${r.final_forecast}</b></span><span><small>expected</small><b>${Math.round(r.true_mean)}</b></span></div>`).join("")}
      </div>
      <p class="small muted">“Expected” is the true average we used to create each product's sales. Any single week can land above or below it.</p>` : "";
    h(`
    <div class="card">
      <div class="done-head">
        <span class="badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
        <div><h1 style="margin:0">Thank you</h1><p class="muted" style="margin:0">Your participant code is <b>${state.pid}</b></p></div>
      </div>
      ${ai && wrong.length ? `<div class="context small" style="margin-top:16px"><b>A note on the AI:</b> to study how people use AI advice, the AI suggestion for
        <b>${byId[wrong[0].task_id].short_name}</b> was deliberately ${Math.round(state.design.ai_advice.wrong_size_fraction_of_mean * 100)}%
        too ${wrong[0].ai_wrong_direction === "high" ? "high" : "low"}. The other suggestions were accurate. Please don't tell other participants until the study is over.</div>` : ""}
      ${!ai ? `<div class="context small" style="margin-top:16px">Some participants saw suggestions from an AI assistant; you were in the group without AI help.
        Please don't discuss the products with other participants until the study is over.</div>` : ""}
      ${fb}
      <div id="upload" class="status" style="margin-top:18px">Saving…</div>
      <div class="row" style="margin-top:14px">
        <button class="secondary" id="dl">Download my answers (CSV)</button>
        <span class="spacer"></span>
        <button class="secondary" id="again">Start a new participant</button>
      </div>
    </div>`);
    $("#dl").addEventListener("click", () => FALCSV.download(`forecast_${state.pid}.csv`, FALCSV.toCSV(state.rows)));
    $("#again").addEventListener("click", () => { location.href = location.pathname + location.search; });
    upload();
  }

  function upload() {
    const box = $("#upload");
    if (isDemo) { box.textContent = "Demo mode: saved on this device only, not uploaded."; return; }
    if (CFG.STUDY_CLOSED) { box.textContent = "The study is closed, so these answers were not uploaded."; return; }
    if (!CFG.SHEET_URL) {
      box.textContent = "Saved on this device. No online sheet is set up, so download your answers and send them to the project team if asked.";
      return;
    }
    const body = JSON.stringify({ columns: FALCSV.COLUMNS, rows: state.rows });
    // sendBeacon hands the data to the browser, which delivers it even if the
    // page is closed straight away; Google can take a while to write the rows.
    let queued = false;
    try { queued = !!(navigator.sendBeacon && navigator.sendBeacon(CFG.SHEET_URL, new Blob([body], { type: "text/plain;charset=utf-8" }))); }
    catch (e) { queued = false; }
    if (queued) {
      box.className = "status ok"; box.textContent = "Your answers have been sent. You can close this page.";
      return;
    }
    fetch(CFG.SHEET_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" }, body: body })
      .then(() => { box.className = "status ok"; box.textContent = "Your answers have been sent. You can close this page."; })
      .catch(() => {
        box.className = "status bad";
        box.textContent = "Your answers couldn't be sent. Check your internet connection, then download your answers and send the file to the project team.";
      });
  }
})();
