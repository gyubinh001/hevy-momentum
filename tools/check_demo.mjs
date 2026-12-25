import { DEMO_WORKOUTS, DEMO_TEMPLATES } from '../app/demo-data.js';
import { analyzeWorkouts, fmtPct } from '../app/lib/analyze.js';

const r = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
console.log('anchor', r.anchorDate, 'workouts', r.workoutCount, 'withData', r.workoutsWithData, 'lifts', r.lifts.length);
console.log('summary', JSON.stringify(r.summary));
for (const l of r.lifts) {
  console.log(
    l.name.padEnd(26),
    l.status.padEnd(9),
    'n=' + l.sessions,
    'best', l.bestE1rm,
    'last', l.lastE1rm,
    'delta', fmtPct(l.deltaPct),
    'sPR', l.sessionsSincePR,
    'dPR', l.daysSincePR,
    '|', l.rec ? l.rec.title : '-'
  );
}
