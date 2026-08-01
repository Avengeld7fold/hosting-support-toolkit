import { Hono } from 'hono';

// GET /api/pagespeed?domain= — proxy ke Google PageSpeed Insights.
// API key tersimpan aman di Wrangler secret: npx wrangler secret put PAGESPEED_API_KEY
// Extension tidak perlu (dan tidak boleh) menyimpan key ini di browser.

type Bindings = { PAGESPEED_API_KEY?: string };

const app = new Hono<{ Bindings: Bindings }>();

app.get('/', async (c) => {
  const domain = (c.req.query('domain') ?? '').trim().toLowerCase();
  if (!domain || !/^[a-z0-9.-]+$/.test(domain)) {
    return c.json({ error: 'Query ?domain= tidak valid' }, 400);
  }

  const strategy = (c.req.query('strategy') ?? 'mobile').trim().toLowerCase();
  if (strategy !== 'mobile' && strategy !== 'desktop') {
    return c.json({ error: 'Query ?strategy= harus "mobile" atau "desktop"' }, 400);
  }

  const key = c.env.PAGESPEED_API_KEY?.trim();
  const params = new URLSearchParams();
  params.append('url', `https://${domain}/`);
  params.append('strategy', strategy);
  params.append('category', 'performance');
  params.append('category', 'accessibility');
  params.append('category', 'best-practices');
  params.append('category', 'seo');
  if (key) params.append('key', key);

  const res = await fetch(
    `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`,
    { signal: c.req.raw.signal }
  );

  if (res.status === 429) {
    return c.json(
      { error: 'Kuota PageSpeed habis — set PAGESPEED_API_KEY di Wrangler secret, atau coba lagi nanti.' },
      429,
    );
  }

  if (!res.ok) {
    return c.json({ error: `Google PageSpeed balas HTTP ${res.status}` }, 502);
  }

  const json = (await res.json().catch(() => ({ error: 'Respons PageSpeed bukan JSON' }))) as Record<string, unknown>;
  return c.json(json, 200);
});

export default app;
