import { askAi, type AiResult, type DeepDiagnosis } from '../ai';
import { analyzeSite } from '../../modules/tier2/database';
import { UapiError } from '../uapi-client';
import { INSPECT_KEY } from '../inspect';
import { ACCOUNT_SCAN_KEY } from '../account-scan';
import { sanitizeText } from '../sanitize';
import type { AccountScanState, InspectResult, T2Row } from '../../types';
import {
  deepDiagnoseKey,
  type DiagnoseRun,
  type DiagnoseDeps,
  type InvestStep,
  type DamagedFile,
  type RecentFile,
  type ChatMessage,
  BUDGET_FULL,
  BUDGET_CONFIRM,
  DEADLINE_MS,
  stripWww,
  extractLocations,
  fatalLocationsFrom,
  readFileRaw,
  readSourceExcerpt,
  resolveSite,
  phpVersionOf,
  fetchLive,
} from './common';
import {
  codeBalanceProblems,
  matchLogSignatures,
  hostProblem,
  parseGenericDbConfig,
  malwareHints,
  phpExtensionHints,
  diffLogLines,
  redactConfig,
  type DamagePoint,
} from '../config-probe';
import { detectStack, integrityCheck, type StackInfo, type ReadFn } from '../integrity';
import { traceExecutionChain, damageFindings } from './chain-tracer';
import { huntBackdoors, huntRecentFiles } from './forensic-scanner';
import { runInvestigation, trimTranscript, hasStrongFinding } from './investigator';
import { synthesizeDiagnosis } from './synthesizer';

export { deepDiagnoseKey };
export type { DiagnoseRun, DiagnoseDeps, InvestStep, DamagedFile, RecentFile, ChatMessage };

function legacyPatch(res: Record<string, unknown>): import('../ai').CodePatch[] {
  const p = res.codePatch as Record<string, unknown> | null | undefined;
  if (!p || typeof p.file !== 'string' || typeof p.after !== 'string') return [];
  return [{
    file: p.file,
    line: typeof p.line === 'number' ? p.line : null,
    action: 'replace',
    anchor: null,
    before: typeof p.before === 'string' ? p.before : null,
    after: p.after,
    note: typeof p.note === 'string' ? p.note : '',
  }];
}

export function normalizeRun(v: unknown): DiagnoseRun | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Partial<DiagnoseRun> & { result?: Partial<DeepDiagnosis> };
  if (typeof r.domain !== 'string') return null;
  const result: DeepDiagnosis | undefined = r.result
    ? {
        diagnosis: r.result.diagnosis ?? '',
        rootLocation: r.result.rootLocation ?? { file: null, line: null },
        evidence: Array.isArray(r.result.evidence) ? r.result.evidence : [],
        confidence: r.result.confidence ?? 'low',
        suggested_fix: r.result.suggested_fix ?? '',
        fixSteps: Array.isArray(r.result.fixSteps) ? r.result.fixSteps : [],
        codePatches: Array.isArray(r.result.codePatches)
          ? r.result.codePatches
          : legacyPatch(r.result as unknown as Record<string, unknown>),
        need_escalation: r.result.need_escalation === true,
      }
    : undefined;
  return {
    domain: r.domain,
    status: r.status ?? (result ? 'done' : 'error'),
    at: typeof r.at === 'number' ? r.at : 0,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : typeof r.at === 'number' ? r.at : 0,
    steps: Array.isArray(r.steps) ? r.steps : [],
    result,
    error: r.error,
    raw: r.raw,
    chatHistory: Array.isArray(r.chatHistory) ? r.chatHistory : [],
    chatBusy: r.chatBusy === true,
  };
}

interface FileItem { file?: string; type?: string; nicemode?: string; mtime?: number | string }

const looksLikeDomain = (label: string) => /^[a-z0-9*_-]+(\.[a-z0-9_-]+)+$/i.test(label.trim());

function cpanelContext(scan: AccountScanState | undefined, target: string): Record<string, unknown> {
  const modules: Record<string, unknown> = {};
  if (!scan) return modules;
  const want = stripWww(target);
  for (const [id, r] of Object.entries(scan.results)) {
    if (!r || r.status === 'running') continue;
    const rows: T2Row[] = [];
    let keepPrev = false;
    for (const row of r.rows) {
      if (row.label.startsWith('↳')) {
        if (keepPrev && row.label !== '↳ log') rows.push(row);
        continue;
      }
      keepPrev = !looksLikeDomain(row.label) || stripWww(row.label) === want;
      if (keepPrev) rows.push(row);
    }
    if (rows.length) modules[id] = { status: r.status, summary: r.summary, rows: rows.slice(0, 8) };
  }
  return modules;
}

const PRIO = ['public', 'app', 'includes', 'admin', 'api', 'wp-admin', 'wp-content'];
const TRIVIAL = /^(cgi-bin|\.well-known|\.htaccess|\.htpasswd|error_log|index\.html)$/;

export function markChainStart(domain: string, deps?: DiagnoseDeps): Promise<void> {
  const storageSet = deps?.storage.set
    ?? ((k: string, v: unknown): Promise<void> => {
        try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
        return Promise.resolve();
      });
  const now = Date.now();
  const run: DiagnoseRun = { domain, status: 'running', at: now, updatedAt: now, steps: ['🔎 Scan Akun cPanel…'] };
  const key = deepDiagnoseKey(domain);
  return storageSet(key, run);
}

