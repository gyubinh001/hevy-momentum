# Momentum — the honest progress report for your Hevy lifts

**Hevy Labs (first edition) entry · category: Best Insight**

- Live app: **https://hevy-momentum.vercel.app**
- Demo (no account): **https://hevy-momentum.vercel.app/#demo**
- Source: this repository (`app/` is the deployed app)
- Built with the Hevy public API (OAuth, read-only): `read-workout`, `read-routine`, `read-exercise`, `read-profile`

> Momentum reads your Hevy history, gives every lift a status — **Climbing / Steady / Stalled / Slipping** —
> and says **one concrete thing to do next session**, with the numbers and its own limits written down.

Independent project. Not affiliated with, sponsored by or endorsed by Hevy.

---

## What it does

1. **Connect Hevy (read-only OAuth)** — or press *Preview with demo data* to see a synthetic 12-week athlete (80 workouts).
2. **Momentum board** — every lift you have logged: last session's estimated 1RM, a sparkline of the whole history,
   the 4-week change, and a status chip.
3. **Next moves** — the five most actionable lifts, each with a specific number:
   - Stalled → deload weight (10% lighter, snapped to 2.5 kg plates) for one week, then retry the working weight
   - Slipping → cut a hard set for a week at the same load; do not add weight until you're back at your best
   - Climbing → the next weight (+2.5 kg upper body, +5 kg lower body) and the rep you must hit first
   - Steady → hold the weight, add one rep on the last set
4. **What Momentum can't know** — shown on the same page: no sleep, stress, illness, diet or planned deload;
   no RPE if you didn't log it; e1RM is an estimate; not medical advice.
5. **Copy report** — a plain-text summary to paste into a notes app or share with a coach.

## How the numbers are made (all deterministic, no LLM)

| Term | Definition |
|---|---|
| e1RM (per set) | Epley: `weight × (1 + reps ÷ 30)`; reps capped at 12; only working sets with weight > 0 and reps > 0 |
| Session e1RM | best working set of that exercise in that workout (warm-ups, dropsets count as working if weighted; warm-ups skipped) |
| Δ 4 weeks | mean session e1RM of the last 28 days vs the 28 days before it, anchored on your latest workout date |
| PR | a session e1RM more than 0.5% above the previous best |
| Slipping | Δ 4 weeks ≤ −3% |
| Stalled | no PR in 4+ sessions spanning 21+ days |
| Climbing | Δ 4 weeks ≥ +2%, or a PR in the last 14 days |
| Steady | anything else with 3+ sessions |
| Tracking | fewer than 3 sessions |

Status is checked in this order: **Slipping → Stalled → Climbing → Steady**.

Limits are stated on the page: e1RM is an estimate, absence of RPE is called out, and a flat month can just be a hard month.

## Architecture

```
app/
  index.html, styles.css, app.js   static single-page UI (no framework, no analytics, no cookies besides the session)
  lib/analyze.js                   pure analytics (runs in Node and in the browser for demo mode)
  lib/hevy.js                      Hevy API client (token exchange, paginated reads)
  lib/session.js                   signed, HttpOnly session cookie (HMAC-SHA256)
  api/login.js                     → 302 to https://hevy.com/oauth/authorize (state in a short-lived cookie)
  api/callback.js                  code → tokens (server-side), sets the signed session cookie
  api/me.js                        refreshes the token if needed, reads workouts + templates + profile, returns the analysis
  api/logout.js                    clears the session cookie
  demo-data.js                     synthetic 12-week dataset for the demo (same shape as GET /v1/workouts)
tests/
  analyze.test.mjs                 node:test — 15 tests (formulas, statuses, recommendations, demo dataset)
  smoke_ui.py                      Playwright — serves app/, clicks "Preview with demo data", checks the board
tools/
  make_demo_data.py                deterministic generator for demo-data.js
  check_demo.mjs                   prints the demo analysis table
```

- **No database.** The OAuth tokens live only in an encrypted-in-transit, HttpOnly cookie signed with HMAC; nothing is stored server-side.
- **Read-only scopes.** Momentum cannot create, edit or delete anything in Hevy.
- **Secrets** (`HEVY_CLIENT_SECRET`, `SESSION_SECRET`) are Vercel environment variables only; the client secret never reaches the browser.
- **Refresh tokens rotate**; the new refresh token is saved into the cookie on every refresh.
- **API usage** is limited to: `/v1/workouts` (≤ 30 pages of 10), `/v1/exercise_templates` (≤ 10 pages of 100),
  `/v1/user/info`, and the token endpoint on login/refresh.

## Run locally

```bash
# static UI only (demo mode works; /api/* needs a Node runtime or `vercel dev`)
cd app && python3 -m http.server 8080      # → http://localhost:8080

# unit tests (Node 22+)
npm test

# UI smoke test (Playwright, Chromium)
python3 tests/smoke_ui.py

# deploy (Vercel)
npx vercel --prod      # env: HEVY_CLIENT_ID, HEVY_CLIENT_SECRET, SESSION_SECRET
```

## Privacy

- What is read: workouts (sets, reps, weights, timestamps, notes), exercise templates (names, muscle groups),
  routines, and the profile (username, name, weight unit).
- What is kept: nothing on a server. The session cookie holds the OAuth tokens and your username/profile picture URL.
- What is shared: nothing. No analytics, no trackers, no third-party scripts.
- Disconnect at any time on the page (clears the cookie) or in Hevy → Settings → Apps and AI plugins.

## Test results (2026-12-25)

- `npm test` → **15 / 15 pass** (see `evidence/test_unit.txt`)
- `python3 tests/smoke_ui.py` → **ok: true** · 6 lift cards · 5 next moves · 5 tiles · 0 console errors (see `evidence/smoke_ui.json`)
- Live OAuth round trip: `GET /api/login` → Hevy consent → `/api/callback` → `/?connected=1` → `/api/me` 200 with the real account (0 workouts on a fresh account → empty state, see `evidence/live_connected_empty.png`)
- Live demo: https://hevy-momentum.vercel.app/#demo (see `evidence/live_demo.png`, `evidence/ui_demo_desktop.png`, `evidence/ui_demo_mobile.png`)

## How to try it (judges)

1. Open **https://hevy-momentum.vercel.app** → *Connect Hevy (read-only)* → sign in with your own Hevy account and allow
   the four read scopes.
2. Your board appears. If your account has fewer than 3 sessions of an exercise, that lift is marked *Tracking*.
3. Press *Copy report* to get a plain-text summary.
4. No Hevy account handy? Press *Preview with demo data* (or open `/#demo`).
