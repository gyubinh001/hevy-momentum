import { clearCookie, SESSION_COOKIE } from '../lib/session.js';

export default function handler(req, res) {
  res.setHeader('Set-Cookie', clearCookie(SESSION_COOKIE));
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = 302;
  res.setHeader('Location', '/');
  res.end();
}
