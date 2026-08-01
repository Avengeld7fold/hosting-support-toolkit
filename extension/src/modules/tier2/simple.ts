import { uapi } from '../../lib/uapi-client';
import type { CpanelSession, T2Result, T2Row } from '../../types';
import { pctTone, t2FromError, type Tier2Def } from './common';

// Modul Tier 2 yang masing-masing satu panggilan UAPI. Semua parsing defensif —
// perilaku UAPI bisa beda antar versi cPanel (risiko PRD §10), jadi gagal = pesan
// jujur "tidak tersedia", bukan crash.

// ---- Modul 16 — Disk Quota & Inode ----

interface QuotaData {
  megabytes_used?: number | string;
  megabyte_limit?: number | string;
  inodes_used?: number | string;
  inode_limit?: number | string;
}

const quota: Tier2Def = {
  id: 'quota',
  title: 'Disk Quota & Inode',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<QuotaData>(s, 'Quota', 'get_quota_info');
      const used = Number(d.megabytes_used ?? 0);
      const limit = Number(d.megabyte_limit ?? 0);
      const inodesUsed = Number(d.inodes_used ?? 0);
      const inodeLimit = Number(d.inode_limit ?? 0);
      const diskPct = limit > 0 ? Math.round((used / limit) * 100) : null;
      const inodePct = inodeLimit > 0 ? Math.round((inodesUsed / inodeLimit) * 100) : null;

      const rows: T2Row[] = [
        {
          label: 'Disk',
          value: `${Math.round(used)} MB / ${limit > 0 ? `${Math.round(limit)} MB` : 'unlimited'}${diskPct !== null ? ` (${diskPct}%)` : ''}`,
          tone: pctTone(diskPct),
        },
        {
          label: 'Inode (jumlah file)',
          value: `${inodesUsed} / ${inodeLimit > 0 ? inodeLimit : 'unlimited'}${inodePct !== null ? ` (${inodePct}%)` : ''}`,
          tone: pctTone(inodePct),
        },
      ];
      const worst = Math.max(diskPct ?? 0, inodePct ?? 0);
      const inodeCulprit = (inodePct ?? 0) >= 85 && (diskPct ?? 0) < 85;
      return {
        id: 'quota',
        status: worst >= 98 ? 'error' : worst >= 85 ? 'warn' : 'ok',
        summary:
          worst >= 85
            ? inodeCulprit
              ? 'Quota hampir/sudah penuh karena INODE (jumlah file), bukan ukuran — kasus "usage kecil tapi exceeded"'
              : 'Quota hampir/sudah penuh'
            : 'Quota aman',
        rows,
      };
    } catch (e) {
      return t2FromError('quota', e);
    }
  },
};

// ---- Modul 17 — PHP Version & Extension ----

interface VhostVersion {
  vhost?: string;
  version?: string;
}

function phpDigits(version: string): string {
  const m = /(\d+)[._](\d+)/.exec(version);
  return m ? `${m[1]}.${m[2]}` : version;
}

// Status seri PHP per Juli 2026: ≤8.1 EOL penuh; 8.2 security-only (habis Des 2026).
function phpTone(ver: string): { tone: T2Row['tone']; label: string } {
  const n = Number.parseFloat(phpDigits(ver));
  if (Number.isNaN(n)) return { tone: 'muted', label: '' };
  if (n <= 8.1) return { tone: 'error', label: ' — EOL, tidak dapat security patch' };
  if (n <= 8.2) return { tone: 'warn', label: ' — security-only, segera rencanakan upgrade' };
  return { tone: 'ok', label: '' };
}

const php: Tier2Def = {
  id: 'php',
  title: 'PHP per Domain',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<VhostVersion[]>(s, 'LangPHP', 'php_get_vhost_versions');
      const list = Array.isArray(d) ? d : [];
      const rows: T2Row[] = list.map((v) => {
        const ver = v.version ?? '?';
        const { tone, label } = phpTone(ver);
        return { label: v.vhost ?? '?', value: `${ver}${label}`, tone };
      });
      const eolCount = rows.filter((r) => r.tone === 'error').length;
      return {
        id: 'php',
        status: eolCount > 0 ? 'warn' : 'ok',
        summary: eolCount > 0 ? `${eolCount} domain memakai PHP EOL` : `PHP semua domain masih didukung`,
        rows,
      };
    } catch (e) {
      return t2FromError('php', e);
    }
  },
};

