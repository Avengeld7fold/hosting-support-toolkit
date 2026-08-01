// Kompatibilitas — semua import dari deep-diagnose.ts mengarah ke struktur baru.

import { DiagnoseRunner, type DiagnoseDeps } from './deep-diagnose/runner';
import { uapi } from './uapi-client';
import { findSessionForDomain } from './uapi-client';
import { storageGet, storageSet } from './storage';
import type { AiResult, DeepDiagnosis } from './ai';

export {
  DiagnoseRunner,
  deepDiagnoseKey,
  normalizeRun,
  type DiagnoseRun,
  type DiagnoseDeps,
  type InvestStep,
  type DamagedFile,
  type RecentFile,
} from './deep-diagnose/runner';

export {
  traceRedirects,
  safeResolve,
  extractLocations,
  fatalLocationsFrom,
  stripWww,
  STEP_LABEL,
  BUDGET_FULL,
  BUDGET_CONFIRM,
  DEADLINE_MS,
  READ_OK,
} from './deep-diagnose/common';

export {
  damageFindings,
  traceExecutionChain,
} from './deep-diagnose/chain-tracer';

export { huntRecentFiles } from './deep-diagnose/forensic-scanner';

export {
  trimTranscript,
  hasStrongFinding,
  patchTouchesConfirmed,
} from './deep-diagnose/investigator';

const defaultDeps: DiagnoseDeps = {
  uapi,
  getSession: (domain) => findSessionForDomain(domain),
  storage: { get: storageGet, set: storageSet },
};

/** Runner singleton — pakai DI asli (chrome.storage + uapi). Background & popup
 *  berbagi instance ini supaya state ditulis ke storage yang sama. */
export const defaultRunner = new DiagnoseRunner(defaultDeps);

export function markChainStart(domain: string): Promise<void> {
  return defaultRunner.markChainStart(domain);
}

/** Compatibility wrapper — delegates to defaultRunner instance. */
export function runDeepDiagnose(domain: string): Promise<AiResult<DeepDiagnosis>> {
  return defaultRunner.run(domain);
}
