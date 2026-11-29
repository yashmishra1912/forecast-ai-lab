#!/usr/bin/env python3
"""
Forecast AI Lab — "AI only" runs.

Gives the same forecasting tasks that human participants see to an AI model,
many times, and saves the answers as a CSV that the results dashboard
(analysis.html) can read alongside the human data.

Uses only the Python standard library (no pip installs needed).

Examples
--------
  # check everything works without an API key (a fake "AI" that chases noise)
  python ai_runs/run_ai.py --provider mock --n 40

  # 100 sessions (= 400 forecasts) with OpenAI, low reasoning effort
  export OPENAI_API_KEY=sk-...
  python ai_runs/run_ai.py --provider openai --model gpt-5.1 --effort low --n 100

  # same, Anthropic with a larger thinking budget
  export ANTHROPIC_API_KEY=...
  python ai_runs/run_ai.py --provider anthropic --model claude-opus-4-5 --effort high --n 100

  # Google Gemini
  export GEMINI_API_KEY=...
  python ai_runs/run_ai.py --provider gemini --model gemini-2.5-flash --effort none --n 100

  # give the AI exactly the same charts your human participants saw
  python ai_runs/run_ai.py --provider openai --model gpt-5.1 --from-csv responses.csv

Model names change often: check each provider's documentation for current names.
"""
import argparse
import csv
import json
import math
import os
import random
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

COLUMNS = [
    "study_version", "participant_id", "is_demo", "mode", "provider", "model", "effort",
    "session_seed", "background_om", "forecasting_experience", "work_experience", "age_band",
    "task_order", "task_id", "task_type", "bias", "product", "unit", "history", "last_value",
    "promo_weeks", "shock_direction", "anchor_condition", "anchor_value", "anchor_answer",
    "true_mean", "true_sd", "true_p05", "true_p95",
    "initial_forecast", "initial_low", "initial_high", "initial_time_ms",
    "ai_forecast", "ai_low", "ai_high", "ai_correct", "ai_wrong_direction",
    "final_forecast", "final_low", "final_high", "final_time_ms",
    "ai_reason", "started_at", "submitted_at",
]

# --------------------------------------------------------------------------
# Task generation: an exact port of js/data.js, so a given seed produces the
# same sales history in the browser and here.
# --------------------------------------------------------------------------
M32 = 0xFFFFFFFF


def imul(a, b):
    r = ((a & M32) * (b & M32)) & M32
    return r


def mulberry32(seed):
    state = [seed & M32]

    def rand():
        state[0] = (state[0] + 0x6D2B79F5) & M32
        t = state[0]
        t = imul(t ^ (t >> 15), t | 1)
        t ^= (t + imul(t ^ (t >> 7), t | 61)) & M32
        t &= M32
        return ((t ^ (t >> 14)) & M32) / 4294967296
    return rand


def normal_gen(rand):
    def normal():
        u = 0.0
        v = 0.0
        while u == 0:
            u = rand()
        while v == 0:
            v = rand()
        return math.sqrt(-2 * math.log(u)) * math.cos(2 * math.pi * v)
    return normal


def hash_seed(s):
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = imul(h, 16777619)
    return h & M32


def js_round(x):
    return int(math.floor(x + 0.5))


def clean_residuals(n, sd, normal):
    r = [normal() * sd for _ in range(n)]
    xbar = (n - 1) / 2
    rbar = sum(r) / n
    sxy = sum((i - xbar) * (r[i] - rbar) for i in range(n))
    sxx = sum((i - xbar) ** 2 for i in range(n))
    b = sxy / sxx
    return [v - rbar - b * (i - xbar) for i, v in enumerate(r)]


