import type { CpanelSession } from '../types';
import { storageGet } from './storage';

// Client UAPI cPanel — memakai sesi jump-login yang sudah valid (cookie ikut
// via credentials:'include' + host_permissions). Bukan bypass: hanya
// otomatisasi klik yang memang jadi hak akses teknisi.

export type UapiErrorKind = 'no-session' | 'expired' | 'http' | 'api';

export class UapiError extends Error {
  kind: UapiErrorKind;
  constructor(kind: UapiErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export const RELOGIN_MSG =
  'Sesi cPanel tidak aktif/expired — jump-login ulang dari Upmind/WHMCS, buka cPanel-nya, lalu jalankan Scan Akun lagi.';

export async function getCpanelSession(): Promise<CpanelSession | null> {
  return (await storageGet<CpanelSession>('cpanel-session')) ?? null;
}

export async function getCpanelSessions(): Promise<CpanelSession[]> {
  type Stored = { sessions: CpanelSession[]; lastOrigin: string };
  const stored = await storageGet<Stored>('cpanel-sessions');
  return stored?.sessions ?? [];
}

/**
 * Cari sesi cPanel yang memegang domain target.
 * Iterasi semua sesi aktif → panggil DomainInfo::domains_data (satu
 * origin per panggilan) → return sesi pertama yang cocok.
 * Kalau tak ada domain parameternya, return sesi terbaru (lastOrigin).
 */
export async function findSessionForDomain(domain?: string): Promise<CpanelSession | null> {
  const sessions = await getCpanelSessions();
  if (sessions.length === 0) return getCpanelSession();

  if (!domain) {
    type Stored = { lastOrigin: string };
    const stored = await storageGet<Stored>('cpanel-sessions');
    const last = stored?.lastOrigin ?? sessions[0].origin;
    return sessions.find((s) => s.origin === last) ?? sessions[0];
  }

  for (const s of sessions) {
    try {
      const d = await uapi<{ main_domain?: { domain?: string }; addon_domains?: { domain?: string }[]; sub_domains?: { domain?: string }[] }>(
        s, 'DomainInfo', 'domains_data', { format: 'hash' },
      );
      const domains = new Set<string>();
      if (d.main_domain?.domain) domains.add(d.main_domain.domain);
      for (const ad of d.addon_domains ?? []) { if (ad.domain) domains.add(ad.domain); }
      for (const sd of d.sub_domains ?? []) { if (sd.domain) domains.add(sd.domain); }
      if (domains.has(domain)) return s;
    } catch {
      // sesi expired atau gagal — skip, coba sesi berikutnya
      continue;
    }
  }

  return sessions[0]; // fallback: tidak ada yang cocok → pakai terbaru
}

interface UapiEnvelope<T> {
  status: number;
  data: T;
  errors: string[] | null;
}

/**
 * Panggil UAPI: GET {origin}/{cpsess}/execute/{Module}/{function}?params
 * AC Fase 3: sesi expired di tengah scan TIDAK boleh silent fail — dilempar
 * sebagai UapiError('expired') dengan arahan re-login yang jelas.
 */
export async function uapi<T>(
  session: CpanelSession,
  module: string,
  func: string,
  params: Record<string, string> = {},
): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const url = `${session.origin}/${session.token}/execute/${module}/${func}${qs ? `?${qs}` : ''}`;

  let res: Response;
  try {
    // Timeout wajib: cPanel lambat/hang tidak boleh menahan diagnosa berménit-menit
    res = await fetch(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    const msg = e instanceof DOMException && e.name === 'TimeoutError' ? 'timeout 20 dtk' : String(e);
    throw new UapiError('http', `cPanel tidak terjangkau: ${msg}`);
  }

  if (res.status === 401 || res.status === 403 || (res.redirected && /login|session/i.test(res.url))) {
    throw new UapiError('expired', RELOGIN_MSG);
  }

  const text = await res.text();
  // Sesi mati biasanya dibalas halaman HTML login, bukan JSON
  if (/^\s*</.test(text)) throw new UapiError('expired', RELOGIN_MSG);

  let json: UapiEnvelope<T>;
  try {
    json = JSON.parse(text) as UapiEnvelope<T>;
  } catch {
    throw new UapiError('api', `${module}::${func} membalas bukan JSON`);
  }
  if (json.status !== 1) {
    throw new UapiError('api', (json.errors ?? []).filter(Boolean).join('; ') || `${module}::${func} gagal tanpa pesan`);
  }
  return json.data;
}
