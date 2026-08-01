import { getBackendUrl, portCheck } from '../lib/backend';
import { answers, dohQuery, RECORD_TYPES } from '../lib/doh';
import type { ModuleResult, SslDetail } from '../types';

interface CertSpotterIssuance {
  dns_names?: string[];
  not_before: string;
  not_after: string;
  issuer?: { friendly_name?: string; name?: string };
}

function coversDomain(names: string[], domain: string): boolean {
  return names.some((raw) => {
    const name = raw.toLowerCase();
    if (name === domain) return true;
    if (name.startsWith('*.')) {
      const base = name.slice(2);
      if (domain === base) return true;
      // Wildcard hanya berlaku satu level subdomain
      return domain.endsWith(`.${base}`) && !domain.slice(0, -(base.length + 1)).includes('.');
    }
    return false;
  });
}

/**
 * Ambil info cert dari CT log (CertSpotter). Catatan jujur: ini cert TERBARU yang
 * pernah DITERBITKAN untuk domain tsb, bukan cert yang sedang disajikan server —
 * untuk cert live persisnya pakai `openssl s_client` (ada di Cheat Sheet) atau Deep Scan.
 */
async function certFromCtLog(
  domain: string,
): Promise<{ expiresAt: string; issuedAt?: string; issuer?: string; dnsNames: string[] } | null> {
  const res = await fetch(
    `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(domain)}&include_subdomains=false&expand=issuer&expand=dns_names`,
    { headers: { accept: 'application/json' } },
  );
  if (!res.ok) throw new Error(`CertSpotter HTTP ${res.status}`);
  const list = (await res.json()) as CertSpotterIssuance[];
  const relevant = list.filter((c) => coversDomain(c.dns_names ?? [], domain));
  if (!relevant.length) return null;
  const latest = relevant.reduce((a, b) => (new Date(a.not_after) > new Date(b.not_after) ? a : b));
  return {
    expiresAt: latest.not_after,
    issuedAt: latest.not_before,
    issuer: latest.issuer?.friendly_name ?? latest.issuer?.name,
    dnsNames: (latest.dns_names ?? []).map((n) => n.toLowerCase()),
  };
}

interface LiveCertResp {
  ok: boolean;
  issuer?: string;
  subject?: string;
  notBefore?: string;
  notAfter?: string;
  sans?: string[];
  error?: string;
}

/** Cert LIVE dari server via backend (TLS handshake) — otoritatif; null bila
 * backend tak diset/gagal (mis. situs di belakang Cloudflare). */
async function liveCert(base: string, host: string): Promise<LiveCertResp | null> {
  try {
    const r = await fetch(`${base}/api/cert?host=${encodeURIComponent(host)}`, { cache: 'no-store' });
    const j = (await r.json().catch(() => null)) as LiveCertResp | null;
    return j && j.ok ? j : null;
  } catch {
    return null;
  }
}

