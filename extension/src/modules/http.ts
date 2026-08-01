import { getBackendUrl } from '../lib/backend';
import type { HttpDetail, ModuleResult, RedirectTrace } from '../types';

const INTERESTING_HEADERS = [
  'server',
  'x-powered-by',
  'content-type',
  'cf-ray',
  'x-litespeed-cache',
  'x-cache',
  'via',
  'x-turbo-charged-by',
  'x-generator',
];

// Header keamanan yang dinilai pass/fail di kartu
const SECURITY_HEADERS = [
  'strict-transport-security',
  'x-frame-options',
  'x-content-type-options',
  'content-security-policy',
  'referrer-policy',
  'permissions-policy',
];

/** Halaman khas hosting (suspended/maintenance/default) — sinyal kuat utk support. */
function detectPageSignature(html: string): string | null {
  if (!html) return null;
  if (/account.{0,20}(has been|is).{0,20}suspended/i.test(html)) return 'Halaman SUSPENDED — akun hosting disuspen';
  if (/briefly unavailable for scheduled maintenance/i.test(html)) return 'WordPress maintenance mode (.maintenance tertinggal?)';
  if (/coming soon|under construction/i.test(html) && /seedprod|under-construction|coming-soon/i.test(html))
    return 'Plugin Coming Soon/Maintenance aktif';
  if (/web server is functioning normally|cpanel, inc|default web site page/i.test(html))
    return 'Halaman DEFAULT server (domain belum diarahkan ke akun/docroot benar)';
  if (/<title>\s*index of \//i.test(html)) return 'Directory listing (tidak ada index.html/index.php)';
  if (/error establishing a database connection/i.test(html)) return 'WordPress: Error establishing a database connection';
  return null;
}

/** Redirect chain via backend /api/trace (browser sembunyikan Location). */
async function traceRedirects(base: string, url: string): Promise<RedirectTrace | null> {
  try {
    const res = await fetch(`${base}/api/trace?url=${encodeURIComponent(url)}`, { cache: 'no-store' });
    const j = (await res.json().catch(() => null)) as RedirectTrace | null;
    return j && Array.isArray(j.hops) ? j : null;
  } catch {
    return null;
  }
}

/** Technology checker OTORITATIF via backend /api/tech — akurat karena bisa
 * baca Set-Cookie + semua header + full HTML. null → pakai deteksi client. */
async function fetchTech(base: string, url: string): Promise<Tech[] | null> {
  try {
    const res = await fetch(`${base}/api/tech?url=${encodeURIComponent(url)}`, { cache: 'no-store' });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; technologies?: Tech[] } | null;
    return j?.ok && Array.isArray(j.technologies) ? j.technologies : null;
  } catch {
    return null;
  }
}

// Technology checker ala Wappalyzer — deteksi dari HTML + header respon.
// Sinyal terkuat menang; versi diambil bila ketahuan (generator/?ver=/path CDN).
export interface Tech {
  name: string;
  version?: string;
  category: 'CMS' | 'E-commerce' | 'Page Builder' | 'Framework' | 'JavaScript' | 'CSS' | 'Server' | 'Bahasa' | 'CDN/Cache';
}

