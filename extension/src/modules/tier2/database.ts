import { uapi } from '../../lib/uapi-client';
import type { CpanelSession, T2Result, T2Row } from '../../types';
import { t2FromError, type Tier2Def } from './common';

// Modul 7 — Database Connection (Multi-Framework), spek 5.1.
// Deteksi framework per-domain → parse config → cross-check ke daftar DB/user
// real via UAPI Mysql. PASSWORD TIDAK PERNAH DIAMBIL NILAINYA — hanya
// "ada isinya / kosong". Kasus custom/unknown → ditandai untuk AI (Fase 4).

interface DomainsData {
  main_domain?: { domain?: string; documentroot?: string };
  addon_domains?: { domain?: string; documentroot?: string }[];
  sub_domains?: { domain?: string; documentroot?: string }[];
}

interface FileItem {
  file?: string;
  type?: string;
  mtime?: number | string;
  nicemode?: string;
}

interface FileContent {
  content?: string;
}

interface DbConfig {
  framework: string;
  dbName?: string;
  dbUser?: string;
  dbHost?: string;
  passwordFilled?: boolean;
  extra: T2Row[];
}

const CANDIDATE_CONFIGS = ['config.php', 'db.php', 'database.php', 'connect.php', 'configuration.php', '.env'];

async function readFile(s: CpanelSession, dir: string, file: string): Promise<string> {
  const d = await uapi<FileContent | string>(s, 'Fileman', 'get_file_content', { dir, file });
  return typeof d === 'string' ? d : (d.content ?? '');
}

const grab = (re: RegExp, text: string): string | undefined => re.exec(text)?.[1];

function parseWpConfig(text: string): DbConfig {
  const def = (key: string) =>
    grab(new RegExp(`define\\(\\s*['"]${key}['"]\\s*,\\s*['"]([^'"]*)['"]`, 'i'), text);
  return {
    framework: 'WordPress',
    dbName: def('DB_NAME'),
    dbUser: def('DB_USER'),
    dbHost: def('DB_HOST'),
    passwordFilled: (def('DB_PASSWORD') ?? '') !== '',
    extra: [],
  };
}

function parseDotEnv(text: string, framework: string): DbConfig {
  const val = (key: string) => grab(new RegExp(`^${key}\\s*=\\s*"?([^"\\n\\r]*)"?\\s*$`, 'im'), text);
  return {
    framework,
    dbName: val('DB_DATABASE'),
    dbUser: val('DB_USERNAME'),
    dbHost: val('DB_HOST'),
    passwordFilled: (val('DB_PASSWORD') ?? '') !== '',
    extra: [],
  };
}

function parseJoomla(text: string): DbConfig {
  const prop = (key: string) => grab(new RegExp(`\\$${key}\\s*=\\s*['"]([^'"]*)['"]`, 'i'), text);
  return {
    framework: 'Joomla',
    dbName: prop('db'),
    dbUser: prop('user'),
    dbHost: prop('host'),
    passwordFilled: (prop('password') ?? '') !== '',
    extra: [],
  };
}

