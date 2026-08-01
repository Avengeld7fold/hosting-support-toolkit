// Cek propagasi DNS multi-negara via check-host.net check-dns:
// resolve A/AAAA dari ~20 node global, bandingkan ke IP yang diharapkan →
// centang hijau (sudah sesuai/propagasi) atau silang merah (beda/belum).
// whatsmydns.net & dnschecker.org memblokir akses program (403), jadi dipakai
// check-host.net yang menyediakan data setara + terbuka.

interface CheckHostStart {
  ok: number;
  request_id: string;
  nodes: Record<string, string[]>; // node → [cc, country, city, ip, asn]
}

type DnsNodeRaw = { A?: string[]; AAAA?: string[]; TTL?: number } | null;

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS';

export interface PropagationNode {
  countryCode: string;
  country: string;
  city: string;
  provider: string; // ASN / jaringan resolver (baris kedua ala whatsmydns)
  flag: string;
  ips: string[];
  ok: boolean; // resolve sesuatu
  matches: boolean; // cocok dengan IP yang diharapkan
}

export interface PropagationResult {
  expected: string[];
  recordType: DnsRecordType;
  nodes: PropagationNode[];
  propagated: number;
  total: number;
  source: string;
}

// Dipersist per-sesi (seperti scan-results) supaya bertahan saat popup ditutup
// & ikut terhapus saat sesi ditutup.
export const propagationKey = (sessionId: string) => `dns-propagation:${sessionId}`;

export interface StoredPropagation {
  domain: string;
  result: PropagationResult;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function flagOf(cc: string): string {
  if (!/^[a-zA-Z]{2}$/.test(cc)) return '🏳️';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export async function checkDnsPropagation(
  domain: string,
  expectedIps: string[],
  recordType: 'A' | 'AAAA' = 'A',
): Promise<PropagationResult> {
  const startRes = await fetch(`https://check-host.net/check-dns?host=${encodeURIComponent(domain)}&max_nodes=20`, {
    headers: { accept: 'application/json' },
    cache: 'no-store',
  });
  if (!startRes.ok) throw new Error(`check-host.net balas HTTP ${startRes.status}`);
  const start = (await startRes.json()) as CheckHostStart;
  if (!start.ok || !start.request_id) throw new Error('check-host.net menolak request');

  const nodeInfo = start.nodes ?? {};
  const total = Object.keys(nodeInfo).length;
  let results: Record<string, DnsNodeRaw[] | null> = {};

  for (let attempt = 0; attempt < 8; attempt++) {
    await sleep(2000);
    const pollRes = await fetch(`https://check-host.net/check-result/${start.request_id}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    if (!pollRes.ok) continue;
    results = (await pollRes.json()) as Record<string, DnsNodeRaw[] | null>;
    const done = Object.values(results).filter((v) => v !== null).length;
    if (done > 0 && done >= total) break;
  }

  // Kumpulkan hasil per node dulu — ip difilter sesuai tipe record yang diminta
  const raw = Object.entries(results)
    .filter(([, v]) => Array.isArray(v))
    .map(([nodeName, v]) => {
      const info = nodeInfo[nodeName];
      const entry = (v as DnsNodeRaw[]).find((x) => x && (x.A || x.AAAA)) ?? null;
      const ips = recordType === 'AAAA' ? (entry?.AAAA ?? []) : (entry?.A ?? []);
      return {
        countryCode: info?.[0] ?? '',
        country: info?.[1] ?? nodeName,
        city: info?.[2] ?? '',
        provider: info?.[4] ?? info?.[3] ?? '',
        ips,
      };
    });

  // IP acuan: pakai expected dari scan; kalau kosong, jawaban mayoritas antar-node
  let expected = expectedIps.filter(Boolean);
  if (expected.length === 0) {
    const freq = new Map<string, number>();
    for (const n of raw) for (const ip of n.ips) freq.set(ip, (freq.get(ip) ?? 0) + 1);
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (top) expected = [top];
  }
  const expectedSet = new Set(expected);

  const nodes: PropagationNode[] = raw.map((n) => {
    const ok = n.ips.length > 0;
    const matches = ok && n.ips.some((ip) => expectedSet.has(ip));
    return {
      countryCode: n.countryCode,
      country: n.country,
      city: n.city,
      provider: n.provider,
      flag: flagOf(n.countryCode),
      ips: n.ips,
      ok,
      matches,
    };
  });
  nodes.sort((a, b) => Number(b.matches) - Number(a.matches) || a.country.localeCompare(b.country));

  return {
    expected,
    recordType,
    nodes,
    propagated: nodes.filter((n) => n.matches).length,
    total: nodes.length,
    source: 'check-host.net',
  };
}
