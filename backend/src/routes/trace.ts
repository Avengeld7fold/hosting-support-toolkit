import { Hono } from 'hono';
import { isBlockedHost, validateUrl } from '../middleware/validate';

// GET /api/trace?url= — telusuri redirect hop-per-hop (301/302/307/308).
// Browser menyembunyikan Location saat redirect:'manual' (opaqueredirect),
// Worker fetch bisa baca — makanya di backend. Maks 10 hop + deteksi loop.

const app = new Hono();
const MAX_HOPS = 10;

interface Hop {
  url: string;
  status: number;
}

app.get('/', async (c) => {
  const u = validateUrl(c);
  if (u instanceof Response) return u;

  const hops: Hop[] = [];
  let current = u.toString();
  let loop = false;
  let error: string | undefined;

  for (let i = 0; i < MAX_HOPS; i++) {
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; HostingSupportToolkit/1.0)' },
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      break;
    }
    hops.push({ url: current, status: res.status });
    void res.body?.cancel().catch(() => {});

    if (res.status < 300 || res.status >= 400) break;
    const loc = res.headers.get('location');
    if (!loc) break;
    const nextUrl = new URL(loc, current);
    // Redirect bisa mengarahkan kita ke host internal — guard di awal saja
    // tidak cukup, tiap hop wajib dicek ulang.
    if (isBlockedHost(nextUrl.hostname)) {
      error = 'Redirect menuju host internal — dihentikan';
      break;
    }
    const next = nextUrl.toString();
    if (hops.some((h) => h.url === next)) {
      loop = true;
      break;
    }
    current = next;
  }
  if (!loop && hops.length >= MAX_HOPS && hops[hops.length - 1].status >= 300 && hops[hops.length - 1].status < 400) {
    loop = true; // 10 hop masih redirect = anggap loop
  }

  const last = hops[hops.length - 1];
  return c.json({
    startUrl: u.toString(),
    hops,
    finalUrl: last?.url,
    finalStatus: last?.status,
    loop,
    error,
  });
});

export default app;
