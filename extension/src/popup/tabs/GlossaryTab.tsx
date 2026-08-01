import { useState, type ChangeEvent } from 'react';
import { uid } from '../../lib/domain';
import { GLOSSARY_SEEDS } from '../../lib/seeds';
import { useSeededList } from '../../lib/hooks';
import type { GlossaryItem } from '../../types';
import CopyButton from '../components/CopyButton';
import ListManager from '../components/ListManager';

export default function GlossaryTab() {
  const { items, save } = useSeededList<GlossaryItem>('glossary', GLOSSARY_SEEDS, 'local');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<GlossaryItem | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  if (!items) return null;

  const filtered = items.filter((i) =>
    `${i.term} ${i.explanation} ${i.category}`.toLowerCase().includes(query.toLowerCase()),
  );
  const categories = [...new Set(filtered.map((i) => i.category))];

  const upsert = (item: GlossaryItem) => {
    save(items.some((i) => i.id === item.id) ? items.map((i) => (i.id === item.id ? item : i)) : [...items, item]);
    setEditing(null);
  };
  const remove = (id: string) => save(items.filter((i) => i.id !== id));

  const toggleSel = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
  };
  const deleteSelected = () => {
    save(items.filter((i) => !selected.has(i.id)));
    exitSelect();
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari error / istilah…"
          className="input-base flex-1"
        />
        <button
          onClick={() => setEditing({ id: uid(), term: '', explanation: '', category: 'Umum' })}
          className="btn-primary"
        >
          + Tambah
        </button>
      </div>

      <ListManager
        noun="istilah"
        totalCount={items.length}
        filteredIds={filtered.map((i) => i.id)}
        selectMode={selectMode}
        selectedCount={selected.size}
        onEnter={() => setSelectMode(true)}
        onExit={exitSelect}
        onSelectAll={(ids) => setSelected(new Set(ids))}
        onDeleteSelected={deleteSelected}
        onClearAll={() => {
          save([]);
          exitSelect();
        }}
      />

      {editing && <GlossaryEditor initial={editing} onSave={upsert} onCancel={() => setEditing(null)} />}

      {categories.map((cat) => (
        <section key={cat}>
          <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">{cat}</h3>
          <div className="space-y-1.5">
            {filtered
              .filter((i) => i.category === cat)
              .map((item) => (
                <div key={item.id} className="group glass-item px-3 py-2">
                  <div className="flex items-center gap-2">
                    {selectMode && (
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        onChange={() => toggleSel(item.id)}
                        className="accent-sky-500"
                      />
                    )}
                    <p className="font-mono text-xs font-semibold text-sky-300">{item.term}</p>
                    <span className="ml-auto flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <CopyButton text={`${item.term} — ${item.explanation}`} small />
                      <button onClick={() => setEditing(item)} className="btn-ghost">
                        Edit
                      </button>
                      <button onClick={() => remove(item.id)} className="btn-ghost text-rose-400">
                        Hapus
                      </button>
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{item.explanation}</p>
                </div>
              ))}
          </div>
        </section>
      ))}
      {filtered.length === 0 && <p className="py-6 text-center text-xs text-slate-600">Tidak ada yang cocok.</p>}
    </div>
  );
}

function GlossaryEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: GlossaryItem;
  onSave: (i: GlossaryItem) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const set =
    (key: keyof GlossaryItem) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="space-y-2 glass-card glass-accent p-3">
      <div className="flex gap-2">
        <input value={form.term} onChange={set('term')} placeholder="Istilah / kode error" className="input-base flex-1" />
        <input value={form.category} onChange={set('category')} placeholder="Kategori" className="input-base w-36" />
      </div>
      <textarea
        value={form.explanation}
        onChange={set('explanation')}
        placeholder="Penjelasan bahasa awam + penyebab umum"
        rows={3}
        className="input-base w-full"
      />
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="btn-ghost">
          Batal
        </button>
        <button onClick={() => form.term && form.explanation && onSave(form)} className="btn-primary">
          Simpan
        </button>
      </div>
    </div>
  );
}
