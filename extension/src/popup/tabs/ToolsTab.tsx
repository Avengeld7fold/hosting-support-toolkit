import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { requestRedirectTrace } from '../../lib/messaging';
import { storageClearAll, storageGet, storageSet } from '../../lib/storage';
import type { CheatSheetItem, GlossaryItem, MacroItem, RedirectTrace, Settings, Updater } from '../../types';
import AiToolsSection from '../components/AiTools';
import CopyButton from '../components/CopyButton';
import Icon from '../components/Icon';

interface Props {
  settings: Settings;
  setSettings: (u: Updater<Settings>) => void;
}

const TOOL_SECTIONS = [
  { id: 'client', label: 'Client Tools', tools: ['password', 'redirect', 'translate'] as const },
  { id: 'ai', label: 'AI & Automation', tools: ['ai'] as const },
  { id: 'system', label: 'System', tools: ['backup', 'settings', 'data'] as const },
] as const;

export default function ToolsTab({ settings, setSettings }: Props) {
  return (
    <div className="space-y-4">
      {/* Mini-anchor nav */}
      <div className="glass-item flex flex-wrap gap-1 p-1.5">
        {TOOL_SECTIONS.map((s) => (
          <button
            key={s.id}
            onClick={() => document.getElementById(`tool-section-${s.id}`)?.scrollIntoView({ behavior: 'smooth' })}
            className="rounded-full px-3 py-1 text-[10px] font-medium text-slate-400 hover:bg-white/[0.05] hover:text-slate-200 transition-colors"
          >
            {s.label}
          </button>
        ))}
      </div>

      <div id="tool-section-client" className="space-y-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Client Tools</h2>
        <QuickSnippingShortcutCard />
        <PasswordGenerator />
        <RedirectViewer lastDomain={settings.lastDomain} />
        <TranslateCard />
      </div>

      <div id="tool-section-ai" className="space-y-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">AI & Automation</h2>
        <AiToolsSection lastDomain={settings.lastDomain} />
      </div>

      <div id="tool-section-system" className="space-y-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">System</h2>
        <BackupCard />
        <SettingsCard settings={settings} setSettings={setSettings} />
        <DataCard />
      </div>
    </div>
  );
}

function ToolCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="glass-card">
      <header className="border-b border-white/[0.06] px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
        {title}
      </header>
      <div className="space-y-2 px-3 py-2.5">{children}</div>
    </section>
  );
}

// ---------------- Quick Snipping Screenshot Shortcut ----------------

function QuickSnippingShortcutCard() {
  const [triggerMsg, setTriggerMsg] = useState('');
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent);
  const defaultShortcut = isMac ? '⌘⇧S (Cmd+Shift+S)' : 'Ctrl+Shift+S';

  const openChromeShortcuts = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    } else {
      setTriggerMsg('Buka chrome://extensions/shortcuts di address bar Chrome untuk mengkostumisasi shortcut.');
    }
  };

  const testSnipping = () => {
    setTriggerMsg('Menjalankan Quick Snipping Tool...');
    if (typeof chrome !== 'undefined' && chrome.runtime) {
      void chrome.runtime.sendMessage({ type: 'trigger-quick-snipping' });
    }
  };

  return (
    <ToolCard title="⌨️ Quick Snipping Screenshot Shortcut">
      <p className="text-[11px] leading-relaxed text-slate-400">
        Tekan shortcut keyboard di bawah kapan saja saat membuka Chrome untuk memotong area screenshot (*snipping tool*), menambah anotasi (panah, step, sensor, teks), dan menyalin langsung ke clipboard.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-slate-900/50 p-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400 font-medium">Shortcut Aktif:</span>
          <kbd className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 font-mono text-xs font-bold text-sky-300">
            {defaultShortcut}
          </kbd>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={testSnipping} className="btn-primary text-xs">
            📸 Uji Snipping Screen
          </button>
          <button onClick={openChromeShortcuts} className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-sky-500/40">
            ⚙️ Ubah Shortcut di Chrome
          </button>
        </div>
      </div>
      {triggerMsg && <p className="text-[10px] text-amber-300">{triggerMsg}</p>}
    </ToolCard>
  );
}

// ---------------- Password Generator ----------------

