/* CSV helpers + the shared column list used by the site, the AI runner and the analysis page. */
(function (root) {
  "use strict";
  const COLUMNS = [
    "study_version", "participant_id", "is_demo", "mode", "provider", "model", "effort",
    "session_seed", "background_om", "forecasting_experience", "work_experience", "age_band",
    "task_order", "task_id", "task_type", "bias", "product", "unit", "history", "last_value",
    "promo_weeks", "shock_direction", "anchor_condition", "anchor_value", "anchor_answer",
    "true_mean", "true_sd", "true_p05", "true_p95",
    "initial_forecast", "initial_low", "initial_high", "initial_time_ms",
    "ai_forecast", "ai_low", "ai_high", "ai_correct", "ai_wrong_direction",
    "final_forecast", "final_low", "final_high", "final_time_ms",
    "ai_reason", "started_at", "submitted_at"
  ];

  function esc(v) {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) {
    const lines = [COLUMNS.join(",")];
    rows.forEach(r => lines.push(COLUMNS.map(c => esc(r[c])).join(",")));
    return lines.join("\n");
  }
  function parseCSV(text) {
    const rows = []; let row = [], field = "", q = false;
    text = text.replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    if (!rows.length) return [];
    const head = rows[0].map(h => h.trim());
    return rows.slice(1).map(r => { const o = {}; head.forEach((h, i) => { o[h] = r[i] !== undefined ? r[i] : ""; }); return o; });
  }
  function download(name, text, type) {
    const blob = new Blob([text], { type: type || "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  // rows kept on this device (useful when running sessions on one lab laptop)
  const STORE_KEY = "fal_rows_v1";
  function loadStored() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "[]"); } catch (e) { return []; } }
  function appendStored(rows) {
    try { const all = loadStored().concat(rows); localStorage.setItem(STORE_KEY, JSON.stringify(all)); return true; }
    catch (e) { return false; }
  }
  function clearStored() { try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ } }

  const api = { COLUMNS, toCSV, parseCSV, download, loadStored, appendStored, clearStored };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FALCSV = api;
})(typeof window !== "undefined" ? window : this);
