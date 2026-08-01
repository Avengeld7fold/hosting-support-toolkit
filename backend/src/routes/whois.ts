import { connect } from 'cloudflare:sockets';
import { Hono } from 'hono';
import { validateDomain } from '../middleware/validate';

// GET /api/whois?domain=  — WHOIS asli port 43, referral via IANA → cocok
// untuk SEMUA TLD (termasuk ccTLD .au/.kr/.ke/.pk yang tak punya RDAP).
// return: {
//   registered: boolean | null, available: boolean,
//   registrar?, createdAt?, expiresAt?, status: string[], nameservers: string[],
//   whoisServer?: string, raw: string (dipangkas), error?
// }

const app = new Hono();

const TIMEOUT_MS = 7000;
const MAX_BYTES = 60_000;

async function whoisQuery(server: string, query: string): Promise<string> {
  const socket = connect({ hostname: server, port: 43 });
  const timeout = new Promise<never>((_r, reject) =>
    setTimeout(() => reject(new Error(`Timeout ${TIMEOUT_MS / 1000}s ke ${server}`)), TIMEOUT_MS),
  );

  const run = async (): Promise<string> => {
    await socket.opened;
    const writer = socket.writable.getWriter();
    await writer.write(new TextEncoder().encode(`${query}\r\n`));
    writer.releaseLock();

    const reader = socket.readable.getReader();
    const dec = new TextDecoder();
    let out = '';
    while (out.length < MAX_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) out += dec.decode(value, { stream: true });
    }
    return out;
  };

  try {
    return await Promise.race([run(), timeout]);
  } finally {
    void socket.close().catch(() => {});
  }
}

/** Cari WHOIS server otoritatif TLD lewat IANA, fallback whois.nic.<tld>.
 * Basis data TLD IANA memakai field `whois:` (mis. .au → whois.auda.org.au);
 * `refer:` dipakai di konteks RIR. Cocokkan keduanya agar ccTLD tak jatuh ke
 * fallback yang salah (mis. whois.nic.au yang di-Cloudflare → connect ditolak). */
async function resolveWhoisServer(tld: string): Promise<string | null> {
  try {
    const iana = await whoisQuery('whois.iana.org', tld);
    const m = /^\s*(?:refer|whois):\s*(\S+)/im.exec(iana);
    if (m) return m[1].trim();
  } catch {
    // lanjut ke fallback
  }
  return `whois.nic.${tld}`;
}

// Domain BELUM terdaftar bila balasan cocok pola ini (dan tak ada sinyal terdaftar).
const AVAILABLE_PATTERNS = [
  /no match/i,
  /not found/i,
  /no data found/i,
  /no entries found/i,
  /no object found/i,
  /object does not exist/i,
  /domain .*not.*registered/i,
  /not been registered/i,
  /is available for registration/i,
  /status:\s*(free|available)/i,
  /available for purchase/i,
  /no information available/i,
  /nothing found/i,
];

function firstMatch(text: string, keys: string[]): string | undefined {
  for (const key of keys) {
    const re = new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'im');
    const m = re.exec(text);
    if (m && m[1] && !/^https?:/i.test(m[1])) return m[1].trim();
  }
  return undefined;
}

function allMatches(text: string, keys: string[]): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const re = new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'gim');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const v = m[1].trim();
      if (v) out.push(v);
    }
  }
  return [...new Set(out)];
}

interface Parsed {
  registered: boolean | null;
  available: boolean;
  registrar?: string;
  createdAt?: string;
  expiresAt?: string;
  status: string[];
  nameservers: string[];
}

function parseWhois(text: string): Parsed {
  const registrar = firstMatch(text, ['Registrar', 'Sponsoring Registrar', 'Registrar Name']);
  const createdAt = firstMatch(text, ['Creation Date', 'Created On', 'Created', 'created', 'Registration Time', 'Registered on', 'Domain Registration Date']);
  const expiresAt = firstMatch(text, ['Registry Expiry Date', 'Registrar Registration Expiration Date', 'Expiration Date', 'Expiry Date', 'Expiry date', 'paid-till', 'Expires On', 'expire', 'Renewal Date']);
  const nameservers = allMatches(text, ['Name Server', 'Nameserver', 'nserver', 'Name servers', 'ns'])
    .map((s) => s.split(/\s+/)[0].toLowerCase().replace(/\.$/, ''))
    .filter((s) => /\./.test(s));
  // Status: ambil token pertama tiap baris (buang URL EPP di belakangnya), dedup
  const status = [
    ...new Set(
      allMatches(text, ['Domain Status', 'Status', 'EPP Status', 'Registration Status', 'state'])
        .map((s) => s.split(/[\s,]+/)[0])
        .filter((s) => s && !/^https?:/i.test(s) && s.toLowerCase() !== 'available' && s.toLowerCase() !== 'free'),
    ),
  ];

  const hasRegisteredSignal =
    !!registrar || !!expiresAt || !!createdAt || nameservers.length > 0 || status.length > 0;
  const looksAvailable = AVAILABLE_PATTERNS.some((re) => re.test(text));

  let registered: boolean | null;
  let available: boolean;
  if (hasRegisteredSignal) {
    registered = true;
    available = false;
  } else if (looksAvailable) {
    registered = false;
    available = true;
  } else {
    registered = null; // tak bisa dipastikan dari parsing — raw tetap dikirim
    available = false;
  }

  return { registered, available, registrar, createdAt, expiresAt, status, nameservers };
}

app.get('/', async (c) => {
  const domain = validateDomain(c);
  if (typeof domain !== 'string') return domain;
  const tld = domain.slice(domain.lastIndexOf('.') + 1);

  const server = await resolveWhoisServer(tld);
  if (!server) {
    return c.json({ registered: null, available: false, status: [], nameservers: [], error: `Tidak ada WHOIS server untuk .${tld}` });
  }

  let raw: string;
  try {
    raw = await whoisQuery(server, domain);
  } catch (e) {
    return c.json({ registered: null, available: false, status: [], nameservers: [], whoisServer: server, error: e instanceof Error ? e.message : String(e) });
  }

  const parsed = parseWhois(raw);

  // Registry tipis (thin) → ikuti Registrar WHOIS Server sekali untuk data lengkap
  const refer = /Registrar WHOIS Server:\s*(\S+)/i.exec(raw)?.[1];
  if (refer && refer !== server && !parsed.expiresAt && parsed.registered !== false) {
    try {
      const raw2 = await whoisQuery(refer, domain);
      const p2 = parseWhois(raw2);
      parsed.registrar ??= p2.registrar;
      parsed.expiresAt ??= p2.expiresAt;
      parsed.createdAt ??= p2.createdAt;
      if (parsed.status.length === 0) parsed.status = p2.status;
      if (parsed.nameservers.length === 0) parsed.nameservers = p2.nameservers;
      raw = `${raw}\n\n=== ${refer} ===\n${raw2}`;
    } catch {
      // biarkan data hop pertama
    }
  }

  return c.json({
    ...parsed,
    whoisServer: server,
    raw: raw.slice(0, 8000),
  });
});

export default app;
