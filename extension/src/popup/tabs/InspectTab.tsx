import { useEffect, useState } from 'react';
import { deepDiagnoseKey, defaultRunner, normalizeRun, type DiagnoseRun } from '../../lib/deep-diagnose';
import { normalizeDomain } from '../../lib/domain';
import { ACCOUNT_SCAN_KEY } from '../../lib/account-scan';
import { getActiveTab, requestAccountScan, requestCancelDeepDiagnose, requestDeepDiagnose, requestDeepDiagnoseChat, requestScanAndDiagnose, type InspectTarget } from '../../lib/messaging';
import { storageGet } from '../../lib/storage';
import { findSessionForDomain, uapi, UapiError, RELOGIN_MSG } from '../../lib/uapi-client';
import { TIER2_MODULES } from '../../modules/tier2';
import type { AccountScanState, CpanelSession, T2Row, T2Result, ModuleStatus } from '../../types';
import { AiFailure, ConfBadge } from '../components/ai-bits';
import CopyButton from '../components/CopyButton';
import Icon, { splitStep } from '../components/Icon';
import ScreenshotTool from '../components/ScreenshotTool';

// Timeline penyelidikan — momen paling khas app ini (jejak engineer). Rail
// hairline + node ikon; langkah aktif berdenyut halus (hormati reduced-motion).
function StepTimeline({ steps, live }: { steps: string[]; live: boolean }) {
  return (
    <ol className="relative space-y-2.5 pl-1">
      {steps.map((s, i) => {
        const { icon, text } = splitStep(s);
        const isLast = i === steps.length - 1;
        const active = live && isLast;
        return (
          <li key={i} className="relative flex gap-2.5">
            {i < steps.length - 1 && (
              <span className="absolute left-[9px] top-[19px] h-[calc(100%-6px)] w-px bg-white/[0.09]" aria-hidden />
            )}
            <span
              className={`relative z-[1] mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border ${
                active
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                  : 'border-white/[0.1] bg-white/[0.05] text-slate-400'
              }`}
            >
              {active && <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/20" aria-hidden />}
              <Icon name={icon ?? 'dot'} size={11} />
            </span>
            <span className={`pt-px text-[11px] leading-[1.5] ${active ? 'text-slate-200' : 'text-slate-400'}`}>
              {text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const hasChromeStorage = typeof chrome !== 'undefined' && !!chrome.storage?.local;
const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

export default function InspectTab() {
  const [target, setTarget] = useState<InspectTarget | null>(null);

  useEffect(() => {
    void getActiveTab().then(setTarget);
  }, []);

  return (
    <div className="space-y-3">
      <DeepDiagnosePanel target={target} />
      <ScreenshotTool />
    </div>
  );
}

// Deep Diagnose (AI): gabungkan Inspect + Scan Akun cPanel + error_log +
// cuplikan source → AI simpulkan akar masalah spesifik.
const STALE_MS = 90_000; // heartbeat berdetak tiap <=5 dtk — 90 dtk tanpa detak = worker benar-benar mati

function DeepDiagnosePanel({ target }: { target: InspectTarget | null }) {
  const domain = target ? normalizeDomain(target.url) : null;
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [scanning, setScanning] = useState(false);
  const [run, setRun] = useState<DiagnoseRun | null>(null);

  useEffect(() => {
    void findSessionForDomain(domain ?? undefined).then((s) => setHasSession(!!s));
  }, [domain]);

  // Analisa jalan di service worker; panel hanya CERMIN storage — buka/tutup
  // popup kapan pun tidak memutus proses, progres live tetap muncul.
  useEffect(() => {
    setRun(null);
    if (!domain) return;
    const key = deepDiagnoseKey(domain);
    void storageGet<unknown>(key).then((saved) => {
      // normalizeRun: bentuk lama (tanpa status/fixSteps) tidak boleh bikin crash
      const v = normalizeRun(saved);
      if (v && v.domain === domain) setRun(v);
    });
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !(key in changes)) return;
      const v = normalizeRun(changes[key].newValue);
      if (v) setRun(v);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [domain]);

  // Lepas kunci tombol "Scan Akun saja" begitu hasil scan mulai ditulis
  useEffect(() => {
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && ACCOUNT_SCAN_KEY in changes) setScanning(false);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const stale = run?.status === 'running' && Date.now() - (run.updatedAt ?? run.at) > STALE_MS;
  const busy = run?.status === 'running' && !stale;
  const result = run?.status === 'done' ? (run.result ?? null) : null;
  const steps = run?.steps ?? [];

  const diagnose = () => {
    if (!domain) return;
    // Optimis supaya tombol langsung terkunci; worker menulis versi resminya
    setRun({ domain, status: 'running', at: Date.now(), steps: [] });
    requestDeepDiagnose(domain);
  };

  // Alur utama per-client: scan akun → otomatis lanjut diagnose, sekali klik
  const scanDiagnose = () => {
    if (!domain) return;
    setRun({ domain, status: 'running', at: Date.now(), steps: ['🔎 Scan Akun cPanel…'] });
    requestScanAndDiagnose(domain);
  };

  const clearAndNew = () => {
    if (!domain) return;
    defaultRunner.clearSession(domain);
    setRun(null);
  };

  const handleStop = () => {
    if (!domain) return;
    void requestCancelDeepDiagnose(domain);
    // Optimistic — storage akan di-update oleh runner.cancel() via listener
    setRun((prev) => prev ? { ...prev, status: 'error', error: 'Diagnosis dibatalkan oleh pengguna' } : null);
  };

  const patches = result?.codePatches ?? [];
  const patchText = patches
    .map((p) =>
      p.action === 'insert_after'
        ? `Patch ${p.file}${p.line ? `:${p.line}` : ''} — SISIPKAN kode hilang setelah baris:\n  ${p.anchor ?? ''}\n↓↓↓ Tambahkan kode berikut:\n${p.after}${p.note ? `\n(${p.note})` : ''}`
        : `Patch ${p.file}${p.line ? `:${p.line}` : ''} — GANTI baris:\nKODE SALAH (hapus):\n${p.before ?? ''}\n↓↓↓ GANTI DENGAN:\n${p.after}${p.note ? `\n(${p.note})` : ''}`,
    )
    .join('\n\n');
  const copyText = result
    ? `Deep Diagnose — ${domain}\n\nDiagnosis: ${result.diagnosis}\n${result.rootLocation.file ? `Lokasi: ${result.rootLocation.file}${result.rootLocation.line ? `:${result.rootLocation.line}` : ''}\n` : ''}\nBukti:\n${result.evidence.map((e) => `- ${e}`).join('\n')}\n\nFix: ${result.suggested_fix}${result.fixSteps.length ? `\n\nLangkah perbaikan:\n${result.fixSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : ''}${patchText ? `\n\n${patchText}` : ''}`
    : '';

  return (
    <section className="glass-card glass-accent">
      <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <span className="panel-icon"><Icon name="diagnose" size={13} /></span>
        <span className="panel-title">Deep Diagnose (AI)</span>
      </header>
      <div className="space-y-2 px-3 py-2.5">
        <p className="text-[11px] leading-relaxed text-slate-500">
          Menggabungkan gejala browser (hasil Deep Scan di atas) + kondisi server (Scan Akun cPanel: config DB,
          PHP, permission, error_log) + cuplikan kode di baris error → AI menyimpulkan{' '}
          <b className="text-slate-300">akar masalah spesifik</b>, bukan cuma gejala. Manual trigger.
        </p>

        {/* Sesi + ringkasan Scan Akun cPanel — satu menu, tanpa pindah tab */}
        <CpanelScanAccordion domain={domain} />

        <div className="flex flex-wrap gap-1.5 text-[10px]">
          <Chip ok={!!domain} label={domain ? `domain: ${domain}` : 'domain belum ada (buka tab client dulu)'} />
        </div>

        {!inExtension && (
          <p className="text-xs text-amber-400">Deep Diagnose memerlukan extension aktif pada tab cPanel client.</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {busy ? (
            <button onClick={handleStop} className="btn-danger-ghost">
              Hentikan Analisa
            </button>
          ) : (
            <button onClick={scanDiagnose} disabled={!domain || hasSession === false} className="btn-primary">
              {stale ? 'Jalankan ulang' : 'Scan + Diagnose'}
            </button>
          )}
          <button
            onClick={diagnose}
            disabled={busy || !domain}
            className="btn-ghost"
          >
            Diagnose saja
          </button>
          <button
            onClick={() => {
              setScanning(true);
              requestAccountScan();
            }}
            disabled={scanning || busy || hasSession === false}
            className="btn-ghost"
          >
            {scanning ? 'Scan akun…' : 'Scan Akun saja'}
          </button>
          {run?.status === 'done' && <span className="text-[10px] text-slate-600">terakhir: {new Date(run.at).toLocaleTimeString('id-ID')}</span>}
          {run && run.status !== 'running' && (
            <button
              onClick={clearAndNew}
              className="btn-ghost"
            >
              New Scan
            </button>
          )}
        </div>

        {stale && (
          <p className="text-[11px] text-amber-400">
            Analisa sebelumnya terputus (service worker berhenti) — jalankan ulang.
          </p>
        )}

        {busy && (
          <div className="glass-inset p-3">
            {steps.length === 0 ? (
              <p className="flex items-center gap-2 text-[11px] text-sky-300">
                <span className="relative flex h-[18px] w-[18px] items-center justify-center rounded-full border border-sky-400/50 bg-sky-500/15">
                  <span className="absolute inset-0 animate-ping rounded-full bg-sky-500/20" aria-hidden />
                  <Icon name="scope" size={11} />
                </span>
                Mengumpulkan bukti awal…
              </p>
            ) : (
              <StepTimeline steps={steps} live />
            )}
          </div>
        )}

        {run?.status === 'error' && (
          <AiFailure error={run.error ?? 'Gagal'} raw={run.raw ?? ''} busy={busy} onRetry={diagnose} />
        )}

        {result && (
          <div className="space-y-2 glass-inset p-2.5 text-xs">
            <div className="flex items-start gap-2">
              <p className="flex-1 leading-relaxed text-slate-100">{result.diagnosis}</p>
              <ConfBadge c={result.confidence} />
            </div>
            {result.rootLocation.file && (
              <p className="font-mono text-[11px] text-amber-300">
                {result.rootLocation.file}
                {result.rootLocation.line ? `:${result.rootLocation.line}` : ''}
              </p>
            )}
            <ul className="space-y-0.5">
              {result.evidence.map((e, i) => (
                <li key={i} className="flex gap-1.5 text-slate-400">
                  <span className="text-slate-600">›</span>
                  <span>{e}</span>
                </li>
              ))}
            </ul>
            <p className="text-slate-300">
              <b className="text-slate-400">Fix: </b>
              {result.suggested_fix}
            </p>

            {patches.map((p, i) => (
              <div key={i} className="space-y-1 rounded-lg border border-white/[0.05] p-2">
                <p className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${
                      p.action === 'insert_after' ? 'bg-sky-500/15 text-sky-300' : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {p.action === 'insert_after' ? 'SISIPKAN KODE HILANG' : 'GANTI BARIS'}
                  </span>
                  <span className="truncate">
                    {p.file}
                    {p.line ? `:${p.line}` : ''}
                  </span>
                </p>
                {p.action === 'insert_after' && p.anchor && (
                  <pre className="overflow-x-auto rounded bg-slate-800/60 p-1.5 font-mono text-[11px] leading-relaxed text-slate-400">
                    {`  ${p.anchor}   ← sisipkan SETELAH baris ini`}
                  </pre>
                )}
                {p.before && (
                  <pre className="overflow-x-auto rounded bg-rose-950/40 p-1.5 font-mono text-[11px] leading-relaxed text-rose-300">
                    {p.before}
                  </pre>
                )}
                <pre className="overflow-x-auto rounded bg-emerald-950/40 p-1.5 font-mono text-[11px] leading-relaxed text-emerald-300">
                  {p.after}
                </pre>
                {p.note && <p className="text-[11px] text-slate-500">{p.note}</p>}
                <CopyButton small label="Copy kode" text={p.after} />
              </div>
            ))}

            {result.fixSteps.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Langkah perbaikan
                </p>
                <ol className="space-y-3">
                  {result.fixSteps.map((s, i) => {
                    const lines = s.split('\n');
                    const narrationLines: string[] = [];
                    const codeLines: string[] = [];
                    let inCode = false;
                    for (const line of lines) {
                      if (/^(```|\$|wp |php |composer |artisan |npm |npx |git |mysql |curl |wget |chmod |chown |cp |mv |rm |sed |awk |grep )/.test(line) || line.startsWith('  ') || line.startsWith('\t')) {
                        inCode = true;
                      }
                      if (inCode) {
                        codeLines.push(line);
                      } else {
                        narrationLines.push(line);
                      }
                    }
                    const narration = narrationLines.join('\n').trim();
                    const code = codeLines.join('\n').trim();
                    return (
                      <li key={i} className="rounded-lg border border-white/[0.05] bg-slate-950/30">
                        <div className="flex items-start gap-2 px-2.5 pt-2.5 pb-1.5">
                          <span className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-[10px] font-bold text-sky-300">{i + 1}</span>
                          <div className="flex-1 min-w-0">
                            {narration && (
                              <p className="text-[11px] leading-relaxed text-slate-200">{narration}</p>
                            )}
                            {code && (
                              <pre className="mt-1.5 overflow-x-auto rounded bg-slate-900/80 p-2 font-mono text-[11px] leading-relaxed text-slate-200">
                                {code}
                              </pre>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 border-t border-white/[0.04] px-2.5 py-1.5">
                          <CopyButton small label="Copy langkah" text={s} />
                          {code && <CopyButton small label="Copy kode saja" text={code} />}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            {result.need_escalation && (
              <p className="rounded border border-rose-900 bg-rose-950/40 p-1.5 leading-relaxed text-rose-300">
                Perlu eskalasi — perbaikannya di luar akses staff/cPanel (butuh root/NOC). Salin diagnosis &amp;
                langkah di atas ke tiket NOC.
              </p>
            )}
            {!busy && steps.length > 0 && (
              <details className="text-[11px] text-slate-500">
                <summary className="cursor-pointer select-none hover:text-slate-300">
                  Langkah penyelidikan ({steps.length})
                </summary>
                <div className="mt-2">
                  <StepTimeline steps={steps} live={false} />
                </div>
              </details>
            )}
            <CopyButton small label="Copy diagnosis" text={copyText} />
          </div>
        )}

        {/* Console Chat & Re-Diagnosis AI Interaktif */}
        {domain && run?.status === 'done' && run.result && (
          <DeepDiagnoseChatConsole domain={domain} run={run} />
        )}
      </div>
    </section>
  );
}

function DeepDiagnoseChatConsole({ domain, run }: { domain: string; run: DiagnoseRun }) {
  const [input, setInput] = useState('');
  const [busyMessage, setBusyMessage] = useState<string | null>(null);

  const history = run.chatHistory ?? [];
  const busy = run.chatBusy || !!busyMessage;

  const handleSend = (isRescan: boolean, textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || busy) return;
    if (!textToSend) setInput('');
    setBusyMessage(isRescan ? 'Menganalisa & melakukan re-scan bukti baru…' : 'Memikirkan jawaban…');

    if (inExtension) {
      requestDeepDiagnoseChat(domain, text, isRescan);
    } else {
      void defaultRunner.sendChatMessage(domain, text, isRescan).finally(() => setBusyMessage(null));
    }
  };

  useEffect(() => {
    if (!run.chatBusy) setBusyMessage(null);
  }, [run.chatBusy]);

  const quickPrompts = [
    { label: 'Saya sudah perbaiki, tolong re-scan', isRescan: true, text: 'Saya sudah melakukan perbaikan pada file tersangka, tolong jalankan re-scan dan cek apakah error sudah teratasi!' },
    { label: 'Mengapa error ini terjadi?', isRescan: false, text: 'Bisa tolong jelaskan secara detail mengapa kesalahan kode ini bisa terjadi?' },
    { label: 'Tunjukkan perintah shell/CLI', isRescan: false, text: 'Apakah ada perintah shell/CLI atau command cPanel yang bisa saya jalankan untuk memperbaiki ini?' },
  ];

  return (
    <div className="mt-3 space-y-2.5 rounded-xl border border-white/[0.08] bg-slate-950/50 p-3 shadow-inner">
      <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Icon name="sparkles" size={13} className="text-sky-400" />
          <span>Diskusi &amp; Re-Diagnosa AI</span>
        </div>
        <span className="text-[10px] text-slate-500">Bisa bertanya &amp; instruksi re-scan</span>
      </div>

      {/* Chat Thread */}
      {history.length > 0 ? (
        <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
          {history.map((m) => {
            const isUser = m.sender === 'user';
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} text-xs`}
              >
                <div className="flex items-center gap-1 mb-0.5 text-[10px] text-slate-500">
                  <span>{isUser ? 'Teknisi' : 'AI Engineer'}</span>
                  {m.isRescan && <span className="rounded bg-emerald-500/20 px-1 py-0.2 text-[9px] text-emerald-300 font-mono">RE-SCAN</span>}
                </div>
                <div
                  className={`rounded-xl px-3 py-2 leading-relaxed max-w-[90%] whitespace-pre-wrap ${
                    isUser
                      ? 'bg-sky-500/20 border border-sky-500/30 text-sky-100 rounded-tr-none'
                      : 'bg-white/[0.05] border border-white/[0.08] text-slate-200 rounded-tl-none'
                  }`}
                >
                  {m.text}
                </div>
                {m.suggestedActions && m.suggestedActions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {m.suggestedActions.map((act, i) => (
                      <button
                        key={i}
                        onClick={() => handleSend(false, act)}
                        disabled={busy}
                        className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-400 hover:border-sky-500/40 hover:text-sky-300 transition-colors"
                      >
                        {act}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] leading-relaxed text-slate-500 italic">
          Ingin mendiskusikan hasil temuan di atas atau sudah mencoba perbaikan? Tulis pertanyaan atau instruksi di bawah.
        </p>
      )}

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-1 pt-1">
        {quickPrompts.map((qp, idx) => (
          <button
            key={idx}
            onClick={() => handleSend(qp.isRescan, qp.text)}
            disabled={busy}
            className="rounded-md border border-white/[0.06] bg-white/[0.03] px-2 py-0.5 text-[10px] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200 transition-colors"
          >
            {qp.label}
          </button>
        ))}
      </div>

      {/* Loading Indicator */}
      {busy && (
        <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-300">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-500" />
          </span>
          <span>{busyMessage ?? 'AI sedang memproses respon…'}</span>
        </div>
      )}

      {/* Input Box & Action Bar */}
      <div className="space-y-1.5">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              handleSend(false);
            }
          }}
          disabled={busy}
          rows={2}
          placeholder="Tulis pertanyaan atau instruksi ke AI… (Ctrl+Enter untuk kirim)"
          className="input-base w-full text-xs"
        />

        <div className="flex items-center gap-2">
          <button
            onClick={() => handleSend(false)}
            disabled={busy || !input.trim()}
            className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5"
          >
            <Icon name="sparkles" size={13} />
            <span>Tanya AI</span>
          </button>
          <button
            onClick={() => handleSend(true)}
            disabled={busy || !input.trim()}
            className="btn-primary-sm bg-gradient-to-b from-emerald-500 to-emerald-600 border-emerald-400/30 inline-flex items-center justify-center gap-1.5 text-white"
            title="Ambil bukti baru (HTTP & error_log) lalu analisa ulang"
          >
            <Icon name="refresh" size={13} />
            <span>Cek Ulang &amp; Re-Scan</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function Chip({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
        ok ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-700/40 text-slate-400'
      }`}
    >
      <Icon name={ok ? 'check' : 'dot'} size={10} />
      {label}
    </span>
  );
}

const TONE_CLS: Record<NonNullable<T2Row['tone']>, string> = {
  ok: 'text-emerald-400',
  warn: 'text-amber-400',
  error: 'text-rose-400',
  muted: 'text-slate-500',
};

const MODULE_STATUS_STYLE: Record<ModuleStatus, { label: string; cls: string }> = {
  running: { label: 'Memeriksa', cls: 'animate-pulse bg-slate-700/60 text-slate-300' },
  ok: { label: 'OK', cls: 'bg-emerald-500/15 text-emerald-400' },
  warn: { label: 'Perhatian', cls: 'bg-amber-500/15 text-amber-400' },
  error: { label: 'Masalah', cls: 'bg-rose-500/15 text-rose-400' },
};

function CpanelScanAccordion({ domain }: { domain: string | null }) {
  const [session, setSession] = useState<CpanelSession | null>(null);
  const [scan, setScan] = useState<AccountScanState | null>(null);
  const [open, setOpen] = useState(false);
  const [expandedModule, setExpandedModule] = useState<string | null>(null);

  useEffect(() => {
    void findSessionForDomain(domain ?? undefined).then((s) => setSession(s ?? null));
    void storageGet<AccountScanState>(ACCOUNT_SCAN_KEY).then((v) => setScan(v ?? null));
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (ACCOUNT_SCAN_KEY in changes) setScan((changes[ACCOUNT_SCAN_KEY].newValue as AccountScanState) ?? null);
      if ('cpanel-sessions' in changes) {
        type Stored = { sessions: CpanelSession[]; lastOrigin: string };
        const stored = (changes['cpanel-sessions'].newValue as Stored) ?? null;
        setSession(stored?.sessions[0] ?? null);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  if (!session) {
    return (
      <div className="rounded-lg border border-white/[0.06] p-2.5 bg-slate-900/10 text-[11px] text-slate-400">
        <b className="text-slate-300">Belum ada sesi cPanel</b> — jump-login dari Upmind/WHMCS, buka halaman cPanel-nya, lalu kembali ke sini.
      </div>
    );
  }

  const ageMinutes = Math.round((Date.now() - session.capturedAt) / 60_000);
  const needRelogin = scan !== null && Object.values(scan.results).some((r) => r.needRelogin);
  const staleOrigin = !!scan && scan.origin !== '' && scan.origin !== session.origin;

  return (
    <div className="border border-white/[0.08] rounded-lg bg-slate-900/30 p-2.5 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[11px]">
          <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${ageMinutes > 20 ? 'bg-amber-500' : 'bg-emerald-500'}`} />
          <span className="font-mono text-slate-200 truncate max-w-[200px]" title={session.origin}>{session.origin.replace(/^https?:\/\//, '')}</span>
          <span className="shrink-0 text-slate-500">sesi {ageMinutes} mnt lalu</span>
        </div>
        <button
          onClick={() => setOpen(!open)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300 focus:outline-none"
        >
          {open ? 'Sembunyikan Rincian' : 'Lihat Rincian cPanel'}
          <Icon name="chevron" size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {staleOrigin && (
        <p className="flex items-start gap-1.5 text-[10px] leading-normal text-amber-400">
          <Icon name="warning" size={12} className="mt-px shrink-0" />
          Hasil scan tersimpan milik akun lain ({scan?.origin.replace(/^https?:\/\//, '')}) — Silakan scan ulang.
        </p>
      )}

      {needRelogin && (
        <p className="text-[10px] text-rose-300 leading-normal font-semibold">
          {RELOGIN_MSG}
        </p>
      )}

      {/* Chips Ringkasan */}
      {scan && !staleOrigin && (
        <div className="flex flex-wrap gap-1">
          {TIER2_MODULES.map((m) => {
            const r = scan.results[m.id];
            if (!r) return null;
            return (
              <button
                key={m.id}
                onClick={() => {
                  setOpen(true);
                  setExpandedModule(expandedModule === m.id ? null : m.id);
                }}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                  r.status === 'error'
                    ? 'bg-rose-500/10 text-rose-400 border border-rose-900/40 hover:bg-rose-500/20'
                    : r.status === 'warn'
                    ? 'bg-amber-500/10 text-amber-400 border border-amber-900/40 hover:bg-amber-500/20'
                    : 'bg-slate-800/40 text-slate-400 border border-white/[0.05] hover:bg-slate-800/60'
                }`}
              >
                {m.title.split(' ')[0]}
              </button>
            );
          })}
        </div>
      )}

      {/* Accordion List Detail Modul cPanel */}
      {open && scan && !staleOrigin && (
        <div className="mt-2 space-y-1.5 border-t border-white/[0.05] pt-2 max-h-64 overflow-y-auto pr-1">
          {TIER2_MODULES.map((m) => {
            const r = scan.results[m.id];
            if (!r) return null;
            const isExpanded = expandedModule === m.id;
            
            // Tentukan status badge
            const style = MODULE_STATUS_STYLE[r.status];

            return (
              <div key={m.id} className="border border-white/[0.05] rounded bg-slate-950/20">
                <button
                  onClick={() => setExpandedModule(isExpanded ? null : m.id)}
                  className="w-full flex items-center justify-between px-2 py-1 text-[10px] hover:bg-slate-900/40 text-left outline-none"
                >
                  <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                    <Icon
                      name="dot"
                      size={9}
                      className={
                        r.status === 'error' ? 'text-rose-400' : r.status === 'warn' ? 'text-amber-400' : 'text-emerald-400'
                      }
                    />
                    {m.title}
                  </span>
                  <span className={`text-[10px] font-medium px-1 rounded ${style.cls}`}>
                    {style.label}
                  </span>
                </button>
                
                {isExpanded && (
                  <div className="px-2 pb-2 pt-1 border-t border-white/[0.04] space-y-1.5 text-[10px]">
                    <p className={`font-medium ${
                      r.status === 'error' ? 'text-rose-400' : r.status === 'warn' ? 'text-amber-400' : 'text-slate-300'
                    }`}>
                      {r.summary}
                    </p>
                    
                    {r.rows.length > 0 && (
                      <div className="space-y-1 pl-1.5 border-l border-white/[0.05]">
                        {r.rows.map((row, rowIdx) => (
                          <div key={rowIdx} className="flex gap-2 leading-relaxed">
                            <span className="w-24 shrink-0 text-slate-500 font-semibold">{row.label}</span>
                            <span className={`min-w-0 flex-1 break-words font-mono ${row.tone ? TONE_CLS[row.tone] : 'text-slate-300'}`}>
                              {row.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {r.error && <p className="text-[10px] text-rose-500/80 font-mono break-all">{r.error}</p>}
                    {m.note && <p className="text-[10px] text-slate-600 leading-normal">{m.note}</p>}
                  </div>
                )}
              </div>
            );
          })}

          {/* IP Blocker Checker */}
          <IpBlockerCheckerCard session={session} />
        </div>
      )}
    </div>
  );
}

interface FileContent {
  content?: string;
}

async function checkIpBlocked(session: CpanelSession, ip: string): Promise<T2Row[]> {
  const d = await uapi<FileContent | string>(session, 'Fileman', 'get_file_content', {
    dir: 'public_html',
    file: '.htaccess',
  });
  const content = typeof d === 'string' ? d : (d.content ?? '');
  const rows: T2Row[] = [];
  content.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const m = /^deny\s+from\s+(.+)$/i.exec(line) ?? /^Require\s+not\s+ip\s+(.+)$/i.exec(line);
    if (!m) return;
    const targets = m[1].split(/\s+/);
    const hit = targets.some((t) => ip === t || (t.endsWith('.') && ip.startsWith(t)) || (t.includes('/') && ip.startsWith(t.split('/')[0].split('.').slice(0, 2).join('.'))));
    if (hit) rows.push({ label: `baris ${i + 1}`, value: line, tone: 'error' });
  });
  return rows;
}

function IpBlockerCheckerCard({ session }: { session: CpanelSession }) {
  const [ip, setIp] = useState('');
  const [result, setResult] = useState<{ rows: T2Row[]; message: string; tone: T2Row['tone'] } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const target = ip.trim();
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(target)) {
      setResult({ rows: [], message: 'Masukkan IPv4 valid', tone: 'warn' });
      return;
    }
    setBusy(true);
    try {
      const rows = await checkIpBlocked(session, target);
      setResult(
        rows.length > 0
          ? { rows, message: `IP ${target} DIBLOK di .htaccess:`, tone: 'error' }
          : { rows: [], message: `IP ${target} tidak diblok di .htaccess.`, tone: 'ok' },
      );
    } catch (e) {
      setResult({
        rows: [],
        message: e instanceof UapiError && e.kind === 'expired' ? RELOGIN_MSG : `Gagal cek: ${String(e)}`,
        tone: 'warn',
      });
    }
    setBusy(false);
  };

  return (
    <div className="border border-white/[0.05] rounded bg-slate-950/20 p-2 mt-2 space-y-1.5">
      <p className="flex items-center gap-1.5 font-semibold text-slate-300 text-[10px]">
        <Icon name="lock" size={12} /> IP Blocker Checker (.htaccess)
      </p>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input
          value={ip}
          onChange={(e) => setIp(e.target.value)}
          placeholder="IP client, mis. 103.10.20.30"
          spellCheck={false}
          className="bg-slate-900 border border-white/[0.06] rounded px-1.5 py-0.5 text-[10px] text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-600 flex-1 font-mono"
        />
        <button type="submit" disabled={busy} className="btn-primary-sm">
          {busy ? 'Cek…' : 'Cek'}
        </button>
      </form>
      {result && (
        <div className="space-y-0.5 text-[10px] leading-normal">
          <p className={result.tone ? TONE_CLS[result.tone] : ''}>{result.message}</p>
          {result.rows.map((r, i) => (
            <p key={i} className="font-mono text-rose-300">
              {r.label}: {r.value}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
