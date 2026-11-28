/* Forecast AI Lab — participant flow */
(function () {
  "use strict";
  const CFG = window.FAL_CONFIG || {};
  const app = document.getElementById("app");
  const bar = document.getElementById("progressBar");
  const params = new URLSearchParams(location.search);
  const isDemo = params.get("demo") === "1";
  if (isDemo) document.getElementById("demoBanner").classList.remove("hidden");
  document.getElementById("studyTitle").textContent = CFG.STUDY_TITLE || "Forecasting study";

  const state = {
    design: null, session: null, pid: "", seed: 0, startedAt: "",
    background: {}, rows: [], idx: 0
  };

  function h(html) { app.innerHTML = html; window.scrollTo(0, 0); }
  function progress(p) { bar.style.width = Math.round(p * 100) + "%"; }
  function $(sel) { return app.querySelector(sel); }
  function num(v) { const n = Number(v); return v === "" || isNaN(n) ? null : n; }
  function randId() {
    const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "P-";
    for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)];
    return s;
  }

  // ---------- start ----------
  fetch("design.json", { cache: "no-store" })
    .then(r => r.json())
    .then(d => { state.design = d; welcome(); })
    .catch(() => h('<div class="card"><h2>Could not load the study</h2><p class="muted">Please refresh the page. If you opened the file directly from your computer, run it from a web server or GitHub Pages instead.</p></div>'));

  function welcome() {
    progress(0);
    h(`
    <div class="card">
      <span class="tag">${CFG.INSTITUTION_LINE || ""}</span>
      <h1>${CFG.STUDY_TITLE || "Forecasting study"}</h1>
      <p>In this short study you will play the role of a store manager. For a few products you will see
      the last 20 weeks of sales and estimate next week's demand.</p>
      <ul class="tight">
        <li>It takes about ${CFG.ESTIMATED_MINUTES || 8} minutes. There are no trick questions and no prior knowledge is needed.</li>
        <li>Some participants will see suggestions from an AI assistant. You are free to use or ignore them.</li>
        <li>We record your answers and how long you take. We do not record your name, email or any identifying information.</li>
        <li>You can stop at any time by closing this page; nothing is saved until you finish.</li>
      </ul>
      <p class="muted small">${CFG.CONTACT_LINE || ""}</p>
      <label class="check"><input type="checkbox" id="consent"> I am 18 or older and I agree to take part.</label>
      <div class="row end" style="margin-top:16px"><button id="go" disabled>Start</button></div>
    </div>`);
    $("#consent").addEventListener("change", e => { $("#go").disabled = !e.target.checked; });
    $("#go").addEventListener("click", background);
  }

  function background() {
    progress(0.05);
    h(`
    <div class="card">
      <span class="tag">About you</span>
      <h2>A few quick questions</h2>
      <p class="muted small">These help us compare groups. They are not used to identify you.</p>
      <div class="field">
        <label for="om">Have you studied operations management, supply chain or demand forecasting in a course?</label>
        <select id="om"><option value="">Choose…</option><option value="yes">Yes</option><option value="no">No</option></select>
      </div>
      <div class="field">
        <label for="fx">Have you ever made sales or demand forecasts at work?</label>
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
      <div class="row end"><button id="go">Continue</button></div>
    </div>`);
    $("#go").addEventListener("click", () => {
      const b = { background_om: $("#om").value, forecasting_experience: $("#fx").value, work_experience: $("#wx").value, age_band: $("#age").value };
      if (Object.values(b).some(v => !v)) { $("#err").textContent = "Please answer all four questions."; return; }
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

  function instructions() {
    progress(0.1);
    const ai = state.session.cond.mode === "human_ai";
    h(`
    <div class="card">
      <span class="tag">How it works</span>
      <h2>What you will do</h2>
      <p>You will see ${state.session.tasks.length} different products. For each one:</p>
      <ul class="tight">
        <li>Look at the chart of weekly sales for weeks 1 to 20 (hover over a point, or open “Show the numbers”).</li>
        <li>Give your <b>best single estimate</b> of how many units will be demanded in <b>week 21</b>.</li>
        <li>Give a <b>range</b> you are <b>90% sure</b> week 21 will fall inside: wide enough that you would be surprised
        only 1 time in 10 if the real number fell outside it.</li>
        ${ai ? "<li>After your first answer, an <b>AI forecasting assistant</b> will show its suggestion. You can then keep or change your answer. Your final answer is the one that counts.</li>" : ""}
      </ul>
      <div class="context small">
        Unless the task says otherwise, assume week 21 is an ordinary week: no holidays, no price changes and no new competitors.
        Each product is separate; what you see for one product tells you nothing about another.
      </div>
      <div class="row end" style="margin-top:16px"><button id="go">Begin task 1</button></div>
    </div>`);
    $("#go").addEventListener("click", () => showTask(0));
  }

  // ---------- one task ----------
  function taskContext(t) {
    let extra = "";
    if (t.task_type === "promo") {
      extra = `<div class="note-promo small"><b>Promotion:</b> weeks ${t.promo_weeks.join(", ")} had a promotion (shaded on the chart).
        <b>Week 21 will also have a promotion</b>, exactly the same as before: same discount, same in-store display.</div>`;
    }
    return `<div class="context">You manage stock of <b>${t.product}</b> at ${t.place}. The chart shows how many ${t.unit} were
      demanded each week for the last ${t.weeks} weeks.${t.task_type === "promo" ? "" : " Nothing unusual is planned for week 21."}${extra}</div>`;
  }

  function numbersGrid(t) {
    return `<details class="numbers"><summary>Show the numbers</summary><div class="numgrid">` +
      t.history.map((v, i) => `<div class="${(t.promo_weeks || []).indexOf(i + 1) >= 0 ? "promo" : ""}"><small>Wk ${i + 1}</small>${v}</div>`).join("") +
      `</div></details>`;
  }

  function forecastInputs(prefix, t, vals) {
    vals = vals || {};
    return `
      <div class="grid2" style="align-items:end">
        <div class="field">
          <label for="${prefix}f">Your forecast for week 21 (${t.unit})</label>
          <input type="number" inputmode="numeric" min="0" step="1" id="${prefix}f" value="${vals.f ?? ""}">
        </div>
        <div></div>
      </div>
      <label>I am 90% sure week 21 demand will be between…</label>
      <div class="grid3" style="max-width:420px">
        <input type="number" inputmode="numeric" min="0" step="1" id="${prefix}lo" aria-label="lower end of range" value="${vals.lo ?? ""}">
        <span class="muted">and</span>
        <input type="number" inputmode="numeric" min="0" step="1" id="${prefix}hi" aria-label="upper end of range" value="${vals.hi ?? ""}">
      </div>`;
  }

  function readInputs(prefix) {
    const f = num($("#" + prefix + "f").value), lo = num($("#" + prefix + "lo").value), hi = num($("#" + prefix + "hi").value);
    if (f === null || lo === null || hi === null) return { error: "Please fill in the forecast and both ends of the range." };
    if (f < 0 || lo < 0 || hi < 0) return { error: "Numbers cannot be negative." };
    if (!(lo <= f && f <= hi)) return { error: "Your forecast should sit inside your range (lower ≤ forecast ≤ upper)." };
    return { f, lo, hi };
  }

  function showTask(i) {
    state.idx = i;
    const t = state.session.tasks[i];
    const total = state.session.tasks.length;
    const ai = state.session.cond.mode === "human_ai";
    progress(0.12 + 0.82 * i / total);
    const hasAnchor = t.task_type === "anchor" && t.anchor_condition !== "none";
    h(`
    <div class="card">
      <span class="tag">Task ${i + 1} of ${total}</span>
      <h2>How many ${t.unit} will be demanded in week 21?</h2>
      ${taskContext(t)}
      <div id="chart"></div>
      <div class="legend"><span>Weekly demand</span>${t.promo_weeks.length ? '<span class="promo">Promotion week</span>' : ""}</div>
      ${numbersGrid(t)}
      ${hasAnchor ? `
      <div class="anchor-box" id="anchorBox">
        <p class="small">Before you forecast: the shop's annual plan from head office contains a placeholder figure of
        <b>${t.anchor_value} ${t.unit} per week</b>. It was typed in before the shop opened and is not based on any sales data.</p>
        <p class="small"><b>Do you think week 21 demand will be higher or lower than ${t.anchor_value}?</b></p>
        <div class="row"><button class="choice" data-a="higher">Higher</button><button class="choice" data-a="lower">Lower</button></div>
      </div>` : ""}
      <div id="step1" class="${hasAnchor ? "hidden" : ""}" style="margin-top:16px">
        ${forecastInputs("a", t)}
        <div class="err" id="err1"></div>
        <div class="row end"><button id="submit1">${ai ? "Submit and see AI suggestion" : (i + 1 < total ? "Next task" : "Finish")}</button></div>
      </div>
      <div id="step2" class="hidden"></div>
    </div>`);
    FALChart.salesChart($("#chart"), t);

    const row = baseRow(t);
    let tStart = performance.now();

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
      // lock step 1, show AI advice
      $("#step1").classList.add("locked");
      $("#submit1").classList.add("hidden");
      app.querySelectorAll("#step1 input").forEach(x => { x.readOnly = true; });
      const s2 = $("#step2");
      s2.classList.remove("hidden");
      s2.innerHTML = `
        <div class="ai-card">
          <div class="who">AI forecasting assistant</div>
          <div class="big">${t.ai_forecast} ${t.unit}</div>
          <div class="small muted">90% range: ${t.ai_low} to ${t.ai_high}</div>
          <p class="small" style="margin:8px 0 0">${t.ai_message}</p>
        </div>
        <h3>Your final answer</h3>
        <p class="small muted">Keep your first answer or change it. This is the answer that counts.</p>
        ${forecastInputs("b", t, v)}
        <div class="err" id="err2"></div>
        <div class="row end"><button id="submit2">${i + 1 < total ? "Next task" : "Finish"}</button></div>`;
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
      promo_weeks: (t.promo_weeks || []).join(" "), shock_direction: t.shock_direction,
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
    progress(1);
    const now = new Date().toISOString();
    state.rows.forEach(r => { r.submitted_at = now; });
    FALCSV.appendStored(state.rows);
    const ai = state.session.cond.mode === "human_ai";
    const wrong = state.rows.filter(r => r.ai_correct === 0);
    const fb = CFG.SHOW_FEEDBACK_AT_END ? `
      <h3 style="margin-top:18px">How your forecasts compare</h3>
      <p class="small muted">“Expected demand” is the true average we used to generate each product's sales. Any single week
      can land above or below it.</p>
      <table><thead><tr><th>Product</th><th class="num">Your final forecast</th><th class="num">Expected demand</th></tr></thead><tbody>
      ${state.rows.map(r => `<tr><td>${r.product}</td><td class="num">${r.final_forecast}</td><td class="num">${Math.round(r.true_mean)}</td></tr>`).join("")}
      </tbody></table>` : "";
    h(`
    <div class="card">
      <span class="tag">Finished</span>
      <h1>Thank you!</h1>
      <p>Your responses have been recorded. Your participant code is <b>${state.pid}</b>.</p>
      ${ai && wrong.length ? `<div class="context small"><b>Please note:</b> to study how people use AI advice, the AI suggestion for
        <b>${wrong.map(r => r.product).join(", ")}</b> was deliberately set ${Math.round(state.design.ai_advice.wrong_size_fraction_of_mean * 100)}% too
        ${wrong[0].ai_wrong_direction === "high" ? "high" : "low"}. The other AI suggestions were accurate. Please don't tell other participants
        until the study is over.</div>` : ""}
      ${!ai ? `<div class="context small">Some participants saw suggestions from an AI assistant; you were in the group without AI help. Please don't
        discuss the products with other participants until the study is over.</div>` : ""}
      ${fb}
      <div id="upload" class="status" style="margin-top:18px">Saving…</div>
      <div class="row" style="margin-top:14px">
        <button class="secondary" id="dl">Download my responses (CSV)</button>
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
    if (isDemo) { box.textContent = "Demo mode: saved on this device only (not uploaded)."; return; }
    if (!CFG.SHEET_URL) {
      box.textContent = "Saved on this device. (No online sheet is set up, so please download your responses and send them to the project team if asked.)";
      return;
    }
    fetch(CFG.SHEET_URL, {
      method: "POST", mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ columns: FALCSV.COLUMNS, rows: state.rows })
    }).then(() => {
      box.className = "status ok"; box.textContent = "Uploaded. You can close this page.";
    }).catch(() => {
      box.className = "status bad";
      box.textContent = "Could not upload (check your internet connection). Please download your responses and send the file to the project team.";
    });
  }
})();
