import { storageSet } from './storage';
import { getBackendUrl } from './backend';

export interface PageSpeedScores {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
}

export interface PageSpeedResult {
  state: 'busy' | 'done' | 'error';
  scores: PageSpeedScores;
  metrics: { label: string; value: string }[];
  error?: string;
}

export function pagespeedKey(domain: string, strategy: 'mobile' | 'desktop'): string {
  return `pagespeed:${domain}:${strategy}`;
}

export async function runPageSpeed(domain: string, strategy: 'mobile' | 'desktop'): Promise<void> {
  const storageKey = pagespeedKey(domain, strategy);

  await storageSet(storageKey, {
    state: 'busy',
    scores: { performance: null, accessibility: null, bestPractices: null, seo: null },
    metrics: [],
    error: '',
  });

  try {
    const backendUrl = getBackendUrl();

    let json: Record<string, unknown>;

    const res = await fetch(`${backendUrl}/api/pagespeed?domain=${encodeURIComponent(domain)}&strategy=${strategy}`);
    if (res.status === 429) {
      throw new Error('Kuota PageSpeed habis — set PAGESPEED_API_KEY di Wrangler secret backend, atau coba lagi nanti');
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({})) as { error?: string };
      throw new Error(errBody.error || `Backend balas HTTP ${res.status}`);
    }
    json = (await res.json()) as Record<string, unknown>;

    const j = json as {
      lighthouseResult?: {
        categories?: {
          performance?: { score?: number };
          accessibility?: { score?: number };
          'best-practices'?: { score?: number };
          seo?: { score?: number };
        };
        audits?: Record<string, { displayValue?: string }>;
      };
    };

    const lr = j.lighthouseResult;
    const cats = lr?.categories ?? {};
    const audits = lr?.audits ?? {};

    const scores: PageSpeedScores = {
      performance: cats.performance?.score != null ? Math.round(cats.performance.score * 100) : null,
      accessibility: cats.accessibility?.score != null ? Math.round(cats.accessibility.score * 100) : null,
      bestPractices: cats['best-practices']?.score != null ? Math.round(cats['best-practices'].score * 100) : null,
      seo: cats.seo?.score != null ? Math.round(cats.seo.score * 100) : null,
    };

    const metrics = [
      { label: 'First Contentful Paint (FCP)', value: audits['first-contentful-paint']?.displayValue ?? '—' },
      { label: 'Largest Contentful Paint (LCP)', value: audits['largest-contentful-paint']?.displayValue ?? '—' },
      { label: 'Cumulative Layout Shift (CLS)', value: audits['cumulative-layout-shift']?.displayValue ?? '—' },
      { label: 'Total Blocking Time (TBT)', value: audits['total-blocking-time']?.displayValue ?? '—' },
      { label: 'Speed Index', value: audits['speed-index']?.displayValue ?? '—' },
      { label: 'Time to First Byte (TTFB)', value: audits['server-response-time']?.displayValue ?? '—' },
    ];

    await storageSet(storageKey, {
      state: 'done',
      scores,
      metrics,
    });
  } catch (e) {
    await storageSet(storageKey, {
      state: 'error',
      scores: { performance: null, accessibility: null, bestPractices: null, seo: null },
      metrics: [],
      error: String(e),
    });
  }
}
