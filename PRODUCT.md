# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Solo technician live chat hosting support. Akses level staff di Upmind/WHMCS dengan kemampuan jump auto-login ke cPanel client. Tidak memiliki API key WHMCS/Upmind, akses root, atau WHM. Bekerja sendiri — extension ini adalah tools personal mereka.

## Product Purpose

Memangkas waktu per-tiket untuk kasus berulang (DNS/SSL/HTTP/email/database connection) — dari "buka banyak tool manual satu-satu di tab berbeda" menjadi "satu klik, satu ringkasan." Membantu teknisi memberikan jawaban akurat lebih cepat dan membuat eskalasi ke NOC/tim ticket support lebih konsisten.

## Positioning

Hosting Support Toolkit adalah konsol diagnostik yang menempel di atas workflow teknisi yang sudah ada — bukan pengganti WHMCS, Upmind, atau cPanel. Berjalan sebagai popup Chrome extension 760px yang bisa dibuka kapan saja dari toolbar icon. Dirancang untuk solo technician, bukan tim — semua data personal tersimpan di `chrome.storage.local`.

## Operating Context

Live chat support harian hostinger — kasus paling sering: website tidak bisa diakses, DNS bermasalah, SSL expired, email tidak berfungsi, script error. Workflow: teknisi buka popup, masukkan domain client, klik Scan, lalu mendapat ringkasan semua modul diagnostic dalam satu tampilan. Cheat sheet, glossary, macros, dan notes tersedia sebagai tab terpisah. Lapisan AI diakses manual (tombol "Ask AI") untuk root cause synthesis dan draft balasan.

## Capabilities and Constraints

- 19 modul diagnostic (DNS, SSL, HTTP, email, database multi-framework, resource LVE, file permission, backup, cron, spam detector, FTP, AutoSSL, disk quota, PHP, .htaccess, console/network inspector)
- 16 fitur pendukung (macros, glossary, catatan per-domain, redirect chain viewer, password generator, screenshot annotate, PageSpeed snapshot, auto-translate, escalation report generator, raise ticket generator, dll)
- 13 kapabilitas AI via DeepSeek V4 Pro (root cause synthesis, error log translation, auto-draft adaptif, Q&A, triage, command builder, screenshot reading, mode agentic, deteksi pola, predictive flag, dual output, confidence flag, semantic search)
- Backend Cloudflare Workers + Hono untuk port check, proxy AI, dan SSL Labs proxy
- React + TypeScript + Vite + @crxjs/vite-plugin + Tailwind CSS
- chrome.storage.local untuk semua data (single user, tidak ada backend database)
- AI selalu manual trigger — kontrol biaya dan tidak menambah delay alur normal
- API key DeepSeek hanya di Worker secret, tidak pernah di kode extension
- Data client (error log, chat transcript, network capture) difilter sebelum masuk prompt AI
- Permission extension seminimal mungkin — `debugger` hanya diminta saat Modul 19 (Console/Network Inspector) diakses manual

## Brand Commitments

- Nama: Hosting Support Toolkit
- Versi: v0.5.0, Fase 5 (selesai semua fase)
- Private extension — Chrome Web Store mode unlisted, bukan publik
- Bahasa UI: Bahasa Indonesia (untuk teknisi Indonesia)

## Evidence on Hand

- `docs/PRD-hosting-support-toolkit.md` — product requirements document lengkap dengan stack, struktur, requirement per fase + acceptance criteria
- `docs/spek-hosting-support-extension.md` — katalog 19 modul diagnostic, 16 fitur pendukung, 13 kapabilitas AI
- `README.md` — dokumentasi project, struktur, cara menjalankan, status fase
- Kode extension yang sudah berjalan di semua fase (1-5)

## Product Principles

- **Satu klik, satu ringkasan.** Semua modul diagnostic yang independen berjalan paralel, bukan berurutan — hasilnya muncul progresif segera setelah siap.
- **Isolasi kegagalan.** Error di satu modul (mis. domain tidak resolve, API eksternal down) tidak boleh menggagalkan modul lain dalam scan yang sama.
- **Manual trigger untuk fitur mahal.** AI dan deep scan (SSL Labs, chrome.debugger) diakses manual dengan tombol terpisah, bukan otomatis — kontrol biaya dan tidak menambah delay alur normal.
- **Keamanan data client.** Kredensial, PII, session token, dan data sensitif lainnya difilter sebelum masuk prompt AI atau disimpan. API key tidak pernah di kode extension.
- **Langsung terpakai, bukan nunggu semua selesai.** Setiap fase build menghasilkan sesuatu yang bisa dipakai harian — tidak menunggu 19 modul selesai baru bisa digunakan.

## Accessibility & Inclusion

- Dark UI sebagai default (color-scheme: dark)
- Dukungan `prefers-reduced-transparency: reduce` — semua efek kaca (Liquid Glass) jatuh ke solid
- Dukungan `prefers-reduced-motion: reduce` — semua durasi transisi/animasi dipangkas ke 0.01ms
