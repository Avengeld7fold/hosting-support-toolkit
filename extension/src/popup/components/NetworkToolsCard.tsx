import { useEffect, useState } from 'react';
import {
  checkPortMulti,
  netdiagKey,
  runGlobalping,
  type GpTool,
  type StoredNetdiag,
} from '../../lib/netdiag';
import { useStoredState } from '../../lib/hooks';
import { storageGet, storageSet } from '../../lib/storage';
import Icon from './Icon';

// Kartu Network Tools: ping / traceroute / MTR (Globalping — probe global
// nyata, pilih negara) + cek port TCP ala telnet (check-host.net multi-negara).
// ICMP/TTL mustahil dari browser/Worker — probe eksternal = data jujur.

type Tool = GpTool | 'port';

const TOOLS: { id: Tool; label: string }[] = [
  { id: 'ping', label: 'Ping' },
  { id: 'traceroute', label: 'Traceroute' },
  { id: 'mtr', label: 'MTR' },
  { id: 'port', label: 'Port' },
];

const COUNTRIES: { code: string; label: string }[] = [
  { code: '', label: 'Probe: Auto' },
  { code: 'ID', label: 'Indonesia' },
  { code: 'SG', label: 'Singapura' },
  { code: 'JP', label: 'Jepang' },
  { code: 'AU', label: 'Australia' },
  { code: 'US', label: 'Amerika' },
  { code: 'DE', label: 'Jerman' },
];

const COMMON_PORTS = [
  { p: 443, l: 'HTTPS' },
  { p: 80, l: 'HTTP' },
  { p: 21, l: 'FTP' },
  { p: 22, l: 'SSH' },
  { p: 25, l: 'SMTP' },
  { p: 465, l: 'SMTPS' },
  { p: 587, l: 'Submission' },
  { p: 993, l: 'IMAPS' },
  { p: 2083, l: 'cPanel' },
  { p: 3306, l: 'MySQL' },
];

