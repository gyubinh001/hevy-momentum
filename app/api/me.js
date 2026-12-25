import {
  parseCookies,
  verifySession,
  signSession,
  sessionCookie,
  clearCookie,
  SESSION_COOKIE,
} from '../lib/session.js';
import { tokenRequest, apiGet, fetchAllPages } from '../lib/hevy.js';
import { analyzeWorkouts } from '../lib/analyze.js';

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function refresh(session, secret) {
  const r = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: session.refresh_token,
    client_id: process.env.HEVY_CLIENT_ID,
    client_secret: process.env.HEVY_CLIENT_SECRET,
  });
  if (!r.ok || !r.body?.access_token) return null;
  return {
    ...session,
    access_token: r.body.access_token,
    refresh_token: r.body.refresh_token || session.refresh_token,
    expires_at: Date.now() + Number(r.body.expires_in || 3600) * 1000,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' });
  const secret = process.env.SESSION_SECRET;
  const cookies = parseCookies(req);
  let session = verifySession(cookies[SESSION_COOKIE], secret);
  if (!session) return json(res, 401, { error: 'not_connected' });

  let refreshed = false;
  if (!session.expires_at || session.expires_at < Date.now() + 90_000) {
    const next = await refresh(session, secret);
    if (!next) {
      res.setHeader('Set-Cookie', clearCookie(SESSION_COOKIE));
      return json(res, 401, { error: 'refresh_failed' });
    }
    session = next;
    refreshed = true;
  }

  const load = async (s) => {
    const [workouts, templates, user] = await Promise.all([
      fetchAllPages('/v1/workouts', 'workouts', s.access_token, { pageSize: 10, maxPages: 30 }),
      fetchAllPages('/v1/exercise_templates', 'exercise_templates', s.access_token, { pageSize: 100, maxPages: 10 }),
      apiGet('/v1/user/info', s.access_token),
    ]);
    return { workouts, templates, user };
  };

  let data = await load(session);
  if (data.workouts.status === 401) {
    const next = await refresh(session, secret);
    if (next) {
      session = next;
      refreshed = true;
      data = await load(session);
    }
  }
  if (refreshed) res.setHeader('Set-Cookie', sessionCookie(signSession(session, secret)));

  if (!data.workouts.ok) {
    return json(res, 502, {
      error: 'hevy_api_error',
      status: data.workouts.status,
      detail: data.workouts.error?.error || data.workouts.error || null,
    });
  }

  const workouts = data.workouts.items || [];
  const templates = data.templates.ok ? data.templates.items || [] : [];
  const analysis = analyzeWorkouts(workouts, templates);
  const info = data.user.ok ? data.user.body?.data || data.user.body || {} : {};

  return json(res, 200, {
    ok: true,
    user: {
      username: session.username || info.username || null,
      name: info.name || null,
      profile_pic: session.profile_pic || null,
      weight_unit: info.weight_unit || 'kg',
    },
    workoutCount: analysis.workoutCount,
    templatesLoaded: templates.length,
    analysis,
  });
}
