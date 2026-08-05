export { type AiDeps } from './ai-client';
export { AIClient } from './ai-client';
export { askAi } from './ai-client';
export type { AiResult } from './ai-client';

// ---- Skema output per task + validatornya ----

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const s = (x: unknown): x is string => typeof x === 'string';
const strArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(s);

export type Confidence = 'high' | 'medium' | 'low';
const conf = (x: unknown): Confidence => (x === 'high' || x === 'medium' || x === 'low' ? x : 'low');

export interface RootCause {
  diagnosis: string;
  evidence: string[];
  confidence: Confidence;
  suggested_fix: string;
  need_escalation: boolean;
}

export const vRootCause = (x: unknown): RootCause | null =>
  isObj(x) && s(x.diagnosis) && strArr(x.evidence) && s(x.suggested_fix)
    ? {
        diagnosis: x.diagnosis,
        evidence: x.evidence,
        confidence: conf(x.confidence),
        suggested_fix: x.suggested_fix,
        need_escalation: x.need_escalation === true,
      }
    : null;

export type InvestigateType = 'read_file' | 'list_dir' | 'recent_files' | 'check_url' | 'db_check' | 'php_info' | 'done';

export interface InvestigateAction {
  type: InvestigateType;
  path: string;
  from?: number;
  reason: string;
  hypothesis?: string;
}

const INVEST_TYPES: InvestigateType[] = ['read_file', 'list_dir', 'recent_files', 'check_url', 'db_check', 'php_info', 'done'];

export const vInvestigateAction = (x: unknown): InvestigateAction | null => {
  if (!isObj(x)) return null;
  const a = isObj(x.action) ? x.action : x;
  const t = a.type;
  if (!INVEST_TYPES.includes(t as InvestigateType)) return null;
  if ((t === 'read_file' || t === 'check_url' || t === 'db_check') && !s(a.path)) return null;
  return {
    type: t as InvestigateType,
    path: s(a.path) ? a.path : '',
    from: typeof a.from === 'number' && a.from > 1 ? Math.floor(a.from) : undefined,
    reason: s(a.reason) ? a.reason : '',
    hypothesis: s(x.hypothesis) ? x.hypothesis : s(a.hypothesis) ? a.hypothesis : undefined,
  };
};

export interface CodePatch {
  file: string;
  line: number | null;
  action: 'replace' | 'insert_after';
  anchor: string | null;
  before: string | null;
  after: string;
  note: string;
}

const vPatch = (p: unknown): CodePatch | null => {
  if (!isObj(p) || !s(p.file) || !s(p.after) || !p.after.trim()) return null;
  const action = p.action === 'insert_after' ? 'insert_after' : 'replace';
  const before = s(p.before) && p.before.trim() ? p.before : null;
  const anchor = s(p.anchor) && p.anchor.trim() ? p.anchor : null;
  if (action === 'replace' && (!before || before === p.after)) return null;
  if (action === 'insert_after' && !anchor) return null;
  return {
    file: p.file,
    line: typeof p.line === 'number' ? p.line : null,
    action,
    anchor,
    before,
    after: p.after,
    note: s(p.note) ? p.note : '',
  };
};

export interface DeepDiagnosis {
  diagnosis: string;
  rootLocation: { file: string | null; line: number | null };
  evidence: string[];
  confidence: Confidence;
  suggested_fix: string;
  fixSteps: string[];
  codePatches: CodePatch[];
  need_escalation: boolean;
}

/** Ubah apa pun jadi daftar string — model kadang menulis evidence sebagai
 *  objek {file, reason} alih-alih string; dulu itu membuang SELURUH jawaban. */
const toStrArr = (x: unknown): string[] =>
  Array.isArray(x)
    ? x
        .map((i) =>
          s(i) ? i : isObj(i) ? Object.values(i).filter(s).join(' — ') || JSON.stringify(i) : String(i),
        )
        .filter((v) => v.trim() !== '')
    : [];

export const vDeepDiagnose = (x: unknown): DeepDiagnosis | null => {
  // HANYA diagnosis yang wajib. Sisanya di-coerce/di-default: menolak total
  // karena satu field pelengkap berarti membuang analisa yang sudah benar dan
  // menampilkan JSON mentah ke teknisi (kasus nyata: Magento 503).
  if (!isObj(x) || !s(x.diagnosis) || x.diagnosis.trim() === '') return null;
  const loc = isObj(x.root_location) ? x.root_location : {};
  const rawPatches = Array.isArray(x.code_patches) ? x.code_patches : x.code_patch ? [x.code_patch] : [];
  const codePatches = rawPatches.map(vPatch).filter((p): p is CodePatch => p !== null).slice(0, 4);
  return {
    diagnosis: x.diagnosis,
    rootLocation: {
      file: s(loc.file) && loc.file ? loc.file : null,
      line: typeof loc.line === 'number' ? loc.line : null,
    },
    evidence: toStrArr(x.evidence),
    confidence: conf(x.confidence),
    suggested_fix: s(x.suggested_fix) && x.suggested_fix.trim() !== ''
      ? x.suggested_fix
      : (toStrArr(x.fix_steps)[0] ?? 'Lihat langkah perbaikan & bukti di bawah.'),
    fixSteps: toStrArr(x.fix_steps),
    codePatches,
    need_escalation: x.need_escalation === true,
  };
};

