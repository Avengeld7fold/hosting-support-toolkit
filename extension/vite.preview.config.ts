import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Preview UI popup di tab browser biasa TANPA plugin CRX — untuk development cepat.
// chrome.* tidak tersedia di mode ini; lib/storage.ts otomatis fallback ke localStorage.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5199, open: '/src/popup/index.html' },
});
