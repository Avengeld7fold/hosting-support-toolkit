import { uapi } from '../../lib/uapi-client';
import { sanitizeText } from '../../lib/sanitize';
import type { CpanelSession, T2Result, T2Row } from '../../types';
import { t2FromError, type Tier2Def } from './common';

// Error log PHP per-domain (Fileman). Log biasa di {docroot}/error_log —
// ditulis oleh PHP saat fatal/warning. Diambil ~40 baris terakhir, disanitasi
// (buang kredensial), jadi bahan Deep Diagnose sekaligus tampil di tab cPanel.

interface DomainsData {
  main_domain?: { domain?: string; documentroot?: string };
  addon_domains?: { domain?: string; documentroot?: string }[];
  sub_domains?: { domain?: string; documentroot?: string }[];
}
interface FileContent {
  content?: string;
}

const TAIL_LINES = 40;
const MAX_CHARS = 4000;

async function readErrorLog(s: CpanelSession, docroot: string): Promise<string | null> {
  try {
    const d = await uapi<FileContent | string>(s, 'Fileman', 'get_file_content', { dir: docroot, file: 'error_log' });
    const raw = typeof d === 'string' ? d : (d.content ?? '');
    if (!raw.trim()) return null;
    const tail = raw.split(/\r?\n/).filter(Boolean).slice(-TAIL_LINES).join('\n');
    return sanitizeText(tail).slice(-MAX_CHARS);
  } catch {
    return null; // error_log tidak ada / tidak terbaca = normal (belum ada error)
  }
}

export const errorlog: Tier2Def = {
  id: 'errorlog',
  title: 'Error Log PHP',
  note: 'Baris terakhir error_log per domain (kredensial difilter). Titik awal diagnosa 500.',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const dd = await uapi<DomainsData>(s, 'DomainInfo', 'domains_data', { format: 'hash' });
      const sites: { domain: string; docroot: string }[] = [];
      if (dd.main_domain?.domain && dd.main_domain.documentroot) {
        sites.push({ domain: dd.main_domain.domain, docroot: dd.main_domain.documentroot });
      }
      for (const a of [...(dd.addon_domains ?? []), ...(dd.sub_domains ?? [])]) {
        if (a.domain && a.documentroot) sites.push({ domain: a.domain, docroot: a.documentroot });
      }

      const rows: T2Row[] = [];
      let anyError = false;
      for (const site of sites.slice(0, 4)) {
        const log = await readErrorLog(s, site.docroot);
        if (!log) {
          rows.push({ label: site.domain, value: 'Tidak ada error_log (belum ada error PHP tercatat)', tone: 'ok' });
          continue;
        }
        anyError = true;
        // Baris fatal/error paling menonjol dulu
        const fatal = log
          .split('\n')
          .filter((l) => /PHP (Fatal|Parse) error|Uncaught|Stack trace/i.test(l))
          .slice(-3);
        rows.push({
          label: site.domain,
          value: fatal.length ? fatal.join(' | ') : log.split('\n').slice(-3).join(' | '),
          tone: fatal.length ? 'error' : 'warn',
        });
        // Simpan log mentah (dipangkas) untuk Deep Diagnose — di baris ↳
        rows.push({ label: '↳ log', value: log, tone: 'muted' });
      }

      if (rows.length === 0) {
        return { id: 'errorlog', status: 'ok', summary: 'Tidak ada domain terdeteksi', rows: [] };
      }
      return {
        id: 'errorlog',
        status: anyError ? 'warn' : 'ok',
        summary: anyError ? 'Ada entri error_log — lihat detail / jalankan Deep Diagnose' : 'error_log bersih di semua domain',
        rows,
      };
    } catch (e) {
      return t2FromError('errorlog', e);
    }
  },
};