function PasswordGenerator() {
  const [length, setLength] = useState(16);
  const [useUpper, setUseUpper] = useState(true);
  const [useLower, setUseLower] = useState(true);
  const [useDigits, setUseDigits] = useState(true);
  const [useSymbols, setUseSymbols] = useState(true);
  const [noAmbiguous, setNoAmbiguous] = useState(true);
  const [password, setPassword] = useState('');

  const generate = () => {
    const strip = (s: string) => (noAmbiguous ? s.replace(/[Il1O0o]/g, '') : s);
    const sets: string[] = [];
    if (useLower) sets.push(strip('abcdefghijklmnopqrstuvwxyz'));
    if (useUpper) sets.push(strip('ABCDEFGHIJKLMNOPQRSTUVWXYZ'));
    if (useDigits) sets.push(strip('0123456789'));
    if (useSymbols) sets.push('!@#$%^&*()-_=+[]{}'); // aman untuk aturan cPanel, tanpa kutip/backslash
    if (sets.length === 0) return;

    const all = sets.join('');
    const rand = (max: number) => {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] % max;
    };
    // Jamin minimal satu karakter dari tiap jenis yang dipilih, sisanya acak, lalu di-shuffle
    const chars: string[] = sets.map((s) => s[rand(s.length)]);
    while (chars.length < length) chars.push(all[rand(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    setPassword(chars.join(''));
  };

  const Check = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-sky-500" />
      {label}
    </label>
  );

  return (
    <ToolCard title="Password Generator">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[11px] text-slate-300">
          Panjang
          <input
            type="range"
            min={8}
            max={32}
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            className="accent-sky-500"
          />
          <b className="w-6 text-slate-100">{length}</b>
        </label>
        <Check checked={useUpper} onChange={setUseUpper} label="A-Z" />
        <Check checked={useLower} onChange={setUseLower} label="a-z" />
        <Check checked={useDigits} onChange={setUseDigits} label="0-9" />
        <Check checked={useSymbols} onChange={setUseSymbols} label="Simbol" />
        <Check checked={noAmbiguous} onChange={setNoAmbiguous} label="Hindari karakter mirip (l1IO0)" />
      </div>
      <div className="flex items-center gap-2">
        <button onClick={generate} className="btn-primary">
          Generate
        </button>
        {password && (
          <>
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded bg-slate-950 px-2 py-1.5 font-mono text-xs text-emerald-300">
              {password}
            </code>
            <CopyButton text={password} />
          </>
        )}
      </div>
      <p className="text-[10px] text-slate-600">
        Memenuhi syarat kompleksitas password cPanel/email (campuran huruf besar-kecil, angka, simbol).
      </p>
    </ToolCard>
  );
}

// ---------------- Redirect Chain Viewer ----------------

function RedirectViewer({ lastDomain }: { lastDomain: string }) {
  const [url, setUrl] = useState(lastDomain ? `http://${lastDomain}/` : '');
  const [trace, setTrace] = useState<RedirectTrace | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    let target = url.trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) target = `http://${target}`;
    setBusy(true);
    setTrace(null);
    setTrace(await requestRedirectTrace(target));
    setBusy(false);
  };

  return (
    <ToolCard title="Redirect Chain Viewer">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="http://domain.com/ — mulai dari http:// untuk lihat rantai penuh"
          spellCheck={false}
          className="input-base flex-1 font-mono"
        />
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? 'Melacak…' : 'Lacak'}
        </button>
      </form>

      {trace && (
        <div className="space-y-1 glass-inset p-2 font-mono text-[11px]">
          {trace.hops.map((hop, i) => (
            <p key={i} className="break-all text-slate-300">
              <span className="mr-2 text-amber-400">{hop.status}</span>
              {hop.url}
            </p>
          ))}
          {trace.finalUrl && (
            <p className="break-all text-emerald-400">
              <span className="mr-2">{trace.finalStatus}</span>
              {trace.finalUrl} <span className="text-slate-500">← final</span>
            </p>
          )}
          {trace.error && <p className="break-all text-rose-400">{trace.error}</p>}
          {trace.hops.length === 0 && trace.finalUrl && !trace.error && (
            <p className="text-slate-500">Tidak ada redirect — langsung final.</p>
          )}
        </div>
      )}
      {trace?.loop && (
        <p className="rounded-md border border-rose-900 bg-rose-950/40 p-2 text-[11px] leading-relaxed text-rose-300">
          <b>Redirect loop terdeteksi</b> (gejala ERR_TOO_MANY_REDIRECTS). Tersangka umum: Cloudflare SSL mode{' '}
          <b>Flexible</b> + force HTTPS di origin, rule redirect ganda di .htaccess, atau setting URL ganda di plugin
          CMS.
        </p>
      )}
    </ToolCard>
  );
}

