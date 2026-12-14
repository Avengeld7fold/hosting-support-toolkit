import type { AccountScanState, RedirectTrace, ScanResults } from '../types';
import { executeAccountScan } from './account-scan';
import { defaultRunner, markChainStart, runDeepDiagnose } from './deep-diagnose';
import { cancelScan, executeScan } from './scan-engine';

const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

/**
 * Mulai scan. Di extension: dikerjakan service worker supaya popup boleh
 * ditutup tanpa memutus scan. Di mode dev:ui: jalan langsung di halaman,
 * `onDevUpdate` dipakai karena tidak ada chrome.storage.onChanged.
 */
export function requestStartScan(
  sessionId: string,
  domain: string,
  onDevUpdate?: (results: ScanResults) => void,
): void {
  if (!inExtension) {
    void executeScan(sessionId, domain, onDevUpdate);
    return;
  }
  void chrome.runtime.sendMessage({ type: 'start-scan', sessionId, domain }).catch(() => {});
}

/** Batalkan penulisan hasil untuk sesi yang sudah ditutup. */
export function requestCancelScan(sessionId: string): void {
  if (!inExtension) {
    cancelScan(sessionId);
    return;
  }
  void chrome.runtime.sendMessage({ type: 'cancel-scan', sessionId }).catch(() => {});
}

/** Mulai Scan Akun cPanel (Tier 2) — dieksekusi service worker seperti scan domain. */
export function requestAccountScan(onDevUpdate?: (state: AccountScanState) => void, domain?: string): void {
  if (!inExtension) {
    void executeAccountScan(onDevUpdate, domain);
    return;
  }
  void chrome.runtime.sendMessage({ type: 'start-account-scan', domain }).catch(() => {});
}

/**
 * Mulai Deep Diagnose — dieksekusi service worker: popup boleh ditutup/pindah
 * tab tanpa memutus analisa; progres dipersist ke storage, popup cermin.
 */
export function requestDeepDiagnose(domain: string): void {
  if (!inExtension) {
    void runDeepDiagnose(domain);
    return;
  }
  void chrome.runtime.sendMessage({ type: 'start-deep-diagnose', domain }).catch(() => {});
}

/**
 * Rantai sekali klik: Scan Akun cPanel → begitu selesai, otomatis Deep
 * Diagnose. Seluruh rantai jalan di service worker (aman popup ditutup).
 */
export function requestScanAndDiagnose(domain: string): void {
  if (!inExtension) {
    void markChainStart(domain)
      .then(() => executeAccountScan(undefined, domain))
      .then(() => runDeepDiagnose(domain));
    return;
  }
  void chrome.runtime.sendMessage({ type: 'start-scan-diagnose', domain }).catch(() => {});
}

/** Batalkan Deep Diagnose yang sedang berjalan — kirim ke background worker. */
export function requestCancelDeepDiagnose(domain: string): void {
  if (!inExtension) {
    defaultRunner.cancel(domain);
    return;
  }
  void chrome.runtime.sendMessage({ type: 'cancel-deep-diagnose', domain }).catch(() => {});
}

/** Kirim pesan diskusi AI atau pemicu re-scan ke background worker. */
export function requestDeepDiagnoseChat(domain: string, text: string, isRescan = false): void {
  if (!inExtension) {
    void defaultRunner.sendChatMessage(domain, text, isRescan);
    return;
  }
  void chrome.runtime.sendMessage({ type: 'deep-diagnose-chat', domain, text, isRescan }).catch(() => {});
}

export interface InspectTarget {
  tabId: number;
  url: string;
}

/** Tab aktif yang mau di-inspect (Modul 19). Popup butuh tab bukan halaman extension. */
export async function getActiveTab(): Promise<InspectTarget | null> {
  if (!inExtension) return null;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) return null;
  return { tabId: tab.id, url: tab.url };
}

/** Mulai Deep Scan (chrome.debugger) di tab aktif atau buka tab baru — dieksekusi service worker. */
export function requestInspect(tabId: number | null, url: string, reload: boolean, openNewTab?: boolean): void {
  void chrome.runtime.sendMessage({ type: 'start-inspect', tabId, url, reload, openNewTab }).catch(() => {});
}

/** Minta service worker melacak rantai redirect (butuh webRequest, hanya ada di extension). */
export async function requestRedirectTrace(url: string): Promise<RedirectTrace> {
  if (!inExtension) {
    // Mode dev:ui di tab biasa: tanpa webRequest — hanya bisa start → final (itu pun kalau CORS lolos).
    try {
      const res = await fetch(url, { redirect: 'follow', cache: 'no-store', credentials: 'omit' });
      return { startUrl: url, hops: [], finalUrl: res.url, finalStatus: res.status };
    } catch (e) {
      return { startUrl: url, hops: [], error: String(e) };
    }
  }
  return (await chrome.runtime.sendMessage({ type: 'trace-redirects', url })) as RedirectTrace;
}

/**
 * PiP mode: minimize popup → tampilkan launcher PiP HANYA di tab aktif.
 * Pesan targeted (bukan flag storage global) supaya launcher tidak bocor ke
 * semua tab. Return false bila tab aktif bukan halaman http(s) — pemanggil
 * menampilkan hint dan TIDAK menutup popup.
 */
export async function requestOpenPiP(): Promise<boolean> {
  if (!inExtension) return false;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) {
    return false;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'show-bubble' });
  } catch {
    return false;
  }
  window.close();
  return true;
}

/** ✕ tutup PiP: set flag storage → content script menutup PiP window. */
export function requestClosePiP(): void {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    void chrome.storage.local.set({ 'ui:pip-close': Date.now() });
  }
}
