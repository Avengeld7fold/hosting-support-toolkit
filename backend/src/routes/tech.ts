import { Hono } from 'hono';
import { validateUrl } from '../middleware/validate';

// GET /api/tech?url= — technology checker akurat ala Wappalyzer. Jalan di
// backend supaya bisa: full HTML (tak dipotong), SEMUA header respon, dan
// Set-Cookie (sinyal TERKUAT: wordpress_/laravel_session/ci_session/PHPSESSID…
// yang tak pernah terbaca fetch browser). Redirect diikuti → halaman final.

const app = new Hono();

type Cat =
  | 'CMS'
  | 'E-commerce'
  | 'Page Builder'
  | 'Framework'
  | 'JavaScript'
  | 'CSS'
  | 'Server'
  | 'Bahasa'
  | 'CDN/Cache';

interface Ctx {
  html: string;
  h: Headers;
  cookies: string; // gabungan Set-Cookie (lowercase)
  gen: string; // isi meta generator
}
interface Tech {
  name: string;
  category: Cat;
  version?: string;
}
// test → string(versi) | true(terdeteksi tanpa versi) | false/undefined(tidak)
interface Rule {
  name: string;
  cat: Cat;
  implies?: string[]; // teknologi yg otomatis ikut (mis. WooCommerce → WordPress)
  test: (c: Ctx) => string | boolean | undefined;
}

// Cari versi dari beberapa sumber; TIDAK ketemu → `true` (tetap dianggap
// terdeteksi, cuma tanpa versi). Rule yang versinya = satu-satunya sinyal
// (mis. Angular ng-version) pakai verOrFalse.
const ver = (re: RegExp, ...src: string[]): string | true => {
  for (const s of src) {
    const m = re.exec(s);
    if (m?.[1] ?? m?.[2]) return (m![1] ?? m![2])!;
  }
  return true;
};
const verOrFalse = (re: RegExp, ...src: string[]): string | false => {
  for (const s of src) {
    const m = re.exec(s);
    if (m?.[1] ?? m?.[2]) return (m![1] ?? m![2])!;
  }
  return false;
};

