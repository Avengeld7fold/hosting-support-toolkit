import { useEffect, useState } from 'react';
import type { AiResult, Translation } from '../../lib/ai';
import {
  DEFAULT_FOREIGN_LANG,
  DEFAULT_TONE,
  DEFAULT_WORK_LANG,
  directionSummary,
  langLabel,
  MAX_TRANSLATE_CHARS,
  translateText,
  TRANSLATE_LANGS,
  TRANSLATE_TONES,
} from '../../lib/translate';
import type { CustomShortcutSpec, Settings, Updater } from '../../types';
import { AiFailure } from '../components/ai-bits';
import CopyButton from '../components/CopyButton';
import Icon from '../components/Icon';

interface Props {
  settings: Settings;
  setSettings: (u: Updater<Settings>) => void;
}

const HOSTING_SUPPORT_TEMPLATE = `You are a professional Customer Service Translator and Response Polisher.
 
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

const PRESET_INSTRUCTIONS = {
  hosting: HOSTING_SUPPORT_TEMPLATE,
  professional: 'Gunakan Bahasa Inggris formal bisnis yang sopan, terstruktur, dan elegan.',
  casual: 'Gunakan Bahasa Inggris santai, hangat, dan bersahabat.',
  custom: '',
} as const;

const PRESET_SHORTCUTS: { id: string; label: string; spec: CustomShortcutSpec }[] = [
  {
    id: 'cmd-shift-l',
    label: '⌘ + Shift + L',
    spec: { key: 'l', code: 'KeyL', ctrl: false, meta: true, shift: true, alt: false, label: '⌘ + Shift + L' },
  },
  {
    id: 'cmd-shift-k',
    label: '⌘ + Shift + K',
    spec: { key: 'k', code: 'KeyK', ctrl: false, meta: true, shift: true, alt: false, label: '⌘ + Shift + K' },
  },
  {
    id: 'cmd-shift-u',
    label: '⌘ + Shift + U',
    spec: { key: 'u', code: 'KeyU', ctrl: false, meta: true, shift: true, alt: false, label: '⌘ + Shift + U' },
  },
  {
    id: 'alt-shift-l',
    label: '⌥ + Shift + L',
    spec: { key: 'l', code: 'KeyL', ctrl: false, meta: false, shift: true, alt: true, label: '⌥ + Shift + L' },
  },
];

export default function TranslateTab({ settings, setSettings }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AiResult<Translation> | null>(null);
  const [recordingShortcut, setRecordingShortcut] = useState(false);

  const work = settings.translateWorkLang || DEFAULT_WORK_LANG;
  const foreign = settings.translateForeignLang || DEFAULT_FOREIGN_LANG;
  const tone = settings.translateTone || DEFAULT_TONE;
  const savedInstruction =
    settings.translateCustomInstruction !== undefined
      ? settings.translateCustomInstruction
      : HOSTING_SUPPORT_TEMPLATE;
  const [instructionDraft, setInstructionDraft] = useState(savedInstruction);
  const currentPreset = instructionDraft === savedInstruction ? settings.translatePreset || 'hosting' : 'custom';

  const activeShortcut = settings.translateShortcut || PRESET_SHORTCUTS[0].spec;
  const tooLong = text.length > MAX_TRANSLATE_CHARS;

  useEffect(() => {
    setInstructionDraft(savedInstruction);
  }, [savedInstruction]);

  useEffect(() => {
    if (instructionDraft === savedInstruction) return;

    const timer = window.setTimeout(() => {
      setSettings((s) => ({
        ...s,
        translateCustomInstruction: instructionDraft,
        translatePreset: 'custom',
      }));
    }, 300);

    return () => window.clearTimeout(timer);
  }, [instructionDraft, savedInstruction, setSettings]);

  // Interactive Shortcut Recorder Keydown Handler
  useEffect(() => {
    if (!recordingShortcut) return;

    const handleRecord = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const ignoredKeys = ['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'Tab'];
      if (ignoredKeys.includes(e.key)) return;

      const isMac = navigator.platform.toUpperCase().includes('MAC');
      const parts: string[] = [];
      if (e.metaKey) parts.push(isMac ? '⌘' : 'Win');
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push(isMac ? '⌥' : 'Alt');
      if (e.shiftKey) parts.push('Shift');
      parts.push(e.key.toUpperCase());

      const label = parts.join(' + ');

      const newSpec: CustomShortcutSpec = {
        key: e.key.toLowerCase(),
        code: e.code,
        ctrl: e.ctrlKey,
        meta: e.metaKey,
        shift: e.shiftKey,
        alt: e.altKey,
        label,
      };

      setSettings((s) => ({ ...s, translateShortcut: newSpec }));
      setRecordingShortcut(false);
    };

    window.addEventListener('keydown', handleRecord, true);
    return () => window.removeEventListener('keydown', handleRecord, true);
  }, [recordingShortcut, setSettings]);

  const run = async () => {
    if (!text.trim() || busy || tooLong) return;
    setBusy(true);
    setRes(await translateText(text, work, foreign, tone, instructionDraft));
    setBusy(false);
  };

  const setPresetMode = (mode: 'hosting' | 'professional' | 'casual' | 'custom') => {
    const prompt = mode === 'custom' ? savedInstruction : PRESET_INSTRUCTIONS[mode];
    setInstructionDraft(prompt);
    setSettings((s) => ({
      ...s,
      translatePreset: mode,
      translateCustomInstruction: prompt,
    }));
  };

  const langOpts = TRANSLATE_LANGS.map((l) => (
    <option key={l.code} value={l.code}>
      {l.label}
    </option>
  ));

  return (
    <div className="space-y-3">
      <section className="glass-card">
        <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
          <span className="panel-icon"><Icon name="globe" size={13} /></span>
          <h2 className="panel-title">AI Translator Studio</h2>
          <span className="ml-auto text-[10px] text-sky-400 font-mono font-semibold">{activeShortcut.label}</span>
        </header>

        <div className="space-y-2.5 px-3 py-2.5">
          {/* Custom Shortcut Keyboard Studio */}
          <div className="space-y-1.5 rounded-lg border border-white/[0.06] bg-black/20 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-300">Shortcut Keyboard Translator</span>
              <span className="font-mono text-[10px] text-sky-300 bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded">
                {activeShortcut.label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PRESET_SHORTCUTS.map((sc) => (
                <button
                  key={sc.id}
                  onClick={() => {
                    setSettings((s) => ({ ...s, translateShortcut: sc.spec }));
                    setRecordingShortcut(false);
                  }}
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    activeShortcut.label === sc.label
                      ? 'border border-sky-500/40 bg-sky-500/20 text-sky-300'
                      : 'border border-white/[0.06] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08]'
                  }`}
                >
                  {sc.label}
                </button>
              ))}

              <button
                onClick={() => setRecordingShortcut((v) => !v)}
                className={`ml-auto rounded px-2.5 py-0.5 text-[10px] font-semibold transition-all ${
                  recordingShortcut
                    ? 'animate-pulse border border-rose-500/50 bg-rose-500/20 text-rose-300'
                    : 'border border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                }`}
              >
                {recordingShortcut ? 'Tekan Kombinasi Tombol...' : 'Rekam Shortcut Custom'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500">Bahasa saya</span>
            <select
              value={work}
              onChange={(e) => setSettings((s) => ({ ...s, translateWorkLang: e.target.value }))}
              className="h-7 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-200 focus:border-sky-600 focus:outline-none"
            >
              {langOpts}
            </select>

            {/* Tombol Tukar Bahasa (Swap ⇄) ala Google Translate */}
            <button
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  translateWorkLang: foreign,
                  translateForeignLang: work,
                }))
              }
              title="Tukar Bahasa Saya ⇄ Bahasa Client"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.06] text-slate-300 transition-all hover:border-sky-500/40 hover:bg-sky-500/20 hover:text-sky-300 active:scale-95"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 7H4m0 0l4-4M4 7l4 4M8 17h12m0 0l-4-4m4 4l-4 4" />
              </svg>
            </button>

            <span className="text-slate-500">Bahasa client</span>
            <select
              value={foreign}
              onChange={(e) => setSettings((s) => ({ ...s, translateForeignLang: e.target.value }))}
              className="h-7 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-200 focus:border-sky-600 focus:outline-none"
            >
              {langOpts}
            </select>
          </div>

          <p className="rounded-md border border-white/[0.05] bg-white/[0.02] px-2 py-1.5 text-[10px] leading-relaxed text-slate-500">
            Tulis {langLabel(work)} → keluar <b className="text-slate-400">{langLabel(foreign)}</b>. Tekan{' '}
            <b className="font-mono text-sky-400">{activeShortcut.label}</b> di kolom ketik/chat box web mana pun untuk terjemahkan & replace langsung!
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Tone</span>
            <select
              value={tone}
              onChange={(e) => setSettings((s) => ({ ...s, translateTone: e.target.value }))}
              className="h-7 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-200 focus:border-sky-600 focus:outline-none"
            >
              {TRANSLATE_TONES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-slate-600">hanya untuk balasan keluar</span>

            <button
              onClick={() => void run()}
              disabled={busy || !text.trim() || tooLong}
              className="ml-auto h-7 shrink-0 rounded-md bg-sky-600/90 px-3 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-50"
            >
              {busy ? 'Menerjemahkan…' : 'Terjemahkan'}
            </button>
          </div>

          {/* Custom Instruction & Persona Studio */}
          <div className="space-y-1.5 rounded-lg border border-white/[0.06] bg-black/20 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-300">Custom System Instruction AI</span>
              <span className="text-[10px] text-slate-500">Preset Quick-Switcher</span>
            </div>

            <div className="flex flex-wrap gap-1">
              {[
                { id: 'hosting', label: 'Hosting Support', icon: 'settings' as const },
                { id: 'professional', label: 'Professional', icon: 'building' as const },
                { id: 'casual', label: 'Casual', icon: 'person' as const },
                { id: 'custom', label: 'Custom', icon: 'code' as const },
              ].map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPresetMode(p.id as 'hosting' | 'professional' | 'casual' | 'custom')}
                  className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[10px] font-medium transition-colors ${
                    currentPreset === p.id
                      ? 'border border-sky-500/40 bg-sky-500/20 text-sky-300 shadow-[0_1px_4px_rgba(0,0,0,0.2)]'
                      : 'border border-white/[0.06] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200'
                  }`}
                >
                  <Icon name={p.icon} size={11} />
                  <span>{p.label}</span>
                </button>
              ))}
            </div>

            <textarea
              value={instructionDraft}
              onChange={(e) => setInstructionDraft(e.target.value)}
              rows={6}
              placeholder="Masukkan instruksi persona khusus untuk AI di sini..."
              className="w-full resize-y rounded-md border border-white/[0.08] bg-black/30 p-2 text-[11px] leading-relaxed text-slate-200 placeholder:text-slate-600 focus:border-sky-600 focus:outline-none font-mono"
            />
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void run();
            }}
            rows={4}
            placeholder="Tempel atau ketik teks di sini… (Cmd+Enter untuk terjemahkan)"
            className="w-full resize-y rounded-lg border border-white/[0.08] bg-black/25 p-2.5 text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 focus:border-sky-600 focus:outline-none"
          />
          <div className="flex items-center justify-between text-[10px]">
            <span className={tooLong ? 'text-rose-400' : 'text-slate-600'}>
              {text.length.toLocaleString('id-ID')} / {MAX_TRANSLATE_CHARS.toLocaleString('id-ID')} karakter
            </span>
            <span className="text-slate-600">
              Shortcut <b className="font-mono text-sky-400">{activeShortcut.label}</b> di kolom ketik
            </span>
          </div>
        </div>
      </section>

      {res && !res.ok && <AiFailure error={res.error} raw={res.raw} busy={busy} onRetry={() => void run()} />}

      {res?.ok && (
        <section className="glass-card">
          <header className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-3 py-2">
            <span className="panel-icon"><Icon name="doc" size={13} /></span>
            <h2 className="panel-title">Hasil</h2>
            <span
              className={`text-[10px] ${res.data.direction === 'keluar' ? 'text-emerald-400/90' : 'text-sky-400/90'}`}
            >
              {directionSummary(res.data, tone)}
            </span>
            <span className="ml-auto">
              <CopyButton small label="Salin" text={res.data.translated} />
            </span>
          </header>
          <div className="space-y-2 px-3 py-2.5">
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-100">{res.data.translated}</p>
            {res.data.note && (
              <p className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-relaxed text-amber-300">
                {res.data.note}
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
