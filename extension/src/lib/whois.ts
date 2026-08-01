import type { WhoisDetail } from '../types';
import { getBackendUrl } from './backend';

// Lookup WHOIS "powerful": RDAP (cepat, terstruktur, banyak gTLD/ccTLD) +
// WHOIS asli port-43 via backend (SEMUA TLD + deteksi available). Digabung:
// data paling lengkap menang, availability dipastikan lewat backend.

interface RdapEvent {
  eventAction: string;
  eventDate: string;
}
interface RdapEntity {
  roles?: string[];
  vcardArray?: [string, [string, unknown, string, unknown][]];
  publicIds?: { identifier?: string }[];
}

// Nilai TETAP ditampilkan apa adanya (termasuk proxy privasi "Withheld for
// Privacy" spt whois.com); hanya trim + buang string kosong.
const keep = (v?: string) => {
  const t = v?.trim();
  return t || undefined;
};

/** Parse entitas registrant RDAP (vcard) → {name, org, email, state, country}. */
function parseRdapRegistrant(entities?: RdapEntity[]): WhoisDetail['registrant'] {
  const e = entities?.find((x) => x.roles?.includes('registrant'));
  const arr = e?.vcardArray?.[1] ?? [];
  const get = (n: string) => {
    const f = arr.find((x) => x[0] === n);
    return typeof f?.[3] === 'string' ? (f[3] as string) : undefined;
  };
  const adr = arr.find((x) => x[0] === 'adr')?.[3];
  const adrArr = Array.isArray(adr) ? (adr as unknown[]) : [];
  const reg = {
    name: keep(get('fn')),
    org: keep(get('org')),
    email: keep(get('email')),
    city: keep(typeof adrArr[3] === 'string' ? (adrArr[3] as string) : undefined),
    state: keep(typeof adrArr[4] === 'string' ? (adrArr[4] as string) : undefined),
    country: keep(typeof adrArr[6] === 'string' ? (adrArr[6] as string) : undefined),
  };
  return reg.name || reg.org || reg.email || reg.city || reg.state || reg.country ? reg : undefined;
}
interface RdapDomain {
  ldhName?: string;
  events?: RdapEvent[];
  entities?: RdapEntity[];
  nameservers?: { ldhName?: string }[];
  status?: string[];
  secureDNS?: { delegationSigned?: boolean };
  links?: { rel?: string; href?: string }[];
}

/** Registry gTLD (.com/.net) TAK memuat registrant; ikuti link RDAP registrar (HTTPS,
 * lolos larangan socket Cloudflare) → registrant asli. CORS umumnya terbuka. */
