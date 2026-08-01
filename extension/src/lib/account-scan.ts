import { t2FromError, TIER2_MODULES } from '../modules/tier2';
import type { AccountScanState, T2Result } from '../types';
import { storageSet } from './storage';
import { findSessionForDomain } from './uapi-client';

// Mesin Scan Akun (Tier 2) — pola sama dengan scan-engine domain:
// dieksekusi service worker, hasil dipersist progresif ke storage,
// popup hanya cermin via chrome.storage.onChanged.

export const ACCOUNT_SCAN_KEY = 'cpanel-scan';

export async function executeAccountScan(onUpdate?: (state: AccountScanState) => void, domain?: string): Promise<void> {
  const startedAt = Date.now();
  const session = await findSessionForDomain(domain);

  if (!session) {
    const state: AccountScanState = {
      origin: '',
      startedAt,
      results: {
        session: {
          id: 'session',
          status: 'error',
          summary: 'Belum ada sesi cPanel terdeteksi — jump-login dari Upmind/WHMCS dan buka halaman cPanel-nya dulu.',
          rows: [],
          needRelogin: true,
        },
      },
    };
    await storageSet(ACCOUNT_SCAN_KEY, state);
    onUpdate?.(state);
    return;
  }

  const state: AccountScanState = { origin: session.origin, startedAt, results: {} };
  for (const m of TIER2_MODULES) {
    state.results[m.id] = { id: m.id, status: 'running', summary: 'Memeriksa…', rows: [] };
  }
  const persist = async () => {
    const snapshot = JSON.parse(JSON.stringify(state)) as AccountScanState;
    await storageSet(ACCOUNT_SCAN_KEY, snapshot);
    onUpdate?.(snapshot);
  };
  await persist();

  await Promise.all(
    TIER2_MODULES.map(async (m) => {
      let result: T2Result;
      try {
        result = await m.run(session);
      } catch (e) {
        result = t2FromError(m.id, e);
      }
      result.finishedAt = Date.now();
      state.results[m.id] = result;
      await persist();
    }),
  );
}
