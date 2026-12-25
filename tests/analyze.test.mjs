import test from 'node:test';
import assert from 'node:assert/strict';
import { epley1RM, roundTo, analyzeWorkouts, fmtPct, fmtKg } from '../app/lib/analyze.js';
import { DEMO_WORKOUTS, DEMO_TEMPLATES } from '../app/demo-data.js';

function wk(dateIso, sets, templateId = 'T1', title = 'Test Lift') {
  return {
    id: 'w-' + dateIso,
    start_time: dateIso,
    end_time: dateIso,
    created_at: dateIso,
    exercises: [{ index: 0, title, exercise_template_id: templateId, sets }],
  };
}
const normal = (w, r) => ({ type: 'normal', weight_kg: w, reps: r, rpe: null });
const warmup = (w, r) => ({ type: 'warmup', weight_kg: w, reps: r, rpe: null });

test('epley1RM computes and caps reps', () => {
  assert.ok(Math.abs(epley1RM(100, 5) - 116.6667) < 0.01);
  assert.equal(epley1RM(100, 20), epley1RM(100, 12));
  assert.equal(epley1RM(0, 5), 0);
  assert.equal(epley1RM(null, 5), 0);
  assert.equal(epley1RM(60, 0), 0);
});

test('roundTo snaps to 2.5 kg plates', () => {
  assert.equal(roundTo(69.75, 2.5), 70);
  assert.equal(roundTo(77.5 + 2.5, 2.5), 80);
});

test('empty account does not throw', () => {
  const r = analyzeWorkouts([], []);
  assert.equal(r.workoutCount, 0);
  assert.equal(r.lifts.length, 0);
  assert.equal(r.summary.sessionsLast28, 0);
  assert.equal(r.summary.topMover, null);
  assert.ok(r.honesty.length >= 4);
});

test('warm-up sets and bodyweight (0 kg) sets are ignored', () => {
  const w = wk('2026-01-01T10:00:00Z', [
    warmup(60, 10),
    normal(100, 5),
    { type: 'normal', weight_kg: 0, reps: 10, rpe: null },
    { type: 'normal', weight_kg: null, reps: 8, rpe: null },
  ]);
  const r = analyzeWorkouts([w], []);
  assert.equal(r.lifts.length, 1);
  assert.equal(r.lifts[0].sessions, 1);
  assert.equal(r.lifts[0].sets, 1);
  assert.ok(Math.abs(r.lifts[0].bestE1rm - 116.7) < 0.05);
  assert.equal(r.lifts[0].topWeight, 100);
  assert.equal(r.lifts[0].topReps, 5);
});

test('demo dataset: one lift per template (no phantom exercise from bodyweight sets)', () => {
  const r = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
  assert.equal(r.workoutCount, 80);
  assert.equal(r.lifts.length, 6);
  assert.ok(!r.lifts.some((l) => l.name.includes('Pull Up')));
  assert.equal(r.lifts.find((l) => l.name.startsWith('Bench')).sessions, 23);
});

test('demo dataset: statuses match the story (bench stalled, deadlift slipping, squat climbing)', () => {
  const r = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
  const by = Object.fromEntries(r.lifts.map((l) => [l.name.split(' ')[0], l]));
  assert.equal(by.Bench.status, 'stalled');
  assert.equal(by.Deadlift.status, 'slipping');
  assert.equal(by.Squat.status, 'climbing');
  assert.equal(by.Leg.status, 'stalled');
  assert.equal(by.Overhead.status, 'climbing');
  assert.equal(by.Lat.status, 'climbing');
  assert.equal(by.Bench.sessionsSincePR, 8);
  assert.equal(by.Bench.daysSincePR, 28);
});

test('demo dataset: stalled lift gets a deload number (10% rounded to 2.5 kg)', () => {
  const r = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
  const bench = r.lifts.find((l) => l.name.startsWith('Bench'));
  assert.equal(bench.rec.kind, 'stalled');
  assert.equal(bench.rec.deloadKg, 70);
  assert.equal(bench.rec.workingKg, 77.5);
  assert.match(bench.rec.body, /70 kg/);
  assert.match(bench.rec.body, /77\.5 kg/);
  assert.match(bench.rec.body, /8 sessions/);
});

test('demo dataset: climbing lift gets a next weight with the right increment (upper 2.5 / lower 5)', () => {
  const r = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
  const squat = r.lifts.find((l) => l.name.startsWith('Squat'));
  assert.equal(squat.rec.kind, 'climbing');
  assert.equal(squat.rec.nextKg, 125); // last session 120 + 5 (lower body)
  const ohp = r.lifts.find((l) => l.name.startsWith('Overhead'));
  assert.equal(ohp.rec.nextKg, 50); // 47.5 + 2.5 (upper body)
});

