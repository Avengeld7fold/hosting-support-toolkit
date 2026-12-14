import { Fragment, useEffect, useRef, useState } from 'react';
import { normalizeDomain, uid } from '../../lib/domain';
import { propagationKey } from '../../lib/dns-propagation';
import { requestCancelScan, requestStartScan } from '../../lib/messaging';
import { resultsKey } from '../../lib/scan-engine';
import { storageGet, storageKeys, storageRemove, storageSet } from '../../lib/storage';
import { MODULES } from '../../modules';
import type {
  ScanResults,
  ScanSession,
  ScanSessionsState,
  Settings,
  Updater,
} from '../../types';
import { netdiagKey } from '../../lib/netdiag';
import ModuleCard from '../components/ModuleCard';
import NetworkToolsCard from '../components/NetworkToolsCard';
import Icon from '../components/Icon';

interface Props {
  state: ScanSessionsState;
  setState: (u: Updater<ScanSessionsState>) => void;
  loaded: boolean;
  settings: Settings;
  setSettings: (u: Updater<Settings>) => void;
}

const MAX_SESSIONS = 10;
const RESULTS_PREFIX = 'scan-results:';
const PROP_PREFIX = 'dns-propagation:';
// Scan normal < 30 detik; lewat 90 detik masih 'running' berarti service
// worker-nya sudah mati di tengah jalan (bukan sekadar popup ditutup).
const STALE_MS = 90_000;

const hasChromeStorage = typeof chrome !== 'undefined' && !!chrome.storage?.local;

const newSession = (): ScanSession => ({ id: uid(), input: '', scannedDomain: '' });

const hasRunning = (results: ScanResults) => Object.values(results).some((r) => r?.status === 'running');

const markInterrupted = (results: ScanResults): ScanResults =>
  Object.fromEntries(
    Object.entries(results).map(([id, r]) => [
      id,
      r && r.status === 'running'
        ? { ...r, status: 'error' as const, summary: 'Scan terputus — jalankan ulang' }
        : r,
    ]),
  ) as ScanResults;

