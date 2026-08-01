import { useState, type ChangeEvent } from 'react';
import { replacePlaceholders, uid } from '../../lib/domain';
import { MACRO_SEEDS } from '../../lib/seeds';
import { useSeededList } from '../../lib/hooks';
import type { MacroItem } from '../../types';
import CopyButton from '../components/CopyButton';
import ListManager from '../components/ListManager';

export default function MacrosTab({ lastDomain }: { lastDomain: string }) {
  const { items, save } = useSeededList<MacroItem>('macros', MACRO_SEEDS, 'local');
  const [values, setValues] = useState({ nama_client: '', domain: lastDomain, ticket_id: '' });
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<MacroItem | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  if (!items) return null;

  const filtered = items.filter((i) =>
    `${i.title} ${i.body} ${i.category}`.toLowerCase().includes(query.toLowerCase()),
  );
  const categories = [...new Set(filtered.map((i) => i.category))];

  const upsert = (item: MacroItem) => {
    save(items.some((i) => i.id === item.id) ? items.map((i) => (i.id === item.id ? item : i)) : [...items, item]);
    setEditing(null);
  };
  const remove = (id: string) => save(items.filter((i) => i.id !== id));

  const setValue = (key: keyof typeof values) => (e: ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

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
      <div className="glass-item p-2.5">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Nilai placeholder (dipakai saat copy)
        </p>
        <div className="flex gap-2">
          <input
            value={values.nama_client}
            onChange={setValue('nama_client')}
            placeholder="{nama_client}"
            className="input-base flex-1"
          />
          <input value={values.domain} onChange={setValue('domain')} placeholder="{domain}" className="input-base flex-1" />
          <input
            value={values.ticket_id}
            onChange={setValue('ticket_id')}
            placeholder="{ticket_id}"
            className="input-base flex-1"
          />
        </div>
      </div>

      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari macro…"
          className="input-base flex-1"
        />
        <button
          onClick={() => setEditing({ id: uid(), title: '', body: '', category: 'Umum' })}
          className="btn-primary"
        >
          + Tambah
        </button>
      </div>

      <ListManager
        noun="macro"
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

      {editing && <MacroEditor initial={editing} onSave={upsert} onCancel={() => setEditing(null)} />}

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
                    <p className="text-xs font-semibold text-slate-200">{item.title}</p>
                    <span className="ml-auto flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button onClick={() => setEditing(item)} className="btn-ghost">
                        Edit
                      </button>
                      <button onClick={() => remove(item.id)} className="btn-ghost text-rose-400">
                        Hapus
                      </button>
                    </span>
                    <CopyButton text={replacePlaceholders(item.body, values)} small />
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-400">{item.body}</p>
                </div>
              ))}
          </div>
        </section>
      ))}
      {filtered.length === 0 && (
        <p className="py-8 text-center text-xs text-slate-600">
          {query
            ? 'Tidak ada yang cocok.'
            : 'Belum ada macro. Klik + Tambah untuk mengisi, atau Import dari file di tab Tools.'}
        </p>
      )}
    </div>
  );
}

function MacroEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: MacroItem;
  onSave: (i: MacroItem) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const set =
    (key: keyof MacroItem) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="space-y-2 glass-card glass-accent p-3">
      <div className="flex gap-2">
        <input value={form.title} onChange={set('title')} placeholder="Judul macro" className="input-base flex-1" />
        <input value={form.category} onChange={set('category')} placeholder="Kategori" className="input-base w-36" />
      </div>
      <textarea
        value={form.body}
        onChange={set('body')}
        placeholder="Isi balasan — placeholder tersedia: {nama_client} {domain} {ticket_id}"
        rows={5}
        className="input-base w-full"
      />
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="btn-ghost">
          Batal
        </button>
        <button onClick={() => form.title && form.body && onSave(form)} className="btn-primary">
          Simpan
        </button>
      </div>
    </div>
  );
}
