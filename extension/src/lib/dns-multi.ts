import type { DnsRecordType, PropagationNode, PropagationResult } from './dns-propagation';

// Propagasi multi-lokasi untuk SEMUA tipe record (CNAME/MX/TXT/NS/A/AAAA):
// query banyak DoH resolver publik dunia (wireformat RFC 8484), bandingkan
// jawaban tiap resolver → centang (cocok) / silang (belum propagasi).
// check-host.net hanya bisa A/AAAA; ini menutup tipe lain. host_permissions
// '*/*' membuat extension bisa hit resolver mana pun tanpa CORS.

const QTYPE: Record<DnsRecordType, number> = { A: 1, NS: 2, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 };

// Resolver publik dunia — dikurasi hasil probe live (yang benar-benar menjawab).
// Diprioritaskan yang GEO-LOKASI NYATA (bukan anycast) supaya perbedaan
// propagasi antar-benua sungguh berarti: Asia (CN/JP/SG), Eropa (DE/CH/AT/NL/
// LT/CY), Rusia, Amerika, Kanada. Yang anycast (Cloudflare/Google/OpenDNS/
// Quad9/AdGuard) tetap dipakai — jawaban DNS-nya real, bendera = negara operator.
const RESOLVERS: { name: string; cc: string; country: string; url: string }[] = [
  // Amerika
  { name: 'Cloudflare', cc: 'US', country: 'United States', url: 'https://cloudflare-dns.com/dns-query' },
  { name: 'Google', cc: 'US', country: 'United States', url: 'https://dns.google/dns-query' },
  { name: 'OpenDNS', cc: 'US', country: 'United States', url: 'https://doh.opendns.com/dns-query' },
  { name: 'ControlD', cc: 'CA', country: 'Canada', url: 'https://freedns.controld.com/p0' },
  // Asia (geo-lokasi nyata)
  { name: 'Alibaba', cc: 'CN', country: 'China', url: 'https://dns.alidns.com/dns-query' },
  { name: 'DNSPod', cc: 'CN', country: 'China', url: 'https://doh.pub/dns-query' },
  { name: '360 Secure', cc: 'CN', country: 'China', url: 'https://doh.360.cn/dns-query' },
  { name: 'IIJ', cc: 'JP', country: 'Japan', url: 'https://public.dns.iij.jp/dns-query' },
  { name: 'Tiarap', cc: 'JP', country: 'Japan', url: 'https://jp.tiar.app/dns-query' },
  { name: 'Tiarap', cc: 'SG', country: 'Singapore', url: 'https://doh.tiar.app/dns-query' },
  // Eropa
  { name: 'DNS.SB', cc: 'DE', country: 'Germany', url: 'https://doh.dns.sb/dns-query' },
  { name: 'dnsforge', cc: 'DE', country: 'Germany', url: 'https://dnsforge.de/dns-query' },
  { name: 'ffmuc', cc: 'DE', country: 'Germany', url: 'https://doh.ffmuc.net/dns-query' },
  { name: 'Quad9', cc: 'CH', country: 'Switzerland', url: 'https://dns.quad9.net/dns-query' },
  { name: 'SWITCH', cc: 'CH', country: 'Switzerland', url: 'https://dns.switch.ch/dns-query' },
  { name: 'Applied Privacy', cc: 'AT', country: 'Austria', url: 'https://doh.applied-privacy.net/query' },
  { name: 'Wikimedia', cc: 'NL', country: 'Netherlands', url: 'https://wikimedia-dns.org/dns-query' },
  { name: 'OpenBLD', cc: 'LT', country: 'Lithuania', url: 'https://ada.openbld.net/dns-query' },
  { name: 'AdGuard', cc: 'CY', country: 'Cyprus', url: 'https://unfiltered.adguard-dns.com/dns-query' },
  { name: 'UncensoredDNS', cc: 'DK', country: 'Denmark', url: 'https://anycast.uncensoreddns.org/dns-query' },
  // Rusia
  { name: 'Comss', cc: 'RU', country: 'Russia', url: 'https://dns.comss.one/dns-query' },
];

