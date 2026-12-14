// Content script: terjemahkan teks yang di-blok di halaman lewat shortcut.
// Seperti Grammarly: blok teks Indonesia di kolom chat → tekan shortcut → teks langsung berubah jadi Inggris.

import { storageGet } from '../lib/storage';
import {
  DEFAULT_FOREIGN_LANG,
  DEFAULT_TONE,
  DEFAULT_WORK_LANG,
  directionSummary,
  getActiveInstruction,
  translateText,
} from '../lib/translate';
import type { CustomShortcutSpec, Settings } from '../types';

const TOAST_ID = 'hst-translate-toast';

const DEFAULT_SHORTCUT: CustomShortcutSpec = {
  key: 'l',
  code: 'KeyL',
  ctrl: false,
  meta: true,
  shift: true,
  alt: false,
  label: '⌘ + Shift + L',
};

interface SelectionContext {
  targetElement: Element | null;
  textToTranslate: string;
  isInputContext: boolean;
  inputStart?: number;
  inputEnd?: number;
  savedRange?: Range;
}

// ── Cache shortcut dari storage agar keydown handler 100% synchronous ──────
let cachedShortcut: CustomShortcutSpec = DEFAULT_SHORTCUT;

function loadShortcutFromStorage() {
  try {
    void storageGet<Settings>('settings').then((s) => {
      if (s?.translateShortcut) cachedShortcut = s.translateShortcut;
    }).catch(() => {/* iframe tanpa akses storage — abaikan */});
  } catch {
    /* bukan konteks extension */
  }
}

loadShortcutFromStorage();

// Dengarkan perubahan storage (user mengganti shortcut di popup)
try {
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes) => {
      if (changes['settings']) {
        const newSettings = changes['settings'].newValue as Settings | undefined;
        if (newSettings?.translateShortcut) {
          cachedShortcut = newSettings.translateShortcut;
        } else {
          cachedShortcut = DEFAULT_SHORTCUT;
        }
      }
    });
  }
} catch {
  /* iframe cross-origin tanpa akses chrome.storage — abaikan */
}

// ── Clipboard helper ──────────────────────────────────────────────────────
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {/* fallback */}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

// ── Toast notification ────────────────────────────────────────────────────
function showToast(opts: { title: string; body?: string; text?: string; tone?: 'ok' | 'busy' | 'error' }) {
  if (window !== window.top) return;
  try { document.getElementById(TOAST_ID)?.remove(); } catch {/* */}

  const { title, body, text, tone = 'ok' } = opts;
  const accent = tone === 'error' ? '#f87171' : tone === 'busy' ? '#38bdf8' : '#4ade80';

  const box = document.createElement('div');
  box.id = TOAST_ID;
  box.style.cssText = `
    position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
    max-width: 420px; padding: 12px 14px; border-radius: 12px;
    background: rgba(17,19,21,0.96); border: 1px solid rgba(255,255,255,0.10);
    backdrop-filter: blur(16px) saturate(180%);
    box-shadow: 0 18px 40px -12px rgba(0,0,0,0.65);
    color: #e2e8f0; font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif;
    animation: hst-toast-in 0.25s ease-out;
  `;
  const head = document.createElement('div');
  head.style.cssText = `font-weight:600; color:${accent}; margin-bottom:${body || text ? '6px' : '0'}; font-size:12px;`;
  head.textContent = title;
  box.appendChild(head);

  if (body) {
    const p = document.createElement('div');
    p.style.cssText = 'color:#94a3b8; font-size:11px;';
    p.textContent = body;
    box.appendChild(p);
  }
  if (text) {
    const pre = document.createElement('div');
    pre.style.cssText =
      'margin-top:6px; max-height:150px; overflow:auto; white-space:pre-wrap; color:#f1f5f9; font-size:12px; border-radius:6px; background:rgba(0,0,0,0.3); padding:6px 8px;';
    pre.textContent = text;
    box.appendChild(pre);

    const btn = document.createElement('button');
    btn.textContent = 'Salin';
    btn.style.cssText = `
      margin-top:8px; padding:4px 12px; border-radius:7px; cursor:pointer;
      border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.08); color:#e2e8f0; font-size:11px;
    `;
    btn.onclick = () => {
      void copyText(text).then((ok) => {
        btn.textContent = ok ? 'Tersalin ✓' : 'Gagal menyalin';
      });
    };
    box.appendChild(btn);
  }

  if (!document.getElementById('hst-toast-style')) {
    const style = document.createElement('style');
    style.id = 'hst-toast-style';
    style.textContent = `@keyframes hst-toast-in { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }`;
    document.head.appendChild(style);
  }

  document.body.appendChild(box);
  if (tone !== 'busy') setTimeout(() => box.remove(), text ? 10_000 : 3_000);
}