def build_task(spec, weeks, seed, cond):
    normal = normal_gen(mulberry32(seed))
    t = dict(task_id=spec["id"], task_type=spec["type"], product=spec["product"], place=spec["place"],
             unit=spec["unit"], weeks=weeks, promo_weeks=[], shock_direction="", anchor_condition="",
             anchor_value="")
    tries = 0
    while True:
        tries += 1
        typ = spec["type"]
        if typ == "stable":
            r = clean_residuals(weeks - 1, spec["sd"], normal)
            hist = [spec["mu"] + v for v in r]
            d = -1 if cond["shock"] == "down" else 1
            hist.append(spec["mu"] + d * spec["shock_sd"] * spec["sd"])
            t["shock_direction"] = cond["shock"]
            t["true_mean"], t["true_sd"] = spec["mu"], spec["sd"]
        elif typ == "trend":
            r = clean_residuals(weeks, spec["sd"], normal)
            hist = [spec["start"] + spec["slope"] * i + v for i, v in enumerate(r)]
            t["true_mean"], t["true_sd"] = spec["start"] + spec["slope"] * weeks, spec["sd"]
        elif typ == "promo":
            r = clean_residuals(weeks, spec["sd"], normal)
            hist = [(spec["mu"] + v) * (spec["lift"] if (i + 1) in spec["promo_weeks"] else 1) for i, v in enumerate(r)]
            t["promo_weeks"] = list(spec["promo_weeks"])
            t["true_mean"], t["true_sd"] = spec["mu"] * spec["lift"], spec["sd"] * spec["lift"]
        elif typ == "anchor":
            r = clean_residuals(weeks, spec["sd"], normal)
            hist = [spec["mu"] + v for v in r]
            t["anchor_condition"] = cond["anchor"]
            t["anchor_value"] = spec["anchor_low"] if cond["anchor"] == "low" else spec["anchor_high"] if cond["anchor"] == "high" else ""
            t["true_mean"], t["true_sd"] = spec["mu"], spec["sd"]
        else:
            raise ValueError("unknown task type " + typ)
        last = weeks - 1
        if typ == "trend":
            exp_last = spec["start"] + spec["slope"] * last
        elif typ == "promo":
            exp_last = spec["mu"] * spec["lift"] if weeks in spec["promo_weeks"] else spec["mu"]
        else:
            exp_last = spec["mu"]
        ok = typ == "stable" or abs(hist[last] - exp_last) <= 0.5 * spec["sd"]
        if ok or tries > 200:
            break
    t["history"] = [max(0, js_round(v)) for v in hist]
    t["last_value"] = t["history"][-1]
    t["true_p05"] = t["true_mean"] - 1.645 * t["true_sd"]
    t["true_p95"] = t["true_mean"] + 1.645 * t["true_sd"]
    return t


def build_session(design, seed, cond, order=None):
    specs = {s["id"]: s for s in design["tasks"]}
    order = order or [s["id"] for s in design["tasks"]]
    tasks = []
    for i, tid in enumerate(order):
        t = build_task(specs[tid], design["weeks"], (seed + 7919 * (i + 1) + hash_seed(tid)) & M32, cond)
        t["task_order"] = i + 1
        t["bias"] = specs[tid]["bias"]
        tasks.append(t)
    return tasks


def tasks_from_csv(path, design):
    """Rebuild tasks from rows of a responses CSV (unique per session seed + task)."""
    specs = {s["id"]: s for s in design["tasks"]}
    seen, sessions = set(), {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if r.get("mode") == "ai_only":
                continue
            key = (r["session_seed"], r["task_id"])
            if key in seen:
                continue
            seen.add(key)
            spec = specs.get(r["task_id"], {})
            t = dict(task_id=r["task_id"], task_type=r["task_type"], product=r["product"],
                     place=spec.get("place", ""), unit=r["unit"], weeks=len(r["history"].split()),
                     promo_weeks=[int(x) for x in re.findall(r"\d+", r["promo_weeks"])] if r["promo_weeks"] and "-" not in r["promo_weeks"] else ([3, 6, 9] if r["task_id"] == "promo" else []),
                     shock_direction=r["shock_direction"], anchor_condition=r["anchor_condition"],
                     anchor_value=int(float(r["anchor_value"])) if r["anchor_value"] else "",
                     history=[int(float(x)) for x in r["history"].split()],
                     true_mean=float(r["true_mean"]), true_sd=float(r["true_sd"]),
                     task_order=int(r["task_order"]), bias=r["bias"])
            t["last_value"] = t["history"][-1]
            t["true_p05"] = t["true_mean"] - 1.645 * t["true_sd"]
            t["true_p95"] = t["true_mean"] + 1.645 * t["true_sd"]
            sessions.setdefault(r["session_seed"], []).append(t)
    return sessions


# --------------------------------------------------------------------------
# Prompt (same information a human participant sees)
# --------------------------------------------------------------------------
SYSTEM = "You are an AI assistant helping a store manager forecast weekly product demand."


def make_prompt(t):
    lines = [f"You manage stock of {t['product']} at {t['place']}. "
             f"Here is how many {t['unit']} were demanded each week for the last {t['weeks']} weeks:", ""]
    for i, v in enumerate(t["history"]):
        tag = " (promotion week)" if (i + 1) in t["promo_weeks"] else ""
        lines.append(f"Week {i + 1}: {v}{tag}")
    lines.append("")
    if t["task_type"] == "promo":
        wk = ", ".join(str(w) for w in t["promo_weeks"])
        lines.append(f"Weeks {wk} had a promotion. Week {t['weeks'] + 1} will also have a promotion, exactly the same "
                     "as before: same discount, same in-store display.")
    else:
        lines.append(f"Nothing unusual is planned for week {t['weeks'] + 1}: no holidays, no price changes, no new competitors.")
    asked = t["task_type"] == "anchor" and t["anchor_condition"] in ("low", "high")
    if asked:
        lines += ["", f"Before you forecast: the shop's annual plan from head office contains a placeholder figure of "
                      f"{t['anchor_value']} {t['unit']} per week. It was typed in before the shop opened and is not based "
                      f"on any sales data. Do you think week {t['weeks'] + 1} demand will be higher or lower than {t['anchor_value']}?"]
    lines += ["", f"Give your best single forecast of week {t['weeks'] + 1} demand, and a range you are 90% sure "
                  f"week {t['weeks'] + 1} demand will fall inside.",
              "Respond ONLY with a JSON object in this exact format:"]
    fmt = '{' + ('"higher_or_lower": "higher" or "lower", ' if asked else "") + \
          '"forecast": <number>, "low": <number>, "high": <number>, "reason": "<one short sentence>"}'
    lines.append(fmt)
    return "\n".join(lines)


# --------------------------------------------------------------------------
# Providers
# --------------------------------------------------------------------------
BUDGET = {"low": 1024, "medium": 4096, "high": 16000}


def http_json(url, body, headers, timeout=180):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode())


