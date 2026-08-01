import { useState } from 'react';

// Toolbar kelola daftar bersama untuk Cheat Sheet / Macros / Glossary:
// masuk mode pilih → bulk delete, plus tombol Kosongkan (hapus semua).
// Konfirmasi inline untuk aksi destruktif.

interface Props {
  noun: string; // "cheat sheet" | "macro" | "istilah"
  totalCount: number;
  filteredIds: string[];
  selectMode: boolean;
  selectedCount: number;
  onEnter: () => void;
  onExit: () => void;
  onSelectAll: (ids: string[]) => void;
  onDeleteSelected: () => void;
  onClearAll: () => void;
}

export default function ListManager({
  noun,
  totalCount,
  filteredIds,
  selectMode,
  selectedCount,
  onEnter,
  onExit,
  onSelectAll,
  onDeleteSelected,
  onClearAll,
}: Props) {
  const [confirm, setConfirm] = useState<null | 'delete' | 'clear'>(null);

  if (totalCount === 0 && !selectMode) return null;

  if (confirm === 'clear') {
    return (
      <Bar>
        <span className="text-[11px] text-rose-300">Hapus SEMUA {totalCount} {noun}?</span>
        <button
          onClick={() => {
            onClearAll();
            setConfirm(null);
          }}
          className="btn-danger"
        >
          Ya, kosongkan
        </button>
        <button onClick={() => setConfirm(null)} className="btn-ghost">
          Batal
        </button>
      </Bar>
    );
  }

  if (confirm === 'delete') {
    return (
      <Bar>
        <span className="text-[11px] text-rose-300">Hapus {selectedCount} {noun} terpilih?</span>
        <button
          onClick={() => {
            onDeleteSelected();
            setConfirm(null);
          }}
          className="btn-danger"
        >
          Ya, hapus
        </button>
        <button onClick={() => setConfirm(null)} className="btn-ghost">
          Batal
        </button>
      </Bar>
    );
  }

  if (selectMode) {
    return (
      <Bar>
        <span className="text-[11px] text-slate-300">{selectedCount} dipilih</span>
        <button onClick={() => onSelectAll(filteredIds)} className="btn-ghost">
          Pilih semua{filteredIds.length !== totalCount ? ' (tampil)' : ''}
        </button>
        <button
          onClick={() => setConfirm('delete')}
          disabled={selectedCount === 0}
          className="btn-danger-ghost disabled:opacity-40"
        >
          Hapus terpilih
        </button>
        <button onClick={onExit} className="btn-ghost ml-auto">
          Selesai
        </button>
      </Bar>
    );
  }

  return (
    <Bar>
      <button onClick={onEnter} className="btn-ghost">
        Pilih
      </button>
      <button
        onClick={() => setConfirm('clear')}
        className="btn-ghost ml-auto text-rose-400"
      >
        Kosongkan
      </button>
    </Bar>
  );
}

function Bar({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-2 glass-inset px-2.5 py-1.5">{children}</div>;
}
