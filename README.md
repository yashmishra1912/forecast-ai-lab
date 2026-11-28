# Forecast AI Lab

An ACES-style sandbox for studying how **AI assistance changes behavioural biases in demand forecasting**.

Participants act as a store manager, round by round, with each product in its own colour. For four products they see 10 weeks of sales and forecast week 11, giving a single number and a 90% range.
Everything is randomised and the true demand process is known, so every forecast can be scored exactly.

- **Run the study:** https://yashmishra1912.github.io/forecast-ai-lab/
- **Results dashboard (live):** https://yashmishra1912.github.io/forecast-ai-lab/analysis.html: loads every response straight from the Google Sheet and refreshes every minute. The first visit asks for the read key (`READ_KEY` in the Apps Script, never stored in this repo); open the link with `#key=YOUR_KEY` once and that browser remembers it.

**Full project report (PDF):** [docs/Forecast_AI_Lab_Project_Report.pdf](docs/Forecast_AI_Lab_Project_Report.pdf)

**How the AI's forecasts work, scenario by scenario:** [docs/How_the_AI_forecasts_demand.pdf](docs/How_the_AI_forecasts_demand.pdf)

Inspired by Allouah, Besbes, Figueroa, Kanoria & Kumar, *What Is Your AI Agent Buying?* (ACES, arXiv 2508.02630).

---

## The experiment

### Three ways of deciding

| Group | Who decides | How |
|---|---|---|
| **Human only** | Participant | Forecasts on their own |
| **Human + AI** | Participant, with advice | Gives a first forecast, sees the AI assistant's forecast, then gives a final forecast |
| **AI only** | An AI model | `ai_runs/run_ai.py` sends the same tasks to OpenAI / Anthropic / Gemini models, at chosen reasoning-effort levels |

Participants are randomly split 50/50 between Human only and Human + AI.

### Four tasks, one bias each (shown in random order)

| Task | Product | What is going on | Bias measured | Unbiased answer |
|---|---|---|---|---|
| Stable | Masala chai cups | Flat demand (mean 200), but week 10 is an unusual spike **or** dip (2.4 SD; random) | **Noise chasing:** over-reacting to the latest week | 200 |
| Trend | Protein bars | Steady growth of +6 per week from 60 | **Under-reacting to a real trend** | 120 |
| Promotion | Instant noodles | Normal weeks average 150; past promotions in weeks 3, 6 and 9 lifted demand by 25%; week 11 has the same promotion | **Promotion optimism** | 187.5 |
| Anchor | LED bulbs | Flat demand (mean 120). First asked: "Will demand be higher or lower than **60** / **240**?" (an irrelevant number; random) | **Anchoring** | 120 |

As people type, their forecast and range are drawn on the chart; the AI suggestion appears beside it. Every task also asks for a 90% range, which measures **over-confidence**.

The histories are cleaned so their average equals the true level and they show no accidental trend.

### Automation bias

In the Human + AI group, the AI advice is accurate on three tasks. On **one randomly chosen task** it is deliberately **25% too high or too low**.
This shows whether people follow wrong advice. Participants are told about this on the final screen (debrief).

> **Be clear about this in your video:** the Human + AI group sees *pre-computed* advice (the true expected demand, or the deliberately shifted value).
> That keeps advice identical across participants. The AI-only runs are what show how real models actually forecast.

### What the dashboard calculates

| Measure | Meaning | Unbiased value |
|---|---|---|
| Noise-chasing index | (forecast − mean) ÷ (last week − mean). 1 = copies last week | 0 |
| Trend error % | (forecast − true) ÷ true. Negative = too low | 0 |
| Promotion error % | Same, on the promotion task. Positive = too optimistic | 0 |
| Anchoring effect | Error % with the high anchor minus with the low anchor | 0 |
| 90% range coverage | Probability that real demand falls inside the stated range | 90% |
| Average absolute error % | Size of the miss, all tasks | 0 |
| Weight of advice (WOA) | (final − first) ÷ (AI − first). 0 = ignored, 1 = copied | – |
| Bias reduction | (│human bias│ − │group bias│) ÷ │human bias│ | – |

Each group is compared with Human only using Welch t-tests. You can download one row per answer with all the measures added (for your own regressions), plus a summary table.

