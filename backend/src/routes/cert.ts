import { connect } from 'cloudflare:sockets';
import { Hono } from 'hono';
import { isBlockedHost } from '../middleware/validate';

// GET /api/cert?host=&port=443 — cert LIVE dari server (bukan riwayat CT log).
// Trik: TLS 1.2 mengirim pesan Certificate dalam CLEARTEXT saat handshake. Kita
// buka socket mentah (secureTransport 'off'), kirim ClientHello yang HANYA
// menawarkan ≤TLS1.2 (tanpa ekstensi supported_versions), lalu baca pesan
// Certificate dan parse X.509 (DER) → notBefore/notAfter/issuer/subject/SAN.
// Batasan: server TLS1.3-only (jarang) tak bisa; IP Cloudflare ditolak Worker
// (situs di belakang Cloudflare) → extension fallback ke CT log.

const app = new Hono();
const TIMEOUT_MS = 8000;
const MAX_BYTES = 65_536;
const te = new TextEncoder();
const dec = new TextDecoder();

function u16(n: number): number[] {
  return [(n >> 8) & 0xff, n & 0xff];
}

/** ClientHello TLS 1.2 dengan SNI; sengaja TANPA supported_versions → server
 * tak akan memilih TLS 1.3, sehingga Certificate terkirim cleartext. */
function buildClientHello(host: string): Uint8Array {
  const rand: number[] = [];
  for (let i = 0; i < 32; i++) rand.push(Math.floor(Math.random() * 256));
  const ciphers = [0xc02f, 0xc030, 0xc02b, 0xc02c, 0x009c, 0x009d, 0x002f, 0x0035, 0xc013, 0xc014];
  const cipherBytes: number[] = [];
  ciphers.forEach((c) => cipherBytes.push(...u16(c)));

  const hb = [...te.encode(host)];
  // SNI
  const sni = [...u16(hb.length + 3), 0x00, ...u16(hb.length), ...hb];
  const extSni = [...u16(0x0000), ...u16(sni.length), ...sni];
  // supported_groups: x25519, secp256r1, secp384r1, secp521r1
  const groups = [...u16(8), ...u16(0x001d), ...u16(0x0017), ...u16(0x0018), ...u16(0x0019)];
  const extGroups = [...u16(0x000a), ...u16(groups.length), ...groups];
  // ec_point_formats: uncompressed
  const ecpf = [0x01, 0x00];
  const extEcpf = [...u16(0x000b), ...u16(ecpf.length), ...ecpf];
  // signature_algorithms
  const sigs = [...u16(14), 0x04, 0x01, 0x04, 0x03, 0x08, 0x04, 0x08, 0x05, 0x05, 0x01, 0x05, 0x03, 0x02, 0x01];
  const extSigs = [...u16(0x000d), ...u16(sigs.length), ...sigs];
  const exts = [...extSni, ...extGroups, ...extEcpf, ...extSigs];

  const body = [
    0x03, 0x03, // client_version TLS 1.2
    ...rand,
    0x00, // session_id length
    ...u16(cipherBytes.length),
    ...cipherBytes,
    0x01, 0x00, // compression: null
    ...u16(exts.length),
    ...exts,
  ];
  const hs = [0x01, (body.length >> 16) & 0xff, (body.length >> 8) & 0xff, body.length & 0xff, ...body];
  const rec = [0x16, 0x03, 0x01, ...u16(hs.length), ...hs];
  return Uint8Array.from(rec);
}

// ---- ASN.1 DER walker (minimal) ----
interface TLV {
  tag: number;
  start: number;
  end: number;
  next: number;
}
function readTLV(b: Uint8Array, off: number): TLV {
  const tag = b[off];
  let len = b[off + 1];
  let hlen = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | b[off + 2 + i];
    hlen = 2 + n;
  }
  return { tag, start: off + hlen, end: off + hlen + len, next: off + hlen + len };
}
function derTime(b: Uint8Array, t: TLV): string {
  const s = dec.decode(b.subarray(t.start, t.end));
  let y: number;
  let rest: string;
  if (t.tag === 0x17) {
    const yy = Number(s.slice(0, 2));
    y = yy >= 50 ? 1900 + yy : 2000 + yy;
    rest = s.slice(2);
  } else {
    y = Number(s.slice(0, 4));
    rest = s.slice(4);
  }
  const [mo, d, h, mi, se] = [rest.slice(0, 2), rest.slice(2, 4), rest.slice(4, 6), rest.slice(6, 8), rest.slice(8, 10)].map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi || 0, se || 0)).toISOString();
}
function oid(b: Uint8Array, t: TLV): string {
  const raw = b.subarray(t.start, t.end);
  const out: number[] = [];
  let v = 0;
  for (let i = 0; i < raw.length; i++) {
    v = (v << 7) | (raw[i] & 0x7f);
    if (!(raw[i] & 0x80)) {
      out.push(v);
      v = 0;
    }
  }
  return `${Math.floor(out[0] / 40)}.${out[0] % 40}.${out.slice(1).join('.')}`;
}
/** Ambil atribut (mis. CN 2.5.4.3, O 2.5.4.10) dari Name
 * (SEQ OF RDN(SET) OF ATV(SEQ{oid,val})). */