// ── Tangkap seleksi & elemen SEBELUM panggilan AI async ───────────────────
function captureSelectionContext(): SelectionContext | null {
  const active = document.activeElement;
  if (!active) return null;

  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    const start = active.selectionStart ?? 0;
    const end = active.selectionEnd ?? active.value.length;
    const hasSelection = start !== end;
    const textToTranslate = hasSelection ? active.value.slice(start, end).trim() : active.value.trim();

    if (!textToTranslate) return null;

    return {
      targetElement: active,
      textToTranslate,
      isInputContext: true,
      inputStart: start,
      inputEnd: end,
    };
  }

  if (active instanceof HTMLElement && (active.isContentEditable || document.designMode === 'on')) {
    const sel = window.getSelection();
    let savedRange: Range | undefined;
    let textToTranslate = '';

    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      textToTranslate = sel.toString().trim();
      if (textToTranslate) {
        savedRange = r.cloneRange();
      }
    }

    if (!textToTranslate) {
      textToTranslate = (active.textContent || '').trim();
    }

    if (!textToTranslate) return null;

    return {
      targetElement: active,
      textToTranslate,
      isInputContext: true,
      savedRange,
    };
  }

  const sel = window.getSelection();
  const textToTranslate = (sel?.toString() || '').trim();
  if (!textToTranslate) return null;

  return {
    targetElement: null,
    textToTranslate,
    isInputContext: false,
  };
}

// ── Terapkan inline replace menggunakan context yang tersimpan ────────────
function applyInlineReplace(ctx: SelectionContext, translatedText: string): boolean {
  const el = ctx.targetElement;
  if (!el) return false;

  if (document.activeElement !== el && el instanceof HTMLElement) {
    try { el.focus(); } catch {/* */}
  }

  // Case 1: <input> atau <textarea>
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const start = ctx.inputStart ?? 0;
    const end = ctx.inputEnd ?? el.value.length;
    const hasSelection = start !== end;

    const before = hasSelection ? el.value.slice(0, start) : '';
    const after = hasSelection ? el.value.slice(end) : '';

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
      'value',
    )?.set;

    const newValue = before + translatedText + after;
    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(el, newValue);
    } else {
      el.value = newValue;
    }

    const newCursor = (hasSelection ? start : 0) + translatedText.length;
    try { el.setSelectionRange(newCursor, newCursor); } catch {/* */}

    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  // Case 2: contenteditable (LiveChat / ProseMirror / Slack / Zendesk / Gmail)
  if (el instanceof HTMLElement && (el.isContentEditable || document.designMode === 'on')) {
    // 1. Mengembalikan fokus & seleksi awal ke elemen
    try { el.focus(); } catch {/* */}
    const sel = window.getSelection();
    if (sel && ctx.savedRange) {
      try {
        sel.removeAllRanges();
        sel.addRange(ctx.savedRange);
      } catch {/* */}
    }

    // 2. Gunakan Native execCommand('insertText') agar ProseMirror / LiveChat
    // memperbarui state internalnya tanpa merusak / menghapus teks!
    try {
      const ok = document.execCommand('insertText', false, translatedText);
      if (ok) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }
    } catch {/* */}

    // 3. Fallback: Synthetic InputEvent (inputType: insertText)
    try {
      const inputEv = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: translatedText,
      });
      el.dispatchEvent(inputEv);
    } catch {/* */}

    // 4. Fallback jika execCommand tidak didukung: Range insertion non-destructive
    if (ctx.savedRange) {
      try {
        ctx.savedRange.deleteContents();
        const textNode = document.createTextNode(translatedText);
        ctx.savedRange.insertNode(textNode);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      } catch {/* */}
    }
  }

  return false;
}

