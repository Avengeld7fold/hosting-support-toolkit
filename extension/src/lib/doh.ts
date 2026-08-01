export type DohProvider = 'google' | 'cloudflare';

export interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

export interface DohResult {
  Status: number; // 0 = NOERROR, 3 = NXDOMAIN
  Answer?: DohAnswer[];
}

export const RECORD_TYPES: Record<string, number> = {
  A: 1,
  NS: 2,
  CNAME: 5,
  PTR: 12,
  MX: 15,
  TXT: 16,
  AAAA: 28,
  SRV: 33,
};

const ENDPOINTS: Record<DohProvider, (name: string, type: string) => string> = {
  google: (n, t) => `https://dns.google/resolve?name=${encodeURIComponent(n)}&type=${t}`,
  cloudflare: (n, t) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(n)}&type=${t}`,
};

export async function dohQuery(provider: DohProvider, name: string, type: string): Promise<DohResult> {
  const res = await fetch(ENDPOINTS[provider](name, type), {
    headers: { accept: 'application/dns-json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`DoH ${provider} balas HTTP ${res.status}`);
  return (await res.json()) as DohResult;
}

export function answers(result: DohResult, typeNum?: number): DohAnswer[] {
  return (result.Answer ?? []).filter((a) => typeNum === undefined || a.type === typeNum);
}
