import { useEffect, useState } from 'react';
import type { Settings, Updater } from '../../types';
import { storageGet } from '../../lib/storage';
import { TICKET_GENERATE_KEY, type TicketGenerateState, type TicketTemplateId, skeletonTemplate } from '../../lib/ticket-generate';
import { AiFailure } from '../components/ai-bits';
import CopyButton from '../components/CopyButton';
import Icon from '../components/Icon';
import TagMultiSelect from '../components/TagMultiSelect';

const TONE_PRESETS = [
  'Friendly',
  'Professional',
  'Formal',
  'Empathetic',
  'Concise',
  'Apologetic',
  'Reassuring',
  'Firm',
  'Technical',
  'Warm',
];

const TEMPLATE_LABELS: { id: TicketTemplateId; label: string }[] = [
  { id: 'v1', label: 'Template 1' },
  { id: 'v2', label: 'Template 2' },
];

const hasChromeStorage = typeof chrome !== 'undefined' && !!chrome.storage?.local;
const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

interface Props {
  settings: Settings;
  setSettings: (u: Updater<Settings>) => void;
}

export default function TicketTab({ settings, setSettings }: Props) {
  const [transcript, setTranscript] = useState('');
  const [tones, setTones] = useState<string[]>(settings.ticketTones ?? []);
  const [template, setTemplate] = useState<TicketTemplateId>('v1');
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState(false);
  const [state, setState] = useState<TicketGenerateState | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const busy = state?.status === 'running';
  const STALE_TICKET_MS = 300_000; // 5 menit — lebih longgar dari timeout AI (285s backend + margin)
  const staleRunning = state?.status === 'running' && Date.now() - (state.updatedAt ?? state.startedAt) > STALE_TICKET_MS;

  const name = settings.signatureName || '[Nama — isi di Tools → Settings]';
  const role = settings.signatureRole || 'Live Chat Representative';
  const emptyTemplate = skeletonTemplate(name, role, template);

  // Cermin storage
  useEffect(() => {
    void storageGet<TicketGenerateState>(TICKET_GENERATE_KEY).then((s) => {
      if (s) {
        setState(s);
        setTemplate(s.template);
      }
    });
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !(TICKET_GENERATE_KEY in changes)) return;
      const v = changes[TICKET_GENERATE_KEY].newValue as TicketGenerateState | undefined;
      setState(v ?? null);
      if (v) {
        setTemplate(v.template);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const copyTitle = async (i: number, title: string) => {
    try {
      await navigator.clipboard.writeText(title);
      setCopiedIdx(i);
      window.setTimeout(() => setCopiedIdx(null), 1200);
    } catch {}
  };

  const saveTones = () => {
    setSettings((s) => ({ ...s, ticketTones: tones }));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  const generate = () => {
    if (!transcript.trim()) return;
    setState({ status: 'running', startedAt: Date.now(), tones, template });
    setFailure(false);

    if (inExtension) {
      void chrome.runtime.sendMessage({ type: 'generate-ticket', transcript, tones, template });
    } else {
      import('../../lib/ticket-generate').then((m) => {
        void m.runTicketGeneration(transcript, tones, template);
      });
    }
  };

  const newTicket = () => {
    setTranscript('');
    setState(null);
    setFailure(false);
    if (hasChromeStorage) {
      void chrome.storage.local.remove(TICKET_GENERATE_KEY);
    }
  };

  const done = state?.status === 'done';
  const errored = state?.status === 'error';
  const closing = template === 'v2' ? 'Best regards' : 'Kind regards';
  const drafts = state?.result?.map((t) => ({
    title: t.title,
    text: `Hello,\n\n${t.body}\n\n${closing},\n\n${name}\n${role}`,
  })) ?? [];

  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-slate-500">
        Pilih template tiket, tempel <b className="text-slate-300">seluruh transkrip percakapan</b>, lalu Generate.
      </p>

      {/* Template switcher */}
      <div className="flex rounded-lg bg-slate-800/40 p-0.5">
        {TEMPLATE_LABELS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              if (busy) return;
              setTemplate(t.id);
              setState(null);
            }}
            disabled={busy}
            className={`flex-1 py-1.5 text-center text-[11px] font-semibold rounded-md transition-all ${
              template === t.id
                ? 'bg-sky-500/20 text-sky-300 shadow'
                : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tone */}
      <div className="glass-card p-3">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">Tone &amp; Style AI</span>
          <span className="text-[10px] text-slate-500">arahkan gaya tiket (mis. Friendly)</span>
          <button onClick={saveTones} className="btn-primary ml-auto inline-flex items-center gap-1">
            {saved && <Icon name="check" size={12} />}
            {saved ? 'Tersimpan' : 'Simpan'}
          </button>
        </div>
        <TagMultiSelect
          value={tones}
          onChange={setTones}
          presets={TONE_PRESETS}
          placeholder="Belum ada tone — netral profesional."
        />
      </div>

      <textarea
        value={transcript}
        onChange={(e) => setTranscript(e.target.value)}
        rows={7}
        spellCheck={false}
        placeholder="Tempel transkrip chat di sini…"
        className="input-base w-full"
      />

      <div className="flex items-center gap-2">
        <button onClick={generate} disabled={busy || !transcript.trim() || staleRunning} className="btn-primary">
          {busy && !staleRunning ? 'Generating… (aman ditutup)' : 'Generate Ticket'}
        </button>
        {(done || errored || staleRunning) && (
          <button
            onClick={newTicket}
            className="btn-ghost"
          >
            New Ticket
          </button>
        )}
      </div>

      {busy && !staleRunning && (
        <div className="glass-inset p-3 flex items-center gap-2.5">
          <span className="relative flex h-[18px] w-[18px] items-center justify-center rounded-full border border-sky-400/50 bg-sky-500/15">
            <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/20" aria-hidden />
            <Icon name="scope" size={11} />
          </span>
          <span className="text-[11px] text-sky-300">AI sedang menulis tiket… (proses jalan di background, aman popup ditutup)</span>
        </div>
      )}

      {staleRunning && (
        <div className="glass-inset p-3 space-y-2">
          <p className="text-xs text-amber-400">
            Generate ticket sebelumnya terputus (service worker mati / timeout). Hasil tidak tersimpan.
          </p>
          <button onClick={() => { setState(null); if (hasChromeStorage) chrome.storage.local.remove(TICKET_GENERATE_KEY); }} className="rounded-lg bg-rose-500/20 border border-rose-500/30 px-3 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 transition-colors">
            Hapus & Generate Ulang
          </button>
        </div>
      )}

      {errored && !staleRunning && (
        <AiFailure
          error={state?.error ?? 'Gagal'}
          raw={state?.raw ?? ''}
          busy={busy}
          onRetry={() => generate()}
        />
      )}

      {done && drafts.length > 0 ? (
        drafts.map((d, i) => (
          <div key={i} className="space-y-1.5 glass-card p-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => copyTitle(i, d.title)}
                className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-left text-xs font-semibold bg-transparent border-0 p-0 text-slate-200 hover:text-white transition-colors cursor-pointer"
              >
                {copiedIdx === i ? (
                  <span className="text-emerald-400">✓ Tersalin</span>
                ) : (
                  <>Ticket {i + 1} — <span className="text-sky-300">{d.title}</span></>
                )}
              </button>
              <span className="shrink-0">
                <CopyButton text={d.text} label="Copy ticket" small />
              </span>
            </div>
            <textarea
              value={d.text}
              onChange={(e) => {
                setState((prev) => {
                  if (!prev?.result) return prev;
                  const updated = [...prev.result];
                  updated[i] = { ...updated[i], body: e.target.value };
                  return { ...prev, result: updated };
                });
              }}
              rows={19}
              spellCheck={false}
              className="input-base w-full font-mono text-[11px] leading-relaxed"
            />
          </div>
        ))
      ) : (
        <div className="space-y-1.5 glass-card p-3">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold text-slate-400">Ticket Template Preview — {TEMPLATE_LABELS.find((t) => t.id === template)?.label}</p>
            <span className="text-[10px] text-slate-600">akan diisi AI setelah generate</span>
          </div>
          <textarea
            value={emptyTemplate}
            readOnly
            rows={template === 'v2' ? 24 : 19}
            className="input-base w-full font-mono text-[11px] leading-relaxed opacity-60"
          />
        </div>
      )}
    </div>
  );
}
