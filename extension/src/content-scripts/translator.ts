// Content script: terjemahkan teks yang DI-BLOK di halaman lewat shortcut.
// Alur: shortcut → background → pesan ke sini → baca seleksi → terjemahkan →
// salin ke clipboard → toast. Dirancang untuk live chat: blok, tekan, paste.

import { storageGet } from '../lib/storage';
import {
  DEFAULT_FOREIGN_LANG,
  DEFAULT_TONE,
  DEFAULT_WORK_LANG,
  directionSummary,
  translateText,
} from '../lib/translate';
import type { Settings } from '../types';

const TOAST_ID = 'hst-translate-toast';

/**
 * Salin ke clipboard dgn tiga lapis. Shortcut extension TIDAK memberi transient
 * activation ke halaman, jadi Clipboard API bisa ditolak. Lapis terakhir selalu
 * berhasil karena tombolnya diklik user (itu gesture sungguhan).
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* lanjut ke cara lama */
  }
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

function showToast(opts: { title: string; body?: string; text?: string; tone?: 'ok' | 'busy' | 'error' }) {
  document.getElementById(TOAST_ID)?.remove();
  const { title, body, text, tone = 'ok' } = opts;
  const accent = tone === 'error' ? '#f87171' : tone === 'busy' ? '#38bdf8' : '#4ade80';

  const box = document.createElement('div');
  box.id = TOAST_ID;
  box.style.cssText = `
    position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
    max-width: 420px; padding: 12px 14px; border-radius: 12px;
    background: rgba(17,19,21,0.96); border: 1px solid rgba(255,255,255,0.10);
    box-shadow: 0 18px 40px -12px rgba(0,0,0,0.65);
    color: #e2e8f0; font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif;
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
      'margin-top:6px; max-height:150px; overflow:auto; white-space:pre-wrap; color:#f1f5f9; font-size:12px;';
    pre.textContent = text;
    box.appendChild(pre);

    // Jaring pengaman: kalau auto-copy ditolak browser, tombol ini pasti jalan
    const btn = document.createElement('button');
    btn.textContent = 'Salin';
    btn.style.cssText = `
      margin-top:8px; padding:4px 12px; border-radius:7px; cursor:pointer;
      border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.06); color:#e2e8f0; font-size:11px;
    `;
    btn.onclick = () => {
      void copyText(text).then((ok) => {
        btn.textContent = ok ? 'Tersalin ✓' : 'Gagal menyalin';
      });
    };
    box.appendChild(btn);
  }

  document.body.appendChild(box);
  if (tone !== 'busy') setTimeout(() => box.remove(), text ? 12_000 : 4_000);
}

async function translateSelection() {
  const selected = (window.getSelection()?.toString() ?? '').trim();
  if (!selected) {
    showToast({ title: 'Tidak ada teks terpilih', body: 'Blok dulu teks yang mau diterjemahkan.', tone: 'error' });
    return;
  }

  const settings = await storageGet<Settings>('settings');
  const work = settings?.translateWorkLang || DEFAULT_WORK_LANG;
  const foreign = settings?.translateForeignLang || DEFAULT_FOREIGN_LANG;
  const tone = settings?.translateTone || DEFAULT_TONE;

  showToast({ title: 'Menerjemahkan…', body: `${selected.length} karakter`, tone: 'busy' });

  const res = await translateText(selected, work, foreign, tone);
  if (!res.ok) {
    showToast({ title: 'Terjemahan gagal', body: res.error, tone: 'error' });
    return;
  }

  const copied = await copyText(res.data.translated);
  showToast({
    title: copied ? 'Tersalin ✓' : 'Selesai',
    // Tampilkan apa yang BENAR-BENAR terjadi (arah + tone dipakai/tidak),
    // supaya teknisi tak salah kira tone sudah diterapkan padahal tidak.
    body: `${directionSummary(res.data, tone)}${copied ? ' · tinggal paste' : ' · auto-salin ditolak browser, pakai tombol Salin'}`,
    text: res.data.translated,
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message: { type?: string }) => {
    if (message?.type === 'translate-selection') void translateSelection();
  });
}
