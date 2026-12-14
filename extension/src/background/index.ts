import { executeAccountScan } from '../lib/account-scan';
import { defaultRunner, markChainStart, runDeepDiagnose } from '../lib/deep-diagnose';
import { executeInspect } from '../lib/inspect';
import { runPageSpeed } from '../lib/pagespeed';
import { traceRedirectsViaWebRequest } from '../lib/redirect-trace';
import { cancelScan, executeScan } from '../lib/scan-engine';
import { storageSet } from '../lib/storage';
import { runTicketGeneration } from '../lib/ticket-generate';
import type { RedirectTrace } from '../types';

// Deep Diagnose yang sedang berjalan — duplikat start untuk domain sama diabaikan
const diagnosing = new Set<string>();
const pagespeedRunning = new Set<string>(); // domain:strategy
let ticketRunning = 0; // count ticket generation agar keepalive tidak membunuh worker

// MV3 membunuh service worker yang "idle" — menunggu jawaban AI yang lama
// terhitung idle → run tergantung 'running' selamanya (bug stuck 10+ menit).
// Panggilan API extension tiap 20 dtk me-reset idle timer selama ada run aktif.
let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
function syncKeepalive() {
  const active = diagnosing.size > 0 || pagespeedRunning.size > 0 || ticketRunning > 0;
  if (active && keepaliveTimer === null) {
    keepaliveTimer = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  } else if (!active && keepaliveTimer !== null) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
}

interface Message {
  type?: string;
  url?: string;
  sessionId?: string;
  domain?: string;
  tabId?: number;
  reload?: boolean;
  strategy?: 'mobile' | 'desktop';
  openNewTab?: boolean;
  transcript?: string;
  tones?: string[];
  text?: string;
  isRescan?: boolean;
}

chrome.runtime.onMessage.addListener(
  (
    message: Message,
    _sender,
    sendResponse: (r: RedirectTrace | { ok: boolean; error?: string } | { active: boolean }) => void,
  ) => {
    if (message?.type === 'start-pagespeed-scan' && typeof message.domain === 'string' && typeof message.strategy === 'string') {
      void executePageSpeedScanRef(message.domain, message.strategy);
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'start-scan' && typeof message.sessionId === 'string' && typeof message.domain === 'string') {
      void executeScan(message.sessionId, message.domain);
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'start-account-scan') {
      void executeAccountScan(undefined, message.domain);
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'start-deep-diagnose' && typeof message.domain === 'string') {
      const d = message.domain;
      if (!diagnosing.has(d)) {
        diagnosing.add(d);
        syncKeepalive();
        // .catch wajib: tanpa ini lemparan jadi unhandled rejection di service
        // worker (runner sudah menulis status error, ini jaring terakhir).
        void runDeepDiagnose(d).catch(() => undefined).finally(() => {
          diagnosing.delete(d);
          syncKeepalive();
        });
      }
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'start-scan-diagnose' && typeof message.domain === 'string') {
      const d = message.domain;
      if (!diagnosing.has(d)) {
        diagnosing.add(d);
        syncKeepalive();
        void markChainStart(d)
          .then(() => executeAccountScan(undefined, d))
          .then(() => runDeepDiagnose(d))
          .catch(() => undefined)
          .finally(() => {
            diagnosing.delete(d);
            syncKeepalive();
          });
      }
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'cancel-deep-diagnose' && typeof message.domain === 'string') {
      defaultRunner.cancel(message.domain);
      diagnosing.delete(message.domain);
      syncKeepalive();
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'deep-diagnose-chat' && typeof message.domain === 'string' && typeof message.text === 'string') {
      const d = message.domain;
      diagnosing.add(d);
      syncKeepalive();
      void defaultRunner.sendChatMessage(d, message.text, message.isRescan === true)
        .catch(() => undefined)
        .finally(() => {
          diagnosing.delete(d);
          syncKeepalive();
        });
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'start-inspect' && typeof message.url === 'string') {
      const openNewTab = message.openNewTab === true;
      const reload = message.reload === true;
      const origUrl = message.url;
      const origTabId = message.tabId;

      void (async () => {
        try {
          let tabId = origTabId ?? null;
          let url = origUrl;

          if (openNewTab) {
            let targetUrl = url.trim();
            if (!/^https?:\/\//i.test(targetUrl)) {
              targetUrl = `https://${targetUrl}`;
            }
            url = targetUrl;
            const newTab = await chrome.tabs.create({ url, active: false });
            tabId = newTab.id ?? null;
          }

          if (tabId != null) {
            await executeInspect(tabId, url, openNewTab ? true : reload);
          }
        } catch (e) {
          console.error('start-inspect failed:', e);
        }
      })();

      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'cancel-scan' && typeof message.sessionId === 'string') {
      cancelScan(message.sessionId);
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'trace-redirects' && typeof message.url === 'string') {
      void traceRedirectsViaWebRequest(message.url).then(sendResponse);
      return true;
    }
    if (message?.type === 'generate-ticket' && typeof message.transcript === 'string') {
      ticketRunning++;
      syncKeepalive();
      void runTicketGeneration(message.transcript)
        .finally(() => {
          ticketRunning = Math.max(0, ticketRunning - 1);
          syncKeepalive();
        });
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'trigger-quick-snipping') {
      void startQuickSnipping();
      sendResponse({ ok: true });
      return false;
    }
    return undefined;
  },
);

chrome.commands.onCommand.addListener((command) => {
  if (command === 'take-screenshot') {
    void startQuickSnipping();
  }
  if (command === 'translate-selection') {
    void relayToActiveTab({ type: 'translate-selection' });
  }
});

/** Teruskan perintah ke content script tab aktif (seleksi teks ada di sana). */
async function relayToActiveTab(message: { type: string }): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) return;
    await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    // Tab belum punya content script (mis. dibuka sebelum extension di-reload)
  }
}


let snippingLock = false;
async function startQuickSnipping(): Promise<void> {
  if (snippingLock) return;
  snippingLock = true;
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const activeTab = tabs[0] ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (!activeTab?.id || !activeTab.url) return;
    if (!/^https?:\/\//i.test(activeTab.url)) return;

    const dataUrl = await chrome.tabs.captureVisibleTab(activeTab.windowId ?? undefined, { format: 'png' });
    await chrome.tabs.sendMessage(activeTab.id, { type: 'start-quick-snipping', dataUrl }).catch(() => {
      // Content script belum siap di tab ini — abaikan, bukan error
    });
  } catch (e) {
    if (e instanceof Error && e.message.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND')) return;
    console.error('Failed to trigger quick snipping:', e);
  } finally {
    // Lepas lock setelah 1.5 detik (lebih longgar dari rate limit Chrome 1/s)
    setTimeout(() => { snippingLock = false; }, 1500);
  }
}

async function executePageSpeedScanRef(domain: string, strategy: 'mobile' | 'desktop'): Promise<void> {
  const runKey = `${domain}:${strategy}`;
  if (pagespeedRunning.has(runKey)) return;
  pagespeedRunning.add(runKey);
  syncKeepalive();

  try {
    await runPageSpeed(domain, strategy);
  } finally {
    pagespeedRunning.delete(runKey);
    syncKeepalive();
  }
}
