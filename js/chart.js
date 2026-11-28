/* Sales-history line chart (SVG) with hover tooltip. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceMax(v) {
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  function salesChart(container, task) {
    container.innerHTML = "";
    container.classList.add("chart-box");
    const W = 760, H = 300, m = { l: 48, r: 16, t: 14, b: 38 };
    const n = task.history.length;
    const promo = task.promo_weeks || [];
    const yMax = niceMax(Math.max.apply(null, task.history) * 1.15);
    const x = i => m.l + (i + 0.5) * (W - m.l - m.r) / (n + 1);   // i = 0..n (n = week 21 slot)
    const y = v => m.t + (H - m.t - m.b) * (1 - v / yMax);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `Weekly sales of ${task.product} for weeks 1 to ${n}` }, container);

    const g = el("g", { class: "axis" }, svg);
    const ticks = 5;
    for (let k = 0; k <= ticks; k++) {
      const v = yMax * k / ticks;
      el("line", { class: "gridline", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, g);
      const t = el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, g);
      t.textContent = Math.round(v);
    }
    for (let i = 0; i < n; i++) {
      if (promo.indexOf(i + 1) >= 0) {
        const bw = (W - m.l - m.r) / (n + 1);
        el("rect", { class: "promo-band", x: x(i) - bw / 2, y: m.t, width: bw, height: H - m.t - m.b }, svg);
      }
      if ((i + 1) % 2 === 1 || n <= 12) {
        const t = el("text", { x: x(i), y: H - m.b + 18, "text-anchor": "middle" }, g);
        t.textContent = i + 1;
      }
    }
    // week 21 slot
    const bw = (W - m.l - m.r) / (n + 1);
    el("rect", { class: "next-band", x: x(n) - bw / 2, y: m.t, width: bw, height: H - m.t - m.b }, svg);
    const q = el("text", { class: "next-label", x: x(n), y: y(yMax * 0.5), "text-anchor": "middle" }, svg);
    q.textContent = "?";
    const nl = el("text", { x: x(n), y: H - m.b + 18, "text-anchor": "middle", class: "next-label" }, g);
    nl.textContent = n + 1;
    const xl = el("text", { x: (m.l + W - m.r) / 2, y: H - 4, "text-anchor": "middle" }, g);
    xl.textContent = "Week";

    const d = task.history.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
    el("path", { class: "line", d: d }, svg);

    const tip = document.createElement("div");
    tip.className = "tooltip";
    container.appendChild(tip);
    task.history.forEach((v, i) => {
      const isPromo = promo.indexOf(i + 1) >= 0;
      el("circle", { class: "pt" + (isPromo ? " promo" : ""), cx: x(i), cy: y(v), r: 4.5 }, svg);
      const hit = el("rect", { class: "hit", x: x(i) - bw / 2, y: m.t, width: bw, height: H - m.t - m.b }, svg);
      const show = () => {
        const box = svg.getBoundingClientRect();
        tip.textContent = `Week ${i + 1}: ${v} ${task.unit}` + (isPromo ? " (promotion)" : "");
        tip.style.left = (x(i) / W * box.width) + "px";
        tip.style.top = (y(v) / H * box.height) + "px";
        tip.classList.add("show");
      };
      hit.addEventListener("mouseenter", show);
      hit.addEventListener("touchstart", show, { passive: true });
      hit.addEventListener("mouseleave", () => tip.classList.remove("show"));
    });
  }
  root.FALChart = { salesChart };
})(window);
