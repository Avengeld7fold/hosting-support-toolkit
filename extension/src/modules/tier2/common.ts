import { RELOGIN_MSG, UapiError } from '../../lib/uapi-client';
import type { CpanelSession, T2Result } from '../../types';

export interface Tier2Def {
  id: string;
  title: string;
  note?: string;
  run: (session: CpanelSession) => Promise<T2Result>;
}

/** Konversi error jadi hasil modul — sesi expired dapat arahan re-login eksplisit (AC Fase 3). */
export function t2FromError(id: string, e: unknown): T2Result {
  if (e instanceof UapiError && e.kind === 'expired') {
    return { id, status: 'error', summary: RELOGIN_MSG, rows: [], needRelogin: true };
  }
  return {
    id,
    status: 'warn',
    summary: 'Tidak bisa dicek — endpoint UAPI mungkin tidak tersedia di server/versi cPanel ini',
    rows: [],
    error: String(e),
  };
}

export function pctTone(pct: number | null): 'ok' | 'warn' | 'error' {
  if (pct === null) return 'ok';
  if (pct >= 98) return 'error';
  if (pct >= 85) return 'warn';
  return 'ok';
}