export default function NetworkToolsCard({ domain, sessionId }: { domain: string; sessionId: string }) {
  const [storedTool, setTool] = useStoredState<Tool>('ui:network-tool', 'ping');
  const tool = TOOLS.some((item) => item.id === storedTool) ? storedTool : 'ping';
  const [target, setTarget] = useState('');
  const [country, setCountry] = useState('');
  const [portPreset, setPortPreset] = useState('443');
  const [customPort, setCustomPort] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stored, setStored] = useState<StoredNetdiag | null>(null);
  const port = portPreset === 'custom' ? customPort : portPreset;

  // Hasil terakhir persist per-sesi (popup boleh ditutup-buka)
  useEffect(() => {
    void storageGet<StoredNetdiag>(netdiagKey(sessionId)).then((s) => setStored(s ?? null));
  }, [sessionId]);

  const run = async () => {
    const t = (target.trim() || domain).toLowerCase();
    if (!t) return;
    setBusy(true);
    setError('');
    try {
      let next: StoredNetdiag;
      if (tool === 'port') {
        const pn = Number(port);
        if (!Number.isInteger(pn) || pn < 1 || pn > 65535) throw new Error('Port tidak valid (1–65535)');
        next = { tool, target: t, port: pn, at: Date.now(), portResult: await checkPortMulti(t, pn) };
      } else {
        next = { tool, target: t, country: country || undefined, at: Date.now(), gp: await runGlobalping(tool, t, country || undefined) };
      }
      setStored(next);
      await storageSet(netdiagKey(sessionId), next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const gp = stored?.gp;
  const pr = stored?.portResult;

  const hhmm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="glass-card space-y-2.5 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="panel-title flex items-center gap-2 text-[11px] font-semibold text-slate-200">
          <span className="panel-icon"><Icon name="scope" size={13} /></span> Network Tools
        </span>
        <span className="text-[10px] text-slate-600">Globalping · check-host.net</span>
      </div>

      {/* Pilihan tool — segmented ala macOS, lebar penuh */}
      <div className="grid grid-cols-4 gap-0.5 rounded-lg border border-white/[0.06] bg-black/25 p-0.5">
        {TOOLS.map((x) => (
          <button
            key={x.id}
            onClick={() => setTool(x.id)}
            className={`rounded-lg py-1 text-[11px] font-medium transition-colors ${
              tool === x.id
                ? 'btn-seg active'
                : 'btn-seg'
            }`}
          >
            {x.label}
          </button>
        ))}
      </div>

      {/* Target + konteks + aksi — satu baris, tinggi seragam */}
      <div className="flex items-center gap-1.5">
        <input
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && void run()}
          placeholder={domain}
          spellCheck={false}
          className="h-7 min-w-0 flex-1 rounded-md border border-white/[0.08] bg-black/25 px-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-sky-600 focus:outline-none"
        />
        {tool === 'port' ? (
          <>
            <select
              value={portPreset}
              onChange={(e) => setPortPreset(e.target.value)}
              className="h-7 w-[110px] shrink-0 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-300 focus:border-sky-600 focus:outline-none"
            >
              {COMMON_PORTS.map((x) => (
                <option key={x.p} value={x.p}>
                  {x.p} · {x.l}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
            {portPreset === 'custom' && (
              <input
                type="number"
                min={1}
                max={65535}
                inputMode="numeric"
                value={customPort}
                onChange={(e) => setCustomPort(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !busy && void run()}
                placeholder="1–65535"
                aria-label="Custom TCP port"
                className="h-7 w-[82px] shrink-0 rounded-md border border-white/[0.08] bg-black/25 px-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-sky-600 focus:outline-none"
              />
            )}
          </>
        ) : (
          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="h-7 w-[110px] shrink-0 rounded-md border border-white/[0.08] bg-black/25 px-1.5 text-[11px] text-slate-300 focus:border-sky-600 focus:outline-none"
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={() => void run()}
          disabled={busy}
          className="btn-primary-sm"
        >
          {busy ? '…' : 'Jalankan'}
        </button>
      </div>

      {busy && (
        <div className="flex items-center gap-2 rounded-md border border-white/[0.05] bg-white/[0.02] px-2.5 py-2 text-[11px] text-slate-400">
          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
          {tool === 'port'
            ? `Cek port ${port} dari ~12 lokasi dunia… ±10 detik`
            : `Menjalankan ${tool} dari probe ${COUNTRIES.find((c) => c.code === country)?.label.replace('Probe: ', '') ?? 'Auto'}… 10–30 detik`}
        </div>
      )}
      {error && !busy && (
        <div className="flex items-start gap-1.5 rounded-md border border-rose-500/25 bg-rose-500/10 px-2.5 py-2 text-[11px] leading-snug text-rose-300">
          <Icon name="warning" size={12} className="mt-px shrink-0" /> {error}
        </div>
      )}

      {/* Empty state — ajakan aksi */}
      {!busy && !error && !stored && (
        <p className="rounded-md border border-dashed border-white/[0.07] px-2.5 py-3 text-center text-[10px] leading-relaxed text-slate-500">
          Ping, traceroute, dan MTR dijalankan dari probe global nyata — pilih negara probe di dropdown.
          <br />
          Tab <b className="text-slate-400">Port</b> mengecek port TCP (ala telnet) dari ±12 lokasi dunia.
        </p>
      )}

      {/* Hasil Globalping */}
      {!busy && gp && stored && stored.tool !== 'port' && (
        <div className="space-y-1.5">
          {/* Strip meta: alat + target — waktu; lokasi probe di bawahnya */}
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 truncate text-[11px]">
              <span className="font-semibold uppercase tracking-wide text-slate-400">{stored.tool}</span>{' '}
              <span className="font-mono text-slate-200">{stored.target}</span>
            </p>
            <span className="shrink-0 text-[10px] tabular-nums text-slate-600">{hhmm(stored.at)}</span>
          </div>
          <p className="flex items-center gap-1 text-[10px] text-slate-500">
            <Icon name="pin" size={11} className="shrink-0" /> {gp.probe}
          </p>

          {/* Statistik ping — tile mini */}
          {gp.stats && (
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['Min', gp.stats.min !== undefined ? `${Math.round(gp.stats.min * 10) / 10}` : '—', 'text-slate-100'],
                  ['Avg', gp.stats.avg !== undefined ? `${Math.round(gp.stats.avg * 10) / 10}` : '—', 'text-slate-100'],
                  ['Max', gp.stats.max !== undefined ? `${Math.round(gp.stats.max * 10) / 10}` : '—', 'text-slate-100'],
                  [
                    'Loss',
                    gp.stats.loss !== undefined ? `${gp.stats.loss}%` : '—',
                    (gp.stats.loss ?? 0) > 0 ? 'text-rose-300' : 'text-emerald-300',
                  ],
                ] as const
              ).map(([label, value, cls]) => (
                <div key={label} className="rounded-md border border-white/[0.06] bg-white/[0.03] px-1.5 py-1.5 text-center">
                  <p className={`font-mono text-[12px] leading-tight tabular-nums ${cls}`}>{value}</p>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {label === 'Loss' ? label : `${label} ms`}
                  </p>
                </div>
              ))}
            </div>
          )}

          <pre className="max-h-72 overflow-auto whitespace-pre rounded-lg border border-white/[0.06] bg-black/30 p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
            {gp.rawOutput}
          </pre>
        </div>
      )}

      {/* Hasil port multi-negara */}
      {!busy && pr && stored?.tool === 'port' && (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 truncate text-[11px]">
              <span className="font-semibold uppercase tracking-wide text-slate-400">TCP</span>{' '}
              <span className="font-mono text-slate-200">
                {pr.host}:{pr.port}
              </span>
            </p>
            <span className="shrink-0 text-[10px] tabular-nums text-slate-600">{hhmm(stored.at)}</span>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              pr.openCount === pr.total
                ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300'
                : pr.openCount > 0
                  ? 'border-amber-500/30 bg-amber-500/12 text-amber-300'
                  : 'border-rose-500/30 bg-rose-500/12 text-rose-300'
            }`}
          >
            Terbuka di {pr.openCount}/{pr.total} lokasi
          </span>
          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {pr.nodes.map((n, i) => (
              <div key={i} className="flex items-center gap-2 rounded-md px-1.5 py-1 odd:bg-white/[0.02]">
                <span className="w-5 shrink-0 text-sm leading-none">{n.flag}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-slate-300">
                  {n.country}
                  {n.city ? ` · ${n.city}` : ''}
                </span>
                {n.open ? (
                  <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-emerald-400">
                    <Icon name="check" size={12} /> {n.ms} ms
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1 text-[11px] text-rose-400">
                    <Icon name="xmark" size={12} /> {n.error ?? 'tertutup'}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
