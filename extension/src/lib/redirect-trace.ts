import type { RedirectTrace } from '../types';

/** Telusuri rantai redirect via chrome.webRequest — hanya jalan di service worker.
 *  fetch(redirect:'manual') menghasilkan opaqueredirect yg menyembunyikan Location;
 *  webRequest lah yang bisa merekam setiap hop. */
export function traceRedirectsViaWebRequest(startUrl: string): Promise<RedirectTrace> {
  return new Promise((resolve) => {
    const trace: RedirectTrace = { startUrl, hops: [] };
    const filter: chrome.webRequest.RequestFilter = { urls: ['http://*/*', 'https://*/*'] };
    const seenUrls = new Set<string>([startUrl]);
    let requestId: string | undefined;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      chrome.webRequest.onBeforeRequest.removeListener(onBeforeRequest);
      chrome.webRequest.onBeforeRedirect.removeListener(onBeforeRedirect);
      chrome.webRequest.onCompleted.removeListener(onCompleted);
      chrome.webRequest.onErrorOccurred.removeListener(onErrorOccurred);
      resolve(trace);
    };

    const onBeforeRequest = (d: { requestId: string; url: string; tabId: number }): undefined => {
      if (requestId === undefined && d.tabId === -1 && d.url === startUrl) requestId = d.requestId;
      return undefined;
    };
    const onBeforeRedirect = (d: { requestId: string; url: string; tabId: number; statusCode: number; redirectUrl: string }) => {
      if (d.requestId !== requestId) return;
      trace.hops.push({ url: d.url, status: d.statusCode });
      if (seenUrls.has(d.redirectUrl)) trace.loop = true;
      seenUrls.add(d.redirectUrl);
    };
    const onCompleted = (d: { requestId: string; url: string; tabId: number; statusCode: number }) => {
      if (d.requestId !== requestId) return;
      trace.finalUrl = d.url;
      trace.finalStatus = d.statusCode;
      finish();
    };
    const onErrorOccurred = (d: { requestId: string; url: string; tabId: number; error: string }) => {
      if (d.requestId !== requestId) return;
      trace.error = d.error;
      if (d.error.includes('TOO_MANY_REDIRECTS')) trace.loop = true;
      finish();
    };

    chrome.webRequest.onBeforeRequest.addListener(onBeforeRequest, filter);
    chrome.webRequest.onBeforeRedirect.addListener(onBeforeRedirect, filter);
    chrome.webRequest.onCompleted.addListener(onCompleted, filter);
    chrome.webRequest.onErrorOccurred.addListener(onErrorOccurred, filter);

    const timer = setTimeout(() => {
      trace.error ??= 'Timeout 20 detik';
      finish();
    }, 20_000);

    fetch(startUrl, { redirect: 'follow', cache: 'no-store', credentials: 'omit' })
      .then((res) => {
        setTimeout(() => {
          if (!finished) {
            trace.finalUrl = res.url;
            trace.finalStatus = res.status;
            finish();
          }
        }, 400);
      })
      .catch((e: unknown) => {
        setTimeout(() => {
          if (!finished) {
            trace.error ??= String(e);
            if (trace.error.includes('Failed to fetch') && trace.hops.length >= 10) trace.loop = true;
            finish();
          }
        }, 400);
      });
  });
}
