import type { Confidence } from '../../lib/ai';

// Potongan UI bersama untuk semua fitur AI.

const CONF_CLS: Record<Confidence, string> = {
  high: 'bg-emerald-500/15 text-emerald-400',
  medium: 'bg-amber-500/15 text-amber-400',
  low: 'bg-rose-500/15 text-rose-400',
};

export function ConfBadge({ c }: { c: Confidence }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${CONF_CLS[c]}`}>confidence: {c}</span>
  );
}

interface FailureProps {
  error: string;
  raw: string;
  busy: boolean;
  onRetry: () => void;
}

/**
 * AC Fase 4: output AI yang gagal parse/validasi TIDAK boleh bikin crash —
 * tampilkan pesan + teks mentah (kalau ada) + tombol retry.
 */
export function AiFailure({ error, raw, busy, onRetry }: FailureProps) {
  return (
    <div className="space-y-2 rounded-md border border-rose-900 bg-rose-950/30 p-2">
      <p className="text-xs leading-relaxed text-rose-300">{error}</p>
      {/* Dulu JSON mentah ditumpahkan langsung — tak terbaca & menutup pesan
          errornya. Sekarang dilipat, hanya dibuka saat perlu menelusuri. */}
      {raw && (
        <details>
          <summary className="cursor-pointer select-none text-[11px] text-rose-400/80 hover:text-rose-300">
            Lihat balasan mentah AI ({raw.length.toLocaleString('id-ID')} karakter)
          </summary>
          <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-950 p-2 font-mono text-[10px] text-slate-400">
            {raw}
          </pre>
        </details>
      )}
      <button
        onClick={onRetry}
        disabled={busy}
        className="btn-ghost text-rose-400"
      >
        {busy ? 'Mencoba ulang…' : 'Coba lagi'}
      </button>
    </div>
  );
}
