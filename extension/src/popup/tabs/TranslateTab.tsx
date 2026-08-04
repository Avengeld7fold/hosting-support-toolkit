import { useState } from 'react';
import type { AiResult, Translation } from '../../lib/ai';
import {
  DEFAULT_TARGET,
  DEFAULT_TONE,
  langLabel,
  MAX_TRANSLATE_CHARS,
  translateText,
  TRANSLATE_LANGS,
  TRANSLATE_TONES,
} from '../../lib/translate';
import type { Settings, Updater } from '../../types';
import { AiFailure } from '../components/ai-bits';
import CopyButton from '../components/CopyButton';
import Icon from '../components/Icon';

interface Props {
  settings: Settings;
  setSettings: (u: Updater<Settings>) => void;
}

export default function TranslateTab({ settings, setSettings }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AiResult<Translation> | null>(null);

  const target = settings.translateTarget || DEFAULT_TARGET;
  const tone = settings.translateTone || DEFAULT_TONE;
  const tooLong = text.length > MAX_TRANSLATE_CHARS;

  const run = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setRes(await translateText(text, target, tone));
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <section className="glass-card">
        <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
          <Icon name="globe" size={13} className="text-slate-500" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Translator</h2>
          <span className="ml-auto text-[10px] text-slate-600">bahasa sumber dideteksi otomatis</span>
        </header>

        <div className="space-y-2.5 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="text-[11px] text-slate-500">Ke</label>
            <select
              value={target}
              onChange={(e) => setSettings((s) => ({ ...s, translateTarget: e.target.value }))}
              className="h-7 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-200 focus:border-sky-600 focus:outline-none"
            >
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>

            <label className="ml-2 text-[11px] text-slate-500">Tone</label>
            <select
              value={tone}
              onChange={(e) => setSettings((s) => ({ ...s, translateTone: e.target.value }))}
              className="h-7 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-200 focus:border-sky-600 focus:outline-none"
            >
              {TRANSLATE_TONES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>

            <button
              onClick={() => void run()}
              disabled={busy || !text.trim() || tooLong}
              className="ml-auto h-7 shrink-0 rounded-md bg-sky-600/90 px-3 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-50"
            >
              {busy ? 'Menerjemahkan…' : 'Terjemahkan'}
            </button>
          </div>

          <p className="text-[10px] leading-relaxed text-slate-500">
            {TRANSLATE_TONES.find((t) => t.id === tone)?.hint}
          </p>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void run();
            }}
            rows={5}
            placeholder="Tempel teks client di sini… (Cmd+Enter untuk terjemahkan)"
            className="w-full resize-y rounded-lg border border-white/[0.08] bg-black/25 p-2.5 text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 focus:border-sky-600 focus:outline-none"
          />
          <div className="flex items-center justify-between text-[10px]">
            <span className={tooLong ? 'text-rose-400' : 'text-slate-600'}>
              {text.length.toLocaleString('id-ID')} / {MAX_TRANSLATE_CHARS.toLocaleString('id-ID')} karakter
            </span>
            <span className="text-slate-600">
              Blok teks di halaman lalu tekan <b className="text-slate-400">Cmd+Shift+Y</b> — hasilnya langsung tersalin
            </span>
          </div>
        </div>
      </section>

      {res && !res.ok && <AiFailure error={res.error} raw={res.raw} busy={busy} onRetry={() => void run()} />}

      {res?.ok && (
        <section className="glass-card">
          <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Hasil</h2>
            <span className="text-[10px] text-slate-500">
              {res.data.detected_source} → {langLabel(target)}
              {res.data.same_language && ' · sudah sama, hanya disesuaikan tone'}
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
