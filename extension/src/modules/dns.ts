import { answers, dohQuery, RECORD_TYPES } from '../lib/doh';
import { lookupWhois, type WhoisLookupFn } from '../lib/whois';
import type { DnsDetail, DnsRecordView, ModuleResult, WhoisDetail } from '../types';

const QUERY_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'] as const;

// Status registry yang berarti domain ditahan/bermasalah (bukan sekadar proteksi transfer).
const HOLD_STATUS = /hold|pendingdelete|redemption|inactive|suspend|expired|quarantine/i;

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export async function runDns(domain: string, whoisLookup?: WhoisLookupFn): Promise<ModuleResult<DnsDetail>> {
  const [googleResults, cloudflareA, whoisRes] = await Promise.all([
    Promise.allSettled(QUERY_TYPES.map((t) => dohQuery('google', domain, t))),
    dohQuery('cloudflare', domain, 'A')
      .then((r) => answers(r, RECORD_TYPES.A).map((a) => a.data).sort())
      .catch(() => null),
    (whoisLookup ?? lookupWhois)(domain),
  ]);

  const records: DnsRecordView[] = [];
  googleResults.forEach((res, i) => {
    if (res.status !== 'fulfilled') return;
    const label = QUERY_TYPES[i];
    for (const a of answers(res.value, RECORD_TYPES[label])) {
      records.push({ type: label, data: a.data, ttl: a.TTL });
    }
  });

  const googleA = records.filter((r) => r.type === 'A').map((r) => r.data).sort();
  const propagation =
    cloudflareA === null
      ? null
      : { google: googleA, cloudflare: cloudflareA, consistent: sameSet(googleA, cloudflareA) };

  const aTtls = records.filter((r) => r.type === 'A').map((r) => r.ttl);
  const minTtl = aTtls.length ? Math.min(...aTtls) : null;

  const whois: WhoisDetail | null = 'error' in whoisRes ? null : whoisRes;
  const whoisError = 'error' in whoisRes ? whoisRes.error : undefined;

  const allNs = [...records.filter((r) => r.type === 'NS').map((r) => r.data), ...(whois?.nameservers ?? [])];
  const cloudflare = allNs.some((ns) => ns.includes('cloudflare'));

  const resolves = records.some((r) => r.type === 'A' || r.type === 'AAAA' || r.type === 'CNAME');
  const delegated = records.some((r) => r.type === 'NS'); // punya NS = terdaftar & terdelegasi
  const holdStatus = whois?.status?.find((s) => HOLD_STATUS.test(s));

  // ---- Verdik registrasi gabungan DNS + WHOIS ----
  let registration: DnsDetail['registration'] = 'unknown';
  if (whois?.available && !resolves && !delegated) {
    registration = 'available';
  } else if (holdStatus) {
    registration = 'hold';
  } else if (resolves) {
    registration = whois?.daysToExpiry !== undefined && whois.daysToExpiry <= 30 ? 'expiring' : 'active';
  } else if (whois?.registered || delegated) {
    registration = 'registered-inactive';
  }

  const detail: DnsDetail = { records, propagation, minTtl, whois, whoisError, cloudflare, registration };

  switch (registration) {
    case 'available':
      return {
        moduleId: 'dns',
        status: 'warn',
        detail,
        summary: `Domain BELUM DIDAFTARKAN — available untuk registrasi${whois?.source === 'RDAP' ? ' (RDAP; aktifkan backend untuk konfirmasi WHOIS penuh)' : ''}`,
      };
    case 'hold':
      return {
        moduleId: 'dns',
        status: 'error',
        detail,
        summary: `Domain berstatus ${holdStatus} — ditahan registrar (biasanya expired/bermasalah), DNS bisa mati`,
      };
    case 'registered-inactive':
      return {
        moduleId: 'dns',
        status: 'warn',
        detail,
        summary: 'Terdaftar tapi BELUM AKTIF — tidak ada record A/AAAA (belum diarahkan ke server)',
      };
    case 'expiring':
      return {
        moduleId: 'dns',
        status: 'warn',
        detail,
        summary: `Resolve normal, tapi domain expire ${whois?.daysToExpiry} hari lagi`,
      };
    case 'active':
      if (propagation && !propagation.consistent) {
        return { moduleId: 'dns', status: 'warn', detail, summary: 'Resolver Google vs Cloudflare beda jawaban — kemungkinan masih propagasi' };
      }
      return {
        moduleId: 'dns',
        status: 'ok',
        detail,
        summary: `Resolve normal • ${records.length} record${cloudflare ? ' • di balik Cloudflare' : ''}`,
      };
    default:
      // Tidak resolve & WHOIS tak konklusif
      return {
        moduleId: 'dns',
        status: 'error',
        detail,
        summary: whoisError
          ? 'Domain tidak resolve — status registrasi tak bisa dipastikan (WHOIS gagal)'
          : 'Domain tidak resolve — tidak ada record A/AAAA/CNAME',
      };
  }
}