const RULES: Rule[] = [
  // ---------- CMS ----------
  {
    name: 'WordPress',
    cat: 'CMS',
    test: (c) =>
      /wp-content\/|wp-includes\/|\/wp-json\//i.test(c.html) ||
      /wordpress_|wp-settings-|wp_lang/i.test(c.cookies) ||
      /wordpress/i.test(c.h.get('x-redirect-by') ?? '') ||
      /wp\.me/i.test(c.h.get('link') ?? '')
        ? (verOrFalse(/wordpress\s?([\d.]+)/i, c.gen) || ver(/wp-(?:includes|emoji)[^"']*\?ver=([\d.]+)/i, c.html))
        : false,
  },
  {
    name: 'Joomla',
    cat: 'CMS',
    test: (c) =>
      /\/media\/(?:jui|system|vendor)\/|option=com_|\/administrator\//i.test(c.html) || /joomla/i.test(c.gen)
        ? ver(/joomla!?\s?([\d.]+)/i, c.gen)
        : false,
  },
  {
    name: 'Drupal',
    cat: 'CMS',
    test: (c) =>
      /drupal/i.test(c.h.get('x-generator') ?? '') ||
      /drupal-settings-json|sites\/(?:all|default)\/(?:themes|modules|files)/i.test(c.html) ||
      /x-drupal/i.test([...c.h.keys()].join(' '))
        ? ver(/drupal\s?([\d.]+)/i, c.h.get('x-generator') ?? '', c.gen)
        : false,
  },
  { name: 'Ghost', cat: 'CMS', test: (c) => /ghost/i.test(c.gen) || /content\/images\/.*?ghost/i.test(c.html) },
  { name: 'Wix', cat: 'CMS', test: (c) => /static\.parastorage\.com|wix\.com|X-Wix-/i.test(c.html) || /x-wix/i.test([...c.h.keys()].join(' ')) },
  { name: 'Squarespace', cat: 'CMS', test: (c) => /squarespace\.com|static1\.squarespace|Squarespace/i.test(c.html) },
  { name: 'Blogger', cat: 'CMS', test: (c) => /blogger|blogspot/i.test(c.gen) || /www\.blogger\.com\/static/i.test(c.html) },
  { name: 'TYPO3', cat: 'CMS', test: (c) => /typo3/i.test(c.gen) || /typo3conf\/|typo3temp\//i.test(c.html) },
  { name: 'Webflow', cat: 'CMS', test: (c) => /webflow/i.test(c.gen) || /assets\.website-files\.com|wf-/i.test(c.html) },

  // ---------- E-commerce ----------
  {
    name: 'WooCommerce',
    cat: 'E-commerce',
    implies: ['WordPress'],
    test: (c) => (/woocommerce/i.test(c.html) || /woocommerce_|wp_woocommerce/i.test(c.cookies) ? ver(/woocommerce[^"']*\?ver=([\d.]+)/i, c.html) : false),
  },
  { name: 'Shopify', cat: 'E-commerce', test: (c) => /cdn\.shopify\.com|myshopify\.com/i.test(c.html) || /shopify/i.test(c.h.get('x-shopify-stage') ?? c.h.get('x-shopid') ?? '') || /_shopify_/i.test(c.cookies) },
  { name: 'Magento', cat: 'E-commerce', test: (c) => /x-magento-vary|mage-cache-storage|section_data_ids/i.test(c.cookies) || /Magento_[A-Z]|\/static\/version\d{6,}|\/pub\/static\/(?:frontend|version)|mage\/requirejs|"Magento"/i.test(c.html) },
  { name: 'PrestaShop', cat: 'E-commerce', test: (c) => /prestashop/i.test(c.html) || /prestashop-/i.test(c.cookies) },
  { name: 'OpenCart', cat: 'E-commerce', test: (c) => /route=(?:common|product)|catalog\/view\/theme/i.test(c.html) || /ocsessid/i.test(c.cookies) },
  { name: 'BigCommerce', cat: 'E-commerce', test: (c) => /bigcommerce\.com|stencil-utils/i.test(c.html) },

  // ---------- Page builder ----------
  { name: 'Elementor', cat: 'Page Builder', implies: ['WordPress'], test: (c) => (/elementor/i.test(c.html) ? ver(/elementor[^"']*\?ver=([\d.]+)/i, c.html) : false) },
  { name: 'Divi', cat: 'Page Builder', implies: ['WordPress'], test: (c) => /et_pb_|\/themes\/Divi\//i.test(c.html) },
  { name: 'WPBakery', cat: 'Page Builder', implies: ['WordPress'], test: (c) => /js_composer|vc_row/i.test(c.html) },
  { name: 'Oxygen', cat: 'Page Builder', implies: ['WordPress'], test: (c) => /oxygen-|ct_section/i.test(c.html) },

  // ---------- Framework backend ----------
  { name: 'Laravel', cat: 'Framework', test: (c) => /laravel_session|xsrf-token/i.test(c.cookies) },
  { name: 'CodeIgniter', cat: 'Framework', test: (c) => /ci_session|codeigniter/i.test(c.cookies) || /codeigniter/i.test(c.gen) },
  { name: 'Django', cat: 'Framework', test: (c) => /csrftoken|django/i.test(c.cookies) || /csrfmiddlewaretoken/i.test(c.html) },
  { name: 'Ruby on Rails', cat: 'Framework', test: (c) => /_session_id/i.test(c.cookies) || /csrf-param|data-turbo-track/i.test(c.html) },
  { name: 'ASP.NET', cat: 'Framework', test: (c) => (c.h.get('x-aspnet-version') ? c.h.get('x-aspnet-version')! : /asp\.net_sessionid/i.test(c.cookies) || /__viewstate/i.test(c.html)) },
  { name: 'Symfony', cat: 'Framework', test: (c) => /symfony/i.test(c.cookies) || c.h.has('x-debug-token') },
  { name: 'Express', cat: 'Framework', test: (c) => /^express/i.test(c.h.get('x-powered-by') ?? '') },
  { name: 'Flask', cat: 'Framework', test: (c) => /werkzeug/i.test(c.h.get('server') ?? '') },

  // ---------- JavaScript ----------
  { name: 'Next.js', cat: 'JavaScript', implies: ['React'], test: (c) => (c.h.has('x-nextjs-cache') || /\/_next\/static\/|__NEXT_DATA__/i.test(c.html) ? ver(/"buildId"|next@([\d.]+)/i, c.html) : false) },
  { name: 'Nuxt', cat: 'JavaScript', implies: ['Vue.js'], test: (c) => /\/_nuxt\/|__NUXT__|window\.__nuxt/i.test(c.html) },
  { name: 'React', cat: 'JavaScript', test: (c) => /data-reactroot|react-dom(?:\.production)?(?:\.min)?\.js|_reactListening|react\.(?:production|development)/i.test(c.html) },
  { name: 'Vue.js', cat: 'JavaScript', test: (c) => (/data-v-[0-9a-f]{6,}|__vue__|vue(?:\.runtime)?(?:\.global)?(?:\.prod)?\.min\.js/i.test(c.html) ? ver(/vue@([\d.]+)/i, c.html) : false) },
  { name: 'Angular', cat: 'JavaScript', test: (c) => verOrFalse(/ng-version=["']([\d.]+)["']/i, c.html) },
  { name: 'Svelte', cat: 'JavaScript', test: (c) => /svelte-[0-9a-z]{5,}|_app\/immutable\/|__svelte/i.test(c.html) },
  { name: 'jQuery', cat: 'JavaScript', test: (c) => (/jquery[-.]/i.test(c.html) ? ver(/jquery[-.]([\d.]+)(?:\.min)?\.js/i, c.html) : false) },
  { name: 'Alpine.js', cat: 'JavaScript', test: (c) => /alpinejs|x-data=["']|cdn\.jsdelivr\.net\/npm\/alpinejs/i.test(c.html) },
  { name: 'GSAP', cat: 'JavaScript', test: (c) => /gsap(?:\.min)?\.js|TweenMax/i.test(c.html) },

  // ---------- Static site generator (dari meta generator, kategori tepat) ----------
  { name: 'Astro', cat: 'Framework', test: (c) => (/astro/i.test(c.gen) ? ver(/astro\s?v?([\d.]+)/i, c.gen) : false) },
  { name: 'VitePress', cat: 'Framework', implies: ['Vue.js'], test: (c) => (/vitepress/i.test(c.gen) ? ver(/vitepress\s?v?([\d.]+)/i, c.gen) : false) },
  { name: 'Gatsby', cat: 'Framework', implies: ['React'], test: (c) => /gatsby/i.test(c.gen) || /___gatsby|gatsby-/i.test(c.html) },
  { name: 'Docusaurus', cat: 'Framework', implies: ['React'], test: (c) => (/docusaurus/i.test(c.gen) ? ver(/docusaurus\s?v?([\d.]+)/i, c.gen) : false) },
  { name: 'Hugo', cat: 'Framework', test: (c) => (/hugo/i.test(c.gen) ? ver(/hugo\s?([\d.]+)/i, c.gen) : false) },
  { name: 'Jekyll', cat: 'Framework', test: (c) => (/jekyll/i.test(c.gen) ? ver(/jekyll\s?v?([\d.]+)/i, c.gen) : false) },
  { name: 'Eleventy', cat: 'Framework', test: (c) => /eleventy/i.test(c.gen) },
  { name: 'Hexo', cat: 'Framework', test: (c) => (/hexo/i.test(c.gen) ? ver(/hexo\s?v?([\d.]+)/i, c.gen) : false) },

  // ---------- CSS ----------
  { name: 'Bootstrap', cat: 'CSS', test: (c) => (/bootstrap(?:\.min)?\.(?:css|js)|bootstrap@[\d.]/i.test(c.html) ? ver(/bootstrap@([\d.]+)|bootstrap[-.]([\d.]+)(?:\.min)?\.(?:css|js)/i, c.html) : false) },
  { name: 'Tailwind CSS', cat: 'CSS', test: (c) => /cdn\.tailwindcss\.com|tailwind(?:\.min)?\.css/i.test(c.html) },
  { name: 'Font Awesome', cat: 'CSS', test: (c) => /font-?awesome|fa-solid|fontawesome/i.test(c.html) },
  { name: 'Bulma', cat: 'CSS', test: (c) => /bulma(?:\.min)?\.css/i.test(c.html) },

  // ---------- Server / bahasa / CDN (header) ----------
  { name: 'LiteSpeed', cat: 'Server', test: (c) => /litespeed/i.test(c.h.get('server') ?? '') || c.h.has('x-turbo-charged-by') },
  { name: 'Apache', cat: 'Server', test: (c) => (/apache/i.test(c.h.get('server') ?? '') ? ver(/apache\/([\d.]+)/i, c.h.get('server') ?? '') : false) },
  { name: 'nginx', cat: 'Server', test: (c) => (/nginx/i.test(c.h.get('server') ?? '') ? ver(/nginx\/([\d.]+)/i, c.h.get('server') ?? '') : false) },
  { name: 'Microsoft IIS', cat: 'Server', test: (c) => (/iis|microsoft-httpapi/i.test(c.h.get('server') ?? '') ? ver(/iis\/([\d.]+)/i, c.h.get('server') ?? '') : false) },
  { name: 'PHP', cat: 'Bahasa', test: (c) => verOrFalse(/php\/?([\d.]+)/i, c.h.get('x-powered-by') ?? '') || /php/i.test(c.h.get('x-powered-by') ?? '') || /phpsessid/i.test(c.cookies) },
  { name: 'Cloudflare', cat: 'CDN/Cache', test: (c) => c.h.has('cf-ray') },
  { name: 'LiteSpeed Cache', cat: 'CDN/Cache', test: (c) => c.h.has('x-litespeed-cache') },
  { name: 'Varnish', cat: 'CDN/Cache', test: (c) => /varnish/i.test(c.h.get('via') ?? '') || c.h.has('x-varnish') },
  { name: 'Sucuri', cat: 'CDN/Cache', test: (c) => /sucuri/i.test(c.h.get('server') ?? c.h.get('x-sucuri-id') ?? '') || c.h.has('x-sucuri-id') },
];

app.get('/', async (c) => {
  const u = validateUrl(c);
  if (u instanceof Response) return u;

  let res: Response;
  try {
    res = await fetch(u.toString(), {
      redirect: 'follow',
      signal: AbortSignal.timeout(9000),
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
        accept: 'text/html,application/xhtml+xml',
      },
    });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }

  let html = '';
  try {
    html = (await res.text()).slice(0, 400_000);
  } catch {
    // body tak terbaca — masih bisa deteksi dari header
  }
  const setCookies = (typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []).join('; ');
  const cookies = `${setCookies}; ${res.headers.get('set-cookie') ?? ''}`.toLowerCase();
  const gen =
    /<meta[^>]+name=["']generator["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1] ??
    /<meta[^>]+content=["']([^"']+)["'][^>]*name=["']generator["']/i.exec(html)?.[1] ??
    '';

  const ctx: Ctx = { html, h: res.headers, cookies, gen };
  const found = new Map<string, Tech>();
  const impliedBy = new Map<string, Rule>();
  for (const r of RULES) {
    const out = r.test(ctx);
    if (!out) continue;
    found.set(r.name, { name: r.name, category: r.cat, version: typeof out === 'string' ? out : undefined });
    if (r.implies) for (const imp of r.implies) impliedBy.set(imp, r);
  }
  // Tambah teknologi tersirat (mis. WooCommerce → WordPress) bila belum terdeteksi
  for (const [name, byRule] of impliedBy) {
    if (found.has(name)) continue;
    const def = RULES.find((r) => r.name === name);
    if (def) found.set(name, { name, category: def.cat });
    void byRule;
  }

  // Generator sisa yg tak match rule apa pun (CMS eksotis) — tambahkan apa adanya
  const genName = gen.split(/\s/)[0];
  if (gen && genName && !found.has(genName) && ![...found.values()].some((t) => t.category === 'CMS' || t.category === 'Framework')) {
    found.set(genName, { name: genName, category: 'CMS', version: /([\d.]+)/.exec(gen)?.[1] });
  }

  const order: Cat[] = ['CMS', 'E-commerce', 'Page Builder', 'Framework', 'JavaScript', 'CSS', 'Server', 'Bahasa', 'CDN/Cache'];
  const technologies = [...found.values()].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  return c.json({ ok: true, finalUrl: res.url, technologies });
});

export default app;
