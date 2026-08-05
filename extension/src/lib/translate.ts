import { askAi, vTranslation, type AiResult, type Translation } from './ai';

// Translator CS. ARAH ditentukan oleh MODEL dari bahasa sumber yang dideteksi:
//   sumber = bahasa kerja  → 'keluar' (balasan teknisi) → target = bahasa asing
//   sumber ≠ bahasa kerja  → 'masuk'  (pesan client)    → target = bahasa kerja
// Tone HANYA berlaku arah 'keluar'. Arah 'masuk' selalu terjemahan setia supaya
// emosi & maksud asli client tidak hilang (marah harus tetap terbaca marah).

export const TRANSLATE_TONES = [
  { id: 'none', label: 'Tanpa tone (setia)', hint: 'Pertahankan nada asli apa adanya — default' },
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

export const DEFAULT_WORK_LANG = 'id'; // bahasa teknisi
export const DEFAULT_FOREIGN_LANG = 'en'; // bahasa client
export const DEFAULT_TONE = 'none';

/** Teks sangat panjang membengkakkan biaya & waktu tanpa guna. */
export const MAX_TRANSLATE_CHARS = 8000;

export async function translateText(
  text: string,
  workLang: string,
  foreignLang: string,
  tone: string,
): Promise<AiResult<Translation>> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Tidak ada teks untuk diterjemahkan', raw: '' };
  return askAi(
    'translate',
    {
      text: trimmed.slice(0, MAX_TRANSLATE_CHARS),
      work_lang: workLang,
      foreign_lang: foreignLang,
      tone,
    },
    vTranslation,
    90_000,
  );
}

export const langLabel = (code: string): string =>
  TRANSLATE_LANGS.find((l) => l.code === code)?.label ?? (code ? code.toUpperCase() : '—');

/** Ringkasan arah untuk ditampilkan ke user — apa yang BENAR-BENAR terjadi. */
export function directionSummary(t: Translation, tone: string): string {
  const arah =
    t.direction === 'keluar' ? 'balasan keluar' : t.direction === 'masuk' ? 'pesan masuk' : 'arah tak diketahui';
  const toneNote =
    t.tone_applied
      ? `tone diterapkan`
      : tone && tone !== 'none' && t.direction === 'masuk'
        ? 'terjemahan setia — tone tidak diterapkan (arah masuk)'
        : 'terjemahan setia';
  return `${t.detected_source} → ${langLabel(t.target_lang)} · ${arah} · ${toneNote}`;
}
