// Diagnosa jaringan: ping / traceroute / MTR via Globalping (api.globalping.io,
// probe global nyata, gratis tanpa key) + cek port TCP multi-negara via
// check-host.net check-tcp (pola sama check-dns). Browser & Worker tak bisa
// ICMP/TTL — probe eksternal satu-satunya jalan yang jujur datanya.

export type GpTool = 'ping' | 'traceroute' | 'mtr';

export interface GlobalpingOutcome {
  probe: string; // "Jakarta, ID — iForte Global Internet"
  rawOutput: string;
  stats?: { min?: number; avg?: number; max?: number; loss?: number };
}

interface GpCreateResp {
  id?: string;
  error?: { message?: string; type?: string };
}
interface GpMeasurement {
  status: string; // in-progress | finished
  results?: {
    probe?: { country?: string; city?: string; network?: string };
    result?: {
      status?: string;
      rawOutput?: string;
      stats?: { min?: number; avg?: number; max?: number; loss?: number };
    };
  }[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const flagOf = (cc: string): string =>
  /^[a-zA-Z]{2}$/.test(cc)
    ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : '🏳️';

/** Jalankan ping/traceroute/mtr dari probe Globalping. country kosong = auto. */
export async function runGlobalping(tool: GpTool, target: string, country?: string): Promise<GlobalpingOutcome> {
  const body: Record<string, unknown> = { type: tool, target, limit: 1 };
  if (country) body.locations = [{ magic: country }];
  const createRes = await fetch('https://api.globalping.io/v1/measurements', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const created = (await createRes.json().catch(() => null)) as GpCreateResp | null;
  if (createRes.status === 429) throw new Error('Kuota Globalping habis sementara (rate limit) — coba lagi beberapa menit');
  if (!createRes.ok || !created?.id) throw new Error(created?.error?.message ?? `Globalping balas HTTP ${createRes.status}`);

  // mtr bisa ~30 dtk; poll tiap 2 dtk maks 45x (90 dtk)
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    const res = await fetch(`https://api.globalping.io/v1/measurements/${created.id}`, { cache: 'no-store' });
    if (!res.ok) continue;
    const m = (await res.json()) as GpMeasurement;
    if (m.status !== 'finished') continue;
    const r = m.results?.[0];
    const p = r?.probe;
    const probe = [p?.city, p?.country].filter(Boolean).join(', ') + (p?.network ? ` — ${p.network}` : '');
    if (r?.result?.status !== 'finished') {
      throw new Error(`Probe gagal: ${r?.result?.status ?? 'unknown'}${r?.result?.rawOutput ? ` — ${r.result.rawOutput.slice(0, 200)}` : ''}`);
    }
    return { probe, rawOutput: r.result.rawOutput ?? '', stats: r.result.stats };
  }
  throw new Error('Globalping timeout (probe tidak selesai 90 dtk)');
}

// ---- Port check multi-negara (check-host.net check-tcp) ----

interface CheckHostStart {
  ok: number;
  request_id: string;
  nodes: Record<string, string[]>; // node → [cc, country, city, ip, asn]
}
type TcpNodeRaw = ({ address?: string; time?: number } | { error?: string })[] | null;

export interface PortNode {
  countryCode: string;
  country: string;
  city: string;
  flag: string;
  open: boolean;
  ms: number | null;
  error?: string;
}
export interface PortMultiResult {
  host: string;
  port: number;
  nodes: PortNode[];
  openCount: number;
  total: number;
}

export async function checkPortMulti(host: string, port: number, maxNodes = 12): Promise<PortMultiResult> {
  const startRes = await fetch(
    `https://check-host.net/check-tcp?host=${encodeURIComponent(`${host}:${port}`)}&max_nodes=${maxNodes}`,
    { headers: { accept: 'application/json' }, cache: 'no-store' },
  );
  if (!startRes.ok) throw new Error(`check-host.net balas HTTP ${startRes.status}`);
  const start = (await startRes.json()) as CheckHostStart;
  if (!start.ok || !start.request_id) throw new Error('check-host.net menolak request');

  const nodeInfo = start.nodes ?? {};
  const total = Object.keys(nodeInfo).length;
  let results: Record<string, TcpNodeRaw> = {};
  for (let attempt = 0; attempt < 8; attempt++) {
    await sleep(2000);
    const pollRes = await fetch(`https://check-host.net/check-result/${start.request_id}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    if (!pollRes.ok) continue;
    results = (await pollRes.json()) as Record<string, TcpNodeRaw>;
    const done = Object.values(results).filter((v) => v !== null).length;
    if (done > 0 && done >= total) break;
  }

  const nodes: PortNode[] = Object.entries(results)
    .filter(([, v]) => Array.isArray(v))
    .map(([nodeName, v]) => {
      const info = nodeInfo[nodeName];
      const entry = (v as TcpNodeRaw)![0] ?? {};
      const err = (entry as { error?: string }).error;
      const time = (entry as { time?: number }).time;
      return {
        countryCode: info?.[0] ?? '',
        country: info?.[1] ?? nodeName,
        city: info?.[2] ?? '',
        flag: flagOf(info?.[0] ?? ''),
        open: !err && typeof time === 'number',
        ms: typeof time === 'number' ? Math.round(time * 1000) : null,
        error: err,
      };
    });
  return { host, port, nodes, openCount: nodes.filter((n) => n.open).length, total: nodes.length };
}

// ---- Persist per-sesi (spt dns-propagation) ----

export const netdiagKey = (sessionId: string) => `netdiag:${sessionId}`;

export interface StoredNetdiag {
  tool: GpTool | 'port';
  target: string;
  country?: string;
  port?: number;
  at: number;
  gp?: GlobalpingOutcome;
  portResult?: PortMultiResult;
}