export class DiagnoseRunner {
  private cancelled = new Set<string>();

  constructor(private deps: DiagnoseDeps) {}

  /** Tandai awal rantai Scan Akun → Deep Diagnose di storage. */
  markChainStart(domain: string): Promise<void> {
    const now = Date.now();
    const run: DiagnoseRun = { domain, status: 'running', at: now, updatedAt: now, steps: ['🔎 Scan Akun cPanel…'] };
    return this.deps.storage.set(deepDiagnoseKey(domain), run);
  }

  /** Hapus seluruh session Deep Diagnose untuk memulai scan baru. */
  clearSession(domain: string): void {
    const key = deepDiagnoseKey(domain);
    void this.deps.storage.set(key, null);
  }

  cancel(domain: string): void {
    this.cancelled.add(domain);
    const key = deepDiagnoseKey(domain);
    void this.deps.storage.get<DiagnoseRun>(key).then((prev) => {
      if (prev && prev.status === 'running') {
        void this.deps.storage.set(key, {
          ...prev,
          status: 'error',
          error: 'Diagnosis dibatalkan oleh pengguna',
          updatedAt: Date.now(),
        });
      }
    });
  }

  /**
   * Pembungkus tahan-lempar. uapi MELEMPAR UapiError (mis. 'expired' saat sesi
   * cPanel habis di tengah analisa — kasus sangat umum). Tanpa ini lemparan
   * jadi unhandled rejection dan run TERSANGKUT 'running': user menunggu 90
   * detik sampai deteksi basi, lalu tak pernah tahu penyebab sebenarnya.
   * Di sini kegagalan ditulis sebagai status error + pesan yang bisa ditindak.
   */
  async run(domain: string): Promise<AiResult<DeepDiagnosis>> {
    try {
      return await this.runInternal(domain);
    } catch (e) {
      const msg =
        e instanceof UapiError
          ? `Analisa berhenti di tengah jalan — ${e.message}` // pesan UapiError sudah user-facing
          : `Analisa berhenti: ${e instanceof Error ? e.message : String(e)}`;
      const prev = await this.deps.storage.get<DiagnoseRun>(deepDiagnoseKey(domain)).catch(() => undefined);
      await this.deps.storage
        .set(deepDiagnoseKey(domain), {
          domain,
          at: prev?.at ?? Date.now(),
          steps: prev?.steps ?? [],
          ...prev,
          status: 'error',
          error: msg,
          updatedAt: Date.now(),
        } as DiagnoseRun)
        .catch(() => undefined);
      return { ok: false, error: msg, raw: '' };
    }
  }

