#!/usr/bin/env python3
"""Generates app/demo-data.js — a deterministic synthetic 12-week Hevy history.

Used only for the "Preview with demo data" button (judges without data) and for tests.
Shaped exactly like GET /v1/workouts responses.
"""
import json
from datetime import date, datetime, timedelta, timezone

OUT = "app/demo-data.js"

# Anchor week: Monday 2026-10-05 .. week 11 -> 2026-12-21
W0 = date(2026, 10, 5)
ANCHOR_END = date(2026, 12, 24)

LIFTS = {
    "bench": {
        "id": "79D0BB3A", "title": "Bench Press (Barbell)", "muscle": "chest", "equipment": "barbell",
        "days": [1, 4],  # Tue, Fri
        "weights": [60, 62.5, 65, 67.5, 70, 72.5, 75, 77.5, 77.5, 77.5, 77.5, 77.5],
        "rep_sets": [[8, 8, 7], [8, 7, 7]],
    },
    "squat": {
        "id": "0B44B0B8", "title": "Squat (Barbell)", "muscle": "quadriceps", "equipment": "barbell",
        "days": [5],  # Sat
        "weights": [90, 95, 100, 102.5, 105, 107.5, 110, 112.5, 115, 117.5, 120, 122.5],
        "rep_sets": [[6, 6, 6]],
    },
    "ohp": {
        "id": "4B8C5B4F", "title": "Overhead Press (Barbell)", "muscle": "shoulders", "equipment": "barbell",
        "days": [1],  # Tue
        "weights": [40, 40, 42.5, 42.5, 42.5, 45, 45, 45, 45, 47.5, 47.5, 47.5],
        "rep_sets": [[7, 7, 6]],
    },
    "deadlift": {
        "id": "C4D8A2C5", "title": "Deadlift (Barbell)", "muscle": "hamstrings", "equipment": "barbell",
        "days": [2],  # Wed
        "weights": [120, 125, 130, 135, 140, 145, 150, 155, 150, 145, 140, 135],
        "rep_sets": [[5, 5, 5]],
    },
    "pulldown": {
        "id": "12A5C9A0", "title": "Lat Pulldown (Cable)", "muscle": "lats", "equipment": "cable",
        "days": [4],  # Fri
        "weights": [50, 52.5, 55, 55, 57.5, 60, 60, 62.5, 62.5, 65, 65, 67.5],
        "rep_sets": [[10, 10, 10]],
    },
    "legpress": {
        "id": "9B1B4B6E", "title": "Leg Press (Machine)", "muscle": "quadriceps", "equipment": "machine",
        "days": [5],  # Sat
        "weights": [150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150],
        "rep_sets": [[12, 12, 12]],
    },
}

# A bodyweight exercise (must be skipped: weight_kg is 0 / null)
BODYWEIGHT = {"id": "A0B4C7D8", "title": "Pull Up (Bodyweight)", "muscle": "lats", "equipment": "bodyweight"}

templates = []
workouts = []
counter = 0

for key, spec in LIFTS.items():
    templates.append({
        "id": spec["id"], "title": spec["title"], "type": "weight_reps",
        "primary_muscle_group": spec["muscle"], "secondary_muscle_groups": [],
        "equipment": spec["equipment"], "is_custom": False, "thumbnail_url": None,
    })
    for w, weight in enumerate(spec["weights"]):
        week_monday = W0 + timedelta(days=7 * w)
        for j, day in enumerate(spec["days"]):
            d = week_monday + timedelta(days=day)
            if d > ANCHOR_END:
                continue
            counter += 1
            reps_list = spec["rep_sets"][min(j, len(spec["rep_sets"]) - 1)]
            start = datetime(d.year, d.month, d.day, 19 if key != "squat" else 10, 15, tzinfo=timezone(timedelta(hours=9)))
            end = start + timedelta(minutes=55)
            sets = []
            idx = 0
            # one warm-up set (must be ignored by Momentum)
            sets.append({"index": idx, "type": "warmup", "weight_kg": round(weight * 0.6, 1), "reps": 10, "rpe": None}); idx += 1
            for r in reps_list:
                sets.append({"index": idx, "type": "normal", "weight_kg": float(weight), "reps": r, "rpe": None}); idx += 1
            wobj = {
                "id": f"demo-{counter:04d}",
                "title": f"{spec['title'].split(' (')[0]} day",
                "description": None,
                "start_time": start.isoformat(),
                "end_time": end.isoformat(),
                "created_at": end.isoformat(),
                "updated_at": end.isoformat(),
                "exercises": [{
                    "index": 0, "title": spec["title"], "notes": None,
                    "exercise_template_id": spec["id"], "superset_id": None, "sets": sets,
                }],
            }
            if key == "bench" and day == 4:
                wobj["exercises"].append({
                    "index": 1, "title": BODYWEIGHT["title"], "notes": None,
                    "exercise_template_id": BODYWEIGHT["id"], "superset_id": None,
                    "sets": [{"index": 0, "type": "normal", "weight_kg": 0, "reps": 10, "rpe": None}],
                })
            workouts.append(wobj)

templates.append({"id": BODYWEIGHT["id"], "title": BODYWEIGHT["title"], "type": "bodyweight_reps",
                  "primary_muscle_group": "lats", "secondary_muscle_groups": [], "equipment": "bodyweight",
                  "is_custom": False, "thumbnail_url": None})

workouts.sort(key=lambda w: w["start_time"])

with open(OUT, "w") as f:
    f.write("// Demo dataset (synthetic). Same shape as Hevy GET /v1/workouts items.\n")
    f.write("export const DEMO_TEMPLATES = " + json.dumps(templates, ensure_ascii=False) + ";\n\n")
    f.write("export const DEMO_WORKOUTS = " + json.dumps(workouts, ensure_ascii=False) + ";\n")

print("workouts:", len(workouts), "templates:", len(templates))
