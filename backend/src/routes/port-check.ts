import { connect } from 'cloudflare:sockets';
import { Hono } from 'hono';

// POST /api/port-check  body: { host, port }
// return: { open: boolean, latency_ms: number | null, error?: string }
// Dipakai bareng: Modul 4 (21/22), Modul 6 (port email), Modul 14 (FTP).

const app = new Hono();

// Tolak target internal — worker publik, jangan jadi proxy SSRF.
const BLOCKED_HOSTS = /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/i;
// Cloudflare Workers memblokir koneksi keluar ke port 25 (anti-spam).
const WORKER_BLOCKED_PORTS = new Map([[25, 'Port 25 diblokir Cloudflare Workers — cek SMTP pakai 465/587']]);

const TIMEOUT_MS = 5000;

app.post('/', async (c) => {
  let body: { host?: unknown; port?: unknown };
  try {
    body = (await c.req.json()) as { host?: unknown; port?: unknown };
  } catch {
    return c.json({ open: false, latency_ms: null, error: 'Body harus JSON { host, port }' }, 400);
  }

  const host = typeof body.host === 'string' ? body.host.trim().toLowerCase().replace(/\.$/, '') : '';
  const port = Number(body.port);

  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host) || BLOCKED_HOSTS.test(host)) {
    return c.json({ open: false, latency_ms: null, error: 'Host tidak valid' }, 400);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return c.json({ open: false, latency_ms: null, error: 'Port tidak valid' }, 400);
  }
  const blockedNote = WORKER_BLOCKED_PORTS.get(port);
  if (blockedNote) {
    return c.json({ open: false, latency_ms: null, error: blockedNote });
  }

  const t0 = Date.now();
  try {
    const socket = connect({ hostname: host, port });
    await Promise.race([
      socket.opened,
      new Promise((_resolve, reject) =>
        setTimeout(() => reject(new Error(`Timeout ${TIMEOUT_MS / 1000} detik — port tertutup atau difilter firewall`)), TIMEOUT_MS),
      ),
    ]);
    const latency = Date.now() - t0;
    void socket.close().catch(() => {});
    return c.json({ open: true, latency_ms: latency });
  } catch (e) {
    return c.json({ open: false, latency_ms: null, error: e instanceof Error ? e.message : String(e) });
  }
});

export default app;
