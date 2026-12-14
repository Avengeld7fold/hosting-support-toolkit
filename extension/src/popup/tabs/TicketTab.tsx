import { useEffect, useState } from 'react';
import type { Settings } from '../../types';
import { storageGet, storageRemove, storageSet } from '../../lib/storage';
import { TICKET_GENERATE_KEY, type TicketGenerateState, skeletonTemplate } from '../../lib/ticket-generate';
import { AiFailure } from '../components/ai-bits';
import CopyButton from '../components/CopyButton';
import Icon from '../components/Icon';

const hasChromeStorage = typeof chrome !== 'undefined' && !!chrome.storage?.local;
const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

interface Props {
  settings: Settings;
}

export default function TicketTab({ settings }: Props) {
  const [transcript, setTranscript] = useState('');
  const [state, setState] = useState<TicketGenerateState | null>(null);
  const [copiedSubject, setCopiedSubject] = useState<number | null>(null);

  const busy = state?.status === 'running';
  const STALE_TICKET_MS = 300_000;
  const staleRunning = state?.status === 'running' && Date.now() - (state.updatedAt ?? state.startedAt) > STALE_TICKET_MS;

  const name = settings.signatureName || '[Nama — isi di Tools → Settings]';
  const role = settings.signatureRole || 'Live Chat Representative';
  const emptyTemplate = skeletonTemplate(name, role);

  // Cermin storage
  useEffect(() => {
    void storageGet<TicketGenerateState>(TICKET_GENERATE_KEY).then((s) => {
      if (s) setState(s);
    });
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !(TICKET_GENERATE_KEY in changes)) return;
      const v = changes[TICKET_GENERATE_KEY].newValue as TicketGenerateState | undefined;
      setState(v ?? null);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const generate = () => {
    if (!transcript.trim()) return;
    setState({ status: 'running', startedAt: Date.now() });

    if (inExtension) {
      void chrome.runtime.sendMessage({ type: 'generate-ticket', transcript });
    } else {
      import('../../lib/ticket-generate').then((m) => {
        void m.runTicketGeneration(transcript);
      });
    }
  };

  const newTicket = () => {
    setTranscript('');
    setState(null);
    void storageRemove(TICKET_GENERATE_KEY);
  };

  const copySubject = async (index: number, subject: string) => {
    try {
      await navigator.clipboard.writeText(subject);
      setCopiedSubject(index);
      window.setTimeout(() => setCopiedSubject(null), 1200);
    } catch {
      // Clipboard ditolak browser — tidak fatal.
    }
  };

  const done = state?.status === 'done';
  const errored = state?.status === 'error';
  const drafts = state?.result?.map((t) => ({
    title: t.title,
    text: t.draftText ?? `Hello,\n\n${t.body}\n\nKind regards,\n\n${name}\n${role}`,
  })) ?? [];
  const previewHint = busy && !staleRunning
    ? 'AI sedang menyusun draft…'
    : done
      ? 'Draft siap diedit dan disalin'
      : 'Akan diisi AI setelah generate';

  return (
    <div className="ticket-page space-y-2.5">
      <section className="ticket-card glass-card p-3">
        <div className="flex items-start gap-2.5">
          <span className="ticket-section-icon">
            <Icon name="chat" size={14} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xs font-semibold text-slate-100">Transkrip Percakapan Client</h2>
            <p className="mt-0.5 text-[10px] text-slate-400">Tempel transkrip chat pelanggan di sini untuk menghasilkan draft tiket secara otomatis.</p>
          </div>
          <span className="shrink-0 pt-1 text-[10px] tabular-nums text-slate-500">
            {transcript.length.toLocaleString('id-ID')} / 10.000 karakter
          </span>
        </div>

        <textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          maxLength={10_000}
          rows={5}
          spellCheck={false}
          placeholder="Tempel transkrip chat pelanggan di sini…"
          className="ticket-transcript input-base mt-2.5 w-full resize-y"
        />

        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          <button
            onClick={generate}
            disabled={busy || !transcript.trim() || staleRunning}
            className="ticket-generate btn-primary inline-flex items-center justify-center gap-1.5"
          >
            <Icon name="sparkles" size={14} />
            {busy && !staleRunning ? 'Generating…' : 'Generate Ticket'}
          </button>
          {(done || errored || staleRunning) && (
            <button onClick={newTicket} className="btn-ghost">
              New Ticket
            </button>
          )}
          <span className="text-[10px] text-slate-500">AI akan menyusun draft tiket berdasarkan transkrip percakapan di atas.</span>
        </div>

        {busy && !staleRunning && (
          <div className="glass-inset mt-3 flex items-center gap-2.5 p-3">
            <span className="relative flex h-[18px] w-[18px] items-center justify-center rounded-full border border-sky-400/50 bg-sky-500/15">
              <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/20" aria-hidden />
              <Icon name="scope" size={11} />
            </span>
            <span className="text-[11px] text-sky-300">Proses berjalan di background dan aman jika popup ditutup.</span>
          </div>
        )}

        {staleRunning && (
          <div className="glass-inset mt-3 space-y-2 p-3">
            <p className="text-xs text-amber-400">
              Generate ticket sebelumnya terputus. Hasil tidak tersimpan.
            </p>
            <button onClick={() => { setState(null); void storageRemove(TICKET_GENERATE_KEY); }} className="btn-danger-ghost">
              Hapus &amp; Generate Ulang
            </button>
          </div>
        )}

        {errored && !staleRunning && (
          <div className="mt-3">
            <AiFailure
              error={state?.error ?? 'Gagal'}
              raw={state?.raw ?? ''}
              busy={busy}
              onRetry={generate}
            />
          </div>
        )}
      </section>

      {done && drafts.length > 0 ? (
        drafts.map((draft, index) => (
          <section key={index} className="ticket-card glass-card overflow-hidden">
            <div className="ticket-preview-header flex flex-wrap items-center gap-2 px-3 py-2.5">
              <span className="ticket-section-icon">
                <Icon name="doc" size={14} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-xs font-semibold text-slate-100">Ticket Preview</h2>
                <p className="text-[10px] text-slate-500">
                  {drafts.length > 1 ? `Ticket ${index + 1} dari ${drafts.length} · ` : ''}{previewHint}
                </p>
              </div>
              <CopyButton text={draft.text} label="Salin Ticket" />
            </div>

            <div className="space-y-2.5 p-3">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-slate-400">Ticket Subject</label>
                <button
                  type="button"
                  onClick={() => void copySubject(index, draft.title)}
                  className="glass-inset w-full cursor-copy px-3 py-2 text-left text-xs font-medium text-slate-100 transition-colors hover:text-white"
                  aria-label={`Salin subject: ${draft.title}`}
                  title="Klik untuk menyalin subject"
                >
                  {copiedSubject === index ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <Icon name="check" size={12} /> Tersalin
                    </span>
                  ) : draft.title}
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase text-slate-400">Ticket Body</label>
                <textarea
                  value={draft.text}
                  onChange={(e) => {
                    setState((previous) => {
                      if (!previous?.result) return previous;
                      const updated = [...previous.result];
                      updated[index] = { ...updated[index], draftText: e.target.value };
                      return { ...previous, result: updated };
                    });
                  }}
                  onBlur={() => { if (state?.status === 'done') void storageSet(TICKET_GENERATE_KEY, state); }}
                  rows={10}
                  spellCheck={false}
                  className="ticket-preview-body input-base w-full resize-y font-mono text-[11px] leading-relaxed"
                />
              </div>
            </div>
          </section>
        ))
      ) : (
        <section className="ticket-card glass-card overflow-hidden">
          <div className="ticket-preview-header flex flex-wrap items-center gap-2 px-3 py-2.5">
            <span className="ticket-section-icon">
              <Icon name="doc" size={14} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-xs font-semibold text-slate-100">Ticket Preview</h2>
              <p className="text-[10px] text-slate-500">{previewHint}</p>
            </div>
            <CopyButton text={emptyTemplate} label="Salin Ticket" />
          </div>
          <div className="p-3">
            <textarea
              value={emptyTemplate}
              readOnly
              rows={9}
              className="ticket-preview-body input-base w-full resize-none font-mono text-[11px] leading-relaxed opacity-60"
            />
          </div>
        </section>
      )}
    </div>
  );
}