/** Analisa satu docroot; null = tidak ada aplikasi terdeteksi. Dipakai juga Deep Diagnose (fokus per-domain). */
export async function analyzeSite(
  s: CpanelSession,
  domain: string,
  docroot: string,
  preloaded?: FileItem[], // daftar file docroot yang sudah diambil pemanggil — hemat satu panggilan UAPI
): Promise<{ config: DbConfig | null; unknownCandidates: string[] } | null> {
  let files: FileItem[];
  if (preloaded) {
    files = preloaded;
  } else {
    try {
      const d = await uapi<FileItem[]>(s, 'Fileman', 'list_files', { dir: docroot, include_mime: '0' });
      files = Array.isArray(d) ? d : [];
    } catch {
      return null;
    }
  }
  const names = new Set(files.map((f) => f.file ?? ''));
  const mtimeOf = (name: string) => Number(files.find((f) => f.file === name)?.mtime ?? 0);

  if (names.has('wp-config.php')) {
    const config = parseWpConfig(await readFile(s, docroot, 'wp-config.php'));
    return { config, unknownCandidates: [] };
  }

  if (names.has('artisan')) {
    if (!names.has('.env')) {
      // Penyebab #1 Laravel gagal total setelah deploy (spek 5.1 langkah 4)
      return {
        config: {
          framework: 'Laravel',
          extra: [
            { label: domain, value: '.env TIDAK ADA — dotfile sering ketinggal saat zip/upload; buat dari .env.example', tone: 'error' },
          ],
        },
        unknownCandidates: [],
      };
    }
    const config = parseDotEnv(await readFile(s, docroot, '.env'), 'Laravel');
    // Config cache basi: bootstrap/cache/config.php lebih baru dari .env → perubahan .env tidak kepakai
    try {
      const cacheFiles = await uapi<FileItem[]>(s, 'Fileman', 'list_files', { dir: `${docroot}/bootstrap/cache`, include_mime: '0' });
      const cacheCfg = (Array.isArray(cacheFiles) ? cacheFiles : []).find((f) => f.file === 'config.php');
      if (cacheCfg && Number(cacheCfg.mtime ?? 0) > mtimeOf('.env')) {
        config.extra.push({
          label: domain,
          value: 'Config cache BASI (bootstrap/cache/config.php lebih baru dari .env) — perubahan .env tidak kepakai sampai cache di-clear (php artisan config:clear)',
          tone: 'warn',
        });
      }
    } catch {
      // folder cache tidak terbaca — lewati
    }
    const storagePerm = files.find((f) => f.file === 'storage')?.nicemode ?? '';
    if (storagePerm && !/7[57]5$/.test(storagePerm)) {
      config.extra.push({ label: domain, value: `Folder storage/ permission ${storagePerm} — Laravel butuh writable; error-nya sering terlihat seperti isu DB`, tone: 'warn' });
    }
    return { config, unknownCandidates: [] };
  }

  if (names.has('configuration.php')) {
    return { config: parseJoomla(await readFile(s, docroot, 'configuration.php')), unknownCandidates: [] };
  }
  if (names.has('.env')) {
    return { config: parseDotEnv(await readFile(s, docroot, '.env'), 'Aplikasi ber-.env'), unknownCandidates: [] };
  }
  // Drupal/Magento/PrestaShop: file penanda di subfolder — cek keberadaan via satu list tambahan mahal;
  // v1 pakai kandidat umum di root. Custom/unknown → daftar kandidat buat AI Fase 4.
  const candidates = CANDIDATE_CONFIGS.filter((c) => names.has(c));
  if (names.size > 0 && candidates.length > 0) return { config: null, unknownCandidates: candidates };
  return null;
}

