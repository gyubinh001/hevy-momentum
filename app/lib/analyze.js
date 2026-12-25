// Momentum — pure analytics for Hevy workout history.
// No I/O, no dependencies: the same module runs in Node (tests, /api/me) and in the browser (demo mode).

export const MS_DAY = 24 * 60 * 60 * 1000;

/** Epley estimated 1RM. Reps are capped at 12: above that the formula drifts badly. */
export function epley1RM(weightKg, reps) {
  const w = Number(weightKg);
  const r = Number(reps);
  if (!Number.isFinite(w) || !Number.isFinite(r) || w <= 0 || r <= 0) return 0;
  const rr = Math.min(r, 12);
  return w * (1 + rr / 30);
}

export function roundTo(x, step = 2.5) {
  if (!Number.isFinite(x)) return 0;
  return Math.round(x / step) * step;
}

export function fmtKg(x) {
  if (!Number.isFinite(x)) return '–';
  const r = Math.round(x * 10) / 10;
  return (Number.isInteger(r) ? r.toString() : r.toFixed(1)) + ' kg';
}

export function fmtPct(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  const s = x > 0 ? '+' : '';
  return s + (Math.round(x * 10) / 10).toFixed(1) + '%';
}

export function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

const UPPER = new Set(['chest', 'shoulders', 'biceps', 'triceps', 'forearms', 'upper_back', 'lats', 'traps']);

/**
 * @param {Array} workouts  Hevy API workout objects (any order)
 * @param {Array} templates Hevy API exercise_template objects (optional)
 */
