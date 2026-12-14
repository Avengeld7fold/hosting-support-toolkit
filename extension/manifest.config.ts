import { defineManifest } from '@crxjs/vite-plugin';

// Permission mengikuti prinsip PRD §9: seminimal yang dipakai fase berjalan.
// - storage       : cheat sheet, macros, glossary, settings, scan-history
// - clipboardWrite: copy-to-clipboard command/macro
// - webRequest    : merekam rantai redirect (Redirect Chain Viewer) dari fetch
//                   yang dilakukan service worker sendiri — bukan traffic user
// - debugger      : Fase 5 Modul 19 (Console & Network Inspector). Banner
//                   "started debugging" TIDAK bisa disembunyikan → selalu
//                   manual trigger, sesi dilepas begitu capture selesai.
// - tabs          : baca URL/id tab aktif untuk Deep Scan & screenshot
// - activeTab     : captureVisibleTab menuntut activeTab/<all_urls> persis —
//                   pola http://*/* TIDAK dihitung; activeTab hanya berlaku
//                   ke tab aktif saat user membuka popup (paling minimal)
// - host_permissions luas: modul Tier 1 fetch domain client manapun +
//                   captureVisibleTab untuk screenshot annotate (Fitur #5/#7)
export default defineManifest({
  manifest_version: 3,
  name: 'Hosting Support Toolkit',
  description: 'Diagnostic & referensi cepat untuk teknisi hosting support live chat',
  version: '0.5.0',
  icons: {
    16: 'icon-16.png',
    32: 'icon-32.png',
    48: 'icon-48.png',
    128: 'icon-128.png',
  },
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'Hosting Support Toolkit',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  content_scripts: [
    {
      // Deteksi sesi cPanel jump-login — URL cPanel selalu berpola /cpsessNNNN/
      matches: ['https://*/cpsess*/*', 'http://*/cpsess*/*'],
      js: ['src/content-scripts/cpanel.ts'],
      run_at: 'document_idle',
    },
    {
      // Bubble pemicu Picture-in-Picture & Snipping Screenshot Tool overlay.
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/content-scripts/bubble.ts', 'src/content-scripts/snipper.ts'],
      run_at: 'document_idle',
    },
    {
      // Translator: berjalan di top frame saja (all_frames: false default).
      // all_frames: true menyebabkan popup lambat karena translator dimuat
      // di SETIAP iframe (LiveChat bisa punya 30+ iframe).
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/content-scripts/translator.ts'],
      run_at: 'document_idle',
    },
  ],
  commands: {
    'take-screenshot': {
      // Scope "In Chrome". Snipper bekerja pada hasil captureVisibleTab, yang
      // secara teknis hanya mencakup viewport halaman — UI Chrome sendiri (URL
      // bar, tab strip, tombol window) TIDAK bisa ditangkap extension. Untuk itu
      // pakai screenshot bawaan macOS (Cmd+Shift+4).
      suggested_key: {
        default: 'Ctrl+Shift+S',
        mac: 'Command+Shift+S',
      },
      description: 'Snipping Screenshot — pilih area di halaman',
    },
    'translate-selection': {
      // Cmd+Shift+Y TIDAK bisa di macOS — diklaim Sticky Notes.
      // Cmd+Shift+T diklaim Chrome (buka tab tertutup).
      // L = bebas di macOS & Chrome; user boleh remap di chrome://extensions/shortcuts.
      suggested_key: { default: 'Ctrl+Shift+L', mac: 'Command+Shift+L' },
      description: 'Terjemahkan teks yang diblok → ganti langsung / salin',
    },
  },
  // Popup HTML harus bisa dimuat di iframe dalam jendela Document PiP.
  web_accessible_resources: [
    {
      resources: ['src/popup/index.html', 'hosting-com.png'],
      matches: ['http://*/*', 'https://*/*'],
    },
  ],
  permissions: ['storage', 'clipboardWrite', 'webRequest', 'debugger', 'tabs', 'activeTab'],

  host_permissions: ['http://*/*', 'https://*/*'],
});
