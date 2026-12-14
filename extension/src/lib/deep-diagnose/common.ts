import { sanitizeText } from '../sanitize';
import type { CpanelSession } from '../../types';
import type { DeepDiagnosis } from '../ai';

// ---- State types (persistence surface — dibaca popup dari chrome.storage) ----

export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  timestamp: number;
  isRescan?: boolean;
  suggestedActions?: string[];
}

export interface DiagnoseRun {
  domain: string;
  status: 'running' | 'done' | 'error';
  at: number;
  updatedAt?: number;
  steps: string[];
  result?: DeepDiagnosis;
  error?: string;
  raw?: string;
  chatHistory?: ChatMessage[];
  chatBusy?: boolean;
}

export interface InvestStep {
  type: string;
  path: string;
  reason: string;
  hypothesis?: string;
  result: string;
}

export interface RecentFile {
  file: string;
  mtime: number;
}

export interface DamagedFile {
  file: string;
  raw: string;
  points: import('../config-probe').DamagePoint[];
}

// ---- DI shape ----

export interface DiagnoseDeps {
  uapi: <T>(s: CpanelSession, module: string, func: string, params?: Record<string, string>) => Promise<T>;
  getSession: (domain?: string) => Promise<CpanelSession | null>;
  storage: {
    get: <T>(key: string, area?: 'local' | 'sync') => Promise<T | undefined>;
    set: (key: string, value: unknown, area?: 'local' | 'sync') => Promise<void>;
  };
  fetch?: typeof fetch;
}

// ---- Storage key ----

export const deepDiagnoseKey = (domain: string) => `deep-diagnose:${domain}`;

// ---- Labels ----

export const STEP_LABEL: Record<string, string> = {
  read_file: '📄 Baca',
  list_dir: '📂 List',
  recent_files: '🕒 File terbaru',
  check_url: '🌐 Uji URL',
  db_check: '🗄 Cek DB',
  php_info: '🐘 Versi PHP',
};

// ---- Regex ----

export const PHP_LOC = /in\s+(\/[^\s:]+\.php)\s+on line\s+(\d+)/gi;
export const STACK_LOC = /(\/[^\s():]+\.php)[(:]\s*(\d+)/gi;
export const FATAL_SIGNAL = /parse error|syntax error|fatal error|uncaught|require(?:_once)?\(\)|failed opening required/i;

// ---- Constants ----

export const READ_OK = /(^|\/)(error_log|\.env|\.htaccess)$|\.(php|phtml|ini|conf|json|js|mjs|txt|log|html?|xml|yml|yaml|md)$/i;
export const BUDGET_FULL = 12;
export const BUDGET_CONFIRM = 4;
export const DEADLINE_MS = 20 * 60_000; // waktu bukan kendala — akurasi diutamakan (keputusan user)

// ---- Shared helpers ----

export const stripWww = (d: string) => d.replace(/^www\./i, '').toLowerCase();

export function safeResolve(docroot: string, rel: string): string | null {
  const trimmed = rel.trim();
  const full = trimmed.startsWith('/') ? trimmed : `${docroot}/${trimmed}`;
  const parts: string[] = [];
  for (const p of full.split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') { parts.pop(); continue; }
    parts.push(p);
  }
  const norm = `/${parts.join('/')}`;
  return norm === docroot || norm.startsWith(`${docroot}/`) ? norm : null;
}

export const stripHtml = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function extractLocations(text: string): { file: string; line: number }[] {
  const out = new Map<string, { file: string; line: number }>();
  for (const re of [PHP_LOC, STACK_LOC]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const file = m[1];
      const line = Number(m[2]);
      if (file && line && !out.has(`${file}:${line}`)) out.set(`${file}:${line}`, { file, line });
      if (out.size >= 4) break;
    }
  }
  return [...out.values()];
}

export function fatalLocationsFrom(text?: string): { file: string; line: number }[] {
  if (!text || !FATAL_SIGNAL.test(text)) return [];
  return extractLocations(text);
}

interface FileContent { content?: string }
interface FileItem { file?: string; type?: string; nicemode?: string; mtime?: number | string }
interface DomainsData {
  main_domain?: { domain?: string; documentroot?: string };
  addon_domains?: { domain?: string; documentroot?: string }[];
  sub_domains?: { domain?: string; documentroot?: string }[];
}

export async function readFileRaw(
  deps: DiagnoseDeps, s: CpanelSession, dir: string, file: string,
): Promise<string | null> {
  try {
    const d = await deps.uapi<FileContent | string>(s, 'Fileman', 'get_file_content', { dir, file });
    const raw = typeof d === 'string' ? d : (d.content ?? '');
    return raw || null;
  } catch { return null; }
}

export async function readSourceExcerpt(
  deps: DiagnoseDeps, s: CpanelSession, file: string, line: number,
): Promise<{ file: string; line: number; code: string } | null> {
  const slash = file.lastIndexOf('/');
  if (slash < 0) return null;
  const raw = await readFileRaw(deps, s, file.slice(0, slash), file.slice(slash + 1));
  if (!raw) return null;
  const lines = raw.split(/\r?\n/);
  const from = Math.max(0, line - 8);
  const to = Math.min(lines.length, line + 4);
  const code = lines.slice(from, to)
    .map((l, i) => `${from + i + 1}${from + i + 1 === line ? ' »' : '  '}| ${l}`)
    .join('\n');
  return { file, line, code: sanitizeText(code).slice(0, 1600) };
}

