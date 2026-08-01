import { MODULES } from '../modules';
import type { ModuleResult, ScanResults } from '../types';
import { storageSet } from './storage';

// Mesin scan bersama: di extension dijalankan SERVICE WORKER (bukan popup),
// jadi popup boleh ditutup kapan saja tanpa memutus scan. Hasil ditulis ke
// chrome.storage.local per modul begitu selesai; popup memantau lewat
// chrome.storage.onChanged. Di mode dev:ui dijalankan langsung di halaman.

export const resultsKey = (sessionId: string) => `scan-results:${sessionId}`;

// Sesi yang ditutup saat scan masih jalan: hasil berikutnya dibuang, bukan ditulis yatim.
const cancelledIds = new Set<string>();

export function cancelScan(sessionId: string): void {
  cancelledIds.add(sessionId);
}

export async function executeScan(
  sessionId: string,
  domain: string,
  onUpdate?: (results: ScanResults) => void,
): Promise<void> {
  cancelledIds.delete(sessionId);
  const results: ScanResults = Object.fromEntries(
    MODULES.map((m) => [m.id, { moduleId: m.id, status: 'running', summary: 'Memeriksa…' }]),
  ) as ScanResults;

  // `results` di memori adalah sumber kebenaran; tiap persist menulis snapshot
  // utuh, jadi urutan selesai antar modul tidak bisa saling menimpa.
  const persist = async () => {
    if (cancelledIds.has(sessionId)) return;
    const snapshot: ScanResults = { ...results };
    await storageSet(resultsKey(sessionId), snapshot);
    onUpdate?.(snapshot);
  };
  await persist();

  await Promise.all(
    MODULES.map(async (m) => {
      let result: ModuleResult;
      try {
        result = await m.run(domain);
      } catch (e) {
        result = { moduleId: m.id, status: 'error', summary: 'Modul gagal dijalankan', error: String(e) };
      }
      result.finishedAt = Date.now();
      results[m.id] = result;
      await persist();
    }),
  );

  // Tools tak menyimpan memori-domain: hasil hanya di scan-results:{sessionId}
  // (per-sesi), tidak ada scan-history/stats yang diakumulasi antar-scan.
  cancelledIds.delete(sessionId);
}