// ---------------- Auto-translate (Fitur #13) ----------------

function TranslateCard() {
  const [text, setText] = useState('');
  const [target, setTarget] = useState<'id' | 'en'>('id');
  const [result, setResult] = useState('');
  const [detected, setDetected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    const q = text.trim();
    if (!q) return;
    setBusy(true);
    setError('');
    setResult('');
    try {
      const res = await fetch(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${target}&dt=t&q=${encodeURIComponent(q)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) throw new Error(`Translate balas HTTP ${res.status}`);
      const data = (await res.json()) as [[string, string][] | null, unknown, string];
      setResult((data[0] ?? []).map((seg) => seg[0]).join(''));
      setDetected(typeof data[2] === 'string' ? data[2] : '');
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };

  return (
    <ToolCard title="Auto-Translate">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder="Tempel pesan client non-Indonesia di sini…"
        className="input-base w-full"
      />
      <div className="flex items-center gap-2">
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value as 'id' | 'en')}
          className="input-base"
        >
          <option value="id">→ Indonesia</option>
          <option value="en">→ Inggris</option>
        </select>
        <button onClick={() => void run()} disabled={busy} className="btn-primary">
          {busy ? 'Menerjemahkan…' : 'Terjemahkan'}
        </button>
        {detected && <span className="text-[10px] text-slate-500">terdeteksi: {detected}</span>}
      </div>
      {result && (
        <div className="flex items-start gap-2 glass-inset p-2">
          <p className="min-w-0 flex-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-200">{result}</p>
          <CopyButton text={result} small />
        </div>
      )}
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <p className="text-[10px] text-slate-600">
        Endpoint publik Google Translate (tidak resmi) — kalau berhenti bekerja, akan diganti saat backend Fase 3 ada.
      </p>
    </ToolCard>
  );
}

// ---------------- Settings ----------------

function SettingsCard({ settings, setSettings }: Props) {
  // Draft lokal: perubahan di-buffer di sini, baru dipersist saat klik "Save Changes"
  const [draft, setDraft] = useState<Settings>({ ...settings });
  const [saved, setSaved] = useState(false);

  // Sinkronkan draft saat settings dari luar berubah (misal reload / tab lain)
  // tapi hanya ketika TIDAK ada perubahan draft yang belum disimpan
  const isDirty =
    draft.signatureName !== settings.signatureName ||
    draft.signatureRole !== settings.signatureRole ||
    draft.reduceTransparency !== settings.reduceTransparency;

  const setField = (key: keyof Settings) => (e: ChangeEvent<HTMLInputElement>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: e.target.value }));
  };

  const handleSave = () => {
    setSettings(() => ({ ...draft }));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleCancel = () => {
    setDraft({ ...settings });
    setSaved(false);
  };

  return (
    <ToolCard title="Settings">
      <div className="flex gap-2">
        <label className="block flex-1 text-[11px] text-slate-400">
          Nama (signature template ticket)
          <input value={draft.signatureName} onChange={setField('signatureName')} placeholder="Nama kamu" className="input-base mt-1 w-full" />
        </label>
        <label className="block flex-1 text-[11px] text-slate-400">
          Jabatan
          <input value={draft.signatureRole} onChange={setField('signatureRole')} className="input-base mt-1 w-full" />
        </label>
      </div>
      <p className="rounded-md border border-white/[0.06] bg-slate-900/50 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
        <span className="font-semibold text-slate-300">PageSpeed API key</span> — tersimpan aman di backend Wrangler secret.
        Atur via: <code className="text-sky-400">npx wrangler secret put PAGESPEED_API_KEY</code>
      </p>
      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
        <input
          type="checkbox"
          checked={draft.reduceTransparency === true}
          onChange={(e) => {
            setSaved(false);
            setDraft((d) => ({ ...d, reduceTransparency: e.target.checked }));
          }}
          className="accent-sky-500"
        />
        Kurangi transparansi (matikan efek kaca)
        <span className="text-slate-600">— lebih tegas untuk mata / low-vision</span>
      </label>

      {/* Save / Cancel bar — muncul hanya jika ada perubahan belum tersimpan */}
      {isDirty && (
        <div className="flex items-center gap-2 rounded-md border border-sky-800/50 bg-sky-950/30 px-3 py-2">
          <span className="flex-1 text-[11px] text-sky-300">Ada perubahan belum disimpan</span>
          <button
            onClick={handleCancel}
            className="btn-ghost"
          >
            Batalkan
          </button>
          <button
            onClick={handleSave}
            className="btn-primary-sm"
          >
            Save Changes
          </button>
        </div>
      )}
      {saved && !isDirty && (
        <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-400">
          <Icon name="check" size={12} /> Tersimpan!
        </p>
      )}
    </ToolCard>
  );
}

