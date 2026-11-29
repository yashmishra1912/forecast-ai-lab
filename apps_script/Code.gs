/**
 * Forecast AI Lab — Google Sheets collector.
 * Setup (once):
 *  1. Create a Google Sheet. Extensions → Apps Script. Paste this file in, save.
 *  2. Deploy → New deployment → type "Web app".
 *       Execute as: Me.   Who has access: Anyone.
 *  3. Copy the web-app URL (ends in /exec) into js/config.js → SHEET_URL.
 * Every finished participant adds one row per task to the "responses" tab.
 *
 * Standalone script (made at script.google.com instead of from the sheet)?
 * Put the sheet's ID (the long code in its URL) in SHEET_ID below.
 */
var SHEET_ID = "";

/* Read access for the results dashboard.
 * Empty = anyone can read the (anonymous) responses, so the dashboard is public.
 * Set a long random key here to make it private; the dashboard then asks for it. */
var READ_KEY = "";

/* Set to false to stop saving new answers (the study was frozen on 29 Nov 2026). */
var ACCEPTING_RESPONSES = false;

function doPost(e) {
  if (!ACCEPTING_RESPONSES) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, closed: true }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(e.postData.contents);
    var cols = data.columns;
    var ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("responses") || ss.insertSheet("responses");
    if (sh.getLastRow() === 0) sh.appendRow(cols);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var out = data.rows.map(function (r) {
      return header.map(function (c) { return r[c] === undefined || r[c] === null ? "" : r[c]; });
    });
    if (out.length) sh.getRange(sh.getLastRow() + 1, 1, out.length, header.length).setValues(out);
    return ContentService.createTextOutput(JSON.stringify({ ok: true, added: out.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  var key = e && e.parameter && e.parameter.key;
  if (READ_KEY && key !== READ_KEY) {
    return ContentService.createTextOutput("Forecast AI Lab collector is running.");
  }
  var ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName("responses");
  var values = sh && sh.getLastRow() > 0 ? sh.getDataRange().getValues() : [[]];
  var header = values[0];
  var rows = values.slice(1).filter(function (r) { return r.join("") !== ""; }).map(function (r) {
    var o = {};
    header.forEach(function (c, i) { o[c] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
    return o;
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true, columns: header, rows: rows }))
    .setMimeType(ContentService.MimeType.JSON);
}
