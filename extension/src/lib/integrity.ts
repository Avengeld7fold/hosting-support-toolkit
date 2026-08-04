// Integritas kode: bandingkan file terpasang di server dengan SOURCE RESMI
// framework → temukan file yang di-tamper/di-hapus malware ATAU di-edit rusak,
// termasuk kasus yang tak merusak pasangan kurung (mis. body fungsi dihapus
// beserta {} → kurung tetap seimbang, cek struktur & log lolos, tapi diff vs
// source langsung ketahuan). Uji nyata CI3: system/core/Config.php system_url().
//
// Semua sumber CORS-open (extension fetch langsung): api.wordpress.org/core/
// checksums (MD5 per-file), raw.githubusercontent.com (CI/Laravel by-version).

import { md5 } from './md5';

export type ReadFn = (relPath: string) => Promise<string | null>;

export type Framework = 'wordpress' | 'codeigniter3' | 'codeigniter4' | 'laravel' | 'magento2';

export interface StackInfo {
  framework: Framework | null;
  version: string | null;
}

export interface IntegrityFinding {
  file: string; // path relatif docroot
  kind: 'tampered' | 'deleted' | 'modified';
  summary: string;
  missingLines: string[]; // baris ADA di source resmi tapi HILANG di server (kode dihapus)
  injectedLines: string[]; // baris ADA di server tapi TIDAK di source (kode disisipkan)
  firstMissingAt?: number; // perkiraan nomor baris server tempat kode mulai hilang
  serverRaw?: string; // isi server (untuk suspect_files)
}

// ---------------- Line diff (LCS) ----------------

/** Diff baris server vs canonical. `missing` = baris canonical yang tak ada di
 * server (kode terhapus). `injected` = baris server yang tak ada di canonical
 * (kode disisipkan / diubah). Perbandingan setelah normalisasi CR + trim-kanan. */
export function diffLines(
  serverText: string,
  canonicalText: string,
): { missing: { line: number; text: string }[]; injected: { line: number; text: string }[]; identical: boolean } {
  const norm = (s: string) => s.replace(/\r/g, '').replace(/[ \t]+$/gm, '');
  const A = norm(canonicalText).split('\n'); // canonical
  const B = norm(serverText).split('\n'); // server
  const n = A.length;
  const m = B.length;
  // LCS DP (dibatasi ukuran wajar file core)
  if (n > 4000 || m > 4000) {
    return { missing: [], injected: [], identical: norm(serverText) === norm(canonicalText) };
  }
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const missing: { line: number; text: string }[] = [];
  const injected: { line: number; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      if (A[i].trim()) missing.push({ line: i + 1, text: A[i] });
      i++;
    } else {
      if (B[j].trim()) injected.push({ line: j + 1, text: B[j] });
      j++;
    }
  }
  while (i < n) {
    if (A[i].trim()) missing.push({ line: i + 1, text: A[i] });
    i++;
  }
  while (j < m) {
    if (B[j].trim()) injected.push({ line: j + 1, text: B[j] });
    j++;
  }
  return { missing, injected, identical: missing.length === 0 && injected.length === 0 };
}

// ---------------- Deteksi stack + versi ----------------

