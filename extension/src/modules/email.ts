import { checkPorts, getBackendUrl } from '../lib/backend';
import { answers, dohQuery, RECORD_TYPES } from '../lib/doh';
import type { EmailDetail, ModuleResult } from '../types';
import { checkBlacklists } from './server';

// Modul 6 bagian DNS: MX/SPF/DKIM/DMARC/PTR/autodiscover + deteksi provider.
// Tes port 25/465/587/993/995 menyusul via backend Fase 3.

interface ProviderRule {
  match: RegExp;
  name: string;
  dkimSelectors: string[];
}

const PROVIDERS: ProviderRule[] = [
  { match: /google|googlemail|gmail/i, name: 'Google Workspace', dkimSelectors: ['google'] },
  { match: /protection\.outlook\.com|outlook|office365/i, name: 'Microsoft 365', dkimSelectors: ['selector1', 'selector2'] },
  { match: /zoho/i, name: 'Zoho Mail', dkimSelectors: ['zoho', 'zmail'] },
  { match: /yandex/i, name: 'Yandex Mail', dkimSelectors: ['mail'] },
  { match: /protonmail|proton\.ch/i, name: 'Proton Mail', dkimSelectors: ['protonmail', 'protonmail2'] },
  { match: /mx\.cloudflare\.net/i, name: 'Cloudflare Email Routing', dkimSelectors: [] },
  { match: /titan/i, name: 'Titan Mail', dkimSelectors: ['titan1', 'titan2'] },
];

function detectProvider(mxHosts: string[], domain: string): { name: string | null; selectors: string[] } {
  for (const p of PROVIDERS) {
    if (mxHosts.some((h) => p.match.test(h))) return { name: p.name, selectors: p.dkimSelectors };
  }
  if (mxHosts.some((h) => h === domain || h.endsWith(`.${domain}`))) {
    return { name: 'Server hosting sendiri (cPanel)', selectors: ['default'] };
  }
  return { name: null, selectors: [] };
}

const stripQuotes = (s: string) => s.replace(/^"|"$/g, '');

export async function runEmail(domain: string): Promise<ModuleResult<EmailDetail>> {
  // Gelombang 1 — record dasar, semua paralel
  const [mxRes, txtRes, dmarcRes, autoARes, autoSrvRes] = await Promise.all([
    dohQuery('google', domain, 'MX').catch(() => null),
    dohQuery('google', domain, 'TXT').catch(() => null),
    dohQuery('google', `_dmarc.${domain}`, 'TXT').catch(() => null),
    dohQuery('google', `autodiscover.${domain}`, 'A').catch(() => null),
    dohQuery('google', `_autodiscover._tcp.${domain}`, 'SRV').catch(() => null),
  ]);

  const mx = mxRes
    ? answers(mxRes, RECORD_TYPES.MX)
        .map((a) => {
          const [prefStr, ...rest] = a.data.split(' ');
          return { pref: Number(prefStr), host: rest.join(' ').replace(/\.$/, '').toLowerCase() };
        })
        .filter((m) => m.host)
        .sort((a, b) => a.pref - b.pref)
    : [];

  const provider = detectProvider(mx.map((m) => m.host), domain);

  const spf = txtRes
    ? (answers(txtRes, RECORD_TYPES.TXT).map((a) => stripQuotes(a.data)).find((d) => /v=spf1/i.test(d)) ?? null)
    : null;
  const dmarc = dmarcRes
    ? (answers(dmarcRes, RECORD_TYPES.TXT).map((a) => stripQuotes(a.data)).find((d) => /v=dmarc1/i.test(d)) ?? null)
    : null;
  const dmarcPolicy = dmarc ? (/\bp=([a-z]+)/i.exec(dmarc)?.[1]?.toLowerCase() ?? null) : null;

  // Gelombang 2 — DKIM (selector menyesuaikan provider terdeteksi) + PTR & DNSBL IP mail
  const selectors = [...new Set([...provider.selectors, 'default', 'mail'])];
  const [dkim, mailIp] = await Promise.all([
    Promise.all(
      selectors.map(async (selector) => {
        try {
          const r = await dohQuery('google', `${selector}._domainkey.${domain}`, 'TXT');
          const found =
            r.Status === 0 &&
            answers(r, RECORD_TYPES.TXT).some((a) => /v=DKIM1|k=rsa|p=[A-Za-z0-9+/]{20}/i.test(a.data));
          return { selector, found };
        } catch {
          return { selector, found: false };
        }
      }),
    ),
    (async (): Promise<EmailDetail['ptr'] & { blacklists?: EmailDetail['blacklists'] } | null> => {
      if (!mx.length) return null;
      try {
        const aRes = await dohQuery('google', mx[0].host, 'A');
        const ip = answers(aRes, RECORD_TYPES.A)[0]?.data ?? null;
        if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return { ip, host: null };
        const reversed = ip.split('.').reverse().join('.');
        const [ptrRes, blacklists] = await Promise.all([
          dohQuery('google', `${reversed}.in-addr.arpa`, 'PTR').catch(() => null),
          checkBlacklists(ip),
        ]);
        const host = ptrRes ? (answers(ptrRes, RECORD_TYPES.PTR)[0]?.data.replace(/\.$/, '') ?? null) : null;
        return { ip, host, blacklists };
      } catch {
        return null;
      }
    })(),
  ]);

  // Port email dicek ke mail server (MX pertama), bukan ke domain webnya.
  const ports = mx.length
    ? await checkPorts(getBackendUrl(), mx[0].host, [
          { port: 25, label: 'SMTP (25)' },
          { port: 465, label: 'SMTPS (465)' },
          { port: 587, label: 'Submission (587)' },
          { port: 993, label: 'IMAPS (993)' },
          { port: 995, label: 'POP3S (995)' },
        ])
    : [];

  const detail: EmailDetail = {
    provider: provider.name,
    mx,
    spf,
    dkim,
    dmarc,
    dmarcPolicy,
    ports,
    ptr: mailIp ? { ip: mailIp.ip, host: mailIp.host } : null,
    autodiscoverHost: autoARes ? autoARes.Status === 0 && answers(autoARes).length > 0 : null,
    autodiscoverSrv: autoSrvRes ? autoSrvRes.Status === 0 && answers(autoSrvRes, RECORD_TYPES.SRV).length > 0 : null,
    blacklists: mailIp?.blacklists ?? [],
  };

  if (!mx.length) {
    return {
      moduleId: 'email',
      status: 'error',
      detail,
      summary: 'Tidak ada MX record — domain tidak bisa menerima email',
    };
  }

  const issues: string[] = [];
  if (!spf) issues.push('SPF tidak ada');
  if (!dmarc) issues.push('DMARC tidak ada');
  if (!dkim.some((k) => k.found)) issues.push(`DKIM tidak ketemu (selector dicoba: ${selectors.join(', ')})`);
  const listed = detail.blacklists.filter((b) => b.listed === true).length;
  if (listed > 0) issues.push(`IP mail server kena ${listed} blacklist`);
  if (mailIp && !mailIp.host) issues.push('PTR tidak ada');

  const providerLabel = provider.name ?? 'provider tidak dikenali';
  if (issues.length > 0) {
    return { moduleId: 'email', status: 'warn', detail, summary: `${providerLabel} • ${issues.join(' • ')}` };
  }
  return {
    moduleId: 'email',
    status: 'ok',
    detail,
    summary: `${providerLabel} • SPF/DKIM/DMARC lengkap`,
  };
}
