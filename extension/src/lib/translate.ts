import { askAi, vTranslation, type AiResult, type Translation } from './ai';

// Translator CS — dipakai tab Translate DAN shortcut seleksi di halaman.
// Sumber dideteksi otomatis; target & tone datang dari Settings.

export const TRANSLATE_TONES = [
  { id: 'sopan', label: 'Sopan / formal', hint: 'Baku & hormat — client korporat, komplain serius' },
  { id: 'friendly', label: 'Friendly / santai', hint: 'Hangat & ringan, tetap profesional' },
  { id: 'empati', label: 'Mohon maaf / empati', hint: 'Akui kendala & dampaknya — client kecewa, downtime' },
  { id: 'teknis', label: 'Teknis ringkas', hint: 'Padat, langsung ke instruksi' },
] as const;

export const TRANSLATE_LANGS = [
  { code: 'id', label: 'Indonesia' },
  { code: 'en', label: 'Inggris' },
  { code: 'ms', label: 'Melayu' },
  { code: 'zh', label: 'Mandarin' },
  { code: 'ja', label: 'Jepang' },
  { code: 'ar', label: 'Arab' },
] as const;

export const DEFAULT_TARGET = 'id';
export const DEFAULT_TONE = 'friendly';

/** Batas aman: teks sangat panjang membengkakkan biaya & waktu tanpa guna. */
export const MAX_TRANSLATE_CHARS = 8000;

export async function translateText(
  text: string,
  targetLang: string,
  tone: string,
): Promise<AiResult<Translation>> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Tidak ada teks untuk diterjemahkan', raw: '' };
  return askAi(
    'translate',
    { text: trimmed.slice(0, MAX_TRANSLATE_CHARS), target_lang: targetLang, tone },
    vTranslation,
    90_000,
  );
}

export const langLabel = (code: string): string =>
  TRANSLATE_LANGS.find((l) => l.code === code)?.label ?? code.toUpperCase();