export function analyzeWorkouts(workouts, templates = []) {
  const tplById = new Map();
  for (const t of templates || []) {
    if (t && t.id) tplById.set(String(t.id), t);
  }

  const list = (workouts || [])
    .filter(Boolean)
    .slice()
    .sort((a, b) => new Date(a.start_time || a.created_at || 0) - new Date(b.start_time || b.created_at || 0));

  const allDates = list.map((w) => new Date(w.start_time || w.created_at || 0).getTime()).filter(Number.isFinite);
  const anchor = allDates.length ? Math.max(...allDates) : Date.now();
  const last28Start = anchor - 28 * MS_DAY;
  const prev28Start = anchor - 56 * MS_DAY;

  // ---- per-exercise aggregation -------------------------------------------------
  /** @type {Map<string, any>} */
  const ex = new Map();
  let hasRpe = false;
  let workoutsWithData = 0;

  for (const w of list) {
    const wTime = new Date(w.start_time || w.created_at || 0).getTime();
    if (!Number.isFinite(wTime)) continue;
    let counted = false;
    for (const e of w.exercises || []) {
      const key = String(e.exercise_template_id || e.title || 'unknown');
      if (!ex.has(key)) {
        const tpl = tplById.get(key) || {};
        ex.set(key, {
          id: key,
          name: e.title || tpl.title || 'Exercise',
          muscle: tpl.primary_muscle_group || null,
          equipment: tpl.equipment || null,
          sessions: [], // {t, top:{weightKg,reps}, e1rm, volumeKg, sets, rpeMax}
        });
      }
      const rec = ex.get(key);
      const working = (e.sets || []).filter(
        (s) =>
          s &&
          (s.type || 'normal') !== 'warmup' &&
          Number.isFinite(Number(s.weight_kg)) &&
          Number(s.weight_kg) > 0 &&
          Number.isFinite(Number(s.reps)) &&
          Number(s.reps) > 0
      );
      if (!working.length) continue;
      counted = true;
      let top = null;
      let e1rm = 0;
      let volume = 0;
      let rpeMax = null;
      for (const s of working) {
        const wKg = Number(s.weight_kg);
        const reps = Number(s.reps);
        const est = epley1RM(wKg, reps);
        volume += wKg * reps;
        if (est > e1rm) {
          e1rm = est;
          top = { weightKg: wKg, reps };
        }
        if (s.rpe !== null && s.rpe !== undefined) {
          hasRpe = true;
          const v = Number(s.rpe);
          if (Number.isFinite(v) && (rpeMax === null || v > rpeMax)) rpeMax = v;
        }
      }
      if (!top) continue;
      rec.sessions.push({ t: wTime, top, e1rm, volumeKg: volume, sets: working.length, rpeMax });
    }
    if (counted) workoutsWithData += 1;
  }

  // ---- per-lift derived metrics -------------------------------------------------
  const lifts = [];
  for (const rec of ex.values()) {
    const ss = rec.sessions.slice().sort((a, b) => a.t - b.t);
    const n = ss.length;
    if (!n) continue;

    let best = 0;
    let bestT = 0;
    // PR = a session e1RM that beats the previous best by > 0.5 %
    let lastPrIdx = -1;
    let runningBest = 0;
    ss.forEach((s, i) => {
      if (s.e1rm > runningBest * 1.005) {
        lastPrIdx = i;
        runningBest = s.e1rm;
      } else if (s.e1rm > runningBest) {
        runningBest = s.e1rm;
      }
      if (s.e1rm > best) {
        best = s.e1rm;
        bestT = s.t;
      }
    });

    const last = ss[n - 1];
    const sessionsSincePR = lastPrIdx >= 0 ? n - 1 - lastPrIdx : n - 1;
    const daysSincePR = lastPrIdx >= 0 ? Math.round((last.t - ss[lastPrIdx].t) / MS_DAY) : null;

    const sum = (arr) => arr.reduce((a, b) => a + b, 0);
    const mean = (arr) => (arr.length ? sum(arr) / arr.length : null);
    const inLast = ss.filter((s) => s.t > last28Start);
    const inPrev = ss.filter((s) => s.t > prev28Start && s.t <= last28Start);
    const mLast = mean(inLast.map((s) => s.e1rm));
    const mPrev = mean(inPrev.map((s) => s.e1rm));
    let deltaPct = null;
    if (mLast !== null && mPrev !== null && mPrev > 0) deltaPct = ((mLast - mPrev) / mPrev) * 100;

    let status;
    if (n < 3) status = 'tracking';
    else if (deltaPct !== null && deltaPct <= -3) status = 'slipping';
    else if (sessionsSincePR >= 4 && (daysSincePR === null || daysSincePR >= 21)) status = 'stalled';
    else if (deltaPct !== null && deltaPct >= 2) status = 'climbing';
    else if (daysSincePR !== null && daysSincePR <= 14) status = 'climbing';
    else if (sessionsSincePR >= 3) status = 'stalled';
    else status = 'steady';

    // Sparkline: keep at most 16 points, always include first + last.
    let spark = ss.map((s) => ({ date: new Date(s.t).toISOString().slice(0, 10), e1rm: Math.round(s.e1rm * 10) / 10 }));
    if (spark.length > 16) {
      const step = (spark.length - 1) / 15;
      const picked = [];
      for (let i = 0; i < 16; i += 1) picked.push(spark[Math.round(i * step)]);
      spark = picked;
    }

    const inc = UPPER.has(rec.muscle || '') ? 2.5 : 5;
    const topWeight = last.top.weightKg;
    const topReps = last.top.reps;

    const lift = {
      id: rec.id,
      name: rec.name,
      muscle: rec.muscle,
      equipment: rec.equipment,
      sessions: n,
      sets: ss.reduce((a, s) => a + s.sets, 0),
      volumeKg: Math.round(ss.reduce((a, s) => a + s.volumeKg, 0)),
      lastDate: new Date(last.t).toISOString().slice(0, 10),
      firstDate: new Date(ss[0].t).toISOString().slice(0, 10),
      bestE1rm: Math.round(best * 10) / 10,
      bestDate: new Date(bestT).toISOString().slice(0, 10),
      lastE1rm: Math.round(last.e1rm * 10) / 10,
      topWeight,
      topReps,
      avgE1rmLast28: mLast === null ? null : Math.round(mLast * 10) / 10,
      avgE1rmPrev28: mPrev === null ? null : Math.round(mPrev * 10) / 10,
      deltaPct: deltaPct === null ? null : Math.round(deltaPct * 10) / 10,
      sessionsSincePR,
      daysSincePR,
      status,
      spark,
      rec: null,
    };
    lift.rec = buildRecommendation(lift, inc);
    lifts.push(lift);
  }

  lifts.sort((a, b) => b.sessions - a.sessions || b.volumeKg - a.volumeKg);

  // ---- account summary (last 28 days, anchored on the latest workout) -------------
  const sessionsLast28 = list.filter((w) => {
    const t = new Date(w.start_time || w.created_at || 0).getTime();
    return t > last28Start;
  }).length;
  const weeksActive = new Set(
    list
      .filter((w) => new Date(w.start_time || w.created_at || 0).getTime() > last28Start)
      .map((w) => Math.floor(new Date(w.start_time || w.created_at || 0).getTime() / (7 * MS_DAY)))
  ).size;
  let volumeLast28Kg = 0;
  let prsLast28 = 0;
  for (const w of list) {
    const t = new Date(w.start_time || w.created_at || 0).getTime();
    if (!(t > last28Start)) continue;
    for (const e of w.exercises || []) {
      for (const s of e.sets || []) {
        if ((s.type || 'normal') === 'warmup') continue;
        const wKg = Number(s.weight_kg);
        const reps = Number(s.reps);
        if (Number.isFinite(wKg) && wKg > 0 && Number.isFinite(reps) && reps > 0) volumeLast28Kg += wKg * reps;
      }
    }
  }
  // PR count in the last 28 days: a lift whose session in the window was its all-time PR session
  for (const rec of ex.values()) {
    const ss = rec.sessions.slice().sort((a, b) => a.t - b.t);
    let running = 0;
    for (const s of ss) {
      if (s.e1rm > running * 1.005) {
        running = s.e1rm;
        if (s.t > last28Start) prsLast28 += 1;
      } else if (s.e1rm > running) running = s.e1rm;
    }
  }

  const eligible = lifts.filter((l) => l.sessions >= 3 && l.deltaPct !== null);
  const topMover = eligible.slice().sort((a, b) => b.deltaPct - a.deltaPct)[0] || null;

  const honesty = [
    'Estimated 1RM uses Epley: weight × (1 + reps ÷ 30) from your best working set each session. It is an estimate, not a tested max.',
    hasRpe
      ? 'RPE is used only where you logged it; sets without RPE are read as working sets.'
      : 'You did not log RPE on these sets, so Momentum cannot tell how hard they felt.',
    'Momentum cannot see sleep, stress, illness, diet or a planned deload. A flat lift can simply be a hard week.',
    'Only sets with a weight and reps count; warm-ups, bodyweight and distance/duration sets are skipped.',
    'This is training feedback, not medical advice.',
  ];

  const nextMoves = lifts
    .filter((l) => l.rec && (l.status === 'stalled' || l.status === 'slipping' || l.status === 'steady' || l.status === 'climbing'))
    .sort((a, b) => statusWeight(b.status) - statusWeight(a.status) || b.volumeKg - a.volumeKg)
    .slice(0, 5);

  return {
    anchorDate: new Date(anchor).toISOString().slice(0, 10),
    workoutCount: list.length,
    workoutsWithData,
    firstDate: list.length ? new Date(allDates[0]).toISOString().slice(0, 10) : null,
    lastDate: list.length ? new Date(anchor).toISOString().slice(0, 10) : null,
    hasRpe,
    summary: {
      sessionsLast28,
      weeksActive,
      volumeLast28Kg: Math.round(volumeLast28Kg),
      prsLast28,
      trackedLifts: lifts.length,
      topMover: topMover ? { id: topMover.id, name: topMover.name, deltaPct: topMover.deltaPct } : null,
      statusCounts: lifts.reduce((acc, l) => { acc[l.status] = (acc[l.status] || 0) + 1; return acc; }, {}),
    },
    lifts,
    nextMoves,
    honesty,
  };
}