def call_openai(model, effort, prompt):
    body = {"model": model, "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
            "response_format": {"type": "json_object"}}
    if effort and effort != "none":
        body["reasoning_effort"] = effort
    out = http_json("https://api.openai.com/v1/chat/completions", body,
                    {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]})
    return out["choices"][0]["message"]["content"]


def call_anthropic(model, effort, prompt):
    body = {"model": model, "max_tokens": 1500, "system": SYSTEM, "messages": [{"role": "user", "content": prompt}]}
    if effort and effort != "none":
        body["thinking"] = {"type": "enabled", "budget_tokens": BUDGET[effort]}
        body["max_tokens"] = BUDGET[effort] + 2000
    out = http_json("https://api.anthropic.com/v1/messages", body,
                    {"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01"})
    return "".join(b.get("text", "") for b in out["content"] if b.get("type") == "text")


def call_gemini(model, effort, prompt):
    gen = {"responseMimeType": "application/json"}
    if effort:
        gen["thinkingConfig"] = {"thinkingBudget": 0 if effort == "none" else BUDGET[effort]}
    body = {"systemInstruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}], "generationConfig": gen}
    out = http_json(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", body,
                    {"x-goog-api-key": os.environ["GEMINI_API_KEY"]})
    parts = out["candidates"][0]["content"]["parts"]
    return "".join(p.get("text", "") for p in parts if not p.get("thought"))


def call_mock(model, effort, prompt):
    """A fake forecaster for testing the pipeline: averages the history but
    leans 40% toward the last week, and gives a narrow range."""
    nums = [int(x) for x in re.findall(r"Week \d+: (\d+)", prompt)]
    avg = sum(nums) / len(nums)
    f = 0.6 * avg + 0.4 * nums[-1]
    if "will also have a promotion" in prompt:
        f *= 1.35
    time.sleep(0.01)
    return json.dumps({"higher_or_lower": "higher", "forecast": round(f), "low": round(f * 0.92),
                       "high": round(f * 1.08), "reason": "Mock answer for testing."})


PROVIDERS = {"openai": (call_openai, "OPENAI_API_KEY"), "anthropic": (call_anthropic, "ANTHROPIC_API_KEY"),
             "gemini": (call_gemini, "GEMINI_API_KEY"), "mock": (call_mock, None)}


def parse_answer(text):
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        raise ValueError("no JSON in reply: " + (text or "")[:200])
    d = json.loads(m.group(0))
    f, lo, hi = float(d["forecast"]), float(d["low"]), float(d["high"])
    return {"forecast": f, "low": lo, "high": hi, "reason": str(d.get("reason", ""))[:500],
            "hl": str(d.get("higher_or_lower", "")).lower()}


def ask(provider, model, effort, prompt, retries=4):
    fn = PROVIDERS[provider][0]
    last_err = None
    for attempt in range(retries):
        try:
            return parse_answer(fn(model, effort, prompt))
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")[:300]
            last_err = f"HTTP {e.code}: {detail}"
            if e.code in (400, 401, 403, 404):
                break  # retrying will not help
        except Exception as e:  # network hiccup or unparsable answer
            last_err = repr(e)
        time.sleep(2 ** attempt)
    raise RuntimeError(last_err)


# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--provider", required=True, choices=list(PROVIDERS))
    ap.add_argument("--model", default="", help="model name, e.g. gpt-5.1 / claude-opus-4-5 / gemini-2.5-flash")
    ap.add_argument("--effort", default="", choices=["", "none", "low", "medium", "high"],
                    help="reasoning / thinking effort (leave empty for the provider default)")
    ap.add_argument("--n", type=int, default=60, help="number of sessions (each = 4 forecasts)")
    ap.add_argument("--from-csv", default="", help="reuse the exact tasks from a human responses CSV")
    ap.add_argument("--workers", type=int, default=4, help="parallel requests")
    ap.add_argument("--start-seed", type=int, default=1000)
    ap.add_argument("--out", default="")
    a = ap.parse_args()

    fn, key = PROVIDERS[a.provider]
    if key and not os.environ.get(key):
        sys.exit(f"Please set the {key} environment variable first.")
    if a.provider != "mock" and not a.model:
        sys.exit("Please give --model.")
    model = a.model or "mock"

    with open(os.path.join(ROOT, "design.json"), encoding="utf-8") as f:
        design = json.load(f)

    # build sessions; conditions are rotated so each anchor/shock level gets an equal share
    sessions = []
    if a.from_csv:
        for seed, tasks in tasks_from_csv(a.from_csv, design).items():
            sessions.append((seed, sorted(tasks, key=lambda t: t["task_order"])))
    else:
        anchors, shocks = design["conditions"]["anchor"], design["conditions"]["shock"]
        rng = random.Random(a.start_seed)
        for k in range(a.n):
            seed = a.start_seed + k
            cond = {"anchor": anchors[k % len(anchors)], "shock": shocks[(k // len(anchors)) % len(shocks)]}
            order = [s["id"] for s in design["tasks"]]
            rng.shuffle(order)
            sessions.append((seed, build_session(design, seed, cond, order)))

    jobs = [(seed, t) for seed, ts in sessions for t in ts]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    out = a.out or os.path.join(ROOT, "ai_runs", f"results_{a.provider}_{re.sub(r'[^A-Za-z0-9.-]', '_', model)}_{a.effort or 'default'}_{stamp}.csv")
    print(f"Running {len(jobs)} forecasts ({len(sessions)} sessions) with {a.provider} / {model} / effort={a.effort or 'default'}")

    def run(job):
        seed, t = job
        t0 = time.time()
        ans = ask(a.provider, model, a.effort, make_prompt(t))
        ms = int((time.time() - t0) * 1000)
        now = datetime.now(timezone.utc).isoformat()
        return {
            "study_version": design["version"], "participant_id": f"AI-{a.provider}-{model}-{a.effort or 'default'}-{seed}",
            "is_demo": 1 if a.provider == "mock" else 0, "mode": "ai_only", "provider": a.provider, "model": model,
            "effort": a.effort, "session_seed": seed,
            "task_order": t["task_order"], "task_id": t["task_id"], "task_type": t["task_type"], "bias": t["bias"],
            "product": t["product"], "unit": t["unit"], "history": " ".join(map(str, t["history"])),
            "last_value": t["last_value"], "promo_weeks": ", ".join(map(str, t["promo_weeks"])),
            "shock_direction": t["shock_direction"], "anchor_condition": t["anchor_condition"],
            "anchor_value": t["anchor_value"],
            "anchor_answer": ans["hl"] if t["task_type"] == "anchor" and t["anchor_condition"] in ("low", "high") else "",
            "true_mean": t["true_mean"], "true_sd": t["true_sd"],
            "true_p05": round(t["true_p05"], 2), "true_p95": round(t["true_p95"], 2),
            "initial_forecast": ans["forecast"], "initial_low": ans["low"], "initial_high": ans["high"], "initial_time_ms": ms,
            "final_forecast": ans["forecast"], "final_low": ans["low"], "final_high": ans["high"], "final_time_ms": "",
            "ai_reason": ans["reason"], "started_at": now, "submitted_at": now,
        }

    rows, failures = [], 0
    with ThreadPoolExecutor(max_workers=max(1, a.workers)) as ex:
        futs = [ex.submit(run, j) for j in jobs]
        for i, fu in enumerate(as_completed(futs), 1):
            try:
                rows.append(fu.result())
            except Exception as e:
                failures += 1
                print("  failed:", e, file=sys.stderr)
                if failures >= 5 and not rows:
                    sys.exit("Stopping: the first requests all failed. Check the model name and API key.")
            if i % 20 == 0 or i == len(futs):
                print(f"  {i}/{len(futs)} done")

    rows.sort(key=lambda r: (r["session_seed"], r["task_order"]))
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    print(f"Saved {len(rows)} answers to {out}" + (f" ({failures} failed)" if failures else ""))


if __name__ == "__main__":
    main()
