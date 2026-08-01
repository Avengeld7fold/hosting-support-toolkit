import { askAi, vDeepDiagnose, type AiResult, type DeepDiagnosis } from '../ai';
import type { DiagnoseDeps } from './common';
import { trimTranscript } from './investigator';

export async function synthesizeDiagnosis(
  deps: DiagnoseDeps,
  baseContext: Record<string, unknown>,
  codeConfirmed: boolean,
  confirmedDetail: { file: string; damage_line: number | null; damage: string }[],
  confirmedFiles: string[],
  tick: <T>(label: string, work: Promise<T>) => Promise<T>,
  isCancelled: () => boolean,
): Promise<AiResult<DeepDiagnosis>> {
  if (isCancelled()) {
    return { ok: false, error: 'Diagnosis dibatalkan', raw: '' };
  }

  let res = await tick('🧠 Menyimpulkan akar masalah…', askAi('deep_diagnose', baseContext, vDeepDiagnose, 300_000));

  if (isCancelled()) {
    return { ok: false, error: 'Diagnosis dibatalkan', raw: '' };
  }

  if (res.ok && codeConfirmed && !patchTouchesConfirmed(res.data, confirmedFiles)) {
    const correction = `Jawaban sebelumnya menunjuk "${res.data.rootLocation.file ?? res.data.diagnosis.slice(0, 60)}" — SALAH. Program MEMASTIKAN file korup: ${confirmedDetail
      .map((f) => `${f.file} (${f.damage})`)
      .join('; ')}. Ulangi: diagnosis, root_location, dan code_patches HARUS tentang file itu; tulis code_patches (action "insert_after" + anchor baris yang masih ada) untuk mengembalikan baris yang hilang.`;

    if (isCancelled()) {
      return { ok: false, error: 'Diagnosis dibatalkan', raw: '' };
    }

    const retry = await tick(
      '🔁 Koreksi diagnosis…',
      askAi('deep_diagnose', { ...baseContext, correction }, vDeepDiagnose, 300_000),
    );
    if (retry.ok) {
      res = patchTouchesConfirmed(retry.data, confirmedFiles)
        ? retry
        : {
            ok: true,
            data: {
              ...retry.data,
              rootLocation: { file: confirmedDetail[0].file, line: confirmedDetail[0].damage_line },
              evidence: [
                `Program memastikan ${confirmedDetail[0].file} korup: ${confirmedDetail[0].damage}`,
                ...retry.data.evidence,
              ],
              confidence: 'low',
            },
          };
    }
  }

  return res;
}

function patchTouchesConfirmed(result: DeepDiagnosis, confirmedFiles: string[]): boolean {
  if (confirmedFiles.length === 0) return true;
  const base = (p: string) => (p.split('/').pop() ?? p).toLowerCase();
  const set = new Set(confirmedFiles.map(base));
  if (result.rootLocation.file && set.has(base(result.rootLocation.file))) return true;
  return result.codePatches.some((p) => set.has(base(p.file)));
}
