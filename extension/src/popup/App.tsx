import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS } from '../lib/seeds';
import { useStoredState } from '../lib/hooks';
import { requestClosePiP, requestOpenPiP } from '../lib/messaging';
import { clearEphemeralState, storageGet, storageSet } from '../lib/storage';
import type { ScanSessionsState, Settings } from '../types';
import Icon, { type IconName } from './components/Icon';
import InspectTab from './tabs/InspectTab';
import ReferenceTab from './tabs/ReferenceTab';
import ScanTab from './tabs/ScanTab';
import TicketTab from './tabs/TicketTab';
import ToolsTab from './tabs/ToolsTab';
import TranslateTab from './tabs/TranslateTab';

const TABS = [
  { id: 'scan', label: 'Scan', icon: 'magnifier' },
  { id: 'inspect', label: 'Inspect', icon: 'inspect' },
  { id: 'ticket', label: 'Ticket', icon: 'chat' },
  { id: 'translate', label: 'Translate', icon: 'translate' },
  { id: 'reference', label: 'Reference', icon: 'book' },
  { id: 'tools', label: 'Tools', icon: 'wrench' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

type TabId = (typeof TABS)[number]['id'];
type ScrollPositions = Partial<Record<TabId, number>>;

const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const isPipMode = typeof window !== 'undefined' && window.location.search.includes('pip=1');
const SCROLL_POSITIONS_KEY = 'ui:scroll-positions';

export default function App() {
  // Tab aktif ikut dipersist — buka ulang popup kembali ke tempat terakhir bekerja.
  const [storedTab, setTab, tabLoaded] = useStoredState<TabId>('ui:active-tab', 'scan');
  const [theme, setTheme, themeLoaded] = useStoredState<'dark' | 'light'>('ui:theme', 'dark');
  const [settings, setSettings, settingsLoaded] = useStoredState<Settings>('settings', DEFAULT_SETTINGS);
  // Sesi scan dimiliki App supaya domain sesi aktif bisa dipakai lintas tab
  // (placeholder {domain} di Cheat Sheet/Macros mengikuti sesi yang sedang dibuka).
  const [scanState, setScanState, scanLoaded] = useStoredState<ScanSessionsState>('scan-sessions', {
    sessions: [],
    activeId: '',
  });
  const scrollPositions = useRef<ScrollPositions>({});
  const scrollTab = useRef<TabId>('scan');
  const [scrollPositionsLoaded, setScrollPositionsLoaded] = useState(false);

  const tab: TabId = TABS.some((t) => t.id === storedTab) ? storedTab : 'scan';
  const activeSession = scanState.sessions.find((s) => s.id === scanState.activeId);
  const activeDomain = activeSession?.scannedDomain || settings.lastDomain;
  const ready = tabLoaded && themeLoaded && settingsLoaded && scanLoaded;

  const saveScrollPosition = useCallback((tabId: TabId) => {
    const top = Math.max(0, Math.round(document.scrollingElement?.scrollTop ?? window.scrollY));
    if (scrollPositions.current[tabId] === top) return;
    const next = { ...scrollPositions.current, [tabId]: top };
    scrollPositions.current = next;
    void storageSet(SCROLL_POSITIONS_KEY, next);
  }, []);

  useEffect(() => {
    let alive = true;
    void storageGet<ScrollPositions>(SCROLL_POSITIONS_KEY).then((saved) => {
      if (!alive) return;
      scrollPositions.current = saved ?? {};
      setScrollPositionsLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!scrollPositionsLoaded) return;

    const saveCurrent = () => saveScrollPosition(scrollTab.current);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveCurrent();
    };

    window.addEventListener('scrollend', saveCurrent);
    window.addEventListener('pagehide', saveCurrent);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('scrollend', saveCurrent);
      window.removeEventListener('pagehide', saveCurrent);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [saveScrollPosition, scrollPositionsLoaded]);

  useEffect(() => {
    if (!ready || !scrollPositionsLoaded) return;
    scrollTab.current = tab;

    const target = Math.max(0, Number(scrollPositions.current[tab]) || 0);
    const root = document.scrollingElement;
    if (!root || target === 0) {
      if (root) root.scrollTop = 0;
      return;
    }

    let frame = 0;
    let nestedFrame = 0;
    let observer: ResizeObserver | undefined;
    const stop = () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(nestedFrame);
      window.clearTimeout(timeout);
      observer?.disconnect();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
    };
    const restore = () => {
      const max = Math.max(0, root.scrollHeight - root.clientHeight);
      root.scrollTop = Math.min(target, max);
      if (max >= target - 1 && Math.abs(root.scrollTop - target) <= 1) stop();
    };
    const timeout = window.setTimeout(stop, 2_000);

    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    frame = window.requestAnimationFrame(() => {
      nestedFrame = window.requestAnimationFrame(() => {
        observer = new ResizeObserver(restore);
        observer.observe(document.body);
        restore();
      });
    });

    return stop;
  }, [ready, scrollPositionsLoaded, tab]);

  // Toggle aksesibilitas: matikan efek kaca (NN/g best practice) — kelas
  // di <html> memindahkan semua .glass-* ke solid via styles.css.
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-transparency', settings.reduceTransparency === true);
  }, [settings.reduceTransparency]);

  useEffect(() => {
    document.documentElement.classList.toggle('light-mode', theme === 'light');
  }, [theme]);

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

  const handleZoom = async () => {
    if (!inExtension) return;
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/index.html?full=1') });
    window.close();
  };

  const handleTabChange = (nextTab: TabId) => {
    if (nextTab === tab) return;
    saveScrollPosition(tab);
    scrollTab.current = nextTab;
    setTab(nextTab);
  };

  return (
    <div className="app-window flex min-h-[520px] flex-col">
      <div className="app-header-shell sticky top-0 z-20">
        <header className="app-topbar">
          {!isPipMode && (
            <span className="window-controls">
              <button onClick={() => window.close()} title="Tutup extension" aria-label="Tutup extension" className="window-dot window-dot-red">
                <Icon name="xmark" size={8} className="window-dot-icon" />
              </button>
              <button onClick={handleMinimize} title="Minimize ke Picture-in-Picture" aria-label="Minimize ke Picture-in-Picture" className="window-dot window-dot-yellow">
                <Icon name="minus" size={8} className="window-dot-icon" />
              </button>
              <button onClick={handleZoom} title="Buka extension di tab baru" aria-label="Buka extension di tab baru" className="window-dot window-dot-green">
                <Icon name="fullscreen" size={8} className="window-dot-icon" />
              </button>
            </span>
          )}
          {/* Logo aplikasi */}
          <span className="app-logo">
            <img src={inExtension ? chrome.runtime.getURL('hosting-com.png') : 'hosting-com.png'} alt="Hosting Support Toolkit" className="h-5 w-5 object-contain" />
          </span>
          <h1 className="app-title">
            Hosting Support <span className="text-slate-400">Toolkit</span>
          </h1>
          <span className="app-version">v1.0.0</span>
          <span className="app-header-divider" aria-hidden="true" />
          <button
            onClick={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))}
            title={theme === 'light' ? 'Aktifkan dark mode' : 'Aktifkan light mode'}
            aria-label={theme === 'light' ? 'Aktifkan dark mode' : 'Aktifkan light mode'}
            aria-pressed={theme === 'light'}
            className="app-icon-button"
          >
            <Icon name={theme === 'light' ? 'moon' : 'sun'} size={15} />
          </button>
          {/* PiP mode tetap punya kontrol tutup sendiri. */}
          {isPipMode && (
            <button
              onClick={handleClosePip}
              title="Tutup Picture-in-Picture"
              className="app-icon-button"
            >
              <Icon name="xmark" size={13} />
            </button>
          )}
        </header>

        <nav className="app-nav">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => handleTabChange(t.id)}
              className={`app-nav-button ${tab === t.id ? 'active' : ''}`}
            >
              <Icon name={t.icon} size={14} />
              <span>{t.label}</span>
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

      <main className="app-main flex-1 overflow-y-auto">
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
            {tab === 'ticket' && <TicketTab settings={settings} />}
            {tab === 'reference' && <ReferenceTab lastDomain={activeDomain} />}
            {tab === 'translate' && <TranslateTab settings={settings} setSettings={setSettings} />}
            {tab === 'tools' && <ToolsTab settings={settings} setSettings={setSettings} />}
          </>
        )}
      </main>
    </div>
  );
}
