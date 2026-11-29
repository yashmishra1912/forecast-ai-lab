/* ------------------------------------------------------------------
   Forecast AI Lab — settings you may want to change
   ------------------------------------------------------------------ */
window.FAL_CONFIG = {
  // Paste your Google Apps Script web-app URL here (see README, "Collecting
  // responses in Google Sheets"). Leave empty to keep data only on the device
  // and let participants download a CSV at the end.
  SHEET_URL: "https://script.google.com/macros/s/AKfycbzk8f_WEqRatL3UWFRUbAfV_CeZLSVaq-sGudZ_g67w6zf52ttdEM1XIsHalf0X1Qu0/exec",

  // Shown on the welcome screen.
  STUDY_TITLE: "Weekly Demand Forecasting Study",
  INSTITUTION_LINE: "SCMCFP group project",
  CONTACT_LINE: "Questions? Contact the project team.",
  ESTIMATED_MINUTES: 8,

  // Show participants their forecasts vs. the true expected demand at the end.
  SHOW_FEEDBACK_AT_END: true,

  // The study is closed: new answers are not collected. Demo links (?demo=1) still work.
  STUDY_CLOSED: true,
  CLOSED_LINE: "Data collection closed on 29 Nov 2026."
};