  private async runInternal(domain: string): Promise<AiResult<DeepDiagnosis>> {
    const startedAt = Date.now();
    const deadline = startedAt + DEADLINE_MS;
    const run: DiagnoseRun = { domain, status: 'running', at: startedAt, updatedAt: startedAt, steps: [] };

    const persistRun = () => {
      if (this.cancelled.has(domain)) return; // cancel() sudah tulis status error — jangan timpa
      run.updatedAt = Date.now();
      return this.deps.storage.set(deepDiagnoseKey(domain), JSON.parse(JSON.stringify(run)) as DiagnoseRun);
    };
    const pushStep = (msg: string): number => {
      run.steps.push(msg);
      void persistRun();
      return run.steps.length - 1;
    };
    const updateStep = (i: number, msg: string) => {
      run.steps[i] = msg;
      void persistRun();
    };
    const onStep = (msg: string) => void pushStep(msg);
    const isCancelled = () => this.cancelled.has(domain);

    const tick = async <T>(label: string, work: Promise<T>): Promise<T> => {
      const idx = pushStep(`${label} (0 dtk)`);
      const t0 = Date.now();
      const timer = setInterval(
        () => updateStep(idx, `${label} (${Math.round((Date.now() - t0) / 1000)} dtk)`),
        1_000,
      );
      try { return await work; }
      finally {
        clearInterval(timer);
        updateStep(idx, `${label} — ${Math.round((Date.now() - t0) / 1000)} dtk`);
      }
    };

    await persistRun();

    const [inspect, scan, session, live] = await Promise.all([
      this.deps.storage.get<InspectResult>(INSPECT_KEY),
      this.deps.storage.get<AccountScanState>(ACCOUNT_SCAN_KEY),
      this.deps.getSession(domain),
      fetchLive(domain, this.deps.fetch),
    ]);

    const sameDomain = (url?: string) => !url || url.includes(stripWww(domain));
    const inspectCtx = inspect
      ? {
          console: inspect.console
            .filter((c) => sameDomain(c.url))
            .slice(0, 20)
            .map((c) => ({ level: c.level, text: sanitizeText(c.text), url: c.url, line: c.line })),
          network: inspect.network.slice(0, 20),
        }
      : undefined;

    let focus: Record<string, unknown> | undefined;
    let errorLog: string | undefined;
    let incidentLog: string | undefined;
    const suspectFiles: { file: string; content: string }[] = [];
    const confirmedFiles: string[] = [];
    const confirmedDetail: { file: string; damage_line: number | null; damage: string }[] = [];
    const source_excerpts: { file: string; line: number; code: string }[] = [];
    const verified: string[] = [];
    const investigation: InvestStep[] = [];
    const integrityCanonical: { file: string; missingLines: string[]; injectedLines: string[] }[] = [];

    if (live) {
      verified.push(...matchLogSignatures(live.body_excerpt).map((m) => `[halaman live] ${m}`));
      if (live.status === 508) {
        verified.push('[live] HTTP 508 Resource Limit Reached — LVE limit akun tercapai (BUKAN error kode); cek modul Resource Usage, cari proses boros / naikkan limit');
      }
    }

    if (session) {
      const site = await resolveSite(this.deps, session, domain).catch(() => null);
      if (!site) {
        focus = {
          domain,
          docroot: null,
          note: 'Domain TIDAK ditemukan di akun cPanel yang sedang login — kemungkinan jump-login ke akun yang salah.',
        };
      } else {
        onStep('📥 Baca error_log, daftar file & versi PHP…');

        // Wave 1 — parallel
        const [rawLog, itemsRaw, phpVer] = await Promise.all([
          readFileRaw(this.deps, session, site.docroot, 'error_log'),
          this.deps.uapi<FileItem[]>(session, 'Fileman', 'list_files', { dir: site.docroot, include_mime: '0' }).catch(() => [] as FileItem[]),
          phpVersionOf(this.deps, session, domain),
        ]);
        const items: FileItem[] = Array.isArray(itemsRaw) ? itemsRaw : [];
        if (rawLog?.trim()) {
          errorLog = sanitizeText(rawLog.split(/\r?\n/).filter(Boolean).slice(-60).join('\n')).slice(-5000);
          verified.push(...matchLogSignatures(errorLog).map((m) => `[error_log] ${m}`));
        }
        const fileNames = items.map((f) => f.file ?? '').filter(Boolean);
        const dirs = items.filter((f) => f.type === 'dir').map((f) => f.file ?? '');
        const huntDirs = [...PRIO.filter((d) => dirs.includes(d)), ...dirs.filter((d) => !PRIO.includes(d))].slice(0, 2);

        // Wave 2 — parallel
        const [analyzed, huntResults, cjRaw] = await Promise.all([
          analyzeSite(session, site.matched, site.docroot, items).catch(() => null),
          Promise.all(
            huntDirs.map(async (d) => ({ d, sub: await readFileRaw(this.deps, session, `${site.docroot}/${d}`, 'error_log') })),
          ),
          fileNames.includes('composer.json') ? readFileRaw(this.deps, session, site.docroot, 'composer.json') : Promise.resolve(null),
        ]);
        for (const { d, sub } of huntResults) {
          if (sub?.trim()) {
            const tail = sanitizeText(sub.split(/\r?\n/).filter(Boolean).slice(-30).join('\n')).slice(-2500);
            errorLog = `${errorLog ? `${errorLog}\n` : ''}--- ${d}/error_log ---\n${tail}`;
            verified.push(...matchLogSignatures(tail).map((m) => `[${d}/error_log] ${m}`));
          }
        }

        let config: Record<string, unknown> | undefined;
        let configFile: string | undefined;
        if (analyzed?.config) {
          const c = analyzed.config;
          config = {
            framework: c.framework,
            db_name: c.dbName,
            db_user: c.dbUser,
            db_host: c.dbHost,
            password_filled: c.passwordFilled,
            notes: c.extra.map((r) => r.value),
          };
          configFile = c.framework === 'WordPress' ? 'wp-config.php' : c.framework === 'Joomla' ? 'configuration.php' : '.env';
        } else if (analyzed?.unknownCandidates.length) {
          for (const cand of analyzed.unknownCandidates.slice(0, 2)) {
            const raw = await readFileRaw(this.deps, session, site.docroot, cand);
            if (!raw) continue;
            const g = parseGenericDbConfig(raw);
            if (g.host || g.name || g.user) {
              config = { framework: `custom (${cand})`, db_name: g.name, db_user: g.user, db_host: g.host };
              configFile = cand;
              break;
            }
            if (!configFile) configFile = cand;
          }
          config ??= { framework: 'unknown', config_candidates: analyzed.unknownCandidates };
        }

        if (config) {
          const host = config.db_host as string | undefined;
          if (host) {
            const hp = hostProblem(host);
            if (hp) verified.push(`[config] ${hp}`);
          }
          if (config.password_filled === false) verified.push('[config] Password DB di config KOSONG');
          const dbName = config.db_name as string | undefined;
          const dbUser = config.db_user as string | undefined;
          if (dbName || dbUser) {
            const [dbsRaw, usersRaw] = await Promise.all([
              this.deps.uapi<unknown[]>(session, 'Mysql', 'list_databases').catch(() => null),
              this.deps.uapi<unknown[]>(session, 'Mysql', 'list_users').catch(() => null),
            ]);
            const names = (list: unknown[] | null, key: string) =>
              list === null ? null : list.map((x) => (typeof x === 'string' ? x : String((x as Record<string, unknown>)[key] ?? ''))).filter(Boolean);
            const dbs = names(dbsRaw, 'database');
            const users = names(usersRaw, 'user');
            if (dbs && dbName) {
              const exists = dbs.some((d) => d.toLowerCase() === dbName.toLowerCase());
              config.db_exists_in_mysql = exists;
              if (!exists) verified.push(`[config] Database "${dbName}" TIDAK ADA di MySQL akun ini (yang ada: ${dbs.slice(0, 6).join(', ')})`);
            }
            if (users && dbUser) {
              const exists = users.some((u) => u.toLowerCase() === dbUser.toLowerCase());
              config.db_user_exists = exists;
              if (!exists) verified.push(`[config] User DB "${dbUser}" TIDAK ADA di MySQL akun ini (yang ada: ${users.slice(0, 6).join(', ')})`);
            }
            if (config.db_exists_in_mysql === true && config.db_user_exists === true && dbName && dbUser) {
              try {
                const priv = await this.deps.uapi<unknown[]>(session, 'Mysql', 'get_privileges_on_database', { user: dbUser, database: dbName });
                const assigned = Array.isArray(priv) && priv.length > 0;
                config.db_user_assigned = assigned;
                if (!assigned) {
                  verified.push(`[config] User "${dbUser}" BELUM di-assign ke database "${dbName}" (privilege kosong) — fix: cPanel MySQL Databases → Add User To Database → ALL PRIVILEGES`);
                }
              } catch { /* endpoint tak tersedia */ }
            }
          }
        }

        let config_excerpt: string | undefined;
        if (configFile) {
          const raw = await readFileRaw(this.deps, session, site.docroot, configFile);
          if (raw) {
            config_excerpt = `--- ${configFile} ---\n${redactConfig(raw).slice(0, 1800)}`;
            verified.push(...malwareHints(raw).map((h) => `[${configFile}] ${h}`));
          }
        }

        const listing = items.length
          ? items.map((f) => `${f.file}${f.type === 'dir' ? '/' : ''} (${f.nicemode ?? '?'})`).slice(0, 30)
          : undefined;

        const recent_top = items
          .filter((f) => f.type !== 'dir' && f.file)
          .map((f) => ({ p: f.file ?? '', m: Number(f.mtime ?? 0) }))
          .sort((x, y) => y.m - x.m)
          .slice(0, 10)
          .map((f) => `${f.p} (${new Date(f.m * 1000).toISOString().slice(0, 16)}Z)`);

        const nonTrivial = fileNames.filter((n) => !TRIVIAL.test(n));
        if (items.length > 0 && nonTrivial.length === 0) {
          verified.push('[setup] Docroot praktis KOSONG — aplikasi belum di-upload; ini bukan error kode');
        } else if (
          nonTrivial.some((n) => /\.zip$/i.test(n)) &&
          !fileNames.some((n) => /\.php$/i.test(n)) &&
          !items.some((f) => f.type === 'dir' && !TRIVIAL.test(f.file ?? ''))
        ) {
          verified.push(`[setup] Ada arsip ${nonTrivial.find((n) => /\.zip$/i.test(n))} tapi tidak ada file aplikasi — kemungkinan besar BELUM diekstrak`);
        }

        let composerPhp: string | undefined;
        if (cjRaw) {
          try {
            const req = (JSON.parse(cjRaw) as { require?: Record<string, string> }).require?.php;
            if (req) {
              composerPhp = req;
              const need = /(\d+)\.(\d+)/.exec(req);
              if (phpVer && need && parseFloat(phpVer) < parseFloat(`${need[1]}.${need[2]}`)) {
                verified.push(`[php] Versi PHP domain ${phpVer} DI BAWAH kebutuhan composer.json ("php": "${req}") — naikkan versi di MultiPHP Manager`);
              }
            }
          } catch { /* composer.json invalid */ }
        }

        if (errorLog) verified.push(...phpExtensionHints(errorLog).map((h) => `[php] ${h}`));

        const nowSec = Date.now() / 1000;
        const freshFiles = items
          .filter((f) => f.type !== 'dir' && f.file && nowSec - Number(f.mtime ?? 0) < 24 * 3600)
          .sort((a, b) => Number(b.mtime ?? 0) - Number(a.mtime ?? 0))
          .slice(0, 3);

        // Reproduksi insiden
        const logBaseline = [rawLog ?? '', ...huntResults.map((h) => h.sub ?? '')].join('\n');
        const [freshPhpReads] = await Promise.all([
          Promise.all(
            freshFiles
              .filter((f) => /\.php$/i.test(f.file ?? ''))
              .map(async (f) => ({ name: f.file ?? '', raw: await readFileRaw(this.deps, session, site.docroot, f.file ?? '') })),
          ),
          tick(
            '🎯 Reproduksi insiden — pancing error baru…',
            (async () => {
              await fetchLive(domain, this.deps.fetch);
              await new Promise((r) => setTimeout(r, 1500));
            })(),
          ),
        ]);
        for (const fr of freshPhpReads) {
          if (!fr.raw) continue;
          verified.push(...malwareHints(fr.raw).map((h) => `[${fr.name}] ${h}`));
        }

        const [reLog, ...reSubs] = await Promise.all([
          readFileRaw(this.deps, session, site.docroot, 'error_log'),
          ...huntDirs.map((d) => readFileRaw(this.deps, session, `${site.docroot}/${d}`, 'error_log')),
        ]);
        const afterLog = [reLog ?? '', ...reSubs.map((s2) => s2 ?? '')].join('\n');
        const freshLines = diffLogLines(logBaseline, afterLog);
        if (freshLines.length) {
          incidentLog = sanitizeText(freshLines.slice(-25).join('\n')).slice(-3000);
          verified.push(
            `[insiden] Error BARU tertulis saat halaman dibuka barusan — INI error yang SEDANG terjadi: ${sanitizeText(freshLines[freshLines.length - 1]).slice(0, 260)}`,
          );
          onStep(`🎯 Error BARU saat halaman dibuka: ${sanitizeText(freshLines[freshLines.length - 1]).slice(0, 120)}`);
          verified.push(...matchLogSignatures(incidentLog).map((m) => `[insiden] ${m}`));
          verified.push(...phpExtensionHints(incidentLog).map((h) => `[php] ${h}`));
        } else if (live && live.status >= 500) {
          verified.push(
            `[insiden] Halaman error (HTTP ${live.status}) TAPI tidak ada entri BARU di error_log — entri lama di log adalah SEJARAH, bukan penyebab sekarang; fokus ke file yang baru diubah ([fresh]/[kode])`,
          );
        }

        // Damaged files detection
        const damagedFiles: DamagedFile[] = [];
        const pushDamage = (file: string, raw: string, findings: string[], points: DamagePoint[]) => {
          if (damagedFiles.some((d) => d.file === file) || findings.length === 0) return;
          verified.push(...findings);
          damagedFiles.push({ file, raw, points });
          // Laporkan TEMUAN NYATA ke panel begitu ditemukan — jangan tahan
          // sampai akhir. Teknisi menunggu bermenit-menit; dia berhak tahu apa
          // yang sudah ketemu, bukan cuma nama fase yang sedang jalan.
          const where = points[0]?.line ? ` (baris ${points[0].line})` : '';
          onStep(`🔴 Ketemu — ${file}${where}: ${findings[0].replace(/^\[[a-z]+\]\s*/i, '').slice(0, 120)}`);
        };

        for (const fr of freshPhpReads) {
          if (!fr.raw) continue;
          const dr = damageFindings(fr.name, fr.raw);
          pushDamage(fr.name, fr.raw, dr.findings, dr.points);
        }

        // Forensik
        const { recent, cluster } = await tick('🔎 Forensik: file kode terakhir diubah…', huntRecentFiles(this.deps, session, site.docroot));
        if (cluster.length) {
          verified.push(
            `[cluster] ${cluster.length} file diubah dalam rentang <5 menit (${cluster.slice(0, 5).map((c) => c.file).join(', ')}${cluster.length > 5 ? ', …' : ''}) — pola INJEKSI MASSAL (indikasi malware); periksa file-file ini`,
          );
          onStep(`⚠️ ${cluster.length} file diubah <5 menit berbarengan — pola injeksi massal (indikasi malware)`);
        }
        const recentReads = await Promise.all(
          recent
            .slice(0, 8)
            .filter((r) => !damagedFiles.some((d) => d.file === r.file))
            .map(async (r) => ({ ...r, raw: await readFileRaw(this.deps, session, site.docroot, r.file) })),
        );
        for (const r of recentReads) {
          if (!r.raw) continue;
          const mins = Math.max(1, Math.round((Date.now() / 1000 - r.mtime) / 60));
          const when = mins < 1440 ? `${mins} menit lalu` : `${Math.round(mins / 1440)} hari lalu`;
          verified.push(`[fresh] ${r.file} diubah ${when} — tersangka insiden`);
          verified.push(...malwareHints(r.raw).map((h) => `[${r.file}] ${h}`));
          if (/\.(php|phtml|inc)$/i.test(r.file)) {
            const dr = damageFindings(r.file, r.raw);
            pushDamage(r.file, r.raw, dr.findings, dr.points);
          }
        }

        // Chain trace
        // BACKDOOR di folder yang tak dijangkau forensik mtime: file executable
        // di dalam pub/media|uploads|images (webshell) & paket vendor yang
        // berubah setelah deploy. Inilah sarang malware yang dulu terlewat
        // karena folder-folder itu di-skip demi kecepatan.
        const backdoors = await tick(
          '🕵️ Cari backdoor di folder unggahan & vendor…',
          huntBackdoors(this.deps, session, site.docroot),
        );
        for (const b of backdoors) {
          verified.push(`[backdoor] ${b.file}: ${b.reason}`);
          onStep(`🚨 Backdoor? — ${b.file}: ${b.reason.slice(0, 110)}`);
        }
        // Baca kandidat webshell teratas → konfirmasi dgn deteksi pola malware
        const backdoorReads = await Promise.all(
          backdoors
            .filter((b) => /\.(php\d?|phtml|phar)$/i.test(b.file))
            .slice(0, 3)
            .map(async (b) => {
              // readFileRaw butuh (dir, nama) TERPISAH — mengirim path bersarang
              // sbg nama file gagal di Fileman cPanel.
              const slash = b.file.lastIndexOf('/');
              const dir = slash < 0 ? site.docroot : `${site.docroot}/${b.file.slice(0, slash)}`;
              const name = slash < 0 ? b.file : b.file.slice(slash + 1);
              return { file: b.file, raw: await readFileRaw(this.deps, session, dir, name) };
            }),
        );
        for (const br of backdoorReads) {
          if (!br.raw) continue;
          const hints = malwareHints(br.raw);
          if (hints.length) {
            verified.push(...hints.map((h) => `[${br.file}] ${h}`));
            onStep(`☣️ Terkonfirmasi malware — ${br.file}: ${hints[0].slice(0, 100)}`);
          }
        }

        const chain = await tick('🧬 Telusuri rantai load dari index.php…', traceExecutionChain(this.deps, session, site.docroot));
        for (const cf of chain) {
          const dr = damageFindings(cf.file, cf.raw);
          pushDamage(cf.file, cf.raw, dr.findings, dr.points);
        }

        // Integrity check
        const readRel: ReadFn = async (rel) => {
          const slash = rel.lastIndexOf('/');
          return readFileRaw(this.deps, session, slash < 0 ? site.docroot : `${site.docroot}/${rel.slice(0, slash)}`, slash < 0 ? rel : rel.slice(slash + 1));
        };
        const stack = await detectStack(readRel).catch(() => ({ framework: null, version: null }) as StackInfo);
        if (stack.framework && stack.version) {
          onStep(`🧩 Stack terdeteksi: ${stack.framework} ${stack.version} — dibandingkan ke source resmi`);
          const WP_CRITICAL = ['index.php', 'wp-load.php', 'wp-settings.php', 'wp-blog-header.php', 'wp-includes/functions.php', 'wp-includes/load.php', 'wp-includes/plugin.php', 'wp-includes/formatting.php'];
          const cand = [...recent.map((r) => r.file), ...chain.map((c) => c.file), ...(stack.framework === 'wordpress' ? WP_CRITICAL : [])];
          const integrity = await tick(
            `🔗 Cek integritas file inti vs source resmi ${stack.framework} ${stack.version}…`,
            integrityCheck(stack, readRel, cand, onStep),
          );
          for (const f of integrity) {
            if (f.kind === 'deleted') {
              verified.push(`[integritas] ${f.summary}`);
              onStep(`🔴 Ketemu — ${f.file}: file inti HILANG dari server`);
              continue;
            }
            if (!f.serverRaw) continue;
            const point: DamagePoint = {
              line: f.firstMissingAt ?? 1,
              message:
                f.injectedLines.length > f.missingLines.length
                  ? `Kode ASING disisipkan (beda dari source resmi) — mis: ${f.injectedLines.slice(0, 2).join(' ⏐ ').slice(0, 160)}`
                  : `Kode HILANG vs source resmi — restore: ${f.missingLines.slice(0, 3).join(' ⏐ ').slice(0, 200)}`,
            };
            pushDamage(f.file, f.serverRaw, [`[integritas] ${f.summary}`], [point]);
            integrityCanonical.push({ file: f.file, missingLines: f.missingLines, injectedLines: f.injectedLines });
          }
        }

        // Nested error logs
        const nestedDirs = [...new Set([...recent.map((r) => r.file), ...chain.map((c) => c.file)]
          .map((f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''))
          .filter(Boolean))]
          .slice(0, 3);
        if (nestedDirs.length) {
          const nestedLogs = await Promise.all(nestedDirs.map((d) => readFileRaw(this.deps, session, `${site.docroot}/${d}`, 'error_log')));
          const nestedTail = nestedDirs
            .map((d, i) =>
              nestedLogs[i]?.trim()
                ? `--- ${d}/error_log ---\n${sanitizeText(nestedLogs[i]!.split(/\r?\n/).filter(Boolean).slice(-20).join('\n'))}`
                : '',
            )
            .filter(Boolean)
            .join('\n');
          if (nestedTail) {
            errorLog = `${errorLog ? `${errorLog}\n` : ''}${nestedTail}`;
            verified.push(...matchLogSignatures(nestedTail).map((m) => `[nested error_log] ${m}`));
          }
        }

        // Fatal locations from incident delta / live body
        const fatalText = incidentLog || live?.body_excerpt;
        const relOf = (abs: string) => (abs.startsWith(`${site.docroot}/`) ? abs.slice(site.docroot.length + 1) : abs);
        for (const loc of fatalLocationsFrom(fatalText).slice(0, 2)) {
          const rel = relOf(loc.file);
          if (damagedFiles.some((d) => d.file === rel)) continue;
          const slash = loc.file.lastIndexOf('/');
          if (slash < 0) continue;
          const raw = await readFileRaw(this.deps, session, loc.file.slice(0, slash), loc.file.slice(slash + 1));
          if (!raw) continue;
          const logLine = (fatalText ?? '')
            .split(/\r?\n/)
            .find((l) => new RegExp(`on line\\s+${loc.line}\\b`).test(l) || l.includes(loc.file));
          const point: DamagePoint = {
            line: loc.line,
            message: `PHP fatal/parse error di baris ini (dari log): ${sanitizeText(logLine ?? '').slice(0, 200) || 'lihat error_log'}`,
          };
          pushDamage(rel, raw, [`[kode] ${rel}: ${point.message}`], [point]);
        }

        for (const d of damagedFiles) {
          confirmedFiles.push(d.file);
          confirmedDetail.push({
            file: d.file,
            damage_line: d.points[0]?.line ?? null,
            damage: d.points[0]?.message ?? codeBalanceProblems(d.raw)[0] ?? 'struktur kode rusak',
          });
        }

        // Suspect files
        const addSuspect = (name: string, raw: string | null, points: DamagePoint[] = []) => {
          if (!raw || suspectFiles.length >= 3 || suspectFiles.some((sf) => sf.file === name)) return;
          const bad = new Set(points.map((p) => p.line));
          const numbered = raw
            .split(/\r?\n/)
            .slice(0, 1200)
            .map((l, i) => `${i + 1}${bad.has(i + 1) ? ' »RUSAK' : '|'} ${l}`)
            .join('\n');
          suspectFiles.push({ file: name, content: redactConfig(numbered).slice(0, 24_000) });
        };
        for (const d of damagedFiles) addSuspect(d.file, d.raw, d.points);
        if (incidentLog) {
          for (const loc of extractLocations(incidentLog).slice(0, 2)) {
            const slash = loc.file.lastIndexOf('/');
            if (slash < 0) continue;
            const raw = await readFileRaw(this.deps, session, loc.file.slice(0, slash), loc.file.slice(slash + 1));
            addSuspect(loc.file, raw);
          }
        }
        for (const fr of freshPhpReads) addSuspect(fr.name, fr.raw);

        focus = {
          domain,
          matched: site.matched,
          kind: site.kind,
          docroot: site.docroot,
          php_version: phpVer ?? undefined,
          composer_requires_php: composerPhp,
          config,
          config_excerpt,
          files: listing,
          recent_top: recent_top.length ? recent_top : undefined,
        };

        // Source excerpts
        const locText = `${incidentLog ?? ''}\n${errorLog ?? ''}\n${live?.body_excerpt ?? ''}\n${(inspectCtx?.console ?? []).map((c) => `${c.text} ${c.url ?? ''}:${c.line ?? ''}`).join('\n')}`;
        for (const loc of extractLocations(locText).slice(0, 3)) {
          const ex = await readSourceExcerpt(this.deps, session, loc.file, loc.line);
          if (ex) source_excerpts.push(ex);
        }

        // Investigator loop
        const stepEvidence = {
          incident_log: incidentLog,
          error_log: errorLog?.slice(-2500),
          verified_findings: verified.length ? verified : undefined,
          live,
          console: inspectCtx?.console.slice(0, 8).map((c) => c.text),
          http_status: live?.status,
        };
        const budget = confirmedFiles.length ? 0 : hasStrongFinding(verified) ? BUDGET_CONFIRM : BUDGET_FULL;
        const inv = await runInvestigation(
          this.deps, session, domain, site.docroot, budget, deadline,
          stepEvidence, onStep, tick, verified, isCancelled,
        );
        investigation.push(...inv);
      }
    }

    // Guard ganti client
    const scanIsForThisAccount = !scan || !session || scan.origin === session.origin;
    if (!scanIsForThisAccount) {
      verified.push('[guard] Hasil Scan Akun tersimpan berasal dari akun cPanel LAIN — diabaikan; jalankan Scan Akun untuk akun ini.');
    }

    // Anti-hallucination gate
    const codeConfirmed = confirmedFiles.length > 0;
    const cpanel = !codeConfirmed && scanIsForThisAccount ? cpanelContext(scan, domain) : {};
    const verifiedForAi = codeConfirmed
      ? verified.filter((v) => /^\[(kode|insiden|fresh|guard)\]/.test(v))
      : verified;
    const confirmedRoot = codeConfirmed
      ? {
          files: confirmedDetail,
          note: 'Program MEMASTIKAN file-file ini korup (blok/kurung tidak tertutup = PHP tidak bisa mem-parse & load file). INI akar masalahnya — bukan permission/PHP/config.',
        }
      : undefined;

    const baseContext = {
      focus_domain: domain,
      focus,
      confirmed_root: confirmedRoot,
      incident_log: incidentLog,
      suspect_files: suspectFiles.length ? suspectFiles : undefined,
      verified_findings: verifiedForAi.length ? verifiedForAi : undefined,
      investigation: codeConfirmed ? undefined : investigation.length ? trimTranscript(investigation) : undefined,
      live,
      inspect: codeConfirmed ? undefined : inspectCtx,
      error_log: codeConfirmed ? undefined : errorLog,
      source_excerpts: source_excerpts.length ? source_excerpts : undefined,
      integrity: integrityCanonical.length ? integrityCanonical : undefined,
      cpanel: Object.keys(cpanel).length ? cpanel : undefined,
    };

    const res = await synthesizeDiagnosis(
      this.deps,
      baseContext,
      codeConfirmed,
      confirmedDetail,
      confirmedFiles,
      tick,
      isCancelled,
    );

    if (res.ok === false && res.error === 'Diagnosis dibatalkan') {
      run.status = 'error' as const;
      run.error = res.error;
      await persistRun();
      return res;
    }

    run.at = Date.now();
    if (res.ok) {
      run.status = 'done';
      run.result = res.data;
    } else {
      run.status = 'error' as const;
      run.error = res.error;
      run.raw = res.raw;
    }
    await persistRun();
    return res;
  }

