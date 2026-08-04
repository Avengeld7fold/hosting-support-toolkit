import { askAi, vInvestigateAction, type InvestigateAction, type DeepDiagnosis } from '../ai';
import type { CpanelSession } from '../../types';
import type { DiagnoseDeps, InvestStep } from './common';
import {
  safeResolve, readFileRaw, traceRedirects, recentFiles, READ_OK, STEP_LABEL,
} from './common';
import { redactConfig, htaccessProblems, malwareHints, phpExtensionHints, codeBalanceProblems } from '../config-probe';
import { stripWww } from './common';

export { STEP_LABEL };

export function trimTranscript(steps: InvestStep[], perEntry = 3500, totalBudget = 24_000): InvestStep[] {
  const capped = steps.map((s) => ({
    ...s,
    result: s.result.length > perEntry ? `${s.result.slice(0, perEntry)}\n…(dipangkas)` : s.result,
  }));
  let total = capped.reduce((n, s) => n + s.result.length, 0);
  for (let i = 0; i < capped.length && total > totalBudget; i++) {
    total -= capped[i].result.length - 200;
    capped[i] = { ...capped[i], result: `${capped[i].result.slice(0, 200)}\n…(dipangkas — lihat hypothesis langkah ini)` };
  }
  return capped;
}

export function hasStrongFinding(verified: string[]): boolean {
  return verified.some((v) => /^\[(config|php|setup|insiden|kode)\]/.test(v));
}

export function patchTouchesConfirmed(result: DeepDiagnosis, confirmedFiles: string[]): boolean {
  if (confirmedFiles.length === 0) return true;
  const base = (p: string) => (p.split('/').pop() ?? p).toLowerCase();
  const set = new Set(confirmedFiles.map(base));
  if (result.rootLocation.file && set.has(base(result.rootLocation.file))) return true;
  return result.codePatches.some((p) => set.has(base(p.file)));
}

async function execAction(
  deps: DiagnoseDeps, s: CpanelSession, docroot: string, domain: string, a: InvestigateAction,
): Promise<string> {
  if (a.type === 'check_url') return traceRedirects(domain, a.path);

  if (a.type === 'php_info') {
    try {
      const d = await deps.uapi<{ vhost?: string; version?: string }[]>(s, 'LangPHP', 'php_get_vhost_versions');
      const rows = (Array.isArray(d) ? d : [])
        .map((v) => `${v.vhost ?? '?'}: ${v.version ?? '?'}`)
        .slice(0, 15);
      return rows.length ? rows.join('\n') : 'Tidak ada data versi PHP per domain';
    } catch (e) { return `Gagal ambil versi PHP: ${String(e)}`; }
  }

  if (a.type === 'db_check') {
    try {
      const d = await deps.uapi<unknown>(s, 'Mysql', 'check_database', { name: a.path });
      const rows = Array.isArray(d) ? d : [d];
      const txt = rows
        .map((r) => (typeof r === 'object' && r !== null ? JSON.stringify(r) : String(r)))
        .join('\n')
        .slice(0, 2000);
      return txt || 'CHECK TABLE selesai tanpa output — kemungkinan semua tabel OK';
    } catch (e) { return `Gagal cek database "${a.path}": ${String(e)}`; }
  }

  if (a.type === 'recent_files') return recentFiles(deps, s, docroot, a.path);

  const full = safeResolve(docroot, a.path);
  if (!full) return `DITOLAK: path "${a.path}" di luar docroot domain target`;

  if (a.type === 'list_dir') {
    try {
      const items = await deps.uapi<{ file?: string; type?: string; nicemode?: string }[]>(s, 'Fileman', 'list_files', { dir: full, include_mime: '0' });
      const list = (Array.isArray(items) ? items : [])
        .map((f) => `${f.file}${f.type === 'dir' ? '/' : ''} (${f.nicemode ?? '?'})`)
        .slice(0, 40);
      return list.length ? list.join('\n') : '(folder kosong / tidak terbaca)';
    } catch (e) { return `Gagal list folder: ${String(e)}`; }
  }

  const slash = full.lastIndexOf('/');
  const name = full.slice(slash + 1);
  if (!READ_OK.test(name)) return `DITOLAK: tipe file "${name}" tidak diizinkan (hanya file teks/config/log)`;
  const raw = await readFileRaw(deps, s, full.slice(0, slash), name);
  if (!raw) return 'File tidak ada / kosong / tidak terbaca';
  const start = (a.from ?? 1) - 1;
  const numbered = raw
    .split(/\r?\n/)
    .slice(start, start + 400)
    .map((l, i) => `${start + i + 1}| ${l}`)
    .join('\n');
  if (!numbered) return `File hanya ${raw.split(/\r?\n/).length} baris — "from" ${a.from} melewati akhir file`;
  return redactConfig(numbered).slice(0, 8000);
}