export interface Translation {
  translated: string;
  detected_source: string;
  target_lang: string;
  /** 'keluar' = balasan teknisi ke client (tone boleh dipakai);
   *  'masuk'  = pesan client ke teknisi (WAJIB terjemahan setia). */
  direction: 'masuk' | 'keluar' | null;
  tone_applied: boolean;
  same_language: boolean;
  note: string;
}

// Pemaaf by design: hanya `translated` yang wajib. Menolak seluruh jawaban
// karena satu field pelengkap = membuang terjemahan yang sudah benar.
export const vTranslation = (x: unknown): Translation | null => {
  if (!isObj(x) || !s(x.translated) || x.translated.trim() === '') return null;
  const dir = x.direction === 'masuk' || x.direction === 'keluar' ? x.direction : null;
  return {
    translated: x.translated,
    detected_source: s(x.detected_source) ? x.detected_source : '—',
    target_lang: s(x.target_lang) ? x.target_lang : '',
    direction: dir,
    tone_applied: x.tone_applied === true,
    same_language: x.same_language === true,
    note: s(x.note) ? x.note : '',
  };
};

export interface LogTranslation {
  explanation: string;
  probable_cause: string;
  suggested_fix: string;
  confidence: Confidence;
}

export const vLogTranslation = (x: unknown): LogTranslation | null =>
  isObj(x) && s(x.explanation) && s(x.probable_cause) && s(x.suggested_fix)
    ? { explanation: x.explanation, probable_cause: x.probable_cause, suggested_fix: x.suggested_fix, confidence: conf(x.confidence) }
    : null;

export interface DraftReply {
  reply_client: string;
  note_internal: string;
}

export const vDraftReply = (x: unknown): DraftReply | null =>
  isObj(x) && s(x.reply_client) && s(x.note_internal)
    ? { reply_client: x.reply_client, note_internal: x.note_internal }
    : null;

export interface QaAnswer {
  answer: string;
  confidence: Confidence;
  need_escalation: boolean;
}

export const vQaAnswer = (x: unknown): QaAnswer | null =>
  isObj(x) && s(x.answer)
    ? { answer: x.answer, confidence: conf(x.confidence), need_escalation: x.need_escalation === true }
    : null;

export interface TriageResult {
  modules: string[];
  first_action: string;
  reasoning: string;
}

export const vTriage = (x: unknown): TriageResult | null =>
  isObj(x) && strArr(x.modules) && s(x.first_action)
    ? { modules: x.modules, first_action: x.first_action, reasoning: s(x.reasoning) ? x.reasoning : '' }
    : null;

export interface BuiltCommand {
  command: string;
  explanation: string;
  caution: string;
}

export const vCommand = (x: unknown): BuiltCommand | null =>
  isObj(x) && s(x.command) && s(x.explanation)
    ? { command: x.command, explanation: x.explanation, caution: s(x.caution) ? x.caution : '' }
    : null;

export interface ExtractedTicket {
  ticket_title: string;
  body: string;
}

export const vTickets = (x: unknown): ExtractedTicket[] | null => {
  if (!isObj(x) || !Array.isArray(x.tickets) || x.tickets.length === 0) return null;
  const tickets: ExtractedTicket[] = [];
  for (const t of x.tickets) {
    if (!isObj(t) || !s(t.body) || !t.body.trim()) return null;
    tickets.push({
      body: t.body.trim(),
      ticket_title: s(t.ticket_title) && t.ticket_title ? t.ticket_title : 'Support Escalation Ticket',
    });
  }
  return tickets;
};

const rel = (x: unknown): 'high' | 'medium' | 'low' => (x === 'high' || x === 'medium' || x === 'low' ? x : 'low');

export interface Pattern {
  finding: string;
  domains: string[];
  suggestion: string;
  confidence: Confidence;
}

export const vPatterns = (x: unknown): Pattern[] | null => {
  if (!isObj(x) || !Array.isArray(x.patterns)) return null;
  const out: Pattern[] = [];
  for (const p of x.patterns) {
    if (!isObj(p) || !s(p.finding) || !s(p.suggestion)) return null;
    out.push({
      finding: p.finding,
      domains: strArr(p.domains) ? p.domains : [],
      suggestion: p.suggestion,
      confidence: conf(p.confidence),
    });
  }
  return out;
};

export interface SearchMatch {
  domain: string;
  why: string;
  relevance: 'high' | 'medium' | 'low';
}

export const vSearchMatches = (x: unknown): SearchMatch[] | null => {
  if (!isObj(x) || !Array.isArray(x.matches)) return null;
  const out: SearchMatch[] = [];
  for (const m of x.matches) {
    if (!isObj(m) || !s(m.domain) || !s(m.why)) return null;
    out.push({ domain: m.domain, why: m.why, relevance: rel(m.relevance) });
  }
  return out;
};

export interface ScreenshotRead {
  error_text: string;
  interpretation: string;
  suggested_next_step: string;
  confidence: Confidence;
}

export const vScreenshotRead = (x: unknown): ScreenshotRead | null =>
  isObj(x) && s(x.interpretation) && s(x.suggested_next_step)
    ? {
        error_text: s(x.error_text) ? x.error_text : '',
        interpretation: x.interpretation,
        suggested_next_step: x.suggested_next_step,
        confidence: conf(x.confidence),
      }
    : null;