export async function detectStack(read: ReadFn): Promise<StackInfo> {
  // WordPress
  const wpVer = await read('wp-includes/version.php');
  if (wpVer) {
    const v = /\$wp_version\s*=\s*'([^']+)'/.exec(wpVer)?.[1] ?? null;
    return { framework: 'wordpress', version: v };
  }
  // CodeIgniter 3 (system/core/CodeIgniter.php) atau 4 (system/CodeIgniter.php).
  // CI 3.1+ pakai `const CI_VERSION = '3.1.10';`, 3.0 pakai `define('CI_VERSION','..')`
  // — cocokkan keduanya.
  const CI_VER = /CI_VERSION\b[^'"]*['"]([0-9][^'"]*)['"]/;
  const ci3 = await read('system/core/CodeIgniter.php');
  if (ci3) {
    return { framework: 'codeigniter3', version: CI_VER.exec(ci3)?.[1] ?? null };
  }
  const ci4 = await read('system/CodeIgniter.php');
  if (ci4) {
    return { framework: 'codeigniter4', version: CI_VER.exec(ci4)?.[1] ?? null };
  }
  // Magento 2 — versi dari composer.json/lock (magento/product-community-edition)
  // atau composer.json milik framework-nya. Dicek SEBELUM Laravel karena
  // Magento juga punya composer.lock yang bisa menyesatkan.
  const magentoMarker = await read('app/etc/di.xml');
  if (magentoMarker) {
    const cj = (await read('composer.json')) ?? '';
    const cl = (await read('composer.lock')) ?? '';
    const fw = (await read('vendor/magento/framework/composer.json')) ?? '';
    const v =
      /magento\/product-(?:community|enterprise)-edition["']?\s*:\s*["']?v?([0-9]+\.[0-9]+\.[0-9]+)/i.exec(cj + cl)?.[1] ??
      /"version"\s*:\s*"v?([0-9]+\.[0-9]+\.[0-9]+)/i.exec(fw)?.[1] ??
      null;
    return { framework: 'magento2', version: v };
  }

  // Laravel — versi dari composer.lock (laravel/framework) atau Application.php
  const lock = await read('composer.lock');
  if (lock && /laravel\/framework/.test(lock)) {
    const v = /"name":\s*"laravel\/framework",\s*"version":\s*"v?([^"]+)"/.exec(lock)?.[1] ?? null;
    return { framework: 'laravel', version: v };
  }
  const app = await read('vendor/laravel/framework/src/Illuminate/Foundation/Application.php');
  if (app) {
    const v = /VERSION\s*=\s*'([^']+)'/.exec(app)?.[1] ?? null;
    return { framework: 'laravel', version: v };
  }
  return { framework: null, version: null };
}

// ---------------- URL canonical + filter file "core" ----------------

/** true = file itu milik framework (punya source resmi utk dibanding). */
export function isCoreFile(fw: Framework, rel: string): boolean {
  if (fw === 'wordpress') return !/^wp-content\//i.test(rel) && /\.php$/i.test(rel);
  if (fw === 'codeigniter3' || fw === 'codeigniter4') return /^system\//i.test(rel);
  if (fw === 'laravel') return /^vendor\/laravel\/framework\/src\//i.test(rel);
  // Magento: kode inti ada di vendor/magento/** dan beberapa entry point root.
  // pub/static & generated/ SENGAJA tidak dihitung inti — isinya hasil build,
  // tak ada padanannya di repo (dibanding di sana = false positive massal).
  if (fw === 'magento2') {
    return /^vendor\/magento\/[^/]+\//i.test(rel) || /^(index\.php|pub\/index\.php|app\/etc\/di\.xml|app\/bootstrap\.php)$/i.test(rel);
  }
  return false;
}