export default function ScanTab({ state, setState, loaded, settings, setSettings }: Props) {
  // Hasil scan hidup di storage (ditulis service worker); ini hanya cermin untuk render.
  const [resultsMap, setResultsMap] = useState<Record<string, ScanResults>>({});
  const [invalidId, setInvalidId] = useState<string | null>(null);
  const hydrated = useRef(false);

  // Rehidrasi saat popup dibuka: rapikan daftar sesi, buang hasil yatim,
  // muat hasil tiap sesi. Hasil 'running' DIBIARKAN — scan-nya masih jalan di
  // service worker; hanya yang basi (>90 dtk) ditandai terputus.
  useEffect(() => {
    if (!loaded || hydrated.current) return;
    hydrated.current = true;

    setState((prev) => {
      let sessions = prev.sessions.map(
        ({ id, input, scannedDomain, startedAt }): ScanSession => ({ id, input, scannedDomain, startedAt }),
      );
      if (sessions.length === 0) sessions = [newSession()];
      const activeId = sessions.some((s) => s.id === prev.activeId) ? prev.activeId : sessions[0].id;
      return { sessions, activeId };
    });

    const sessions = state.sessions;
    void (async () => {
      const ids = new Set(sessions.map((s) => s.id));
      const allKeys = await storageKeys();
      const orphans = allKeys.filter(
        (k) => k.startsWith(RESULTS_PREFIX) && !ids.has(k.slice(RESULTS_PREFIX.length)),
      );
      // Hasil propagasi DNS dari sesi yang sudah tak ada juga dibersihkan
      const propOrphans = allKeys.filter(
        (k) => k.startsWith(PROP_PREFIX) && !ids.has(k.slice(PROP_PREFIX.length)),
      );
      await Promise.all([...orphans, ...propOrphans].map((k) => storageRemove(k)));

      const map: Record<string, ScanResults> = {};
      await Promise.all(
        sessions.map(async (s) => {
          let results = (await storageGet<ScanResults>(resultsKey(s.id))) ?? {};
          const stale = s.startedAt !== undefined && Date.now() - s.startedAt > STALE_MS;
          if (hasRunning(results) && stale) {
            results = markInterrupted(results);
            void storageSet(resultsKey(s.id), results);
          }
          map[s.id] = results;
        }),
      );
      setResultsMap(map);
    })();
  }, [loaded, state.sessions, setState]);

  // Streaming hasil dari service worker: tiap modul selesai, storage berubah,
  // cermin di sini ikut berubah — juga saat popup baru dibuka di tengah scan.
  useEffect(() => {
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      setResultsMap((prev) => {
        let next: Record<string, ScanResults> | null = null;
        for (const [key, change] of Object.entries(changes)) {
          if (!key.startsWith(RESULTS_PREFIX)) continue;
          const id = key.slice(RESULTS_PREFIX.length);
          next ??= { ...prev };
          if (change.newValue === undefined) delete next[id];
          else next[id] = change.newValue as ScanResults;
        }
        return next ?? prev;
      });
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  // Jaring pengaman selama popup terbuka: scan yang macet (service worker mati)
  // ditandai terputus setelah lewat ambang basi.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setResultsMap((prev) => {
        let next: Record<string, ScanResults> | null = null;
        for (const s of state.sessions) {
          const results = prev[s.id];
          if (!results || !hasRunning(results)) continue;
          if (s.startedAt === undefined || Date.now() - s.startedAt <= STALE_MS) continue;
          next ??= { ...prev };
          next[s.id] = markInterrupted(results);
          void storageSet(resultsKey(s.id), next[s.id]);
        }
        return next ?? prev;
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [state.sessions]);

  if (!loaded || state.sessions.length === 0) return null;

  const active = state.sessions.find((s) => s.id === state.activeId) ?? state.sessions[0];
  const activeResults = resultsMap[active.id] ?? {};
  const scanning = hasRunning(activeResults);

  const patchSession = (id: string, patch: (s: ScanSession) => ScanSession) =>
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => (s.id === id ? patch(s) : s)),
    }));

  const addSession = () => {
    if (state.sessions.length >= MAX_SESSIONS) return;
    const s = newSession();
    setState((prev) => ({ sessions: [...prev.sessions, s], activeId: s.id }));
  };

  const closeSession = (id: string) => {
    requestCancelScan(id);
    void storageRemove(resultsKey(id));
    void storageRemove(propagationKey(id)); // hasil propagasi DNS ikut hilang saat sesi ditutup
    void storageRemove(netdiagKey(id)); // hasil network tools juga
    setResultsMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setState((prev) => {
      const idx = prev.sessions.findIndex((s) => s.id === id);
      let sessions = prev.sessions.filter((s) => s.id !== id);
      if (sessions.length === 0) sessions = [newSession()];
      const activeId = prev.activeId === id ? sessions[Math.min(idx, sessions.length - 1)].id : prev.activeId;
      return { sessions, activeId };
    });
  };

  const startScan = (session: ScanSession) => {
    const domain = normalizeDomain(session.input);
    if (!domain) {
      setInvalidId(session.id);
      return;
    }
    setInvalidId(null);
    setSettings((s) => ({ ...s, lastDomain: domain }));
    void storageRemove(propagationKey(session.id)); // reset hasil propagasi lama saat scan baru
    patchSession(session.id, (s) => ({ ...s, scannedDomain: domain, startedAt: Date.now() }));
    // Seed optimis supaya kartu langsung muncul; service worker menulis versi resminya.
    setResultsMap((prev) => ({
      ...prev,
      [session.id]: Object.fromEntries(
        MODULES.map((m) => [m.id, { moduleId: m.id, status: 'running', summary: 'Memeriksa…' }]),
      ) as ScanResults,
    }));
    requestStartScan(session.id, domain, (r) => setResultsMap((prev) => ({ ...prev, [session.id]: r })));
  };

  return (
    <div className="space-y-3">
      {/* Bar sesi ala tab Terminal: nomor mengikuti posisi, tutup sesi 1 → sesi 2 jadi 1 */}
      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
        {state.sessions.map((s, i) => {
          const isActive = s.id === active.id;
          return (
            <div
              key={s.id}
              onClick={() => setState((prev) => ({ ...prev, activeId: s.id }))}
              className={`group flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                isActive
                  ? 'border-sky-700 bg-slate-800 text-sky-200'
                  : 'glass-item text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className={`font-semibold ${isActive ? 'text-sky-400' : 'text-slate-500'}`}>{i + 1}</span>
              <span className="max-w-[110px] truncate">{s.scannedDomain || 'sesi baru'}</span>
              {resultsMap[s.id] && hasRunning(resultsMap[s.id]) && (
                <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  closeSession(s.id);
                }}
                title="Tutup sesi"
                className="rounded px-0.5 text-slate-500 transition-colors hover:bg-slate-700 hover:text-rose-400"
              >
                ×
              </button>
            </div>
          );
        })}
        <button
          onClick={addSession}
          disabled={state.sessions.length >= MAX_SESSIONS}
          title="Sesi baru (maks. 10)"
          className="shrink-0 rounded-md border border-white/[0.06] px-2 py-1 text-[11px] font-semibold text-slate-400 transition-colors hover:border-sky-700 hover:text-sky-300 disabled:opacity-40"
        >
          +
        </button>
      </div>

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startScan(active);
        }}
      >
        <div className={`mac-search-field flex-1 ${invalidId === active.id ? 'has-error' : ''}`}>
          <Icon name="magnifier" size={16} className="mac-search-icon" />
          <input
            value={active.input}
            onChange={(e) => {
              let v = e.target.value;
              // Strip protocol, path, query, fragment, dan trailing slash secara real-time
              v = v.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
              v = v.split('/')[0].split('?')[0].split('#')[0];
              patchSession(active.id, (s) => ({ ...s, input: v }));
              setInvalidId(null);
            }}
            placeholder="contoh: namadomain.com"
            spellCheck={false}
            autoFocus
            className="h-full min-w-0 flex-1 border-0 bg-transparent px-0 text-sm outline-none placeholder:text-slate-500 focus:border-0 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={scanning}
          className="btn-primary h-9 px-5 text-sm"
        >
          {scanning ? 'Memindai…' : 'Scan'}
        </button>
      </form>
      {invalidId === active.id && (
        <p className="text-xs text-rose-400">
          Format domain tidak valid — masukkan hostname saja, misalnya <code>example.com</code>
        </p>
      )}

      {Object.keys(activeResults).length === 0 ? (
        <div className="rounded-lg border border-dashed border-white/[0.06] p-10 text-center text-sm text-slate-500">
          Masukkan domain lalu klik <b className="text-slate-300">Scan</b> — proses jalan di background, popup boleh
          ditutup sambil balas chat dan hasil tetap lengkap saat dibuka lagi. Tombol{' '}
          <b className="text-slate-300">+</b> membuka sesi terpisah untuk client lain.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
          {MODULES.map((m) => {
            const r = activeResults[m.id];
            if (!r) return null;
            const card = (
              <ModuleCard
                key={`${active.id}-${m.id}`}
                title={m.title}
                note={m.note}
                tooltip={m.tooltip}
                result={r}
                domain={active.scannedDomain}
                sessionId={active.id}
                className={m.id === 'dns' || m.id === 'email' ? 'col-span-2' : ''}
              />
            );
            // Network Tools di kanan kartu Server & Network (Safe Browsing terdorong ke bawah)
            if (m.id === 'server') {
              return (
                <Fragment key={`${active.id}-server-nettools`}>
                  {card}
                  <NetworkToolsCard domain={active.scannedDomain} sessionId={active.id} />
                </Fragment>
              );
            }
            return card;
          })}
        </div>
        </div>
      )}
    </div>
  );
}
