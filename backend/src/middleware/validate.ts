import type { Context } from 'hono';

// Backend ini publik. Tanpa guard, siapa pun yang tahu URL Worker bisa
// memakainya sebagai proxy anonim / pemindai — trafiknya teratribusi ke akun
// kita dan kuotanya terbakar. Guard host internal dipusatkan DI SINI supaya
// tidak ada lagi route yang punya proteksi sendiri-sendiri (dulu hanya
// port-check yang menjaga, trace/tech/cert terbuka).
export const BLOCKED_HOSTS =
  /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|::1$|.*\.localhost$|.*\.internal$|metadata\.)/i;

export function isBlockedHost(hostname: string): boolean {
  return BLOCKED_HOSTS.test(hostname.replace(/^\[|\]$/g, '').toLowerCase());
}

export function validateDomain(c: Context, key = 'domain'): string | Response {
  const raw = (c.req.query(key) ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (!raw || raw.length > 253 || !/^[a-z0-9.-]+$/.test(raw) || !raw.includes('.')) {
    return c.json({ error: `Query ?${key}= tidak valid` }, 400);
  }
  if (isBlockedHost(raw)) {
    return c.json({ error: 'Host internal/loopback tidak diizinkan' }, 400);
  }
  return raw;
}

export function validateUrl(c: Context, key = 'url'): URL | Response {
  const raw = (c.req.query(key) ?? '').trim();
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return c.json({ error: `Query ?${key}= tidak valid` }, 400);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return c.json({ error: 'Hanya http/https' }, 400);
  }
  if (isBlockedHost(u.hostname)) {
    return c.json({ error: 'Host internal/loopback tidak diizinkan' }, 400);
  }
  return u;
}