// ---- Modul 8 — Resource Usage (CloudLinux LVE) ----

interface UsageItem {
  id?: string;
  description?: string;
  usage?: number | string;
  maximum?: number | string;
}

const lve: Tier2Def = {
  id: 'lve',
  title: 'Resource Usage (LVE)',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<UsageItem[]>(s, 'ResourceUsage', 'get_usages');
      const list = Array.isArray(d) ? d : [];
      const rows: T2Row[] = list.map((u) => {
        const usage = Number(u.usage ?? 0);
        const max = Number(u.maximum ?? 0);
        const pct = max > 0 ? Math.round((usage / max) * 100) : null;
        return {
          label: u.description ?? u.id ?? '?',
          value: `${u.usage ?? '?'} / ${max > 0 ? u.maximum : '∞'}${pct !== null ? ` (${pct}%)` : ''}`,
          tone: pct !== null && pct >= 100 ? 'error' : pct !== null && pct >= 80 ? 'warn' : 'ok',
        };
      });
      const maxed = rows.some((r) => r.tone === 'error');
      return {
        id: 'lve',
        status: maxed ? 'error' : rows.some((r) => r.tone === 'warn') ? 'warn' : 'ok',
        summary: maxed
          ? 'Akun MENTOK resource limit — penyebab khas 503/508, bukan server down'
          : 'Resource dalam batas normal',
        rows,
      };
    } catch (e) {
      const r = t2FromError('lve', e);
      if (r.status === 'warn') r.summary = 'Info LVE tidak tersedia — kemungkinan bukan server CloudLinux';
      return r;
    }
  },
};

// ---- Modul 15 — AutoSSL Failure ----

interface AutosslProblem {
  domain?: string;
  problem?: string;
}

const autossl: Tier2Def = {
  id: 'autossl',
  title: 'AutoSSL',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<AutosslProblem[]>(s, 'SSL', 'get_autossl_problems');
      const list = Array.isArray(d) ? d : [];
      if (list.length === 0) {
        return { id: 'autossl', status: 'ok', summary: 'Tidak ada masalah AutoSSL tercatat', rows: [] };
      }
      return {
        id: 'autossl',
        status: 'warn',
        summary: `${list.length} masalah penerbitan AutoSSL — cek DNS/CAA/.well-known`,
        rows: list.map((p) => ({ label: p.domain ?? '?', value: p.problem ?? '?', tone: 'warn' as const })),
      };
    } catch (e) {
      return t2FromError('autossl', e);
    }
  },
};

// ---- Modul 11 — Backup & Restore Status ----

const backup: Tier2Def = {
  id: 'backup',
  title: 'Backup',
  note: 'JetBackup memakai API terpisah (bukan UAPI standar) — kalau server pakai JetBackup, cek manual di cPanel.',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<unknown[]>(s, 'Backup', 'list_backups');
      const list = Array.isArray(d) ? d : [];
      if (list.length === 0) {
        return {
          id: 'backup',
          status: 'warn',
          summary: 'Tidak ada backup terlihat via UAPI standar',
          rows: [],
        };
      }
      const rows: T2Row[] = list.slice(0, 5).map((b, i) => ({
        label: `Backup ${i + 1}`,
        value: typeof b === 'string' ? b : JSON.stringify(b).slice(0, 80),
      }));
      return { id: 'backup', status: 'ok', summary: `${list.length} backup tersedia`, rows };
    } catch (e) {
      return t2FromError('backup', e);
    }
  },
};

// ---- Modul 12 — Cron Job Checker ----

interface CronLine {
  minute?: string;
  hour?: string;
  day?: string;
  month?: string;
  weekday?: string;
  command?: string;
}

