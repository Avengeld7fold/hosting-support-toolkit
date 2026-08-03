import React from 'react';

// Isolasi kegagalan render PER KARTU.
//
// ErrorBoundary di main.tsx membungkus seluruh App, jadi satu kartu yang crash
// mematikan SELURUH popup — tool jadi tak bisa dipakai sama sekali. Padahal
// penyebab tersering adalah data scan lama di chrome.storage yang skemanya
// sudah berubah, dan itu cuma memengaruhi satu modul.
//
// Dengan boundary per kartu: modul bermasalah menampilkan pesan singkat,
// modul lain tetap terbaca — teknisi masih bisa bekerja.
export default class CardBoundary extends React.Component<
  { children: React.ReactNode; title?: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="space-y-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200">
          <p className="font-semibold">Kartu ini gagal ditampilkan</p>
          <p className="text-amber-300/80">
            Biasanya karena hasil scan lama dari versi extension sebelumnya. Jalankan scan ulang untuk memperbaiki.
          </p>
          <p className="break-words font-mono text-[10px] text-amber-300/60">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}
