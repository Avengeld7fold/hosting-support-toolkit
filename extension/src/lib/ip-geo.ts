// Geolokasi IP akurat — setara whatismyipaddress.com.
// PRIMER: ip2location.io (DB IP2Location yang SAMA dipakai whatismyipaddress →
// kota/koordinat cocok, mis. Denpasar). Jalan di extension karena
// host_permissions '*/*' melewati CORS. FALLBACK: ipapi.is (CORS-open, HTTPS)
// bila primer gagal. Hostname via reverse-DNS PTR (Google DoH, CORS-open).

export interface IpGeo {
  ip: string;
  type: string; // IPv4 / IPv6
  flag: string;
  country: string;
  countryCode: string;
  region: string;
  city: string;
  postal: string;
  lat: number | null;
  lon: number | null;
  isp: string;
  org: string;
  asn: string; // "AS136841"
  domain: string;
  timezone: string;
  hostname: string; // reverse DNS
  source: string; // "IP2Location" / "ipapi.is"
}

export function isValidIp(s: string): boolean {
  const v = s.trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  if (m) return m.slice(1).every((o) => Number(o) <= 255);
  return /^[0-9a-fA-F:]+$/.test(v) && v.includes(':') && v.length >= 3;
}

const flagOf = (cc: string): string =>
  /^[a-zA-Z]{2}$/.test(cc)
    ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : '';

const ipType = (ip: string) => (ip.includes(':') ? 'IPv6' : 'IPv4');
const num = (x: unknown): number | null => (typeof x === 'number' ? x : typeof x === 'string' && x !== '' ? Number(x) : null);

interface Ip2Loc {
  country_code?: string;
  country_name?: string;
  region_name?: string;
  city_name?: string;
  zip_code?: string;
  latitude?: number;
  longitude?: number;
  time_zone?: string;
  asn?: string;
  as?: string;
}

async function tryIp2Location(ip: string): Promise<Partial<IpGeo> | null> {
  const r = await fetch(`https://api.ip2location.io/?ip=${encodeURIComponent(ip)}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return null;
  const d = (await r.json()) as Ip2Loc;
  if (!d.country_name && !d.city_name) return null;
  return {
    country: d.country_name ?? '',
    countryCode: d.country_code ?? '',
    region: d.region_name ?? '',
    city: d.city_name ?? '',
    postal: d.zip_code ?? '',
    lat: num(d.latitude),
    lon: num(d.longitude),
    asn: d.asn ? `AS${d.asn}` : '',
    isp: d.as ?? '',
    org: d.as ?? '',
    timezone: d.time_zone ? `UTC${d.time_zone}` : '',
    flag: flagOf(d.country_code ?? ''),
    source: 'IP2Location',
  };
}

interface IpapiIs {
  location?: {
    country?: string;
    country_code?: string;
    state?: string;
    city?: string;
    zip?: string;
    latitude?: number;
    longitude?: number;
    timezone?: string;
    utcoffset?: string;
  };
  asn?: { asn?: number; descr?: string; org?: string; domain?: string };
}

async function tryIpapiIs(ip: string): Promise<Partial<IpGeo> | null> {
  const r = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return null;
  const d = (await r.json()) as IpapiIs;
  const loc = d.location;
  if (!loc) return null;
  const a = d.asn ?? {};
  return {
    country: loc.country ?? '',
    countryCode: loc.country_code ?? '',
    region: loc.state ?? '',
    city: loc.city ?? '',
    postal: loc.zip ?? '',
    lat: num(loc.latitude),
    lon: num(loc.longitude),
    asn: a.asn ? `AS${a.asn}` : '',
    isp: (a.descr ?? '').replace(/^[A-Z0-9-]+ - /, '') || a.org || '',
    org: a.org ?? '',
    domain: a.domain ?? '',
    timezone: loc.timezone ? `${loc.timezone}${loc.utcoffset ? ` (UTC${loc.utcoffset})` : ''}` : '',
    flag: flagOf(loc.country_code ?? ''),
    source: 'ipapi.is',
  };
}

/** Reverse DNS (PTR) untuk field Hostname — best-effort, hanya IPv4. */
async function reverseDns(ip: string): Promise<string> {
  if (ip.includes(':')) return '';
  try {
    const rev = `${ip.split('.').reverse().join('.')}.in-addr.arpa`;
    const r = await fetch(`https://dns.google/resolve?name=${rev}&type=PTR`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    const d = (await r.json()) as { Answer?: { data?: string }[] };
    return (d.Answer?.[0]?.data ?? '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

export async function lookupIp(ip: string): Promise<IpGeo> {
  const target = ip.trim();
  if (!isValidIp(target)) throw new Error('Format IP tidak valid (contoh: 8.8.8.8)');

  // Primer IP2Location (akurasi = whatismyipaddress); gagal → fallback ipapi.is
  let base = await tryIp2Location(target).catch(() => null);
  if (!base) base = await tryIpapiIs(target).catch(() => null);
  if (!base) throw new Error('IP tidak bisa dilacak (mungkin IP privat/bogon, atau layanan sibuk)');

  const hostname = await reverseDns(target);

  return {
    ip: target,
    type: ipType(target),
    flag: '',
    country: '',
    countryCode: '',
    region: '',
    city: '',
    postal: '',
    lat: null,
    lon: null,
    isp: '',
    org: '',
    asn: '',
    domain: '',
    timezone: '',
    hostname,
    source: '',
    ...base,
  };
}