export const database: Tier2Def = {
  id: 'database',
  title: 'Database Connection (Multi-Framework)',
  note: 'Password tidak pernah dibaca nilainya — hanya ada/kosong. Analisa AI untuk framework custom menyusul Fase 4.',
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
      const limited = sites.slice(0, 4); // batasi panggilan UAPI

      const [dbsRaw, usersRaw] = await Promise.all([
        uapi<unknown[]>(s, 'Mysql', 'list_databases').catch(() => null),
        uapi<unknown[]>(s, 'Mysql', 'list_users').catch(() => null),
      ]);
      const asNames = (list: unknown[] | null, key: string): Set<string> | null =>
        list === null
          ? null
          : new Set(
              list
                .map((x) => (typeof x === 'string' ? x : ((x as Record<string, unknown>)[key] as string) ?? ''))
                .filter(Boolean)
                .map((x) => x.toLowerCase()),
            );
      const dbs = asNames(dbsRaw, 'database');
      const users = asNames(usersRaw, 'user');

      const rows: T2Row[] = [];
      const RANK = { ok: 0, warn: 1, error: 2 } as const;
      let worstRank = 0;
      const bump = (to: keyof typeof RANK) => {
        worstRank = Math.max(worstRank, RANK[to]);
      };

      for (const site of limited) {
        const analyzed = await analyzeSite(s, site.domain, site.docroot).catch(() => null);
        if (!analyzed) {
          rows.push({ label: site.domain, value: 'Tidak ada aplikasi/config terdeteksi', tone: 'muted' });
          continue;
        }
        if (!analyzed.config) {
          rows.push({
            label: site.domain,
            value: `Framework custom/unknown — kandidat config: ${analyzed.unknownCandidates.join(', ')} (analisa AI menyusul Fase 4)`,
            tone: 'muted',
          });
          continue;
        }
        const c = analyzed.config;
        rows.push(...c.extra);
        c.extra.forEach((r) => bump(r.tone === 'error' ? 'error' : r.tone === 'warn' ? 'warn' : 'ok'));
        if (!c.dbName && !c.dbUser) {
          if (c.extra.length === 0) rows.push({ label: site.domain, value: `${c.framework} — kredensial tidak terbaca dari config`, tone: 'warn' });
          continue;
        }

        const problems: string[] = [];
        if (dbs && c.dbName && !dbs.has(c.dbName.toLowerCase())) {
          problems.push(`DB "${c.dbName}" TIDAK ADA di MySQL${c.dbName.includes('_') ? '' : ' — kemungkinan lupa prefix namacpanel_'}`);
        }
        if (users && c.dbUser && !users.has(c.dbUser.toLowerCase())) {
          problems.push(`User "${c.dbUser}" TIDAK ADA${c.dbUser.includes('_') ? '' : ' — kemungkinan lupa prefix namacpanel_'}`);
        }
        if (!c.passwordFilled) problems.push('Password di config KOSONG');
        if (c.dbHost && !/^(localhost|127\.0\.0\.1)$/i.test(c.dbHost)) {
          problems.push(`DB host "${c.dbHost}" bukan localhost — pastikan memang remote MySQL`);
        }

        if (problems.length > 0) {
          bump('error');
          rows.push({ label: site.domain, value: `${c.framework}: ${problems.join('; ')}`, tone: 'error' });
        } else {
          const verified = dbs && users ? 'nama DB & user cocok dengan daftar MySQL' : 'config terbaca (daftar MySQL tidak bisa diambil)';
          rows.push({
            label: site.domain,
            value: `${c.framework}: db=${c.dbName ?? '?'} user=${c.dbUser ?? '?'} host=${c.dbHost ?? '?'} • password terisi • ${verified}`,
            tone: 'ok',
          });
          rows.push({
            label: '↳ catatan',
            value: 'Kalau semua cocok tapi tetap gagal connect → kemungkinan besar password salah; fix realistis: reset password MySQL user via cPanel lalu update config',
            tone: 'muted',
          });
        }
      }

      if (sites.length > limited.length) {
        rows.push({ label: 'Info', value: `${sites.length - limited.length} domain lain dilewati (batas 4 per scan)`, tone: 'muted' });
      }
      if (rows.length === 0) {
        return { id: 'database', status: 'ok', summary: 'Tidak ada domain dengan aplikasi terdeteksi', rows: [] };
      }
      const worst: T2Result['status'] = worstRank >= 2 ? 'error' : worstRank === 1 ? 'warn' : 'ok';
      return {
        id: 'database',
        status: worst,
        summary:
          worst === 'error'
            ? 'Ada masalah kredensial/config DB — lihat detail per domain'
            : worst === 'warn'
              ? 'Config DB terbaca dengan catatan'
              : 'Config DB semua aplikasi cocok dengan MySQL',
        rows,
      };
    } catch (e) {
      return t2FromError('database', e);
    }
  },
};
