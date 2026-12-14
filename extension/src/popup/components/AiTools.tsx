import { useState, type ReactNode } from 'react';
import {
  askAi,
  vCommand,
  vLogTranslation,
  vTriage,
  type AiResult,
  type BuiltCommand,
  type LogTranslation,
  type TriageResult,
} from '../../lib/ai';
import { sanitizeText } from '../../lib/sanitize';
import { AiFailure, ConfBadge } from './ai-bits';
import CopyButton from './CopyButton';
import Icon from './Icon';

// Kartu AI untuk tab Tools: #2 log translate, #5 triage, #6 command builder.
// Semua manual trigger.

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="glass-card glass-accent">
      <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <span className="panel-icon"><Icon name="sparkles" size={13} /></span>
        <span className="panel-title">{title}</span>
        {hint && <span className="text-[10px] text-slate-500">{hint}</span>}
      </header>
      <div className="space-y-2 px-3 py-2.5">{children}</div>
    </section>
  );
}

export default function AiToolsSection({ lastDomain }: { lastDomain: string }) {
  return (
    <>
      <LogTranslateCard />
      <TriageCard />
      <CommandBuilderCard lastDomain={lastDomain} />
    </>
  );
}

// ---- Kapabilitas #2 — error log → bahasa manusia ----

function LogTranslateCard() {
  const [log, setLog] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiResult<LogTranslation> | null>(null);

  const run = async () => {
    if (!log.trim()) return;
    setBusy(true);
    setResult(await askAi('log_translate', { log: sanitizeText(log).slice(0, 20_000) }, vLogTranslation));
    setBusy(false);
  };

  return (
    <Card title="AI — Terjemah Error Log" hint="kredensial difilter otomatis sebelum dikirim">
      <textarea
        value={log}
        onChange={(e) => setLog(e.target.value)}
        rows={4}
        spellCheck={false}
        placeholder="Tempel potongan error log / stack trace / pesan error cPanel…"
        className="input-base w-full font-mono"
      />
      <button onClick={() => void run()} disabled={busy || !log.trim()} className="btn-primary">
        {busy ? 'Menerjemahkan…' : 'Terjemahkan'}
      </button>
      {result && !result.ok && <AiFailure error={result.error} raw={result.raw} busy={busy} onRetry={() => void run()} />}
      {result?.ok && (
        <div className="space-y-1.5 glass-inset p-2.5 text-xs">
          <div className="flex items-start gap-2">
            <p className="flex-1 leading-relaxed text-slate-100">{result.data.explanation}</p>
            <ConfBadge c={result.data.confidence} />
          </div>
          <p className="text-slate-300">
            <b className="text-slate-400">Penyebab: </b>
            {result.data.probable_cause}
          </p>
          <p className="text-slate-300">
            <b className="text-slate-400">Fix: </b>
            {result.data.suggested_fix}
          </p>
        </div>
      )}
    </Card>
  );
}

// ---- Kapabilitas #5 — triage keluhan bebas ----

function TriageCard() {
  const [complaint, setComplaint] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiResult<TriageResult> | null>(null);

  const run = async () => {
    if (!complaint.trim()) return;
    setBusy(true);
    setResult(await askAi('triage', { complaint: sanitizeText(complaint).slice(0, 5_000) }, vTriage));
    setBusy(false);
  };

  return (
    <Card title="AI — Triage Keluhan" hint="dari deskripsi client, modul mana yang dijalankan duluan">
      <textarea
        value={complaint}
        onChange={(e) => setComplaint(e.target.value)}
        rows={3}
        placeholder='Tempel keluhan client — mis. "email saya bisa kirim tapi tidak bisa terima dari gmail"'
        className="input-base w-full"
      />
      <button onClick={() => void run()} disabled={busy || !complaint.trim()} className="btn-primary">
        {busy ? 'Menganalisis…' : 'Triage'}
      </button>
      {result && !result.ok && <AiFailure error={result.error} raw={result.raw} busy={busy} onRetry={() => void run()} />}
      {result?.ok && (
        <div className="space-y-1.5 glass-inset p-2.5 text-xs">
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-400">Urutan modul:</span>
            {result.data.modules.map((m, i) => (
              <span key={i} className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                {i + 1}. {m}
              </span>
            ))}
          </p>
          <p className="text-slate-100">
            <b className="text-slate-400">Langkah pertama: </b>
            {result.data.first_action}
          </p>
          {result.data.reasoning && <p className="text-slate-500">{result.data.reasoning}</p>}
        </div>
      )}
    </Card>
  );
}

// ---- Kapabilitas #6 — natural language → command ----

function CommandBuilderCard({ lastDomain }: { lastDomain: string }) {
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiResult<BuiltCommand> | null>(null);

  const run = async () => {
    if (!request.trim()) return;
    setBusy(true);
    setResult(await askAi('command_builder', { request: request.trim(), domain: lastDomain || undefined }, vCommand));
    setBusy(false);
  };

  return (
    <Card title="AI — Command Builder" hint="hanya command diagnostic/baca, tidak pernah destruktif">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder='mis. "cek apakah CAA record memblok Let&apos;s Encrypt"'
          className="input-base flex-1"
        />
        <button type="submit" disabled={busy || !request.trim()} className="btn-primary">
          {busy ? 'Menyusun…' : 'Buat'}
        </button>
      </form>
      {result && !result.ok && <AiFailure error={result.error} raw={result.raw} busy={busy} onRetry={() => void run()} />}
      {result?.ok && (
        <div className="space-y-1.5 glass-inset p-2.5 text-xs">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded bg-slate-950 px-2 py-1.5 font-mono text-[11px] text-emerald-300">
              {result.data.command}
            </code>
            <CopyButton text={result.data.command} small />
          </div>
          <p className="leading-relaxed text-slate-300">{result.data.explanation}</p>
          {result.data.caution && <p className="text-amber-400">{result.data.caution}</p>}
        </div>
      )}
    </Card>
  );
}