export async function runSsl(domain: string): Promise<ModuleResult<SslDetail>> {
  const base = getBackendUrl();
  const [probe, cert, httpToHttps, cloudflare, live] = await Promise.all([
    // Tangkap response utk baca header HSTS (host_permissions melewati CORS)
    fetch(`https://${domain}/`, { cache: 'no-store', credentials: 'omit', redirect: 'follow' }).then(
      (r) => ({ reachable: true as const, hsts: r.headers.get('strict-transport-security') ?? null }),
      () => ({ reachable: false as const, hsts: undefined }),
    ),
    certFromCtLog(domain).then(
      (c) => ({ ok: true as const, value: c }),
      (e: unknown) => ({ ok: false as const, error: String(e) }),
    ),
    fetch(`http://${domain}/`, { cache: 'no-store', credentials: 'omit', redirect: 'follow' }).then(
      (r) => r.url.startsWith('https://'),
      () => null,
    ),
    dohQuery('google', domain, 'NS').then(
      (r) => answers(r, RECORD_TYPES.NS).some((a) => a.data.includes('cloudflare')),
      () => false,
    ),
    liveCert(base, domain),
  ]);
  const reachable = probe.reachable;

  // HTTPS gagal → bedakan "port 443 mati" vs "cert tidak dipercaya" via TCP 443
  let port443Open: boolean | null = null;
  let failureCause: SslDetail['failureCause'];
  if (!reachable && base) {
    const p = await portCheck(base, domain, 443).catch(() => null);
    if (p) {
      port443Open = p.open;
      failureCause = p.open ? 'cert-untrusted' : 'unreachable';
    }
  }

  const detail: SslDetail = {
    reachable,
    httpToHttps,
    cloudflare,
    hsts: probe.hsts,
    port443Open,
    failureCause,
    certSource: cert.ok && cert.value ? 'CT log (CertSpotter)' : undefined,
    certError: cert.ok ? undefined : cert.error,
  };
  const counterpart = domain.startsWith('www.') ? domain.slice(4) : `www.${domain}`;
  if (cert.ok && cert.value) {
    const names = cert.value.dnsNames;
    detail.expiresAt = cert.value.expiresAt;
    detail.issuedAt = cert.value.issuedAt;
    detail.issuer = cert.value.issuer;
    detail.sanNames = names;
    detail.coversHost = coversDomain(names, domain);
    detail.coversWww = coversDomain(names, counterpart);
    detail.daysLeft = Math.ceil((new Date(cert.value.expiresAt).getTime() - Date.now()) / 86_400_000);
  }
  // Cert LIVE (TLS handshake) otoritatif → timpa data CT log bila tersedia
  if (live && live.notAfter) {
    const names = (live.sans ?? []).map((n) => n.toLowerCase());
    detail.live = true;
    detail.certSource = 'TLS handshake (live)';
    detail.certError = undefined;
    detail.issuer = live.issuer;
    detail.expiresAt = live.notAfter;
    detail.issuedAt = live.notBefore;
    detail.sanNames = names.length ? names : detail.sanNames;
    if (names.length) {
      detail.coversHost = coversDomain(names, domain);
      detail.coversWww = coversDomain(names, counterpart);
    }
    detail.daysLeft = Math.ceil((new Date(live.notAfter).getTime() - Date.now()) / 86_400_000);
  }

  if (!reachable) {
    const summary =
      failureCause === 'cert-untrusted'
        ? 'Port 443 terbuka tapi cert TIDAK dipercaya (self-signed / expired / salah host)'
        : failureCause === 'unreachable'
          ? 'Port 443 tidak merespon — server atau HTTPS down'
          : 'HTTPS tidak bisa diakses — cert bermasalah atau port 443 tidak merespon';
    return { moduleId: 'ssl', status: 'error', detail, summary };
  }
  if (detail.daysLeft !== undefined && detail.daysLeft <= 0) {
    return { moduleId: 'ssl', status: 'error', detail, summary: 'Cert terakhir yang diterbitkan sudah expired' };
  }
  if (detail.daysLeft !== undefined && detail.daysLeft <= 14) {
    return { moduleId: 'ssl', status: 'warn', detail, summary: `Cert expire ${detail.daysLeft} hari lagi` };
  }
  if (detail.coversHost === false) {
    return { moduleId: 'ssl', status: 'warn', detail, summary: `Cert tidak mencakup ${domain}` };
  }
  if (httpToHttps === false) {
    return { moduleId: 'ssl', status: 'warn', detail, summary: 'HTTPS OK, tapi HTTP tidak redirect ke HTTPS' };
  }
  return {
    moduleId: 'ssl',
    status: 'ok',
    detail,
    summary:
      detail.daysLeft !== undefined
        ? `Valid • expire ${detail.daysLeft} hari lagi`
        : 'HTTPS bisa diakses dan cert dipercaya browser',
  };
}

// ---- Deep scan SSL Labs (opsional, lambat — dipanggil dari tombol terpisah) ----

export interface SslLabsEndpoint {
  ipAddress: string;
  grade?: string;
  statusMessage?: string;
  progress?: number;
}

export interface SslLabsStatus {
  status: string; // DNS | IN_PROGRESS | READY | ERROR
  statusMessage?: string;
  endpoints?: SslLabsEndpoint[];
}

export async function sslLabsAnalyze(domain: string): Promise<SslLabsStatus> {
  const params = new URLSearchParams({ host: domain, all: 'done', fromCache: 'on', maxAge: '24' });
  const res = await fetch(`https://api.ssllabs.com/api/v3/analyze?${params.toString()}`);
  if (!res.ok) throw new Error(`SSL Labs balas HTTP ${res.status}`);
  return (await res.json()) as SslLabsStatus;
}