const cron: Tier2Def = {
  id: 'cron',
  title: 'Cron Jobs',
  note: 'Waktu eksekusi terakhir tidak tersedia via UAPI — bila perlu, minta cek cron log lewat eskalasi.',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<CronLine[]>(s, 'Cron', 'list_cron');
      const list = (Array.isArray(d) ? d : []).filter((c) => c.command);
      if (list.length === 0) {
        return {
          id: 'cron',
          status: 'ok',
          summary: 'Tidak ada cron job — plugin WP yang "diam" mungkin mengandalkan wp-cron (butuh traffic)',
          rows: [],
        };
      }
      return {
        id: 'cron',
        status: 'ok',
        summary: `${list.length} cron job terpasang`,
        rows: list.slice(0, 8).map((c) => ({
          label: `${c.minute ?? '*'} ${c.hour ?? '*'} ${c.day ?? '*'} ${c.month ?? '*'} ${c.weekday ?? '*'}`,
          value: (c.command ?? '').slice(0, 100),
        })),
      };
    } catch (e) {
      return t2FromError('cron', e);
    }
  },
};

// ---- Modul 13 — Email Abuse/Spam Detector ----

const emailtrack: Tier2Def = {
  id: 'emailtrack',
  title: 'Email Deliverability',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<unknown[]>(s, 'EmailTrack', 'search', {
        success: '0',
        defer: '1',
        failure: '1',
        max_results: '20',
      });
      const failures = Array.isArray(d) ? d.length : 0;
      if (failures === 0) {
        return { id: 'emailtrack', status: 'ok', summary: 'Tidak ada kegagalan kirim email terakhir', rows: [] };
      }
      return {
        id: 'emailtrack',
        status: 'warn',
        summary: `${failures} email gagal/tertunda terakhir — indikasi isu deliverability/flag spam`,
        rows: [{ label: 'Detail', value: 'Buka cPanel → Email → Track Delivery untuk pesan error per email', tone: 'muted' }],
      };
    } catch (e) {
      return t2FromError('emailtrack', e);
    }
  },
};

// ---- Modul 9 (bagian File Permission) ----

interface FileItem {
  file?: string;
  type?: string;
  nicemode?: string;
}

const permissions: Tier2Def = {
  id: 'permissions',
  title: 'File Permission',
  note: 'Cek level atas public_html saja (v1) — scan rekursif menyusul.',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<FileItem[]>(s, 'Fileman', 'list_files', { dir: 'public_html', include_mime: '0' });
      const list = Array.isArray(d) ? d : [];
      const bad: T2Row[] = [];
      for (const f of list) {
        const mode = (f.nicemode ?? '').replace(/^0+(?=\d{3}$)/, '0');
        if (!f.file || !mode) continue;
        if (mode.endsWith('777') || mode.endsWith('666')) {
          bad.push({ label: f.file, value: `${mode} — terlalu terbuka (khas penyebab 500 di suPHP)`, tone: 'error' });
        } else if (f.type === 'dir' && !mode.endsWith('755')) {
          bad.push({ label: f.file, value: `${mode} — folder umumnya 755`, tone: 'warn' });
        } else if (f.type === 'file' && !/[67]44$|755$/.test(mode) && /\.(php|cgi|pl)$/i.test(f.file)) {
          bad.push({ label: f.file, value: `${mode} — file umumnya 644`, tone: 'warn' });
        }
      }
      if (bad.length === 0) {
        return { id: 'permissions', status: 'ok', summary: 'Permission level atas public_html wajar (folder 755 / file 644)', rows: [] };
      }
      return {
        id: 'permissions',
        status: bad.some((b) => b.tone === 'error') ? 'error' : 'warn',
        summary: `${bad.length} item dengan permission mencurigakan`,
        rows: bad.slice(0, 10),
      };
    } catch (e) {
      return t2FromError('permissions', e);
    }
  },
};

export const SIMPLE_TIER2: Tier2Def[] = [quota, php, lve, autossl, backup, cron, emailtrack, permissions];