async function followRegistrarRdap(links?: RdapDomain['links']): Promise<{ registrant?: WhoisDetail['registrant']; json?: RdapDomain }> {
  const related = links?.find((l) => l.rel === 'related' && /\/domain\//i.test(l.href ?? ''));
  if (!related?.href) return {};
  try {
    const r = await fetch(related.href, {
      headers: { accept: 'application/rdap+json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return {};
    const j2 = (await r.json()) as RdapDomain;
    return { registrant: parseRdapRegistrant(j2.entities), json: j2 };
  } catch {
    return {};
  }
}

// Status RDAP ber-spasi ("client delete prohibited") → token EPP ("clientDeleteProhibited").
function eppCamel(s: string): string {
  const noUrl = s.replace(/\s*https?:\/\/\S+.*/i, '').trim();
  if (!/\s/.test(noUrl)) return noUrl;
  const w = noUrl.split(/\s+/);
  return w[0].toLowerCase() + w.slice(1).map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join('');
}

/** Bangun teks WHOIS rapi (key: value) dari data RDAP — supaya "Raw" terbaca
 * manusia, bukan JSON mentah. Registrant diambil dari RDAP registrar bila ada. */
function rdapToText(reg: RdapDomain, registrar?: RdapDomain): string {
  const L: string[] = [];
  const add = (k: string, v?: string | null) => {
    if (v != null && String(v).trim() !== '') L.push(`${k}: ${String(v).trim()}`);
  };
  const ev = (a: string) => reg.events?.find((e) => e.eventAction === a)?.eventDate;
  const regEnt = reg.entities?.find((e) => e.roles?.includes('registrar'));
  const regFn = regEnt?.vcardArray?.[1]?.find((f) => f[0] === 'fn')?.[3];

  add('Domain Name', reg.ldhName);
  add('Registrar', typeof regFn === 'string' ? regFn : undefined);
  regEnt?.publicIds?.forEach((p) => add('Registrar IANA ID', p.identifier));
  add('Creation Date', ev('registration'));
  add('Registry Expiry Date', ev('expiration'));
  add('Updated Date', ev('last changed'));
  (reg.status ?? []).forEach((s) => add('Domain Status', eppCamel(s)));
  (reg.nameservers ?? []).forEach((n) => add('Name Server', (n.ldhName ?? '').toLowerCase()));
  if (reg.secureDNS) add('DNSSEC', reg.secureDNS.delegationSigned ? 'signed' : 'unsigned');

  const rn = (registrar ?? reg).entities?.find((e) => e.roles?.includes('registrant'));
  const g = (n: string) => {
    const f = rn?.vcardArray?.[1]?.find((x) => x[0] === n);
    return typeof f?.[3] === 'string' ? (f[3] as string) : undefined;
  };
  const adr = rn?.vcardArray?.[1]?.find((x) => x[0] === 'adr')?.[3];
  const a = Array.isArray(adr) ? (adr as unknown[]) : [];
  if (rn) {
    L.push('');
    add('Registrant Name', g('fn'));
    add('Registrant Organization', g('org'));
    add('Registrant Email', g('email'));
    add('Registrant City', typeof a[3] === 'string' ? (a[3] as string) : undefined);
    add('Registrant State/Province', typeof a[4] === 'string' ? (a[4] as string) : undefined);
    add('Registrant Country', typeof a[6] === 'string' ? (a[6] as string) : undefined);
  }
  L.push('', `Source: RDAP${registrar ? ' (registry + registrar)' : ''}`);
  return L.join('\n');
}

type RdapOutcome = { kind: 'ok'; value: WhoisDetail } | { kind: 'notfound' } | { kind: 'error'; error: string };

async function rdapLookup(domain: string): Promise<RdapOutcome> {
  let res: Response;
  try {
    res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: { accept: 'application/rdap+json' },
    });
  } catch (e) {
    return { kind: 'error', error: String(e) };
  }
  if (res.status === 404) return { kind: 'notfound' }; // di RDAP: bisa available ATAU TLD tak didukung
  if (!res.ok) return { kind: 'error', error: `RDAP HTTP ${res.status}` };
  const j = (await res.json()) as RdapDomain;
  const registrarEntity = j.entities?.find((e) => e.roles?.includes('registrar'));
  const fn = registrarEntity?.vcardArray?.[1]?.find((f) => f[0] === 'fn');

  // Registrant dari registry; bila kosong (gTLD tipis .com/.net), ikuti RDAP registrar
  let registrant = parseRdapRegistrant(j.entities);
  let registrarJson: RdapDomain | undefined;
  if (!registrant) {
    const follow = await followRegistrarRdap(j.links);
    if (follow.registrant) registrant = follow.registrant;
    registrarJson = follow.json;
  }

  return {
    kind: 'ok',
    value: {
      registered: true,
      available: false,
      registrar: typeof fn?.[3] === 'string' ? fn[3] : undefined,
      createdAt: j.events?.find((e) => e.eventAction === 'registration')?.eventDate,
      expiresAt: j.events?.find((e) => e.eventAction === 'expiration')?.eventDate,
      nameservers: (j.nameservers ?? []).map((n) => (n.ldhName ?? '').toLowerCase()).filter(Boolean),
      status: j.status ?? [],
      source: 'RDAP',
      registrant,
      // Teks WHOIS rapi (bukan JSON) supaya "Raw" terbaca manusia
      raw: rdapToText(j, registrarJson).slice(0, 8000),
    },
  };
}

interface BackendWhois {
  registered: boolean | null;
  available: boolean;
  registrar?: string;
  createdAt?: string;
  expiresAt?: string;
  status?: string[];
  nameservers?: string[];
  whoisServer?: string;
  raw?: string;
  error?: string;
}

async function backendWhois(base: string, domain: string): Promise<WhoisDetail | null> {
  try {
    const res = await fetch(`${base}/api/whois?domain=${encodeURIComponent(domain)}`, { cache: 'no-store' });
    const j = (await res.json().catch(() => null)) as BackendWhois | null;
    if (!j) return null;
    return {
      registered: j.registered,
      available: j.available === true,
      registrar: j.registrar,
      createdAt: j.createdAt,
      expiresAt: j.expiresAt,
      nameservers: j.nameservers ?? [],
      status: j.status ?? [],
      source: 'WHOIS',
      whoisServer: j.whoisServer,
      raw: j.raw,
    };
  } catch {
    return null;
  }
}

function withDays(w: WhoisDetail): WhoisDetail {
  if (w.expiresAt) {
    const t = new Date(w.expiresAt).getTime();
    if (!Number.isNaN(t)) w.daysToExpiry = Math.ceil((t - Date.now()) / 86_400_000);
  }
  return w;
}

/** Kandidat registrable: coba domain penuh dulu, lalu pangkas subdomain (maks 3). */
function candidates(domain: string): string[] {
  const labels = domain.split('.');
  const out: string[] = [];
  for (let i = 0; i < Math.min(3, labels.length - 1); i++) {
    const c = labels.slice(i).join('.');
    if (c.split('.').length >= 2) out.push(c);
  }
  return out;
}

export type WhoisLookupFn = (domain: string) => Promise<WhoisDetail | { error: string }>;

export async function lookupWhois(domain: string): Promise<WhoisDetail | { error: string }> {
  const base = getBackendUrl();
  let lastError = 'WHOIS gagal';

  for (const cand of candidates(domain)) {
    // RDAP & backend paralel — RDAP cepat untuk gTLD, backend otoritatif semua TLD
    const [rdap, be] = await Promise.all([
      rdapLookup(cand),
      backendWhois(base, cand),
    ]);

    // Backend memastikan available/registered untuk TLD apa pun
    if (be && (be.registered !== null || be.available)) {
      const merged: WhoisDetail = { ...be };
      if (rdap.kind === 'ok') {
        merged.registrar ??= rdap.value.registrar;
        merged.expiresAt ??= rdap.value.expiresAt;
        merged.createdAt ??= rdap.value.createdAt;
        if (!merged.status?.length) merged.status = rdap.value.status;
        if (!merged.nameservers?.length) merged.nameservers = rdap.value.nameservers;
        merged.registrant ??= rdap.value.registrant;
      }
      return withDays(merged);
    }

    if (rdap.kind === 'ok') return withDays(rdap.value);

    if (rdap.kind === 'notfound') {
      // Tanpa backend, RDAP 404 ambigu (available vs TLD tak didukung).
      // Tandai available tentatif; verdik final digabung dengan DNS di dns.ts.
      return {
        registered: base ? false : null,
        available: true,
        source: 'RDAP',
        status: [],
        nameservers: [],
      };
    }

    lastError = rdap.kind === 'error' ? rdap.error : lastError;
  }

  return { error: lastError };
}
