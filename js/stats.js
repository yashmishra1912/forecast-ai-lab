/* Small statistics helpers: mean, sd, Welch t-test with Student-t p-values. */
(function (root) {
  "use strict";
  function clean(a) { return a.filter(v => typeof v === "number" && isFinite(v)); }
  function mean(a) { a = clean(a); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN; }
  function sd(a) {
    a = clean(a); if (a.length < 2) return NaN;
    const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1));
  }
  function median(a) {
    a = clean(a).sort((x, y) => x - y); if (!a.length) return NaN;
    const k = Math.floor(a.length / 2); return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
  }
  // log-gamma (Lanczos)
  function lgamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
    let ser = 1.000000000190015; for (let j = 0; j < 6; j++) ser += c[j] / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  function betacf(a, b, x) {
    const MAXIT = 200, EPS = 3e-14, FPMIN = 1e-300;
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN; d = 1 / d; let h = d;
    for (let m = 1; m <= MAXIT; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; const del = d * c; h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  function ibeta(a, b, x) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  // two-sided p-value for t with df degrees of freedom
  function tTwoSided(t, df) { return ibeta(df / 2, 0.5, df / (df + t * t)); }
  function welch(a, b) {
    a = clean(a); b = clean(b);
    if (a.length < 2 || b.length < 2) return { t: NaN, df: NaN, p: NaN };
    const va = sd(a) ** 2 / a.length, vb = sd(b) ** 2 / b.length;
    if (va + vb === 0) return { t: NaN, df: NaN, p: NaN };
    const t = (mean(a) - mean(b)) / Math.sqrt(va + vb);
    const df = (va + vb) ** 2 / (va * va / (a.length - 1) + vb * vb / (b.length - 1));
    return { t, df, p: tTwoSided(Math.abs(t), df) };
  }
  const api = { mean, sd, median, welch, tTwoSided };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FALStats = api;
})(typeof window !== "undefined" ? window : this);
