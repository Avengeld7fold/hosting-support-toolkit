import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS } from '../lib/seeds';
import { useStoredState } from '../lib/hooks';
import { requestClosePiP, requestOpenPiP } from '../lib/messaging';
import { clearEphemeralState } from '../lib/storage';
import type { ScanSessionsState, Settings } from '../types';
import Icon from './components/Icon';
import InspectTab from './tabs/InspectTab';
import ReferenceTab from './tabs/ReferenceTab';
import ScanTab from './tabs/ScanTab';
import TicketTab from './tabs/TicketTab';
import ToolsTab from './tabs/ToolsTab';
import TranslateTab from './tabs/TranslateTab';

const TABS = [
  { id: 'scan', label: 'Scan' },
  { id: 'inspect', label: 'Inspect' },
  { id: 'ticket', label: 'Ticket' },
  { id: 'translate', label: 'Translate' },
  { id: 'reference', label: 'Reference' },
  { id: 'tools', label: 'Tools' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const isPipMode = typeof window !== 'undefined' && window.location.search.includes('pip=1');

export default function App() {
  // Tab aktif ikut dipersist — buka ulang popup kembali ke tempat terakhir bekerja.
  const [storedTab, setTab, tabLoaded] = useStoredState<TabId>('ui:active-tab', 'scan');
  const [settings, setSettings, settingsLoaded] = useStoredState<Settings>('settings', DEFAULT_SETTINGS);
  // Sesi scan dimiliki App supaya domain sesi aktif bisa dipakai lintas tab
  // (placeholder {domain} di Cheat Sheet/Macros mengikuti sesi yang sedang dibuka).
  const [scanState, setScanState, scanLoaded] = useStoredState<ScanSessionsState>('scan-sessions', {
    sessions: [],
    activeId: '',
  });

  const tab: TabId = TABS.some((t) => t.id === storedTab) ? storedTab : 'scan';
  const activeSession = scanState.sessions.find((s) => s.id === scanState.activeId);
  const activeDomain = activeSession?.scannedDomain || settings.lastDomain;
  const ready = tabLoaded && settingsLoaded && scanLoaded;

  // Toggle aksesibilitas: matikan efek kaca (NN/g best practice) — kelas
  // di <html> memindahkan semua .glass-* ke solid via styles.css.
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-transparency', settings.reduceTransparency === true);
  }, [settings.reduceTransparency]);

  // Tiap popup dibuka: bersihkan hasil troubleshooting sekali-pakai (Inspect,
  // Deep Diagnose, cPanel scan) → selalu fresh, tools tak menyimpan analisa
  // per-domain. Sesi Scan (scan-*, dns-propagation, netdiag) TIDAK disentuh.
  useEffect(() => {
    void clearEphemeralState();
  }, []);

  const [pipHint, setPipHint] = useState(false);

  const handleMinimize = () => {
    void requestOpenPiP().then((ok) => {
      // Tab aktif bukan halaman http(s) (chrome://, Web Store, dsb) → tampilkan
      // hint alih-alih menutup popup diam-diam.
      if (!ok) setPipHint(true);
    });
  };

  const handleClosePip = () => {
    requestClosePiP(); // beri tahu content script pemilik untuk menutup jendela PiP
    window.close(); // fallback bila dijalankan sebagai popup biasa
  };

  return (
    <div className="flex min-h-[520px] flex-col">
      <div className="sticky top-0 z-20 border-b border-white/[0.06] bg-[rgba(17,19,21,0.55)] backdrop-blur-2xl">
        <header className="flex items-center gap-2.5 px-5 py-3">
          {/* Logo aplikasi */}
          <span className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-white/[0.1] bg-gradient-to-b from-white/[0.12] to-white/[0.02] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15)] overflow-hidden">
            <img src={inExtension ? chrome.runtime.getURL('hosting-com.png') : 'hosting-com.png'} alt="Hosting Support Toolkit" className="h-5 w-5 object-contain" />
          </span>
          <h1 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Hosting Support <span className="text-slate-400">Toolkit</span>
          </h1>
          {activeDomain && (
            <span className="rounded-full border border-white/[0.08] bg-white/[0.06] px-2.5 py-0.5 text-xs text-slate-300 backdrop-blur-md">
              {activeDomain}
            </span>
          )}
          <span className="ml-auto text-[10px] font-medium text-slate-500">v0.5.0 • Fase 5</span>
          {/* PiP controls: minimize (popup → PiP window) atau close PiP window */}
          {inExtension && !isPipMode && (
            <button
              onClick={handleMinimize}
              title="Minimize ke Picture-in-Picture"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] text-slate-400 hover:bg-white/[0.1] hover:text-sky-300"
            >
              <Icon name="pip" size={14} />
            </button>
          )}
          {isPipMode && (
            <button
              onClick={handleClosePip}
              title="Tutup Picture-in-Picture"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] text-slate-400 hover:bg-white/[0.1] hover:text-rose-400"
            >
              <Icon name="xmark" size={13} />
            </button>
          )}
        </header>

        {/* Floating toolbar — segmented control ala macOS: tab aktif capsule glass */}
        <nav className="flex flex-wrap gap-1 px-4 pb-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${
                tab === t.id
                  ? 'border border-white/[0.12] bg-white/[0.1] text-white shadow-[0_2px_8px_-2px_rgba(0,0,0,0.4),inset_0_1px_0_0_rgba(255,255,255,0.14)] backdrop-blur-md'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        {pipHint && (
          <div className="mx-3 mb-2 rounded-lg border border-amber-500/30 bg-amber-950/40 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
            PiP tidak bisa dibuka dari halaman ini (mis. <code>chrome://</code>, Web Store, atau tab yang dibuka
            sebelum extension di-reload). Buka dulu tab website biasa, lalu klik minimize lagi.
          </div>
        )}
      </div>

      <main className="flex-1 overflow-y-auto p-4">
        {ready && (
          <>
            {/* ScanTab tetap ter-mount (hanya disembunyikan) supaya scan yang
                sedang berjalan tidak terputus saat pindah-pindah tab. */}
            <div className={tab === 'scan' ? '' : 'hidden'}>
              <ScanTab
                state={scanState}
                setState={setScanState}
                loaded={scanLoaded}
                settings={settings}
                setSettings={setSettings}
              />
            </div>
            {tab === 'inspect' && <InspectTab />}
            {tab === 'ticket' && <TicketTab settings={settings} setSettings={setSettings} />}
            {tab === 'reference' && <ReferenceTab lastDomain={activeDomain} />}
            {tab === 'translate' && <TranslateTab settings={settings} setSettings={setSettings} />}
            {tab === 'tools' && <ToolsTab settings={settings} setSettings={setSettings} />}
          </>
        )}
      </main>
    </div>
  );
}