function shortName(name) {
  return String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || name;
}

function statusWeight(s) {
  return { stalled: 4, slipping: 3, steady: 2, climbing: 1, tracking: 0 }[s] || 0;
}

function buildRecommendation(l, inc) {
  const w = l.topWeight;
  const r = l.topReps;
  switch (l.status) {
    case 'stalled': {
      const deload = roundTo(w * 0.9, 2.5);
      const title = `Deload, then take another run at ${fmtKg(w)}`;
      const body =
        `${l.name} has not set a new best in ${l.sessionsSincePR} sessions` +
        (l.daysSincePR !== null ? ` (${l.daysSincePR} days)` : '') +
        `. Your best estimate is still ${fmtKg(l.bestE1rm)} from ${l.bestDate}; the last session was ${fmtKg(w)} × ${r}. ` +
        `Next week drop to ${fmtKg(deload)} (about 10% lighter) and keep the reps. The week after, go back to ${fmtKg(w)} × ${r}. ` +
        `If you just changed programs or came back from a break, give it two more sessions before changing anything.`;
      return { kind: 'stalled', title, body, deloadKg: deload, workingKg: w };
    }
    case 'slipping': {
      const down = l.deltaPct === null ? '' : ` (${fmtPct(l.deltaPct)} on 4-week e1RM)`;
      return {
        kind: 'slipping',
        title: `${shortName(l.name)} is down ${down ? Math.abs(l.deltaPct).toFixed(1) + '%' : 'this month'}`.trim(),
        body:
          `Your 4-week mean e1RM went from ${fmtKg(l.avgE1rmPrev28)} to ${fmtKg(l.avgE1rmLast28)}${down}. ` +
          `If this is not a planned deload, cut one hard set per exercise for a week and keep the load (${fmtKg(w)} × ${r}) — do not add weight until you are back at ${fmtKg(l.bestE1rm)}. ` +
          `If it is a deload, ignore this and carry on.`,
        workingKg: w,
      };
    }
    case 'climbing': {
      const next = roundTo(w + inc, 2.5);
      return {
        kind: 'climbing',
        title: `Next session: try ${fmtKg(next)} on ${l.name}`,
        body:
          `Up ${fmtPct(l.deltaPct)} on 4-week e1RM` +
          (l.deltaPct === null ? '' : ` (${fmtKg(l.avgE1rmPrev28)} → ${fmtKg(l.avgE1rmLast28)})`) +
          `. Last session: ${fmtKg(w)} × ${r}. Hit ${r} reps on the top set again and add ${inc} kg → ${fmtKg(next)}. ` +
          `If you miss ${r}, stay at ${fmtKg(w)} and add a rep instead.`,
        nextKg: next,
        workingKg: w,
      };
    }
    case 'steady': {
      return {
        kind: 'steady',
        title: `Hold ${fmtKg(w)} on ${l.name} and add a rep`,
        body:
          `4-week e1RM is flat (${fmtPct(l.deltaPct)}). You are at ${fmtKg(w)} × ${r}. ` +
          `Next session, try ${r + 1} reps on the last set at the same weight. If you get it, add ${inc} kg the session after. ` +
          `If you are doing fewer than 3 working sets, one more set is the easier lever.`,
        workingKg: w,
      };
    }
    default: {
      return null;
    }
  }
}
