// Detektor sesi cPanel hasil jump-login (Tier 2). Menyimpan semua sesi
// dalam array cpanel-sessions — ketika teknisi jump-login ke beberapa
// akun sekaligus (tab berbeda). Panggilan UAPI dilakukan dengan
// credentials:'include' memakai cookie sesi yang sudah aktif di browser.

import type { CpanelSession } from '../types';

const match = /^\/(cpsess\d+)\//.exec(window.location.pathname);

if (match) {
  const newSession: CpanelSession = {
    origin: window.location.origin,
    token: match[1],
    capturedAt: Date.now(),
  };

  // Ambil daftar sesi yang sudah ada, tambahkan yang baru (deduplikasi
  // berdasarkan origin), lalu simpan kembali.
  void (async () => {
    const key = 'cpanel-sessions';
    type Stored = { sessions: CpanelSession[]; lastOrigin: string };
    const stored = await chrome.storage.local.get(key);
    const prev: Stored = (stored[key] as Stored) ?? { sessions: [], lastOrigin: '' };

    // Deduplikasi: sesi dengan origin sama ditimpa (satu origin = satu akun)
    const others = prev.sessions.filter((s) => s.origin !== newSession.origin);
    const updated: Stored = {
      sessions: [newSession, ...others],
      lastOrigin: newSession.origin,
    };

    await chrome.storage.local.set({ [key]: updated });
    // Backward-compat: set juga key tunggal untuk kode lawas
    await chrome.storage.local.set({ 'cpanel-session': newSession });
  })();
}

export {};