test('demo dataset: summary numbers are non-trivial and top mover is the Lat Pulldown', () => {
  const r = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
  assert.equal(r.summary.sessionsLast28, 28);
  assert.equal(r.summary.weeksActive, 4);
  assert.ok(r.summary.volumeLast28Kg > 50000);
  assert.ok(r.summary.prsLast28 >= 5);
  assert.equal(r.summary.topMover.name, 'Lat Pulldown (Cable)');
  assert.equal(r.summary.statusCounts.stalled, 2);
  assert.equal(r.summary.statusCounts.slipping, 1);
  assert.equal(r.summary.statusCounts.climbing, 3);
  assert.equal(r.nextMoves.length, 5);
  assert.equal(r.nextMoves[0].status, 'stalled');
});

test('a single session is "tracking", not a trend', () => {
  const r = analyzeWorkouts([wk('2026-01-01T10:00:00Z', [normal(60, 8)])], []);
  assert.equal(r.lifts[0].status, 'tracking');
  assert.equal(r.lifts[0].rec, null);
  assert.equal(r.nextMoves.length, 0);
});

test('flat series 10 days apart with old PR is steady', () => {
  // sessions every 10 days, same weight: last PR is the first session (n-1 sessions ago)
  // With 4 sessions: sessionsSincePR=3 and daysSincePR=30 -> stalled. Use 3 sessions so sessionsSincePR=2.
  const w = [
    wk('2026-01-01T10:00:00Z', [normal(60, 8)]),
    wk('2026-01-11T10:00:00Z', [normal(60, 8)]),
    wk('2026-01-21T10:00:00Z', [normal(60, 8)]),
  ];
  const r = analyzeWorkouts(w, []);
  assert.equal(r.lifts[0].status, 'steady');
  assert.equal(r.lifts[0].rec.kind, 'steady');
});

test('a 3%+ drop in the 4-week mean is slipping', () => {
  const w = [
    wk('2026-01-01T10:00:00Z', [normal(100, 5)]),
    wk('2026-01-08T10:00:00Z', [normal(100, 5)]),
    wk('2026-02-01T10:00:00Z', [normal(100, 5)]),
    wk('2026-02-08T10:00:00Z', [normal(100, 5)]),
    wk('2026-02-15T10:00:00Z', [normal(90, 4)]),
    wk('2026-02-22T10:00:00Z', [normal(90, 4)]),
  ];
  const r = analyzeWorkouts(w, []);
  assert.equal(r.lifts[0].status, 'slipping');
  assert.equal(r.lifts[0].rec.kind, 'slipping');
});

test('RPE detection sets the honesty wording', () => {
  const noRpe = analyzeWorkouts(DEMO_WORKOUTS, []);
  assert.equal(noRpe.hasRpe, false);
  assert.ok(noRpe.honesty.some((h) => h.includes('did not log RPE')));

  const withRpe = analyzeWorkouts([wk('2026-01-01T10:00:00Z', [{ type: 'normal', weight_kg: 60, reps: 8, rpe: 8.5 }])], []);
  assert.equal(withRpe.hasRpe, true);
  assert.ok(withRpe.honesty.some((h) => h.includes('RPE is used only where you logged it')));
});

test('templates supply muscle groups for the increment rule', () => {
  const tpl = [{ id: 'T1', title: 'Test Lift', primary_muscle_group: 'chest' }];
  const w = [
    wk('2026-01-01T10:00:00Z', [normal(60, 8)]),
    wk('2026-01-08T10:00:00Z', [normal(62.5, 8)]),
    wk('2026-01-15T10:00:00Z', [normal(65, 8)]),
    wk('2026-01-22T10:00:00Z', [normal(67.5, 8)]),
    wk('2026-01-29T10:00:00Z', [normal(70, 8)]),
  ];
  const r = analyzeWorkouts(w, tpl);
  assert.equal(r.lifts[0].muscle, 'chest');
  assert.equal(r.lifts[0].status, 'climbing');
  assert.equal(r.lifts[0].rec.nextKg, 72.5);
});

test('format helpers', () => {
  assert.equal(fmtPct(3.14159), '+3.1%');
  assert.equal(fmtPct(-4.2), '-4.2%');
  assert.equal(fmtPct(null), '–');
  assert.equal(fmtKg(77.5), '77.5 kg');
  assert.equal(fmtKg(70), '70 kg');
});
