import type { ConsoleEntry, InspectResult, NetworkFailure } from '../types';
import { storageSet } from './storage';

// Modul 19 — Console & Network Inspector (chrome.debugger / CDP).
// Dijalankan SERVICE WORKER. Banner "started debugging" tidak bisa
// disembunyikan → selalu manual trigger, dan sesi debugger DILEPAS begitu
// window capture selesai. Reload opsional supaya error saat load awal
// (yang paling sering jadi biang) ikut ter-capture.

export const INSPECT_KEY = 'inspect-result';

const CAPTURE_MS = 6000;
const MAX_ENTRIES = 60;

// Query string sering membawa token/session — buang nilainya sebelum disimpan
// (spek §8: network capture paling ketat). Kita memang tidak menyentuh
// cookie/header/body sama sekali; URL pun disanitasi.
function safeUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.search) u.search = '?…';
    return `${u.origin}${u.pathname}${u.search}`.slice(0, 300);
  } catch {
    return url.split('?')[0].slice(0, 300);
  }
}

interface CdpConsole {
  type?: string;
  args?: { value?: unknown; description?: string }[];
  stackTrace?: { callFrames?: { url?: string; lineNumber?: number }[] };
}
interface CdpException {
  exceptionDetails?: {
    text?: string;
    exception?: { description?: string };
    url?: string;
    lineNumber?: number;
  };
}
interface CdpResponse {
  response?: { url?: string; status?: number; statusText?: string; mimeType?: string };
  type?: string;
}
interface CdpLoadingFailed {
  errorText?: string;
  type?: string;
  blockedReason?: string;
  request?: { url?: string };
}

