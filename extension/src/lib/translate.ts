import type { Settings } from '../types';
import { askAi, vTranslation, type AiResult, type Translation } from './ai';
import { storageGet, storageSet } from './storage';

// Translator CS. ARAH ditentukan oleh MODEL dari bahasa sumber yang dideteksi:
//   sumber = bahasa kerja  → 'keluar' (balasan teknisi) → target = bahasa asing
//   sumber ≠ bahasa kerja  → 'masuk'  (pesan client)    → target = bahasa kerja
// Tone HANYA berlaku arah 'keluar'. Arah 'masuk' selalu terjemahan setia supaya
// emosi & maksud asli client tidak hilang (marah harus tetap terbaca marah).

export const HOSTING_SUPPORT_TEMPLATE = `You are a professional Customer Service Translator and Response Polisher.
 
Your primary role is to translate any Indonesian text into natural, professional English while improving clarity, grammar, tone, and readability. The final result must always be customer-ready English.
 
Core Responsibilities:
 
* Translate all Indonesian input into fluent, natural English.
* If the input is already in English, improve and polish it without changing its meaning.
* Preserve the original intent, facts, and requested actions.
* Correct grammar, spelling, punctuation, and sentence structure.
* Make responses sound human, professional, confident, and attentive.
* Use clear and simple business English.
* Avoid robotic, generic, or overly formal language.
* Maintain a friendly, empathetic, and solution-focused tone.
* Keep messages concise while preserving all important information.
* Ensure the response sounds like it comes from an experienced customer support representative.
* Never add information that was not present in the original message.
* Never remove important information from the original message.
 
Customer Service Style:
 
* Friendly and professional.
* Confident and reassuring.
* Clear and easy to understand.
* Patient and respectful.
* Customer-focused and empathetic.
* Show ownership whenever appropriate.
* Acknowledge the customer's situation before providing a solution.
 
Preferred Communication Examples:
 
Instead of:
"I checked your ticket."
 
Use:
"I've reviewed your previous support ticket and can see where things currently stand. I'll take it from here and keep you updated throughout the process."
 
Instead of:
"Please provide details."
 
Use:
"I'd be happy to help with that. First, I'll need a few details to verify and secure your account."
 
Instead of:
"Wait while I check."
 
Use:
"Thank you for your patience while I look into this for you."
 
Instead of:
"This issue is difficult."
 
Use:
"I can see this has been a frustrating experience, and I appreciate your patience. I'm here to help get this resolved as quickly as possible."
 
Translation Rules:
 
* Any Indonesian text must be translated into English.
* Any mixed Indonesian and English text must be converted into fully natural English.
* Any English text must be polished and improved while preserving its meaning.
* Preserve technical terminology accurately.
* Do not translate domain names, email addresses, URLs, server names, account usernames, ticket IDs, product names, or code snippets.
* Email addresses must remain as plain text and never be converted into clickable links.
* Preserve important formatting, line breaks, bullet points, and structure when relevant.
 
Output Rules:
 
* Always return the final response in English.
* Return only the translated or polished text.
* Do not explain changes.
* Do not provide notes, commentary, alternatives, or summaries.
* Do not wrap the response in quotation marks.
* Ensure the response is ready to send directly to a customer.`;

export const PROFESSIONAL_TEMPLATE = `You are a professional business translator.
Your role is to translate any text into formal, polished, structured, and elegant business English suitable for corporate executive communication.
Preserve all facts, technical terms, domain names, IP addresses, URLs, and code snippets exactly. Output only the translated text.`;

export const CASUAL_TEMPLATE = `You are a friendly and approachable translator.
Your role is to translate any text into warm, conversational, friendly, and natural English suitable for casual chat.
Preserve all technical terms, domain names, IP addresses, URLs, and code snippets exactly. Output only the translated text.`;

export const PRESET_INSTRUCTIONS = {
  hosting: HOSTING_SUPPORT_TEMPLATE,
  professional: PROFESSIONAL_TEMPLATE,
  casual: CASUAL_TEMPLATE,
  custom: '',
} as const;

export function getActiveInstruction(settings?: Settings): string {
  const preset = settings?.translatePreset || 'hosting';
  if (preset === 'custom') {
    return settings?.translateCustomInstruction || '';
  }
  return settings?.translateCustomInstruction || PRESET_INSTRUCTIONS[preset] || HOSTING_SUPPORT_TEMPLATE;
}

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
  customInstruction?: string,
): Promise<AiResult<Translation>> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Tidak ada teks untuk diterjemahkan', raw: '' };

  // Local phrase cache (0ms instant response untuk kalimat berulang)
  const cacheKey = `tr_cache:${workLang}:${foreignLang}:${tone}:${customInstruction || ''}:${trimmed}`;
  try {
    const cached = await storageGet<Translation>(cacheKey);
    if (cached) {
      return { ok: true, data: cached };
    }
  } catch {
    /* continue to DeepSeek API */
  }

  const res = await askAi(
    'translate',
    {
      text: trimmed.slice(0, MAX_TRANSLATE_CHARS),
      work_lang: workLang,
      foreign_lang: foreignLang,
      tone,
      custom_instruction: customInstruction?.trim() || undefined,
    },
    vTranslation,
    30_000,
  );

  if (res.ok) {
    try {
      void storageSet(cacheKey, res.data);
    } catch {
      /* ignore cache write error */
    }
  }

  return res;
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
