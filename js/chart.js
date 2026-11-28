/* Sales-history chart (SVG) with hover tooltip, plus live markers for the
   participant's forecast and the AI's suggestion in the next-week slot. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  let uid = 0;
  function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceMax(v) {
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  function salesChart(container, task) {
    container.innerHTML = "";
    container.classList.add("chart-box");
    const id = "g" + (++uid);
    const W = 760, H = 300, m = { l: 46, r: 64, t: 18, b: 40 };
    const n = task.history.length;
    const promo = task.promo_weeks || [];
    // round axis: pick a tidy step so there are at most 5 gridlines
    const rawMax = Math.max.apply(null, task.history) * 1.45;
    let step = 10;
    for (const s of [10, 20, 25, 50, 100, 200, 250, 500, 1000]) { step = s; if (rawMax / s <= 5) break; }
    const yMax = Math.ceil(rawMax / step) * step;
    const slot = (W - m.l - m.r) / (n + 1);
    const x = i => m.l + (i + 0.5) * slot;    // i = 0..n (n = the forecast week)
    const y = v => m.t + (H - m.t - m.b) * (1 - Math.max(0, Math.min(v, yMax)) / yMax);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `Weekly demand for ${task.product}, weeks 1 to ${n}` }, container);

    const defs = el("defs", {}, svg);
    const grad = el("linearGradient", { id: id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: "0%", "stop-color": "var(--p)", "stop-opacity": 0.28 }, grad);
    el("stop", { offset: "100%", "stop-color": "var(--p)", "stop-opacity": 0 }, grad);

    const g = el("g", { class: "axis" }, svg);
    for (let v = 0; v <= yMax + 1e-9; v += step) {
      el("line", { class: "gridline", x1: m.l, x2: W - m.r + 40, y1: y(v), y2: y(v) }, g);
      const t = el("text", { x: m.l - 10, y: y(v) + 4, "text-anchor": "end" }, g);
      t.textContent = Math.round(v);
    }
    for (let i = 0; i < n; i++) {
      if (promo.indexOf(i + 1) >= 0)
        el("rect", { class: "promo-band", x: x(i) - slot / 2 + 3, y: m.t, width: slot - 6, height: H - m.t - m.b, rx: 8 }, svg);
      const t = el("text", { x: x(i), y: H - m.b + 22, "text-anchor": "middle" }, g);
      t.textContent = i + 1;
    }
    el("rect", { class: "next-band", x: x(n) - slot / 2 + 4, y: m.t, width: slot - 8, height: H - m.t - m.b, rx: 10 }, svg);
    const q = el("text", { class: "next-q", x: x(n), y: y(yMax * 0.52), "text-anchor": "middle" }, svg);
    q.textContent = "?";
    const nl = el("text", { x: x(n), y: H - m.b + 22, "text-anchor": "middle", class: "next-label" }, g);
    nl.textContent = n + 1;
    const xl = el("text", { x: (m.l + x(n)) / 2, y: H - 4, "text-anchor": "middle" }, g);
    xl.textContent = "Week";

    const pts = task.history.map((v, i) => [x(i), y(v)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    el("path", { class: "area", d: line + ` L${pts[n - 1][0]} ${y(0)} L${pts[0][0]} ${y(0)} Z`, fill: `url(#${id})` }, svg);
    el("path", { class: "line", d: line }, svg);

    const tip = document.createElement("div");
    tip.className = "tooltip";
    container.appendChild(tip);
    const showTip = (px, py, text) => {
      const box = svg.getBoundingClientRect();
      tip.textContent = text;
      tip.style.left = (px / W * box.width) + "px";
      tip.style.top = (py / H * box.height) + "px";
      tip.classList.add("show");
    };
    task.history.forEach((v, i) => {
      const isPromo = promo.indexOf(i + 1) >= 0;
      el("circle", { class: "pt" + (isPromo ? " promo" : ""), cx: x(i), cy: y(v), r: 5.5 }, svg);
      const hit = el("rect", { class: "hit", x: x(i) - slot / 2, y: m.t, width: slot, height: H - m.t - m.b }, svg);
      const show = () => showTip(x(i), y(v), `Week ${i + 1}: ${v} ${task.unit}` + (isPromo ? " · promotion" : ""));
      hit.addEventListener("mouseenter", show);
      hit.addEventListener("touchstart", show, { passive: true });
      hit.addEventListener("mouseleave", () => tip.classList.remove("show"));
    });

    // live markers in the forecast slot
    const layer = el("g", {}, svg);
    const marks = { mine: null, ai: null };
    function draw() {
      layer.innerHTML = "";
      const both = marks.mine && marks.ai;
      const labels = [];
      [["mine", both ? -12 : 0], ["ai", both ? 12 : 0]].forEach(([k, dx]) => {
        const mk = marks[k]; if (!mk) return;
        const cx = x(n) + dx;
        if (isFinite(mk.lo) && isFinite(mk.hi) && mk.hi >= mk.lo)
          el("line", { class: k + "-bar", x1: cx, x2: cx, y1: y(mk.lo), y2: y(mk.hi) }, layer);
        if (isFinite(mk.f)) {
          el("circle", { class: k + "-dot", cx: cx, cy: y(mk.f), r: 7 }, layer);
          labels.push({ k, y: y(mk.f) + 4, text: (k === "ai" ? "AI " : "You ") + Math.round(mk.f) });
        }
      });
      // keep the two labels at least 18px apart
      if (labels.length === 2 && Math.abs(labels[0].y - labels[1].y) < 18) {
        const mid = (labels[0].y + labels[1].y) / 2, up = labels[0].y <= labels[1].y ? 0 : 1;
        labels[up].y = mid - 9; labels[1 - up].y = mid + 9;
      }
      labels.forEach(l => { const t = el("text", { class: l.k + "-lbl", x: x(n) + slot / 2 + 2, y: l.y }, layer); t.textContent = l.text; });
      q.style.display = marks.mine || marks.ai ? "none" : "";
    }
    return {
      setMine(f, lo, hi) { marks.mine = (f == null && lo == null) ? null : { f, lo, hi }; draw(); },
      setAI(f, lo, hi) { marks.ai = { f, lo, hi }; draw(); }
    };
  }
  root.FALChart = { salesChart };
})(window);