export async function runInvestigation(
  deps: DiagnoseDeps,
  s: CpanelSession,
  domain: string,
  docroot: string,
  budget: number,
  deadline: number,
  stepEvidence: Record<string, unknown>,
  onStep: (msg: string) => void,
  tick: <T>(label: string, work: Promise<T>) => Promise<T>,
  verified: string[],
  isCancelled?: () => boolean,
): Promise<InvestStep[]> {
  const investigation: InvestStep[] = [];
  const seen = new Set<string>();

  if (budget <= 0) {
    onStep(`✅ Akar terbukti — langsung tulis perbaikan`);
    return investigation;
  }

  onStep(`🧭 Investigasi (maks ${budget} langkah)…`);

  // Kegagalan SATU langkah (timeout/JSON kepotong/jaringan) dulu langsung
  // membatalkan SELURUH investigasi. Sekarang: coba ulang langkahnya, dan
  // menyerah HANYA bila dua langkah beruntun benar-benar gagal — akurasi
  // temuan lebih penting daripada waktu/biaya (keputusan user).
  const MAX_ATTEMPT = 3;
  let consecutiveFail = 0;

  for (let i = 0; i < budget; i++) {
    if (Date.now() > deadline) {
      onStep('⏱ Batas waktu — lanjut ke kesimpulan dengan bukti yang ada');
      break;
    }
    if (isCancelled?.()) {
      onStep('🛑 Dibatalkan pengguna');
      break;
    }
    const askStep = () =>
      askAi(
        'investigate_step',
        {
          focus: { domain, docroot },
          evidence: stepEvidence,
          transcript: investigation,
          steps_left: budget - i,
        },
        vInvestigateAction,
        180_000, // waktu bukan kendala; jangan gagal hanya karena AI lambat
      );

    let step = await tick('🤔 AI menimbang langkah berikutnya…', askStep());
    for (let attempt = 1; attempt < MAX_ATTEMPT && !step.ok; attempt++) {
      step = await tick(
        `↻ Ulangi langkah (percobaan ${attempt + 1}/${MAX_ATTEMPT}) — ${step.error}`,
        askStep(),
      );
    }
    if (!step.ok) {
      consecutiveFail++;
      onStep(`⚠️ Langkah gagal setelah ${MAX_ATTEMPT} percobaan — ${step.error}`);
      if (consecutiveFail >= 2) {
        onStep('⛔ Dua langkah beruntun gagal — lanjut ke kesimpulan dengan bukti yang ada');
        break;
      }
      continue; // satu langkah gagal TIDAK membatalkan sisa investigasi
    }
    consecutiveFail = 0;
    const a = step.data;
    if (a.type === 'done') {
      onStep(`✔ Penyelidikan selesai${a.reason ? ` — ${a.reason}` : ''}`);
      break;
    }
    const label = a.path || '(docroot)';
    const fromNote = a.from ? ` (dari baris ${a.from})` : '';
    const actionLabel = `${STEP_LABEL[a.type] ?? '•'} ${label}${fromNote}${a.reason ? ` — ${a.reason}` : ''}`;
    const key = `${a.type}:${a.path}:${a.from ?? 1}`;
    let result: string;
    if (seen.has(key)) {
      onStep(`${actionLabel} — dilewati (duplikat)`);
      result = 'SUDAH dijalankan sebelumnya — jangan ulangi; pilih aksi lain atau done.';
    } else {
      seen.add(key);
      result = await tick(actionLabel, execAction(deps, s, docroot, domain, a));
      if (a.type === 'read_file') {
        verified.push(...malwareHints(result).map((h) => `[${a.path}] ${h}`));
        verified.push(...phpExtensionHints(result).map((h) => `[php] ${h}`));
        if (/\.htaccess$/.test(a.path)) verified.push(...htaccessProblems(result).map((h) => `[${a.path}] ${h}`));
        if (/\.php$/i.test(a.path) && result.length < 7900 && !result.startsWith('DITOLAK')) {
          verified.push(...codeBalanceProblems(result).map((b) => `[kode] ${a.path}: ${b}`));
        }
      }
    }
    investigation.push({ type: a.type, path: a.path, reason: a.reason, hypothesis: a.hypothesis, result });
  }

  return investigation;
}