function canonicalUrl(fw: Framework, version: string, rel: string): string | null {
  const raw = 'https://raw.githubusercontent.com';
  if (fw === 'wordpress') return `${raw}/WordPress/WordPress/${version}/${rel}`;
  if (fw === 'codeigniter3') return `${raw}/bcit-ci/CodeIgniter/${version}/${rel}`;
  if (fw === 'codeigniter4') return `${raw}/codeigniter4/framework/v${version.replace(/^v/, '')}/${rel}`;
  if (fw === 'magento2') {
    // Repo magento2 memetakan vendor/magento/<paket>/... ke lokasi sumbernya;
    // yang paling andal & sering jadi sasaran injeksi: framework + module.
    const inner = rel
      .replace(/^vendor\/magento\/framework\//, 'lib/internal/Magento/Framework/')
      .replace(/^vendor\/magento\/module-([a-z0-9-]+)\//i, (_m, mod: string) =>
        `app/code/Magento/${String(mod).replace(/(^|-)([a-z])/g, (_x, _d, c: string) => c.toUpperCase())}/`,
      );
    return `${raw}/magento/magento2/${version.replace(/^v/, '')}/${inner}`;
  }
  if (fw === 'laravel') {
    const inner = rel.replace(/^vendor\/laravel\/framework\//, '');
    return `${raw}/laravel/framework/v${version.replace(/^v/, '')}/${inner}`;
  }
  return null;
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

interface WpChecksums {
  checksums?: Record<string, string> | Record<string, Record<string, string>>;
}

/** MD5 resmi WordPress per-file (butuh versi tepat). null bila gagal. */
async function wpChecksumMap(version: string): Promise<Record<string, string> | null> {
  try {
    const r = await fetch(`https://api.wordpress.org/core/checksums/1.0/?version=${encodeURIComponent(version)}&locale=en_US`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as WpChecksums;
    const c = j.checksums;
    if (!c) return null;
    // beberapa balasan nesting per-locale; ambil map datar file→md5
    const flat = (typeof Object.values(c)[0] === 'object' ? Object.values(c)[0] : c) as Record<string, string>;
    return flat;
  } catch {
    return null;
  }
}

// ---------------- Orkestrasi integrity ----------------

/**
 * Cek integritas file KANDIDAT (dari recent + execution-chain) terhadap source
 * resmi. Bounded: hanya file core, maks `limit` fetch. Kembalikan temuan file
 * yang beda (tamper/deleted) + baris yang hilang untuk restore.
 */
export async function integrityCheck(
  stack: StackInfo,
  read: ReadFn,
  candidates: string[],
  onStep?: (m: string) => void,
  limit = 14,
): Promise<IntegrityFinding[]> {
  const fw = stack.framework;
  if (!fw || !stack.version) return [];
  const core = [...new Set(candidates)].filter((c) => isCoreFile(fw, c)).slice(0, limit);
  if (!core.length) return [];

  onStep?.(`🔗 Cek integritas ${core.length} file inti ${fw} vs source resmi…`);

  // WordPress: pakai checksum resmi utk menyaring cepat file yang berubah
  let wpMap: Record<string, string> | null = null;
  if (fw === 'wordpress') wpMap = await wpChecksumMap(stack.version);

  const findings: IntegrityFinding[] = [];
  await Promise.all(
    core.map(async (rel) => {
      const server = await read(rel);
      if (server === null) {
        // Ada di daftar core tapi tak terbaca — bisa jadi DIHAPUS
        if (fw === 'wordpress' && wpMap && wpMap[rel]) {
          findings.push({ file: rel, kind: 'deleted', summary: `File inti WordPress "${rel}" HILANG dari server (ada di rilis resmi ${stack.version})`, missingLines: [], injectedLines: [] });
        }
        return;
      }
      // Saring cepat dgn checksum WP; kalau cocok resmi → bersih, skip diff
      if (fw === 'wordpress' && wpMap) {
        const expected = wpMap[rel];
        if (expected && md5(server) === expected) return; // identik resmi
        if (!expected) return; // bukan file yang dilacak checksum (mis. lokal) — lewati
      }
      const url = canonicalUrl(fw, stack.version!, rel);
      if (!url) return;
      const canonical = await fetchText(url);
      if (canonical === null) return; // tak bisa ambil source → jangan klaim
      const d = diffLines(server, canonical);
      if (d.identical) return;
      const kind: IntegrityFinding['kind'] = d.injected.length > d.missing.length ? 'tampered' : 'modified';
      findings.push({
        file: rel,
        kind,
        summary:
          `${rel} BEDA dari source resmi ${fw} ${stack.version}: ` +
          `${d.missing.length} baris hilang${d.injected.length ? `, ${d.injected.length} baris asing` : ''}` +
          (d.injected.length > d.missing.length ? ' — indikasi INJEKSI kode (malware?)' : ' — indikasi kode dihapus/rusak'),
        missingLines: d.missing.slice(0, 40).map((x) => x.text),
        injectedLines: d.injected.slice(0, 20).map((x) => x.text),
        firstMissingAt: d.missing[0]?.line,
        serverRaw: server,
      });
    }),
  );
  return findings;
}
