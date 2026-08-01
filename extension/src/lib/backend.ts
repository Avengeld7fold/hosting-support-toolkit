import type { PortCheckResult, PortStatus } from '../types';

const BACKEND_URL = 'https://hosting-support-toolkit-backend.erwinzainal95.workers.dev';

export function getBackendUrl(): string {
  return BACKEND_URL;
}



// ---- Standalone (tanpa retry) — backward-compat ----

export async function portCheck(base: string, host: string, port: number): Promise<PortCheckResult> {
  try {
    const res = await fetch(`${base}/api/port-check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ host, port }),
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as PortCheckResult | null;
    if (json) return json;
    return { open: false, latency_ms: null, error: `Backend balas HTTP ${res.status}` };
  } catch (e) {
    return { open: false, latency_ms: null, error: `Backend tidak terjangkau: ${String(e)}` };
  }
}

export async function checkPorts(
  base: string,
  host: string,
  defs: { port: number; label: string }[],
): Promise<PortStatus[]> {
  return Promise.all(defs.map(async (d) => ({ ...d, result: await portCheck(base, host, d.port) })));
}