export async function executeInspect(tabId: number, tabUrl: string, reload: boolean): Promise<void> {
  const target: chrome.debugger.Debuggee = { tabId };
  const consoleEntries: ConsoleEntry[] = [];
  const network: NetworkFailure[] = [];

  const onEvent = (source: chrome.debugger.Debuggee, method: string, params?: object) => {
    if (source.tabId !== tabId) return;
    if (method === 'Runtime.consoleAPICalled') {
      const p = params as CdpConsole;
      const type = p.type ?? 'log';
      if (type !== 'error' && type !== 'warning') return; // hanya error/warning yang relevan
      const text = (p.args ?? [])
        .map((a) => (typeof a.value === 'string' ? a.value : (a.description ?? JSON.stringify(a.value ?? ''))))
        .join(' ')
        .slice(0, 500);
      const frame = p.stackTrace?.callFrames?.[0];
      if (consoleEntries.length < MAX_ENTRIES) {
        consoleEntries.push({ level: type as 'error' | 'warning', text, url: frame?.url ? safeUrl(frame.url) : undefined, line: frame?.lineNumber });
      }
    } else if (method === 'Runtime.exceptionThrown') {
      const d = (params as CdpException).exceptionDetails;
      const text = (d?.exception?.description ?? d?.text ?? 'Uncaught exception').slice(0, 500);
      if (consoleEntries.length < MAX_ENTRIES) {
        consoleEntries.push({ level: 'error', text, url: d?.url ? safeUrl(d.url) : undefined, line: d?.lineNumber });
      }
    } else if (method === 'Network.responseReceived') {
      const p = params as CdpResponse;
      const status = p.response?.status ?? 0;
      if (status >= 400 && network.length < MAX_ENTRIES) {
        network.push({ url: safeUrl(p.response?.url ?? ''), status, statusText: p.response?.statusText, type: 'http-error' });
      }
    } else if (method === 'Network.loadingFailed') {
      const p = params as CdpLoadingFailed;
      const kind = p.blockedReason ? 'blocked' : /cors/i.test(p.errorText ?? '') ? 'cors' : 'failed';
      if (network.length < MAX_ENTRIES) {
        network.push({ url: safeUrl(p.request?.url ?? ''), errorText: p.blockedReason ?? p.errorText, type: kind });
      }
    }
  };

  const result: InspectResult = { tabId, tabUrl, capturedAt: Date.now(), reloaded: reload, console: consoleEntries, network };

  try {
    await chrome.debugger.attach(target, '1.3');
    chrome.debugger.onEvent.addListener(onEvent);
    await chrome.debugger.sendCommand(target, 'Network.enable');
    await chrome.debugger.sendCommand(target, 'Runtime.enable');
    await chrome.debugger.sendCommand(target, 'Page.enable');
    if (reload) {
      // ignoreCache supaya resource benar-benar dimuat ulang & ter-capture
      await chrome.debugger.sendCommand(target, 'Page.reload', { ignoreCache: true });
    }
    await new Promise((r) => setTimeout(r, CAPTURE_MS));

    // 1. Ambil performance metrics (CDP)
    try {
      await chrome.debugger.sendCommand(target, 'Performance.enable');
      const metricsRes = await chrome.debugger.sendCommand(target, 'Performance.getMetrics') as { metrics?: { name: string; value: number }[] };
      if (metricsRes.metrics) {
        const metricsMap: Record<string, number> = {};
        metricsRes.metrics.forEach((m) => {
          metricsMap[m.name] = m.value;
        });

        result.performance = {
          loadTime: null,
          domReady: null,
          ttfb: null,
          fp: null,
          fcp: null,
          domNodes: metricsMap.DomNodes ?? null,
          jsHeapSizeMB: metricsMap.JSHeapUsedSize ? Math.round((metricsMap.JSHeapUsedSize / (1024 * 1024)) * 10) / 10 : null,
          scriptDuration: metricsMap.ScriptDuration ? Math.round(metricsMap.ScriptDuration * 100) / 100 : null,
        };
      }
    } catch {
      // Abaikan jika Performance API gagal
    }

    // 2. Evaluasi timing window.performance di tab
    try {
      const evalRes = await chrome.debugger.sendCommand(target, 'Runtime.evaluate', {
        expression: `(() => {
          try {
            const t = window.performance.timing;
            const paint = window.performance.getEntriesByType('paint');
            const fcp = paint.find(e => e.name === 'first-contentful-paint')?.startTime || 0;
            const fp = paint.find(e => e.name === 'first-paint')?.startTime || 0;
            return JSON.stringify({
              loadTime: t.loadEventEnd > 0 ? t.loadEventEnd - t.navigationStart : null,
              domReady: t.domComplete > 0 ? t.domComplete - t.navigationStart : null,
              ttfb: t.responseStart > 0 && t.requestStart > 0 ? t.responseStart - t.requestStart : null,
              fp: fp > 0 ? Math.round(fp) : null,
              fcp: fcp > 0 ? Math.round(fcp) : null
            });
          } catch (e) {
            return JSON.stringify({ error: String(e) });
          }
        })()`,
        returnByValue: true
      }) as { result?: { value?: string } };

      if (evalRes.result?.value) {
        const timings = JSON.parse(evalRes.result.value) as {
          loadTime: number | null;
          domReady: number | null;
          ttfb: number | null;
          fp: number | null;
          fcp: number | null;
          error?: string;
        };

        if (!timings.error) {
          result.performance = {
            ...(result.performance ?? { domNodes: null, jsHeapSizeMB: null, scriptDuration: null }),
            loadTime: timings.loadTime,
            domReady: timings.domReady,
            ttfb: timings.ttfb,
            fp: timings.fp,
            fcp: timings.fcp,
          };
        }
      }
    } catch {
      // Abaikan jika evaluasi gagal
    }

    result.note = reload
      ? 'Halaman di-reload agar error saat load awal ikut terekam.'
      : 'Tanpa reload — hanya error yang muncul setelah Deep Scan dimulai yang terekam. Aktifkan reload untuk menangkap error load awal.';
  } catch (e) {
    result.error = String(e);
  } finally {
    chrome.debugger.onEvent.removeListener(onEvent);
    try {
      await chrome.debugger.detach(target);
    } catch {
      // sudah terlepas — abaikan
    }
  }

  result.console = consoleEntries;
  result.network = network;
  await storageSet(INSPECT_KEY, result);
}
