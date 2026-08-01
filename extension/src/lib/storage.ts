// Murni tanpa React — file ini juga dipakai service worker.
// Hook React ada di lib/hooks.ts. Fallback localStorage untuk mode dev:ui.
const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage?.local;

// 'local' = data kerja/berat (histori, sesi scan) — cepat, tanpa kuota.
// 'sync'  = data referensi ringan (cheat sheet, macro, glossary) — ikut akun
//           Google, otomatis muncul di komputer lain. Batas ~8KB per key.
export type StorageArea = 'local' | 'sync';

const bucket = (area: StorageArea) => (area === 'sync' ? chrome.storage.sync : chrome.storage.local);

export async function storageGet<T>(key: string, area: StorageArea = 'local'): Promise<T | undefined> {
  if (hasChrome) {
    const obj = await bucket(area).get(key);
    return obj[key] as T | undefined;
  }
  const raw = localStorage.getItem(`hst:${key}`);
  return raw === null ? undefined : (JSON.parse(raw) as T);
}

export async function storageSet(key: string, value: unknown, area: StorageArea = 'local'): Promise<void> {
  if (hasChrome) {
    try {
      await bucket(area).set({ [key]: value });
    } catch (e) {
      // Sync dibatasi 8KB/key. Kalau kelewat, jatuh ke local agar data tidak
      // hilang & tidak ada uncaught rejection (mis. sisa pemakaian sync lama).
      if (area === 'sync') {
        await chrome.storage.local.set({ [key]: value });
        void chrome.storage.sync.remove(key).catch(() => {});
      } else {
        throw e;
      }
    }
  } else {
    localStorage.setItem(`hst:${key}`, JSON.stringify(value));
  }
}

export async function storageRemove(key: string, area: StorageArea = 'local'): Promise<void> {
  if (hasChrome) {
    await bucket(area).remove(key);
  } else {
    localStorage.removeItem(`hst:${key}`);
  }
}

export async function storageKeys(): Promise<string[]> {
  if (hasChrome) return Object.keys(await chrome.storage.local.get(null));
  return Object.keys(localStorage)
    .filter((k) => k.startsWith('hst:'))
    .map((k) => k.slice(4));
}

export async function storageClearAll(): Promise<void> {
  if (hasChrome) {
    await Promise.all([chrome.storage.local.clear(), chrome.storage.sync.clear()]);
  } else {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('hst:'))
      .forEach((k) => localStorage.removeItem(k));
  }
}

// Hapus data troubleshooting sekali-pakai saat popup dibuka:
// hanya inspect-result (console/network capture mentah) dan stats.
// Deep Diagnose & Scan Akun cPanel PERSIST — hasil tetap terlihat
// meski popup ditutup/dibuka ulang atau pindah tab browser.
export async function clearEphemeralState(): Promise<void> {
  const keys = await storageKeys();
  const targets = keys.filter(
    (k) =>
      k === 'inspect-result' ||
      k === 'stats',
  );
  await Promise.all(targets.map((k) => storageRemove(k)));
}
