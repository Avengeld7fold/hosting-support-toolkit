import { useState, type ChangeEvent } from 'react';
import { replacePlaceholders, uid } from '../../lib/domain';
import { CHEATSHEET_SEEDS } from '../../lib/seeds';
import { useSeededList } from '../../lib/hooks';
import type { CheatSheetItem } from '../../types';
import CopyButton from '../components/CopyButton';
import ListManager from '../components/ListManager';

const GROUP_FALLBACK = 'Umum';
const groupOf = (i: CheatSheetItem) => i.group?.trim() || GROUP_FALLBACK;

export default function CheatSheetTab({ lastDomain }: { lastDomain: string }) {
  const { items, save } = useSeededList<CheatSheetItem>('cheatsheet', CHEATSHEET_SEEDS, 'local');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('Semua'); // framework aktif
  const [editing, setEditing] = useState<CheatSheetItem | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  if (!items) return null;

  // Daftar framework/kelompok untuk switcher
  const groups = [...new Set(items.map(groupOf))].sort((a, b) =>
    a === GROUP_FALLBACK ? 1 : b === GROUP_FALLBACK ? -1 : a.localeCompare(b),
  );
  const activeGroup = group !== 'Semua' && groups.includes(group) ? group : 'Semua';

  const filtered = items.filter(
    (i) =>
      (activeGroup === 'Semua' || groupOf(i) === activeGroup) &&
      `${i.title} ${i.command} ${i.description} ${i.category} ${groupOf(i)}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const categories = [...new Set(filtered.map((i) => i.category))];

  const upsert = (item: CheatSheetItem) => {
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
  // "Kosongkan" hormati framework aktif: hapus hanya grup aktif, atau semua bila "Semua"
  const clearScope = () => {
    save(activeGroup === 'Semua' ? [] : items.filter((i) => groupOf(i) !== activeGroup));
    exitSelect();
  };

  return (
    <div className="space-y-3">
      {/* Switcher framework/kelompok */}
      {groups.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {['Semua', ...groups].map((g) => (
            <button
              key={g}
              onClick={() => setGroup(g)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                activeGroup === g
                  ? 'border border-white/[0.12] bg-white/[0.1] text-white'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
              }`}
            >
              {g}
              {g !== 'Semua' && (
                <span className="ml-1 text-[10px] opacity-70">{items.filter((i) => groupOf(i) === g).length}</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari command…"
          className="input-base flex-1"
        />
        <button
          onClick={() =>
            setEditing({
              id: uid(),
              title: '',
              command: '',
              description: '',
              category: 'Umum',
              group: activeGroup === 'Semua' ? '' : activeGroup,
            })
          }
          className="btn-primary"
        >
          + Tambah
        </button>
      </div>

      <ListManager
        noun={activeGroup === 'Semua' ? 'cheat sheet' : `cheat sheet ${activeGroup}`}
        totalCount={activeGroup === 'Semua' ? items.length : items.filter((i) => groupOf(i) === activeGroup).length}
        filteredIds={filtered.map((i) => i.id)}
        selectMode={selectMode}
        selectedCount={selected.size}
        onEnter={() => setSelectMode(true)}
        onExit={exitSelect}
        onSelectAll={(ids) => setSelected(new Set(ids))}
        onDeleteSelected={deleteSelected}
        onClearAll={clearScope}
      />
      <p className="text-[11px] text-slate-500">
        {lastDomain ? (
          <>
            Placeholder <code>{'{domain}'}</code> otomatis diganti <b className="text-slate-300">{lastDomain}</b> saat
            copy.
          </>
        ) : (
          <>
            Scan sebuah domain dulu supaya placeholder <code>{'{domain}'}</code> terisi otomatis saat copy.
          </>
        )}
      </p>

      {editing && (
        <CheatSheetEditor initial={editing} groups={groups} onSave={upsert} onCancel={() => setEditing(null)} />
      )}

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
                  </div>
                  {item.description && <p className="mt-0.5 text-[11px] text-slate-500">{item.description}</p>}
                  <div className="mt-1.5 flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300">
                      {item.command}
                    </code>
                    <CopyButton text={replacePlaceholders(item.command, { domain: lastDomain })} small />
                  </div>
                </div>
              ))}
          </div>
        </section>
      ))}
      {filtered.length === 0 && (
        <p className="py-8 text-center text-xs text-slate-600">
          {query || activeGroup !== 'Semua'
            ? 'Tidak ada yang cocok di sini.'
            : 'Belum ada cheat sheet. Klik + Tambah untuk mengisi, atau Import dari file di tab Tools.'}
        </p>
      )}
    </div>
  );
}

function CheatSheetEditor({
  initial,
  groups,
  onSave,
  onCancel,
}: {
  initial: CheatSheetItem;
  groups: string[];
  onSave: (i: CheatSheetItem) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const set =
    (key: keyof CheatSheetItem) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="space-y-2 glass-card glass-accent p-3">
      <div className="flex gap-2">
        <input
          value={form.group ?? ''}
          onChange={set('group')}
          placeholder="Framework (mis. Laravel)"
          list="cs-groups"
          className="input-base w-40"
        />
        <datalist id="cs-groups">
          {groups.filter((g) => g !== 'Umum').map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <input value={form.category} onChange={set('category')} placeholder="Kategori" className="input-base flex-1" />
      </div>
      <input value={form.title} onChange={set('title')} placeholder="Judul" className="input-base w-full" />
      <textarea
        value={form.command}
        onChange={set('command')}
        placeholder="Command — pakai {domain} sebagai placeholder"
        rows={2}
        className="input-base w-full font-mono"
      />
      <input
        value={form.description}
        onChange={set('description')}
        placeholder="Deskripsi singkat (opsional)"
        className="input-base w-full"
      />
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="btn-ghost">
          Batal
        </button>
        <button onClick={() => form.title && form.command && onSave(form)} className="btn-primary">
          Simpan
        </button>
      </div>
    </div>
  );
}
