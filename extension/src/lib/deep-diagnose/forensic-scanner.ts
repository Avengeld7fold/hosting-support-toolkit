import type { CpanelSession } from '../../types';
import type { DiagnoseDeps, RecentFile } from './common';
import { safeResolve } from './common';

const FORENSIC_SKIP = /^(node_modules|vendor|cache|tmp|temp|uploads?|media|images?|img|assets|dist|build|backups?|__MACOSX|\.git|\.svn|logs?)$/i;
const CODE_FILE = /\.(php|phtml|inc|js|mjs|cjs|json|html?|xml|ya?ml)$/i;
const HIDDEN_CODE = /(^|\/)(\.htaccess|\.env|\.user\.ini|wp-config\.php)$/i;

interface FileItem { file?: string; type?: string; nicemode?: string; mtime?: number | string }

export async function huntRecentFiles(
  deps: DiagnoseDeps, s: CpanelSession, docroot: string,
): Promise<{ recent: RecentFile[]; cluster: RecentFile[] }> {
  const found: RecentFile[] = [];
  let queue: string[] = [''];
  let budget = 26;

  for (let depth = 0; depth <= 4 && queue.length && budget > 0; depth++) {
    const level = queue.slice(0, budget);
    budget -= level.length;
    queue = [];
    const listed = await Promise.all(
      level.map(async (rel) => {
        const full = rel ? safeResolve(docroot, rel) : docroot;
        if (!full) return { rel, items: [] as FileItem[] };
        try {
          const d = await deps.uapi<FileItem[]>(s, 'Fileman', 'list_files', { dir: full, include_mime: '0' });
          return { rel, items: Array.isArray(d) ? d : [] };
        } catch { return { rel, items: [] as FileItem[] }; }
      }),
    );
    for (const { rel, items } of listed) {
      for (const f of items) {
        const name = f.file ?? '';
        if (!name) continue;
        const childRel = rel ? `${rel}/${name}` : name;
        if (f.type === 'dir') {
          if (!FORENSIC_SKIP.test(name)) queue.push(childRel);
        } else if (CODE_FILE.test(name) || HIDDEN_CODE.test(name)) {
          found.push({ file: childRel, mtime: Number(f.mtime ?? 0) });
        }
      }
    }
  }
  const recent = found.sort((a, b) => b.mtime - a.mtime).slice(0, 20);
  const top = recent[0]?.mtime ?? 0;
  const cluster = recent.filter((r) => top - r.mtime <= 300);
  return { recent, cluster: cluster.length >= 4 ? cluster : [] };
}

// ---------------- Perburuan backdoor di folder yang "seharusnya tak berisi kode" ----------------

/** Folder unggahan/aset: isinya HARUS media, bukan skrip. Satu file .php di
 *  sini = hampir pasti backdoor. Berlaku lintas CMS (Magento pub/media,
 *  WordPress wp-content/uploads, dst). */
const UPLOAD_DIRS = [
  'pub/media', 'media', 'wp-content/uploads', 'uploads', 'upload',
  'images', 'img', 'files', 'assets', 'storage/app/public', 'tmp',
];
/** Ekstensi yang BISA DIEKSEKUSI server — tak ada alasan berada di folder unggahan. */
const EXECUTABLE = /\.(php\d?|phtml|phar|pht|shtml|cgi|pl|py|so)$/i;
/** Folder dependency: dibekukan saat deploy. Berubah belakangan = tanda tamper. */
const VENDOR_DIRS = ['vendor', 'node_modules', 'lib/internal'];

export interface BackdoorFinding {
  file: string;
  reason: string;
  mtime: number;
}

/**
 * Cari indikator injeksi di tempat yang TIDAK dijangkau huntRecentFiles
 * (sengaja dilewati di sana karena isinya ribuan file aset).
 *
 * Dua sinyal berkekuatan tinggi, keduanya lintas-CMS:
 *  1. File executable (.php/.phtml/.phar) di dalam folder unggahan/media —
 *     tak ada alasan sah; ini pola webshell paling umum.
 *  2. File di dalam vendor/ yang mtime-nya jauh lebih baru dari tetangganya —
 *     dependency dibekukan saat deploy, perubahan setelahnya = tamper.
 */
export async function huntBackdoors(
  deps: DiagnoseDeps, s: CpanelSession, docroot: string,
): Promise<BackdoorFinding[]> {
  const out: BackdoorFinding[] = [];
  const list = async (rel: string): Promise<FileItem[]> => {
    const full = rel ? safeResolve(docroot, rel) : docroot;
    if (!full) return [];
    try {
      const d = await deps.uapi<FileItem[]>(s, 'Fileman', 'list_files', { dir: full, include_mime: '0' });
      return Array.isArray(d) ? d : [];
    } catch { return []; }
  };

  // (1) Executable di folder unggahan — telusuri sampai 2 level ke dalam
  for (const base of UPLOAD_DIRS) {
    if (out.length >= 25) break;
    const lvl1 = await list(base);
    if (lvl1.length === 0) continue;
    const sub: string[] = [];
    for (const f of lvl1) {
      const name = f.file ?? '';
      if (!name) continue;
      if (f.type === 'dir') { if (sub.length < 6) sub.push(`${base}/${name}`); continue; }
      if (EXECUTABLE.test(name)) {
        out.push({
          file: `${base}/${name}`,
          reason: `File executable (${name.split('.').pop()}) di folder unggahan "${base}" — tak ada alasan sah; pola WEBSHELL/backdoor`,
          mtime: Number(f.mtime ?? 0),
        });
      }
    }
    const deeper = await Promise.all(sub.map(async (d) => ({ d, items: await list(d) })));
    for (const { d, items } of deeper) {
      for (const f of items) {
        const name = f.file ?? '';
        if (f.type !== 'dir' && name && EXECUTABLE.test(name)) {
          out.push({
            file: `${d}/${name}`,
            reason: `File executable di folder unggahan "${d}" — pola WEBSHELL/backdoor`,
            mtime: Number(f.mtime ?? 0),
          });
        }
      }
    }
  }

  // (2) vendor/ berubah setelah deploy — bandingkan ke mtime MEDIAN paketnya
  for (const base of VENDOR_DIRS) {
    if (out.length >= 30) break;
    const pkgs = (await list(base)).filter((f) => f.type === 'dir').slice(0, 8);
    if (pkgs.length === 0) continue;
    const times = pkgs.map((p) => Number(p.mtime ?? 0)).filter(Boolean).sort((a, b) => a - b);
    if (times.length < 3) continue;
    const median = times[Math.floor(times.length / 2)];
    for (const p of pkgs) {
      const t = Number(p.mtime ?? 0);
      // >7 hari lebih baru dari median = menonjol dari sisa dependency
      if (t && t - median > 7 * 86_400) {
        out.push({
          file: `${base}/${p.file}`,
          reason: `Folder dependency diubah ${Math.round((t - median) / 86_400)} hari SETELAH paket lain — vendor mestinya beku sejak deploy; indikasi tamper`,
          mtime: t,
        });
      }
    }
  }
  return out;
}