function detectTechnologies(html: string, headers: Headers): Tech[] {
  const t: Tech[] = [];
  const add = (name: Tech['name'], category: Tech['category'], version?: string | null) => {
    if (!t.some((x) => x.name === name)) t.push({ name, category, version: version || undefined });
  };
  const m = (re: RegExp) => re.exec(html)?.[1] ?? null;
  const generator =
    m(/<meta[^>]+name=["']generator["'][^>]*content=["']([^"']+)["']/i) ??
    m(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']generator["']/i);

  // --- CMS ---
  if (/wp-content|wp-includes|\/wp-json\//i.test(html))
    add('WordPress', 'CMS', /wordpress\s?([\d.]+)/i.exec(generator ?? '')?.[1] ?? m(/wp-emoji-release\.min\.js\?ver=([\d.]+)/i));
  if (/\/media\/jui\/|joomla/i.test(html)) add('Joomla', 'CMS', /joomla!?\s?([\d.]+)/i.exec(generator ?? '')?.[1]);
  if (/drupal-settings-json|sites\/default\/files/i.test(html) || headers.get('x-generator')?.toLowerCase().includes('drupal'))
    add('Drupal', 'CMS', /drupal\s?([\d.]+)/i.exec(headers.get('x-generator') ?? generator ?? '')?.[1]);
  if (/ghost\.(?:io|min)|<meta[^>]+content=["']Ghost/i.test(html)) add('Ghost', 'CMS');
  if (/static\.parastorage\.com/i.test(html)) add('Wix', 'CMS');
  if (/squarespace\.com|static1\.squarespace/i.test(html)) add('Squarespace', 'CMS');
  if (generator && t.length === 0) add(generator.split(/\s/)[0], 'CMS', /([\d.]+)/.exec(generator)?.[1]);

  // --- E-commerce ---
  if (/cdn\.shopify\.com|myshopify\.com/i.test(html)) add('Shopify', 'E-commerce');
  if (/\/static\/version\d|mage-|Magento_/i.test(html)) add('Magento', 'E-commerce');
  if (/woocommerce/i.test(html)) add('WooCommerce', 'E-commerce', m(/woocommerce[^"']*\?ver=([\d.]+)/i));
  if (/prestashop/i.test(html)) add('PrestaShop', 'E-commerce');
  if (/route=common|catalog\/view\/theme/i.test(html)) add('OpenCart', 'E-commerce');

  // --- Page builder ---
  if (/elementor/i.test(html)) add('Elementor', 'Page Builder', m(/elementor[^"']*\?ver=([\d.]+)/i));
  if (/et_pb_|\/Divi\//i.test(html)) add('Divi', 'Page Builder');
  if (/wp-content\/plugins\/js_composer/i.test(html)) add('WPBakery', 'Page Builder');

  // --- Framework backend ---
  if (/livewire|<meta[^>]+name=["']csrf-token/i.test(html)) add('Laravel', 'Framework');
  if (/ci_session|codeigniter/i.test(html)) add('CodeIgniter', 'Framework');
  if (/csrfmiddlewaretoken/i.test(html)) add('Django', 'Framework');
  if (/<meta[^>]+name=["']csrf-param/i.test(html) || /data-turbo-track/i.test(html)) add('Ruby on Rails', 'Framework');
  if (/__VIEWSTATE/i.test(html) || headers.get('x-aspnet-version')) add('ASP.NET', 'Framework', headers.get('x-aspnet-version'));
  if (/^express$/i.test(headers.get('x-powered-by') ?? '')) add('Express', 'Framework');

  // --- JavaScript framework / library ---
  if (/\/_next\/static\/|__NEXT_DATA__/i.test(html)) add('Next.js', 'JavaScript');
  if (/\/_nuxt\/|__NUXT__/i.test(html)) add('Nuxt', 'JavaScript');
  if (/data-reactroot|react(?:-dom)?(?:\.production)?\.min\.js|__NEXT_DATA__/i.test(html)) add('React', 'JavaScript');
  if (/data-v-app|vue(?:\.runtime)?(?:\.global)?(?:\.prod)?\.min?\.js|__vue__/i.test(html)) add('Vue.js', 'JavaScript');
  const ng = m(/ng-version=["']([\d.]+)["']/i);
  if (ng) add('Angular', 'JavaScript', ng);
  if (/svelte/i.test(html) && /_app\/immutable|svelte-/i.test(html)) add('Svelte', 'JavaScript');
  const jq = m(/jquery[-.]?([\d.]+)?(?:\.min)?\.js/i);
  if (/jquery/i.test(html)) add('jQuery', 'JavaScript', jq);
  if (/alpinejs|x-data=/i.test(html)) add('Alpine.js', 'JavaScript');

  // --- CSS ---
  if (/bootstrap(?:\.min)?\.(?:css|js)|bootstrap@([\d.]+)/i.test(html))
    add('Bootstrap', 'CSS', m(/bootstrap@([\d.]+)/i) ?? m(/bootstrap[-.]([\d.]+)(?:\.min)?\.(?:css|js)/i));
  if (/tailwind(?:\.min)?\.css|cdn\.tailwindcss\.com/i.test(html)) add('Tailwind CSS', 'CSS');
  if (/font-?awesome/i.test(html)) add('Font Awesome', 'CSS');

  // --- Server / bahasa / CDN (header) ---
  const server = headers.get('server') ?? '';
  if (/litespeed/i.test(server) || headers.get('x-turbo-charged-by')) add('LiteSpeed', 'Server');
  else if (/apache/i.test(server)) add('Apache', 'Server', /apache\/([\d.]+)/i.exec(server)?.[1]);
  else if (/nginx/i.test(server)) add('nginx', 'Server', /nginx\/([\d.]+)/i.exec(server)?.[1]);
  const php = /php\/?([\d.]+)/i.exec(headers.get('x-powered-by') ?? '')?.[1];
  if (php) add('PHP', 'Bahasa', php);
  if (headers.get('cf-ray')) add('Cloudflare', 'CDN/Cache');
  if (headers.get('x-litespeed-cache')) add('LiteSpeed Cache', 'CDN/Cache', headers.get('x-litespeed-cache'));
  if (/x-cache/i.test([...headers.keys()].join(' ')) && /varnish/i.test(headers.get('via') ?? '')) add('Varnish', 'CDN/Cache');

  return t;
}

async function probe(url: string): Promise<{ res: Response; timeMs: number }> {
  const t0 = performance.now();
  const res = await fetch(url, { redirect: 'follow', cache: 'no-store', credentials: 'omit' });
  return { res, timeMs: Math.round(performance.now() - t0) };
}

async function exists(url: string): Promise<boolean | null> {
  try {
    const res = await fetch(url, { redirect: 'follow', cache: 'no-store', credentials: 'omit' });
    return res.ok;
  } catch {
    return null;
  }
}

export async function runHttp(domain: string): Promise<ModuleResult<HttpDetail>> {
  let probed: { res: Response; timeMs: number } | null = null;
  let usedUrl = `https://${domain}/`;
  let firstError = '';

  try {
    probed = await probe(usedUrl);
  } catch (e) {
    firstError = String(e);
    usedUrl = `http://${domain}/`;
    try {
      probed = await probe(usedUrl);
    } catch {
      probed = null;
    }
  }

  if (!probed) {
    return {
      moduleId: 'http',
      status: 'error',
      summary: 'Tidak bisa connect via HTTPS maupun HTTP',
      error: firstError,
    };
  }

  const { res, timeMs } = probed;
  const headers: Record<string, string> = {};
  for (const name of INTERESTING_HEADERS) {
    const v = res.headers.get(name);
    if (v) headers[name] = v;
  }

  let html = '';
  try {
    if ((res.headers.get('content-type') ?? '').includes('text/html')) {
      html = (await res.text()).slice(0, 200_000);
    }
  } catch {
    // body tidak terbaca — tidak fatal
  }

  const base = getBackendUrl();
  const [robotsTxt, sitemap, trace, backendTech] = await Promise.all([
    exists(`https://${domain}/robots.txt`),
    exists(`https://${domain}/sitemap.xml`),
    traceRedirects(base, `http://${domain}/`),
    fetchTech(base, `https://${domain}/`),
  ]);

  // Backend akurat (cookie + full HTML) diutamakan; tanpa backend → deteksi client
  const technologies = backendTech && backendTech.length ? backendTech : detectTechnologies(html, res.headers);
  const cmsTech = technologies.find((x: Tech) => x.category === 'CMS') ?? technologies.find((x: Tech) => x.category === 'E-commerce');
  const cms = cmsTech?.name ?? null;
  const cmsVersion = cmsTech?.version ?? null;
  const wpTheme = cms === 'WordPress' ? (/\/wp-content\/themes\/([a-z0-9_-]+)\//i.exec(html)?.[1] ?? null) : null;
  // Mixed content hanya relevan bila halaman final HTTPS
  const mixedContentCount = res.url.startsWith('https://')
    ? (html.match(/(?:src|href)=["']http:\/\//gi) ?? []).length
    : null;
  const contentLength = Number(res.headers.get('content-length') ?? '') || null;

  const detail: HttpDetail = {
    url: usedUrl,
    status: res.status,
    statusText: res.statusText,
    finalUrl: res.url,
    redirected: res.redirected,
    timeMs,
    headers,
    cms,
    robotsTxt,
    sitemap,
    technologies,
    trace,
    pageSignature: detectPageSignature(html),
    securityHeaders: SECURITY_HEADERS.map((name) => ({ name, value: res.headers.get(name) })),
    contentEncoding: res.headers.get('content-encoding'),
    cacheControl: res.headers.get('cache-control'),
    bodyBytes: contentLength ?? (html ? new TextEncoder().encode(html).length : null),
    cmsVersion,
    wpTheme,
    mixedContentCount,
  };

  let status: 'ok' | 'warn' | 'error' = res.status >= 500 ? 'error' : res.status >= 400 ? 'warn' : 'ok';
  if (detail.pageSignature && status === 'ok') status = 'warn'; // 200 tapi isinya suspended/maintenance
  if (detail.trace?.loop) status = 'error';
  return {
    moduleId: 'http',
    status,
    detail,
    summary: detail.trace?.loop
      ? 'REDIRECT LOOP terdeteksi — cek .htaccess / SSL mode Cloudflare'
      : `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} • ${timeMs} ms${detail.cms ? ` • ${detail.cms}` : ''}${detail.pageSignature ? ' • halaman khusus terdeteksi' : ''}`,
  };
}