// ---------------- Backup / Portabilitas (Export-Import JSON) ----------------

// Cheat sheet, macro, glossary tersimpan di chrome.storage.LOCAL (bukan sync):
// sync dibatasi 8KB/key sehingga cheat sheet besar (mis. Laravel+WordPress)
// gagal disimpan diam-diam. Portabilitas antar-komputer lewat Export/Import
// file di bawah.
const REF_LISTS = ['cheatsheet', 'macros', 'glossary'] as const;
const REF_AREA = 'local' as const;
const csGroupOf = (i: { group?: string }) => i.group?.trim() || 'Umum';

interface BackupPayload {
  app: string;
  kind: string;
  version: number;
  exportedAt: string;
  data: {
    cheatsheet?: CheatSheetItem[];
    macros?: MacroItem[];
    glossary?: GlossaryItem[];
  };
}

function BackupCard() {
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState<BackupPayload | null>(null);
  const [pickGroups, setPickGroups] = useState<Set<string>>(new Set()); // framework cheat sheet yang dipilih untuk diimport
  const fileRef = useRef<HTMLInputElement | null>(null);

  const doExport = async () => {
    const [cheatsheet, macros, glossary] = await Promise.all(
      REF_LISTS.map((k) => storageGet<unknown[]>(k, REF_AREA)),
    );
    const payload: BackupPayload = {
      app: 'hosting-support-toolkit',
      kind: 'reference-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        cheatsheet: (cheatsheet as CheatSheetItem[]) ?? [],
        macros: (macros as MacroItem[]) ?? [],
        glossary: (glossary as GlossaryItem[]) ?? [],
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hst-referensi-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const n = (payload.data.cheatsheet?.length ?? 0) + (payload.data.macros?.length ?? 0) + (payload.data.glossary?.length ?? 0);
    setStatus(`Ter-export ${n} item ke file.`);
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // izinkan pilih file sama lagi nanti
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as BackupPayload;
        if (parsed?.app !== 'hosting-support-toolkit' || !parsed.data) {
          setStatus('File tidak dikenali — bukan backup Hosting Support Toolkit.');
          return;
        }
        setPending(parsed);
        // Default: semua framework cheat sheet di file tercentang
        setPickGroups(new Set((parsed.data.cheatsheet ?? []).map(csGroupOf)));
        setStatus('');
      } catch {
        setStatus('Gagal membaca file — JSON tidak valid.');
      }
    };
    reader.readAsText(file);
  };

  const applyImport = async (mode: 'merge' | 'replace') => {
    if (!pending) return;
    let total = 0;
    try {
      for (const key of REF_LISTS) {
        let incoming = (pending.data[key] as { id: string; group?: string }[] | undefined) ?? [];
        // Cheat sheet: hormati pilihan framework
        if (key === 'cheatsheet') incoming = incoming.filter((x) => pickGroups.has(csGroupOf(x)));
        if (pending.data[key] === undefined) continue;

        if (mode === 'replace') {
          // Timpa hanya framework terpilih untuk cheatsheet; daftar lain ditimpa penuh
          if (key === 'cheatsheet') {
            const current = (await storageGet<{ id: string; group?: string }[]>(key, REF_AREA)) ?? [];
            const kept = current.filter((x) => !pickGroups.has(csGroupOf(x))); // framework lain dipertahankan
            await storageSet(key, [...kept, ...incoming], REF_AREA);
          } else {
            await storageSet(key, incoming, REF_AREA);
          }
        } else {
          const current = (await storageGet<{ id: string }[]>(key, REF_AREA)) ?? [];
          const byId = new Map(current.map((x) => [x.id, x]));
          for (const item of incoming) byId.set(item.id, item); // id sama = ditimpa versi import
          await storageSet(key, [...byId.values()], REF_AREA);
        }
        total += incoming.length;
      }
    } catch (e) {
      setStatus(`Import gagal: ${String(e)}`);
      return;
    }
    setPending(null);
    setStatus(`Import ${mode === 'replace' ? '(timpa)' : '(gabung)'} selesai — ${total} item diproses. Buka tab terkait untuk melihat.`);
  };

  return (
    <ToolCard title="Backup & Portabilitas">
      <p className="text-[11px] leading-relaxed text-slate-400">
        Export cheat sheet, macro, dan glossary ke satu file JSON untuk{' '}
        <b className="text-slate-300">backup / pindah komputer</b>. Saat Import kamu bisa memilih framework cheat
        sheet mana yang dimasukkan (mis. hanya Laravel), dan mode <b>Gabung</b> menambah tanpa menghapus yang sudah ada.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => void doExport()} className="btn-primary">
          Export ke file
        </button>
        <button onClick={() => fileRef.current?.click()} className="btn-secondary inline-flex items-center gap-1">
          <Icon name="tray" size={13} />
          Import dari file…
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} className="hidden" />
      </div>

      {pending && (
        <div className="space-y-2 glass-inset p-2.5">
          <p className="text-[11px] text-slate-300">
            File berisi: {pending.data.cheatsheet?.length ?? 0} cheat sheet · {pending.data.macros?.length ?? 0} macro
            · {pending.data.glossary?.length ?? 0} glossary.
          </p>
          {(() => {
            const cs = pending.data.cheatsheet ?? [];
            const groups = [...new Set(cs.map(csGroupOf))];
            if (groups.length <= 1) return null;
            return (
              <div className="space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Framework cheat sheet yang diimport
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {groups.map((g) => {
                    const on = pickGroups.has(g);
                    const n = cs.filter((x) => csGroupOf(x) === g).length;
                    return (
                      <button
                        key={g}
                        onClick={() =>
                          setPickGroups((s) => {
                            const next = new Set(s);
                            next.has(g) ? next.delete(g) : next.add(g);
                            return next;
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] transition-colors ${
                          on
                            ? 'bg-sky-600 text-white'
                            : 'border border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {on && <Icon name="check" size={11} />}
                        {g} <span className="opacity-70">{n}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
          <p className="text-[11px] text-slate-400">Terapkan bagaimana?</p>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void applyImport('merge')} className="btn-primary">
              Gabung (tambah / update by id)
            </button>
            <button
              onClick={() => void applyImport('replace')}
              className="btn-ghost"
            >
              Timpa (framework terpilih)
            </button>
            <button onClick={() => setPending(null)} className="btn-ghost">
              Batal
            </button>
          </div>
        </div>
      )}
      {status && <p className="text-[11px] text-emerald-400">{status}</p>}
      <p className="text-[10px] text-slate-600">
        Data tersimpan lokal (chrome.storage.local) tanpa batas 8KB — cheat sheet besar aman. File JSON dari docs/cheatsheets bisa langsung di-import.
      </p>
    </ToolCard>
  );
}

// ---------------- Data ----------------

function DataCard() {
  const [confirming, setConfirming] = useState(false);

  const clearAll = async () => {
    await storageClearAll();
    window.location.reload();
  };

  return (
    <ToolCard title="Data Lokal">
      <p className="text-[11px] text-slate-400">
        Semua data (cheat sheet, macro, glossary, catatan, settings, histori scan) tersimpan lokal di{' '}
        <code>chrome.storage.local</code> — tidak dikirim ke pihak lain. Tombol ini menghapus semuanya lalu seed ulang
        default.
      </p>
      {confirming ? (
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-rose-300">Yakin hapus semua? Data default akan di-seed ulang.</span>
          <button onClick={() => void clearAll()} className="btn-danger">
            Ya, hapus
          </button>
          <button onClick={() => setConfirming(false)} className="btn-ghost">
            Batal
          </button>
        </div>
      ) : (
        <button
          onClick={() => setConfirming(true)}
          className="btn-danger-ghost"
        >
          Hapus semua data lokal
        </button>
      )}
    </ToolCard>
  );
}
