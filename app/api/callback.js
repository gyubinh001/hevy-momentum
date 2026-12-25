import {
  parseCookies,
  signSession,
  sessionCookie,
  clearCookie,
  STATE_COOKIE,
  SESSION_COOKIE,
} from '../lib/session.js';
import { tokenRequest } from '../lib/hevy.js';

function fail(res, status, code, message) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: code, message }));
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'https://localhost');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const cookies = parseCookies(req);

  if (error) {
    res.setHeader('Set-Cookie', clearCookie(STATE_COOKIE));
    res.statusCode = 302;
    res.setHeader('Location', `/?error=${encodeURIComponent(error)}`);
    res.end();
    return;
  }
  if (!code || !state) return fail(res, 400, 'missing_params', 'code and state are required');
  if (!cookies[STATE_COOKIE] || cookies[STATE_COOKIE] !== state) {
    return fail(res, 400, 'state_mismatch', 'OAuth state did not match. Start the connection again.');
  }

  const clientId = process.env.HEVY_CLIENT_ID;
  const clientSecret = process.env.HEVY_CLIENT_SECRET;
  const secret = process.env.SESSION_SECRET;
  if (!clientId || !clientSecret || !secret) {
    return fail(res, 500, 'server_not_configured', 'Missing environment variables');
  }

  const token = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
  });
  if (!token.ok || !token.body?.access_token) {
    return fail(res, 502, 'token_exchange_failed', `Hevy token endpoint returned ${token.status}`);
  }

  const b = token.body;
  const session = {
    access_token: b.access_token,
    refresh_token: b.refresh_token,
    expires_at: Date.now() + Number(b.expires_in || 3600) * 1000,
    user_id: b.user_id || null,
    username: b.username || null,
    profile_pic: b.profile_pic || null,
  };

  res.setHeader('Set-Cookie', [sessionCookie(signSession(session, secret)), clearCookie(STATE_COOKIE)]);
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = 302;
  res.setHeader('Location', '/?connected=1');
  res.end();
}