// ── Terjemahkan dan replace/copy ──────────────────────────────────────────
let translating = false;

async function translateSelection() {
  if (translating) return;

  const ctx = captureSelectionContext();
  if (!ctx || !ctx.textToTranslate) {
    showToast({
      title: 'Tidak ada teks untuk diterjemahkan',
      body: 'Blok dulu teks yang mau diterjemahkan, lalu tekan shortcut.',
      tone: 'error',
    });
    return;
  }

  translating = true;

  try {
    let settings: Settings | undefined;
    try {
      settings = await storageGet<Settings>('settings');
    } catch {/* */}

    const work = settings?.translateWorkLang || DEFAULT_WORK_LANG;
    const foreign = settings?.translateForeignLang || DEFAULT_FOREIGN_LANG;
    const tone = settings?.translateTone || DEFAULT_TONE;
    const customInstruction = settings?.translateCustomInstruction || '';

    showToast({ title: '⏳ Menerjemahkan…', body: `${ctx.textToTranslate.length} karakter`, tone: 'busy' });

    const res = await translateText(ctx.textToTranslate, work, foreign, tone, customInstruction);
    if (!res.ok) {
      showToast({ title: 'Terjemahan gagal', body: res.error, tone: 'error' });
      return;
    }

    const translated = res.data.translated;

    if (ctx.isInputContext) {
      const replaced = applyInlineReplace(ctx, translated);
      if (replaced) {
        showToast({
          title: 'Terjemahan Berhasil ✓',
          body: `${directionSummary(res.data, tone)} · Teks telah diganti!`,
          tone: 'ok',
        });
        return;
      }
    }

    const copied = await copyText(translated);
    showToast({
      title: copied ? 'Tersalin ✓' : 'Hasil Terjemahan',
      body: `${directionSummary(res.data, tone)}${copied ? ' · tinggal paste' : ''}`,
      text: translated,
    });
  } finally {
    translating = false;
  }
}

// ── Keyboard shortcut: SYNCHRONOUS capture phase ──────────────────────────
function matchesShortcut(e: KeyboardEvent): boolean {
  if (!e || !cachedShortcut) return false;
  const sc = cachedShortcut;

  const eventKey = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  const eventCode = typeof e.code === 'string' ? e.code.toLowerCase() : '';
  const scKey = typeof sc.key === 'string' ? sc.key.toLowerCase() : '';
  const scCode = typeof sc.code === 'string' ? sc.code.toLowerCase() : '';

  const keyMatch =
    (scCode && eventCode && scCode === eventCode) ||
    (scKey && eventKey && scKey === eventKey);
  if (!keyMatch) return false;

  const needsMetaOrCtrl = Boolean(sc.meta || sc.ctrl);
  const hasMetaOrCtrl = Boolean(e.metaKey || e.ctrlKey);
  if (needsMetaOrCtrl !== hasMetaOrCtrl) return false;

  if (Boolean(sc.shift) !== Boolean(e.shiftKey)) return false;
  if (Boolean(sc.alt) !== Boolean(e.altKey)) return false;

  return true;
}

document.addEventListener(
  'keydown',
  (e: KeyboardEvent) => {
    if (matchesShortcut(e)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      void translateSelection();
    }
  },
  true,
);

try {
  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message: { type?: string }) => {
      if (message?.type === 'translate-selection') void translateSelection();
    });
  }
} catch {/* */}
