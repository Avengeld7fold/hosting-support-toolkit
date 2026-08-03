import { useState } from 'react';
import Icon from './Icon';

// Multi-select tag ala "Multiple Selections": chip terpilih bisa dihapus (×),
// dropdown untuk menambah dari preset atau ketik custom. Terkontrol via props.

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  presets: string[];
  placeholder?: string;
}

export default function TagMultiSelect({ value, onChange, presets, placeholder = 'Pilih…' }: Props) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');

  const add = (tag: string) => {
    const t = tag.trim();
    if (!t) return;
    if (!value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
  };
  const remove = (tag: string) => onChange(value.filter((v) => v !== tag));

  const available = presets.filter((p) => !value.some((v) => v.toLowerCase() === p.toLowerCase()));

  return (
    <div className="space-y-2">
      <div
        className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-slate-950/40 px-2 py-1.5"
        onClick={() => setOpen((o) => !o)}
      >
        {value.length === 0 && <span className="px-1 text-xs text-slate-500">{placeholder}</span>}
        {value.map((tag) => (
          <span
            key={tag}
            className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-slate-200"
          >
            {tag}
            <button
              onClick={(e) => {
                e.stopPropagation();
                remove(tag);
              }}
              className="text-slate-400 transition-colors hover:text-rose-500"
              title="Hapus"
            >
              <Icon name="xmark" size={11} />
            </button>
          </span>
        ))}
        <button
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          className="ml-auto flex shrink-0 items-center rounded px-1.5 text-slate-400 transition-colors hover:text-sky-300"
          title="Tambah tone"
        >
          <Icon name="chevron" size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div className="space-y-2 rounded-lg border border-white/10 bg-slate-950/60 p-2">
          {available.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {available.map((p) => (
                <button
                  key={p}
                  onClick={() => add(p)}
                  className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-200 transition-colors hover:border-sky-500/60 hover:text-sky-200"
                >
                  + {p}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add(custom);
              setCustom('');
            }}
          >
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="Tambah tone custom… (mis. reassuring)"
              className="input-base flex-1"
            />
            <button type="submit" disabled={!custom.trim()} className="btn-primary">
              Add
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
