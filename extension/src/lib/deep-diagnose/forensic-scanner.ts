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
