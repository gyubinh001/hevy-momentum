// Thin Hevy API client (OAuth token exchange + paginated reads).

const TOKEN_URL = 'https://hevy.com/api/token';
const API_BASE = 'https://api.hevyapp.com';

export async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(params).toString(),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

export async function apiGet(path, accessToken) {
  const res = await fetch(API_BASE + path, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

/** Fetch every page of a paginated Hevy list endpoint, capped for safety. */
export async function fetchAllPages(endpoint, listKey, accessToken, { pageSize = 10, maxPages = 30 } = {}) {
  const items = [];
  let page = 1;
  let pageCount = 1;
  while (page <= pageCount && page <= maxPages) {
    const r = await apiGet(`${endpoint}?page=${page}&pageSize=${pageSize}`, accessToken);
    if (!r.ok) {
      return { ok: false, status: r.status, items, error: r.body };
    }
    const list = r.body?.[listKey] || [];
    items.push(...list);
    pageCount = Number(r.body?.page_count || 1);
    page += 1;
  }
  return { ok: true, items, pages: page - 1, truncated: pageCount > maxPages };
}