function findAttr(b: Uint8Array, name: TLV, targetOid: string): string | undefined {
  let off = name.start;
  while (off < name.end) {
    const rdn = readTLV(b, off);
    let o2 = rdn.start;
    while (o2 < rdn.end) {
      const atv = readTLV(b, o2);
      const ot = readTLV(b, atv.start);
      const vt = readTLV(b, ot.next);
      if (oid(b, ot) === targetOid) return dec.decode(b.subarray(vt.start, vt.end));
      o2 = atv.next;
    }
    off = rdn.next;
  }
  return undefined;
}
const CN = '2.5.4.3';
const O = '2.5.4.10';
interface ParsedCert {
  issuer?: string;
  subject?: string;
  notBefore: string;
  notAfter: string;
  sans: string[];
}
function parseCert(der: Uint8Array): ParsedCert {
  const cert = readTLV(der, 0);
  const tbs = readTLV(der, cert.start);
  let off = tbs.start;
  const first = readTLV(der, off);
  if (first.tag === 0xa0) off = first.next; // skip version [0]
  const serial = readTLV(der, off);
  off = serial.next;
  const sigalg = readTLV(der, off);
  off = sigalg.next;
  const issuer = readTLV(der, off);
  off = issuer.next;
  const validity = readTLV(der, off);
  off = validity.next;
  const nb = readTLV(der, validity.start);
  const na = readTLV(der, nb.next);
  const subject = readTLV(der, off);
  off = subject.next;
  const spki = readTLV(der, off);
  off = spki.next;
  const sans: string[] = [];
  while (off < tbs.end) {
    const e = readTLV(der, off);
    if (e.tag === 0xa3) {
      const seq = readTLV(der, e.start);
      let eo = seq.start;
      while (eo < seq.end) {
        const ext = readTLV(der, eo);
        const eoid = readTLV(der, ext.start);
        const maybe = readTLV(der, eoid.next);
        const octet = maybe.tag === 0x01 ? readTLV(der, maybe.next) : maybe; // lewati critical BOOLEAN
        if (oid(der, eoid) === '2.5.29.17') {
          const gseq = readTLV(der, octet.start);
          let go = gseq.start;
          while (go < gseq.end) {
            const gn = readTLV(der, go);
            if (gn.tag === 0x82) sans.push(dec.decode(der.subarray(gn.start, gn.end)));
            go = gn.next;
          }
        }
        eo = ext.next;
      }
    }
    off = e.next;
  }
  return {
    issuer: findAttr(der, issuer, O) ?? findAttr(der, issuer, CN), // whois.com tampilkan Organization
    subject: findAttr(der, subject, CN) ?? findAttr(der, subject, O),
    notBefore: derTime(der, nb),
    notAfter: derTime(der, na),
    sans,
  };
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** Ekstrak DER cert leaf dari aliran handshake TLS (cari pesan Certificate 0x0b). */
function extractLeaf(hs: Uint8Array): Uint8Array | null {
  let o = 0;
  while (o + 4 <= hs.length) {
    const ht = hs[o];
    const hl = (hs[o + 1] << 16) | (hs[o + 2] << 8) | hs[o + 3];
    if (o + 4 + hl > hs.length) break;
    if (ht === 0x0b) {
      const body = hs.subarray(o + 4, o + 4 + hl);
      let co = 3; // skip certificates_length(3)
      const clen = (body[co] << 16) | (body[co + 1] << 8) | body[co + 2];
      co += 3;
      return body.subarray(co, co + clen);
    }
    o += 4 + hl;
  }
  return null;
}

async function fetchLiveCert(host: string, port: number): Promise<ParsedCert> {
  const socket = connect({ hostname: host, port }, { secureTransport: 'off', allowHalfOpen: false });
  const timeout = new Promise<never>((_r, reject) => setTimeout(() => reject(new Error(`Timeout ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS));

  const run = async (): Promise<ParsedCert> => {
    await socket.opened;
    const writer = socket.writable.getWriter();
    await writer.write(buildClientHello(host));
    writer.releaseLock();

    const reader = socket.readable.getReader();
    let pending: Uint8Array = new Uint8Array(0); // byte mentah belum jadi record utuh
    let hs: Uint8Array = new Uint8Array(0); // payload handshake tergabung
    let total = 0;
    while (total < MAX_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.length;
      pending = concat(pending, value);
      // pecah jadi record TLS utuh
      while (pending.length >= 5) {
        const len = (pending[3] << 8) | pending[4];
        if (pending.length < 5 + len) break;
        const type = pending[0];
        const payload = pending.subarray(5, 5 + len);
        pending = pending.subarray(5 + len);
        if (type === 0x15) throw new Error(`TLS alert ${[...payload].map((x) => x.toString(16)).join('')}`);
        if (type === 0x16) hs = concat(hs, payload);
      }
      const leaf = extractLeaf(hs);
      if (leaf && leaf.length > 0) return parseCert(leaf);
    }
    throw new Error('Pesan Certificate tak ditemukan (mungkin server TLS 1.3-only)');
  };

  try {
    return await Promise.race([run(), timeout]);
  } finally {
    void socket.close().catch(() => {});
  }
}

app.get('/', async (c) => {
  const host = (c.req.query('host') ?? '').trim().toLowerCase().replace(/\.$/, '');
  const port = Number(c.req.query('port') ?? '443') || 443;
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) {
    return c.json({ ok: false, error: 'Query ?host= tidak valid' }, 400);
  }
  if (isBlockedHost(host)) {
    return c.json({ ok: false, error: 'Host internal/loopback tidak diizinkan' }, 400);
  }
  try {
    const cert = await fetchLiveCert(host, port);
    return c.json({ ok: true, ...cert });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});

export default app;
