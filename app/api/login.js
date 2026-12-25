import crypto from 'node:crypto';

export default function handler(req, res) {
  const clientId = process.env.HEVY_CLIENT_ID;
  if (!clientId) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'server_not_configured', detail: 'HEVY_CLIENT_ID missing' }));
    return;
  }
  const state = crypto.randomUUID();
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const redirectUri = `${proto}://${host}/api/callback`;
  res.setHeader(
    'Set-Cookie',
    `mm_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
  );
  res.setHeader('Cache-Control', 'no-store');
  const url =
    'https://hevy.com/oauth/authorize?' +
    new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state }).toString();
  res.statusCode = 302;
  res.setHeader('Location', url);
  res.end();
}
