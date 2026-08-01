import type { DownDetail, DownNodeResult, ModuleResult } from '../types';

// check-host.net: request → dapat request_id → poll hasil per node.
// (downforeveryoneorjustme / downfor.cloud sudah mati saat diverifikasi 14 Jul 2026.)

interface CheckHostStart {
  ok: number;
  request_id: string;
  nodes: Record<string, string[]>; // node → [country_code, country, city, ip, asn]
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function checkHost(domain: string): Promise<DownDetail> {
  const startRes = await fetch(
    `https://check-host.net/check-http?host=${encodeURIComponent(`https://${domain}`)}&max_nodes=5`,
    { headers: { accept: 'application/json' }, cache: 'no-store' },
  );
  if (!startRes.ok) throw new Error(`check-host.net balas HTTP ${startRes.status}`);
  const start = (await startRes.json()) as CheckHostStart;
  if (!start.ok || !start.request_id) throw new Error('check-host.net menolak request');

  const nodeInfo = start.nodes ?? {};
  const totalNodes = Object.keys(nodeInfo).length;
  let results: Record<string, unknown> = {};

  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(2500);
    const pollRes = await fetch(`https://check-host.net/check-result/${start.request_id}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    if (!pollRes.ok) continue;
    results = (await pollRes.json()) as Record<string, unknown>;
    const done = Object.values(results).filter((v) => v !== null).length;
    if (done > 0 && done >= totalNodes) break;
  }

  const nodes: DownNodeResult[] = [];
  for (const [nodeName, raw] of Object.entries(results)) {
    if (raw === null || !Array.isArray(raw)) continue; // node belum selesai
    const info = nodeInfo[nodeName];
    const location = info ? `${info[2]}, ${info[1]}` : nodeName;
    const first: unknown = raw[0];
    if (Array.isArray(first) && first[0] === 1) {
      nodes.push({
        node: nodeName,
        location,
        ok: true,
        info: `HTTP ${String(first[3])} • ${Math.round(Number(first[1]) * 1000)} ms`,
      });
    } else {
      const errObj = raw.find((x: unknown) => typeof x === 'object' && x !== null && 'message' in x) as
        | { message?: string }
        | undefined;
      nodes.push({ node: nodeName, location, ok: false, info: errObj?.message ?? 'Gagal diakses' });
    }
  }

  const okCount = nodes.filter((n) => n.ok).length;
  const verdict: DownDetail['verdict'] =
    nodes.length === 0 ? 'unknown' : okCount === nodes.length ? 'up' : okCount === 0 ? 'down' : 'partial';

  return { verdict, nodes, source: 'check-host.net' };
}

export async function runDowncheck(domain: string): Promise<ModuleResult<DownDetail>> {
  let detail: DownDetail;
  try {
    detail = await checkHost(domain);
  } catch (e) {
    return {
      moduleId: 'downcheck',
      status: 'warn',
      summary: 'Cek multi-lokasi gagal dihubungi — andalkan hasil modul HTTP untuk sementara',
      error: String(e),
    };
  }

  switch (detail.verdict) {
    case 'up':
      return {
        moduleId: 'downcheck',
        status: 'ok',
        detail,
        summary: `Up dari ${detail.nodes.length} lokasi — kalau client tetap tidak bisa akses, masalahnya di sisi client`,
      };
    case 'down':
      return {
        moduleId: 'downcheck',
        status: 'error',
        detail,
        summary: 'Down dari semua lokasi eksternal — down for everyone, bukan cuma client',
      };
    case 'partial':
      return {
        moduleId: 'downcheck',
        status: 'warn',
        detail,
        summary: 'Sebagian lokasi gagal akses — kemungkinan isu regional atau intermiten',
      };
    default:
      return {
        moduleId: 'downcheck',
        status: 'warn',
        detail,
        summary: 'Node eksternal belum mengembalikan hasil — coba ulang',
      };
  }
}
