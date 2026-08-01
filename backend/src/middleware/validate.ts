import type { Context } from 'hono';

export function validateDomain(c: Context, key = 'domain'): string | Response {
  const raw = (c.req.query(key) ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (!raw || raw.length > 253 || !/^[a-z0-9.-]+$/.test(raw) || !raw.includes('.')) {
    return c.json({ error: `Query ?${key}= tidak valid` }, 400);
  }
  return raw;
}

export function validateUrl(c: Context, key = 'url'): string | URL | Response {
  const raw = (c.req.query(key) ?? '').trim();
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return c.json({ error: 'Hanya http/https' }, 400);
    }
    return u;
  } catch {
    return c.json({ error: `Query ?${key}= tidak valid` }, 400);
  }
}
