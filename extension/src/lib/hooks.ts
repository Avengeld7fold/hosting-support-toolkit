import { useCallback, useEffect, useRef, useState } from 'react';
import type { Updater } from '../types';
import { storageGet, storageRemove, storageSet, type StorageArea } from './storage';

const hasChromeStorage = typeof chrome !== 'undefined' && !!chrome.storage?.local;

/** State React yang dipersist ke chrome.storage.local. */
export function useStoredState<T>(key: string, initial: T): [T, (updater: Updater<T>) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    void storageGet<T>(key).then((v) => {
      if (!alive) return;
      if (v !== undefined) setValue(v);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  const update = useCallback(
    (updater: Updater<T>) => {
      setValue((prev) => {
        const next = typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater;
        void storageSet(key, next);
        return next;
      });
    },
    [key],
  );

  return [value, update, loaded];
}

/**
 * List CRUD yang di-seed sekali saat storage masih kosong.
 * `area='sync'` menaruh data di chrome.storage.sync → ikut akun Google
 * (otomatis muncul di komputer lain). Migrasi otomatis: kalau sync masih
 * kosong tapi ada data lama di local (versi sebelum pindah), data itu diadopsi.
 * Ikut ter-refresh live saat sync berubah (import file / edit di komputer lain).
 */
export function useSeededList<T extends { id: string }>(key: string, seeds: T[], area: StorageArea = 'local') {
  const [items, setItems] = useState<T[] | null>(null);
  const seedsRef = useRef(seeds);

  useEffect(() => {
    let alive = true;
    void (async () => {
      let v = await storageGet<T[]>(key, area);
      // Migrasi satu kali: data lama di area sebelah (mis. pindah sync→local
      // karena batas 8KB/key sync) diadopsi otomatis, lalu salinan lama dibuang.
      if (v === undefined) {
        const other: StorageArea = area === 'sync' ? 'local' : 'sync';
        const legacy = await storageGet<T[]>(key, other);
        if (legacy && legacy.length) {
          v = legacy;
          void storageRemove(key, other).catch(() => {}); // bebaskan kuota sync lama
        }
      }
      if (!alive) return;
      if (v === undefined) {
        void storageSet(key, seedsRef.current, area);
        setItems(seedsRef.current);
      } else {
        void storageSet(key, v, area); // pastikan tersalin ke area yang benar
        setItems(v);
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, area]);

  // Refresh saat storage area terkait berubah dari luar (sync antar-device / import)
  useEffect(() => {
    if (!hasChromeStorage) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, changedArea: string) => {
      if (changedArea !== area || !(key in changes)) return;
      const next = changes[key].newValue as T[] | undefined;
      if (next) setItems(next);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [key, area]);

  const save = useCallback(
    (next: T[]) => {
      setItems(next);
      void storageSet(key, next, area);
    },
    [key, area],
  );

  return { items, save };
}
