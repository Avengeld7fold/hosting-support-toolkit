import type { CpanelSession } from '../../types';
import {
  codeBalanceProblems,
  codeDamageReport,
  extractIncludes,
  type DamagePoint,
} from '../config-probe';
import type { DiagnoseDeps, DamagedFile } from './common';
import { safeResolve, readFileRaw } from './common';

const FRAMEWORK_CHAIN_FILES = [
  'wp-blog-header.php', 'wp-load.php', 'wp-config.php', 'wp-settings.php',
  'system/core/CodeIgniter.php', 'system/core/Common.php', 'system/core/Config.php',
  'system/core/Router.php', 'system/core/URI.php', 'system/core/Loader.php',
  'system/core/Controller.php', 'application/config/config.php', 'application/config/routes.php',
  'application/config/database.php',
  'public/index.php', 'bootstrap/app.php', 'routes/web.php',
];

export function damageFindings(name: string, raw: string): { findings: string[]; points: DamagePoint[] } {
  const points = codeDamageReport(raw);
  if (points.length) {
    return { findings: points.map((p) => `[kode] ${name}: ${p.message}`), points };
  }
  return { findings: codeBalanceProblems(raw).map((b) => `[kode] ${name}: ${b}`), points: [] };
}

export async function traceExecutionChain(
  deps: DiagnoseDeps, s: CpanelSession, docroot: string,
): Promise<DamagedFile[]> {
  const queue: string[] = ['index.php', ...FRAMEWORK_CHAIN_FILES];
  const seen = new Set<string>();
  const damaged: DamagedFile[] = [];
  let budget = 16;

  while (queue.length && budget > 0) {
    const wave: { rel: string; full: string }[] = [];
    while (queue.length && wave.length < 4 && budget > 0) {
      const rel = queue.shift()!;
      const full = safeResolve(docroot, rel);
      if (!full || seen.has(full)) continue;
      seen.add(full);
      budget--;
      wave.push({ rel, full });
    }
    const reads = await Promise.all(
      wave.map(async (w) => {
        const slash = w.full.lastIndexOf('/');
        return { rel: w.rel, raw: await readFileRaw(deps, s, w.full.slice(0, slash), w.full.slice(slash + 1)) };
      }),
    );
    for (const r of reads) {
      if (!r.raw) continue;
      const dr = damageFindings(r.rel, r.raw);
      if (dr.findings.length) damaged.push({ file: r.rel, raw: r.raw, points: dr.points });
      const dir = r.rel.includes('/') ? r.rel.slice(0, r.rel.lastIndexOf('/')) : '';
      for (const inc of extractIncludes(r.raw)) {
        const rel = inc.startsWith('/') ? inc.slice(1) : dir ? `${dir}/${inc}` : inc;
        const full = safeResolve(docroot, rel);
        if (full && !seen.has(full)) queue.unshift(rel);
      }
    }
  }
  return damaged;
}