export async function resolveSite(
  deps: DiagnoseDeps, s: CpanelSession, target: string,
): Promise<{ docroot: string; matched: string; kind: 'main' | 'addon' | 'subdomain' } | null> {
  const dd = await deps.uapi<DomainsData>(s, 'DomainInfo', 'domains_data', { format: 'hash' });
  const want = stripWww(target);
  const m = dd.main_domain;
  if (m?.domain && m.documentroot && stripWww(m.domain) === want) {
    return { docroot: m.documentroot, matched: m.domain, kind: 'main' };
  }
  for (const a of dd.addon_domains ?? []) {
    if (a.domain && a.documentroot && stripWww(a.domain) === want) {
      return { docroot: a.documentroot, matched: a.domain, kind: 'addon' };
    }
  }
  for (const sub of dd.sub_domains ?? []) {
    if (sub.domain && sub.documentroot && stripWww(sub.domain) === want) {
      return { docroot: sub.documentroot, matched: sub.domain, kind: 'subdomain' };
    }
  }
  return null;
}

export async function phpVersionOf(deps: DiagnoseDeps, s: CpanelSession, domain: string): Promise<string | null> {
  try {
    const d = await deps.uapi<{ vhost?: string; version?: string }[]>(s, 'LangPHP', 'php_get_vhost_versions');
    const row = (Array.isArray(d) ? d : []).find((v) => v.vhost && stripWww(v.vhost) === stripWww(domain));
    const m = /php(\d)(\d)/i.exec(row?.version ?? '');
    return m ? `${m[1]}.${m[2]}` : null;
  } catch { return null; }
}

export async function traceRedirects(domain: string, path: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const want = stripWww(domain);
  let url = `https://${domain}${path.startsWith('/') ? path : `/${path}`}`;
  const seen = new Set<string>();
  const hops: string[] = [];
  for (let hop = 0; hop < 5; hop++) {
    if (seen.has(url)) {
      hops.push(`↩ ${url} SUDAH dikunjungi — REDIRECT LOOP terdeteksi`);
      return hops.join('\n');
    }
    seen.add(url);
    let res: Response;
    try {
      res = await fetchFn(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8_000) });
    } catch (e) {
      const msg = e instanceof DOMException && e.name === 'TimeoutError' ? 'timeout 8 dtk (server tidak merespons)' : String(e);
      hops.push(`${url} → GAGAL fetch: ${msg}`);
      return hops.join('\n');
    }
    if (res.type === 'opaqueredirect' || res.status === 0) {
      hops.push(`${url} → redirect (detail tersembunyi — jalankan dari extension terpasang)`);
      return hops.join('\n');
    }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = new URL(loc, url);
      hops.push(`${url} → HTTP ${res.status} Location: ${next.href}`);
      if (stripWww(next.hostname) !== want) {
        hops.push(`↪ berhenti: redirect keluar domain target (${next.hostname})`);
        return hops.join('\n');
      }
      url = next.href;
      continue;
    }
    let bodyNote = '';
    try {
      const body = stripHtml(await res.text());
      if (body) bodyNote = `\nbody: ${sanitizeText(body.slice(0, 500))}`;
    } catch { /* body tak terbaca */ }
    hops.push(`${url} → HTTP ${res.status} (${res.headers.get('content-type') ?? '?'})${bodyNote}`);
    return hops.join('\n');
  }
  hops.push('↪ berhenti: lebih dari 5 hop redirect — kemungkinan besar loop');
  return hops.join('\n');
}

export async function recentFiles(deps: DiagnoseDeps, s: CpanelSession, docroot: string, rel: string): Promise<string> {
  const base = safeResolve(docroot, rel);
  if (!base) return `DITOLAK: path "${rel}" di luar docroot domain target`;
  const listDir = async (dir: string): Promise<FileItem[]> => {
    try {
      const d = await deps.uapi<FileItem[]>(s, 'Fileman', 'list_files', { dir, include_mime: '0' });
      return Array.isArray(d) ? d : [];
    } catch { return []; }
  };
  const rootItems = await listDir(base);
  const all: { path: string; mtime: number; mode: string }[] = [];
  const push = (prefix: string, f: FileItem) => {
    if (f.type === 'dir' || !f.file) return;
    all.push({ path: `${prefix}${f.file}`, mtime: Number(f.mtime ?? 0), mode: f.nicemode ?? '?' });
  };
  rootItems.forEach((f) => push('', f));
  const subdirs = rootItems.filter((f) => f.type === 'dir').map((f) => f.file ?? '').filter(Boolean).slice(0, 5);
  for (const d of subdirs) {
    (await listDir(`${base}/${d}`)).forEach((f) => push(`${d}/`, f));
  }
  all.sort((x, y) => y.mtime - x.mtime);
  const top = all.slice(0, 15).map((f) => `${f.path} (${new Date(f.mtime * 1000).toISOString().slice(0, 16)}Z, ${f.mode})`);
  return top.length ? top.join('\n') : '(tidak ada file terbaca)';
}

export async function fetchLive(domain: string, fetchFn: typeof fetch = fetch): Promise<{ status: number; body_excerpt: string } | undefined> {
  try {
    const r = await fetchFn(`https://${domain}/`, { cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(8_000) });
    const body = (await r.text())
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { status: r.status, body_excerpt: sanitizeText(body.slice(0, 700)) };
  } catch { return undefined; }
}
