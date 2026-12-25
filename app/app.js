import { analyzeWorkouts, fmtKg, fmtPct } from './lib/analyze.js';

const $ = (id) => document.getElementById(id);
const landing = $('landing');
const dashboard = $('dashboard');

const STATUS_LABEL = {
  climbing: 'Climbing',
  steady: 'Steady',
  stalled: 'Stalled',
  slipping: 'Slipping',
  tracking: 'Tracking',
};

let lastAnalysis = null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function sparkSvg(points) {
  const n = points.length;
  if (n < 2) return '<svg viewBox="0 0 220 52" aria-hidden="true"></svg>';
  const W = 220, H = 52, pad = 5;
  const ys = points.map((p) => p.e1rm);
  const min = Math.min(...ys), max = Math.max(...ys);
  const span = max - min || 1;
  const x = (i) => pad + ((W - pad * 2) * i) / (n - 1);
  const y = (v) => H - pad - ((v - min) / span) * (H - pad * 2);
  const d = ys.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${d} L${x(n - 1).toFixed(1)} ${H - pad} L${x(0).toFixed(1)} ${H - pad} Z`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <path class="area" d="${area}"></path>
    <path class="line" d="${d}"></path>
    <circle class="dot" cx="${x(n - 1).toFixed(1)}" cy="${y(ys[n - 1]).toFixed(1)}" r="3"></circle>
  </svg>`;
}

function fmtVolume(kg) {
  if (!Number.isFinite(kg)) return '–';
  if (kg >= 10000) return (kg / 1000).toFixed(1) + ' t';
  return Math.round(kg).toLocaleString('en-US') + ' kg';
}

function deltaText(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return { txt: '–', cls: 'flat' };
  if (pct > 0.05) return { txt: `▲ ${Math.abs(pct).toFixed(1)}%`, cls: 'up' };
  if (pct < -0.05) return { txt: `▼ ${Math.abs(pct).toFixed(1)}%`, cls: 'down' };
  return { txt: '– 0.0%', cls: 'flat' };
}

function renderTiles(a) {
  const s = a.summary;
  const mv = s.topMover;
  const tile = (label, value, small = '') =>
    `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="small">${esc(small)}</div></div>`;
  $('tiles').innerHTML = [
    tile('Sessions · 28 d', s.sessionsLast28, `${s.weeksActive} active week${s.weeksActive === 1 ? '' : 's'}`),
    tile('Volume · 28 d', fmtVolume(s.volumeLast28Kg), 'working sets only'),
    tile('PRs · 28 d', s.prsLast28, 'new e1RM bests'),
    tile('Lifts tracked', s.trackedLifts, Object.entries(s.statusCounts).map(([k, v]) => `${v} ${k}`).join(' · ') || '—'),
    tile('Top mover', mv ? `${mv.deltaPct > 0 ? '+' : ''}${mv.deltaPct.toFixed(1)}%` : '–', mv ? mv.name : 'needs 4 weeks of data'),
  ].join('');
}