function flagOf(cc: string): string {
  if (!/^[a-zA-Z]{2}$/.test(cc)) return '🏳️';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

// ---- Wireformat encode ----

function encodeName(name: string): number[] {
  const out: number[] = [];
  for (const label of name.replace(/\.$/, '').split('.')) {
    out.push(label.length);
    for (let i = 0; i < label.length; i++) out.push(label.charCodeAt(i));
  }
  out.push(0);
  return out;
}

function encodeQuery(name: string, qtype: number): Uint8Array {
  // id=0, flags=0x0100 (RD), qd=1
  const header = [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([...header, ...encodeName(name), (qtype >> 8) & 0xff, qtype & 0xff, 0, 1]);
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---- Wireformat decode ----

function parseName(buf: Uint8Array, offset: number): [string, number] {
  const labels: string[] = [];
  let o = offset;
  let next = offset;
  let jumped = false;
  let guard = 0;
  while (guard++ < 128) {
    const len = buf[o];
    if (len === undefined) break;
    if (len === 0) {
      o++;
      if (!jumped) next = o;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      const ptr = ((len & 0x3f) << 8) | buf[o + 1];
      if (!jumped) next = o + 2;
      o = ptr;
      jumped = true;
      continue;
    }
    labels.push(String.fromCharCode(...buf.slice(o + 1, o + 1 + len)));
    o += 1 + len;
  }
  return [labels.join('.'), next];
}

function ipv6(buf: Uint8Array, off: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 16; i += 2) parts.push(((buf[off + i] << 8) | buf[off + i + 1]).toString(16));
  return parts.join(':').replace(/(^|:)0(:0)+(:|$)/, '::').replace(/:{3,}/, '::');
}

function parseAnswers(buf: Uint8Array, qtype: number): string[] {
  if (buf.length < 12) return [];
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const qd = view.getUint16(4);
  const an = view.getUint16(6);
  let o = 12;
  for (let i = 0; i < qd; i++) {
    const [, n] = parseName(buf, o);
    o = n + 4;
  }
  const out: string[] = [];
  for (let i = 0; i < an && o + 10 <= buf.length; i++) {
    const [, afterName] = parseName(buf, o);
    o = afterName;
    const type = view.getUint16(o);
    const rdlen = view.getUint16(o + 8);
    const rdata = o + 10;
    if (type === qtype) {
      if (type === 1) out.push([...buf.slice(rdata, rdata + 4)].join('.'));
      else if (type === 28) out.push(ipv6(buf, rdata));
      else if (type === 5 || type === 2) out.push(parseName(buf, rdata)[0]);
      else if (type === 15) out.push(`${view.getUint16(rdata)} ${parseName(buf, rdata + 2)[0]}`);
      else if (type === 16) {
        let p = rdata;
        const strs: string[] = [];
        while (p < rdata + rdlen) {
          const l = buf[p];
          strs.push(String.fromCharCode(...buf.slice(p + 1, p + 1 + l)));
          p += 1 + l;
        }
        out.push(strs.join(''));
      }
    }
    o = rdata + rdlen;
  }
  return out;
}

async function queryResolver(url: string, query: Uint8Array, qtype: number): Promise<string[] | null> {
  try {
    const res = await fetch(`${url}?dns=${b64url(query)}`, {
      headers: { accept: 'application/dns-message' },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return parseAnswers(buf, qtype);
  } catch {
    return null; // resolver tak responsif / CORS di mode preview
  }
}

/** Propagasi multi-resolver untuk tipe apa pun → bentuk PropagationResult (UI sama). */
export async function checkDnsMulti(
  host: string,
  recordType: DnsRecordType,
  expectedRaw: string[],
): Promise<PropagationResult> {
  const qtype = QTYPE[recordType];
  const query = encodeQuery(host, qtype);
  const norm = (v: string) => v.replace(/\.$/, '').toLowerCase();

  const answers = await Promise.all(RESOLVERS.map((r) => queryResolver(r.url, query, qtype)));

  const responded = RESOLVERS.map((r, i) => ({ r, vals: answers[i] })).filter((x) => x.vals !== null);

  // Nilai acuan: expected user, else jawaban mayoritas antar-resolver
  let expected = expectedRaw.map(norm).filter(Boolean);
  if (expected.length === 0) {
    const freq = new Map<string, number>();
    for (const x of responded) for (const v of x.vals!) freq.set(norm(v), (freq.get(norm(v)) ?? 0) + 1);
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (top) expected = [top];
  }
  const expSet = new Set(expected);

  const nodes: PropagationNode[] = responded.map(({ r, vals }) => {
    const values = vals!;
    const ok = values.length > 0;
    const matches = ok && values.some((v) => expSet.has(norm(v)));
    return {
      countryCode: r.cc,
      country: r.name, // baris utama = nama resolver
      city: '',
      provider: r.country, // baris kedua = negara operator
      flag: flagOf(r.cc),
      ips: values,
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
    source: 'DoH multi-resolver',
  };
}