  async sendChatMessage(
    domain: string,
    userText: string,
    isRescan = false,
  ): Promise<AiResult<{ reply: string; suggested_actions?: string[] }>> {
    const key = deepDiagnoseKey(domain);
    const raw = await this.deps.storage.get<unknown>(key);
    const run = normalizeRun(raw);

    if (!run || !run.result) {
      return { ok: false, raw: '', error: 'Belum ada hasil diagnosa untuk domain ini.' };
    }

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: userText,
      timestamp: Date.now(),
      isRescan,
    };

    const history = [...(run.chatHistory ?? []), userMsg];
    run.chatHistory = history;
    run.chatBusy = true;
    await this.deps.storage.set(key, run);

    try {
      if (isRescan) {
        // Ambil bukti segar (live HTTP check & error_log cPanel terbaru jika ada sesi)
        const session = await this.deps.getSession(domain).catch(() => null);
        const live = await fetchLive(domain, this.deps.fetch).catch(() => null);
        let freshErrorLog: string[] = [];
        if (session) {
          try {
            const rawLog = await this.deps.uapi<{ content?: string } | string[]>(session, 'Fileman', 'get_file_content', {
              dir: 'public_html',
              file: 'error_log',
            });
            if (Array.isArray(rawLog)) {
              freshErrorLog = rawLog.slice(-30);
            } else if (rawLog && typeof rawLog === 'object' && typeof rawLog.content === 'string') {
              freshErrorLog = rawLog.content.split('\n').filter(Boolean).slice(-30);
            }
          } catch {}
        }

        const task = 'deep_diagnose_rescan';
        const context = {
          domain,
          initial_diagnosis: run.result,
          fresh_evidence: { live, recent_error_log: freshErrorLog.length > 0 ? freshErrorLog : undefined },
          user_instruction: userText,
        };
        const res = await askAi<{
          reply: string;
          status?: string;
          fresh_root_cause?: string;
          code_patches?: import('../ai').CodePatch[];
          suggested_actions?: string[];
        }>(
          task,
          context,
          (x) => {
            if (typeof x !== 'object' || x === null) return null;
            const obj = x as Record<string, unknown>;
            if (typeof obj.reply !== 'string') return null;
            return {
              reply: obj.reply,
              status: typeof obj.status === 'string' ? obj.status : undefined,
              fresh_root_cause: typeof obj.fresh_root_cause === 'string' ? obj.fresh_root_cause : undefined,
              code_patches: Array.isArray(obj.code_patches) ? (obj.code_patches as import('../ai').CodePatch[]) : undefined,
              suggested_actions: Array.isArray(obj.suggested_actions) ? (obj.suggested_actions as string[]) : undefined,
            };
          },
        );

        if (!res.ok) {
          const errMsg: ChatMessage = {
            id: `ai_err_${Date.now()}`,
            sender: 'ai',
            text: `⚠️ Gagal mendapatkan balasan AI: ${res.error}`,
            timestamp: Date.now(),
            isRescan: true,
          };
          run.chatHistory = [...run.chatHistory, errMsg];
          run.chatBusy = false;
          await this.deps.storage.set(key, run);
          return { ok: false, raw: res.raw, error: res.error };
        }

        if (res.data.code_patches && res.data.code_patches.length > 0) {
          run.result.codePatches = res.data.code_patches;
        }

        const aiMsg: ChatMessage = {
          id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sender: 'ai',
          text: res.data.reply,
          timestamp: Date.now(),
          isRescan: true,
          suggestedActions: res.data.suggested_actions,
        };

        run.chatHistory = [...run.chatHistory, aiMsg];
        run.chatBusy = false;
        await this.deps.storage.set(key, run);

        return { ok: true, data: { reply: res.data.reply, suggested_actions: res.data.suggested_actions } };
      } else {
        const task = 'deep_diagnose_chat';
        const context = {
          domain,
          initial_diagnosis: run.result,
          chat_history: history.map((m) => ({ sender: m.sender, text: m.text })),
          user_message: userText,
        };
        const res = await askAi<{ reply: string; suggested_actions?: string[] }>(
          task,
          context,
          (x) => {
            if (typeof x !== 'object' || x === null) return null;
            const obj = x as Record<string, unknown>;
            if (typeof obj.reply !== 'string') return null;
            return {
              reply: obj.reply,
              suggested_actions: Array.isArray(obj.suggested_actions) ? (obj.suggested_actions as string[]) : undefined,
            };
          },
        );

        if (!res.ok) {
          const errMsg: ChatMessage = {
            id: `ai_err_${Date.now()}`,
            sender: 'ai',
            text: `⚠️ Gagal mendapatkan balasan AI: ${res.error}`,
            timestamp: Date.now(),
            isRescan: false,
          };
          run.chatHistory = [...run.chatHistory, errMsg];
          run.chatBusy = false;
          await this.deps.storage.set(key, run);
          return { ok: false, raw: res.raw, error: res.error };
        }

        const aiMsg: ChatMessage = {
          id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sender: 'ai',
          text: res.data.reply,
          timestamp: Date.now(),
          isRescan: false,
          suggestedActions: res.data.suggested_actions,
        };

        run.chatHistory = [...run.chatHistory, aiMsg];
        run.chatBusy = false;
        await this.deps.storage.set(key, run);

        return { ok: true, data: res.data };
      }
    } catch (e) {
      run.chatBusy = false;
      await this.deps.storage.set(key, run);
      return { ok: false, raw: '', error: String(e) };
    }
  }
}