function renderBoard(a) {
  const html = a.lifts
    .map((l) => {
      const d = deltaText(l.deltaPct);
      const meta = [l.muscle, `${l.sessions} session${l.sessions === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
      const foot = l.status === 'tracking'
        ? 'Needs 3 sessions before Momentum calls a trend.'
        : `Best e1RM ${fmtKg(l.bestE1rm)} (${esc(l.bestDate)}) · ${l.sessionsSincePR === 0 ? 'PR last session' : `${l.sessionsSincePR} session${l.sessionsSincePR === 1 ? '' : 's'} since a PR`}`;
      return `<article class="lift">
        <div class="lift-head">
          <div>
            <div class="lift-name">${esc(l.name)}</div>
            <div class="lift-meta">${esc(meta)}</div>
          </div>
          <span class="chip ${l.status}">${STATUS_LABEL[l.status]}</span>
        </div>
        <div class="lift-body">
          <div class="lift-num">
            <div class="big">${fmtKg(l.lastE1rm).replace(' kg', '')}</div>
            <div class="unit">kg e1RM · last session ${esc(l.lastDate)}</div>
          </div>
          <div class="spark">${sparkSvg(l.spark)}</div>
          <div class="delta ${d.cls}">${d.txt}</div>
        </div>
        <div class="lift-foot">
          <span>${esc(foot)}</span>
          <span>last: ${fmtKg(l.topWeight)} × ${l.topReps}</span>
        </div>
      </article>`;
    })
    .join('');
  $('board').innerHTML = html;
}

function renderMoves(a) {
  if (!a.nextMoves.length) {
    $('moves').innerHTML = '<p class="muted">Nothing to recommend yet — log a few more sessions and come back.</p>';
    return;
  }
  $('moves').innerHTML = a.nextMoves
    .map(
      (l) => `<article class="move ${l.status}">
        <div class="tag">${STATUS_LABEL[l.status].toUpperCase()} · ${esc(l.name)} · ${l.sessions} sessions</div>
        <h4>${esc(l.rec.title)}</h4>
        <p>${esc(l.rec.body)}</p>
      </article>`
    )
    .join('');
}

function renderHonesty(a) {
  $('honesty').innerHTML = a.honesty.map((h) => `<li>${esc(h)}</li>`).join('');
}

function reportText(a, who) {
  const lines = [`Momentum — ${who}`, `As of ${a.anchorDate} · ${a.workoutCount} workouts`, ''];
  for (const l of a.lifts) {
    lines.push(
      `${l.name}: ${STATUS_LABEL[l.status]} · e1RM ${fmtKg(l.lastE1rm)} (${l.deltaPct === null ? 'no 4w baseline' : fmtPct(l.deltaPct) + ' 4w'}) · best ${fmtKg(l.bestE1rm)} ${l.bestDate}`
    );
  }
  if (a.nextMoves.length) {
    lines.push('', 'NEXT MOVES');
    for (const l of a.nextMoves) lines.push(`- ${l.rec.title}: ${l.rec.body}`);
  }
  lines.push('', 'Limits: ' + a.honesty.join(' '));
  return lines.join('\n');
}

function showDashboard(a, opts) {
  lastAnalysis = a;
  landing.hidden = true;
  dashboard.hidden = false;

  const who = opts.demo ? 'demo athlete' : `@${(opts.user?.username || 'you').replace(/^@/, '')}`;
  $('dash-title').textContent = opts.demo ? 'Demo athlete — 12 weeks, honestly read' : 'Your lifts, honestly';
  $('dash-eyebrow').textContent = opts.demo ? 'Momentum board · demo data' : 'Momentum board';
  $('dash-sub').textContent = `${who} · as of ${a.anchorDate} · ${a.workoutCount} workout${a.workoutCount === 1 ? '' : 's'} analyzed`;

  const banner = $('banner');
  if (opts.demo) {
    banner.hidden = false;
    banner.className = 'banner';
    banner.textContent = 'Demo data — a synthetic 12-week athlete (80 workouts), so you can see the board without connecting. Connect Hevy to read your own log.';
  } else if (opts.error) {
    banner.hidden = false;
    banner.className = 'banner warn';
    banner.textContent = opts.error;
  } else {
    banner.hidden = true;
  }

  if (!a.workoutCount) {
    $('empty').hidden = false;
    $('content').hidden = true;
  } else {
    $('empty').hidden = true;
    $('content').hidden = false;
    renderTiles(a);
    renderBoard(a);
    renderMoves(a);
    renderHonesty(a);
  }
}

function showLanding(error) {
  dashboard.hidden = true;
  landing.hidden = false;
  if (error) {
    const b = $('banner');
    b.hidden = false;
    b.className = 'banner warn';
    b.textContent = error;
    landing.prepend(b);
  }
}

function setAccount(opts) {
  const el = $('account');
  if (!opts) {
    el.innerHTML = '';
    return;
  }
  if (opts.demo) {
    el.innerHTML = '<span>Demo mode</span> · <a href="/api/login">Connect Hevy (read-only)</a>';
    return;
  }
  const pic = opts.user?.profile_pic
    ? `<img src="${esc(opts.user.profile_pic)}" alt="" referrerpolicy="no-referrer">`
    : '';
  el.innerHTML = `${pic}<span>@${esc((opts.user?.username || '').replace(/^@/, ''))}</span> · <a href="/api/logout">Disconnect</a>`;
}

async function connect() {
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin' });
    if (res.status === 401) {
      showLanding();
      setAccount(null);
      return;
    }
    const data = await res.json();
    if (!data.ok) {
      showLanding('Hevy returned an error while reading your log. Try again in a moment.');
      return;
    }
    setAccount(data);
    showDashboard(data.analysis, { demo: false, user: data.user });
  } catch {
    showLanding();
  }
}

async function demo() {
  const { DEMO_WORKOUTS, DEMO_TEMPLATES } = await import('./demo-data.js');
  const a = analyzeWorkouts(DEMO_WORKOUTS, DEMO_TEMPLATES);
  setAccount({ demo: true });
  showDashboard(a, { demo: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  history.replaceState(null, '', '#demo');
}

$('demo-btn').addEventListener('click', demo);
$('copy-btn').addEventListener('click', async () => {
  if (!lastAnalysis) return;
  const btn = $('copy-btn');
  try {
    await navigator.clipboard.writeText(reportText(lastAnalysis, 'Momentum report'));
    btn.textContent = 'Copied ✓';
    setTimeout(() => (btn.textContent = 'Copy report'), 1600);
  } catch {
    btn.textContent = 'Copy failed';
    setTimeout(() => (btn.textContent = 'Copy report'), 1600);
  }
});

const params = new URLSearchParams(location.search);
if (params.get('error')) {
  showLanding(`Hevy connection was cancelled (${params.get('error')}). You can try again.`);
} else if (location.hash === '#demo') {
  demo();
} else {
  connect();
}
