# Hosting Support Toolkit

Browser extension Chrome (Manifest V3) untuk teknisi hosting support live chat — diagnostic otomatis (DNS, SSL, HTTP, email, database, dst), referensi cepat (cheat sheet, macros, notes), dan lapisan AI di atas hasil scan.

Dokumen acuan:

- [PRD](docs/PRD-hosting-support-toolkit.md) — stack, struktur, requirement per fase + acceptance criteria
- [Spek](docs/spek-hosting-support-extension.md) — katalog 19 modul, 16 fitur pendukung, 13 kapabilitas AI

## Struktur

```
extension/          # Chrome MV3 — React + TypeScript + Vite + @crxjs/vite-plugin + Tailwind
  manifest.config.ts
  src/
    popup/          # UI utama (tab: Scan, Cheat Sheet, Macros, Notes)
    content-scripts/# detektor sesi cPanel (jump-login) — Fase 3
    background/     # service worker
    modules/        # 1 file per modul diagnostic: dns.ts, ssl.ts, http.ts, ...
    lib/            # doh-client.ts, storage.ts, uapi-client.ts, ...
    types/          # ModuleResult, AIResponse, dst
backend/            # Cloudflare Workers + Hono — dibangun mulai Fase 3
  src/routes/       # ai.ts (Fase 4), cert.ts, pagespeed.ts, port-check.ts, tech.ts, trace.ts, whois.ts
docs/               # PRD + spek
```

## Menjalankan

```bash
cd extension
npm install
npm run build        # hasil di extension/dist
```

Load ke Chrome: buka `chrome://extensions` → aktifkan **Developer mode** → **Load unpacked** → pilih folder `extension/dist`. Setelah ada perubahan kode, `npm run build` lagi lalu klik ikon reload di halaman extensions.

Preview UI cepat tanpa Chrome extension (chrome.storage di-fallback ke localStorage):

```bash
npm run dev:ui       # buka http://localhost:5199/src/popup/index.html
```

## Backend (Cloudflare Workers)

```bash
cd backend
npm install
npm run dev        # test lokal di http://localhost:8787
npx wrangler login # sekali saja
npm run deploy     # deploy — salin URL workers.dev ke popup Tools → Settings
```

Endpoint (kontrak PRD §7): `POST /api/port-check`, `GET /api/cert?host=`, `POST /api/ai`. Catatan: Cloudflare Workers memblokir koneksi keluar port 25 — cek SMTP memakai 465/587.

Aktivasi AI (Fase 4) — sekali saja:

```bash
cd backend
npx wrangler secret put DEEPSEEK_API_KEY   # tempel API key dari platform.deepseek.com
npm run deploy
```

API key hanya hidup sebagai Worker secret — tidak pernah ada di kode extension/repo. Model: `deepseek-v4-pro` (nama lama `deepseek-chat`/`deepseek-reasoner` pensiun 24 Jul 2026). Untuk test lokal: taruh key di `backend/.dev.vars` (sudah di-gitignore).

## Status fase

- [x] Fase 1 — MVP frontend-only (popup shell; modul DNS/HTTP/Down-checker/Server dasar/SSL; cheat sheet, glossary, macros, password generator, redirect chain viewer)
- [x] Fase 2 — Email (bagian DNS: MX/SPF/DKIM/DMARC/PTR/autodiscover), Safe Browsing, catatan per-domain, client-vs-server checker, propagation ETA, PageSpeed snapshot, auto-translate
- [x] Fase 3 — Backend Workers (port-check, cert proxy) + Tier 2 via UAPI (DB multi-framework, quota/inode, PHP, LVE, AutoSSL, backup, cron, deliverability, file permission, .htaccess) + Escalation Report + IP Blocker checker
- [x] Fase 4 — AI dasar via `/api/ai` (root cause synthesis, log translate, draft adaptif dual-output, Q&A, triage, command builder, confidence flag) + Raise Ticket Generator (skeleton statis, AI isi 3 field)
- [x] Fase 5 — Modul 19 Console/Network Inspector (chrome.debugger, tab Inspect) + screenshot annotate & AI read; tab Insight (predictive flag, shared incident, AI deteksi pola, semantic search, stats personal); mode agentic di panel Ask AI

Fase 5 menambah permission `debugger` (Deep Scan Modul 19) + `tabs` (URL tab aktif & screenshot). Banner "sedang men-debug" bawaan Chrome tidak bisa disembunyikan — Deep Scan karena itu selalu manual trigger dan sesi debugger dilepas otomatis begitu selesai.