---

## Running sessions

Open the study link and hand over the device, or share the link.

**Useful link options** (add them after `index.html`):

| Add | Effect |
|---|---|
| `?demo=1` | Demo mode: answers are marked as demo, not uploaded, and left out of the dashboard by default. **Use this when recording your video.** |
| `?mode=human` or `?mode=human_ai` | Force a group (e.g. separate links for two classes) |
| `?anchor=low` / `high` | Force the anchor condition |
| `?shock=up` / `down` | Force the direction of the unusual last week |
| `?ai=accurate` / `low` / `high` | Force the AI advice condition (for demos) |
| `?seed=123` | Same charts every time |

Combine options with `&`, e.g. `index.html?demo=1&mode=human_ai&ai=high`.

**Recruit people who have not studied operations or forecasting.** Classmates may already know the answers.
The study asks about this, and the dashboard has a tick box to leave those participants out.

### Collecting responses

**Already set up:** responses go to the Google Sheet *Forecast AI Lab - Responses* (tab **responses**) in the project owner's Google Drive. Every finished session is also saved in that browser, and the participant can download a CSV.

To set up a different sheet:

1. Create a Google Sheet → **Extensions → Apps Script**. Replace the code with `apps_script/Code.gs` and save.
2. **Deploy → New deployment →** type **Web app**. Set *Execute as*: **Me** and *Who has access*: **Anyone**. Deploy and allow access.
3. Copy the web-app URL (it ends in `/exec`) into `js/config.js` as `SHEET_URL: "https://script.google.com/…/exec"`. Commit the change.
4. Do one demo-free test run and check that four rows appear in the **responses** tab.

The dashboard reads the sheet directly, so there is nothing to download. AI-only run CSVs can be added with **Add AI-only runs (CSV)** on the dashboard.

---

## AI-only runs

Needs Python 3.9+ and an API key. Nothing to install.

```bash
# test the pipeline without a key (a fake forecaster)
python ai_runs/run_ai.py --provider mock --n 20

# 100 sessions (400 forecasts) per model / effort level
export OPENAI_API_KEY=...
python ai_runs/run_ai.py --provider openai --model gpt-5.1 --effort low  --n 100
python ai_runs/run_ai.py --provider openai --model gpt-5.1 --effort high --n 100

export ANTHROPIC_API_KEY=...
python ai_runs/run_ai.py --provider anthropic --model claude-opus-4-5 --effort low --n 100

export GEMINI_API_KEY=...
python ai_runs/run_ai.py --provider gemini --model gemini-2.5-flash --effort none --n 100

# give the AI exactly the charts your participants saw
python ai_runs/run_ai.py --provider openai --model gpt-5.1 --from-csv responses.csv
```

- Model names change often: check each provider's documentation for current names.
- `--effort` sets reasoning effort for OpenAI, and a thinking budget for Anthropic and Gemini (none / low / medium / high).
  Comparing effort levels tests the professor's "more memory / reasoning reduces bias" idea directly. The ACES paper held this fixed at a low level.
- Results are saved in `ai_runs/` as CSV files. Load them into the dashboard together with the human data.
- The Python and browser versions generate **identical** sales histories for the same seed.

---

## Changing the design

All task settings live in **`design.json`**: products, means, noise, trend slope, promotion lift, anchor values, how often the AI is wrong and by how much, and the group split.
For example, add `"none"` to `"anchor"` to include a no-anchor control group. Bump `"version"` whenever you change it; every row records the version.

Welcome-screen text and the Google Sheet URL are in **`js/config.js`**.

## Files

```
index.html          participant study
analysis.html       results dashboard
design.json         experiment design (single source of truth)
js/data.js          task generation, AI advice, scoring
js/app.js           participant flow
js/metrics.js       bias measures
js/stats.js         t-tests
apps_script/Code.gs Google Sheets collector
ai_runs/run_ai.py   AI-only runs
```

## Ethics checklist

- Consent screen (18+, voluntary, anonymous, can stop any time) is built in.
- No names or emails are collected; participants get a random code.
- The deliberately wrong AI advice is disclosed on the final screen.
- Check whether your institute needs approval for studies with human participants.
