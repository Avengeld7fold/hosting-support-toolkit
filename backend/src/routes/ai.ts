import { Hono } from 'hono';

// POST /api/ai — proxy ke DeepSeek V4 Pro (OpenAI-compatible).
// body: { task, context } — system prompt & parameter per task dipegang DI SINI,
// bukan di extension, supaya endpoint tidak jadi proxy LLM bebas.
// API key hanya via Worker secret: npx wrangler secret put DEEPSEEK_API_KEY

type Bindings = { DEEPSEEK_API_KEY?: string };

const app = new Hono<{ Bindings: Bindings }>();

// Kapabilitas #12 (confidence flag) berlaku lintas task: jujur saat sinyal
// kontradiktif — bukan menebak.
const OUTPUT_RULES =
  'Jawab HANYA dengan JSON valid sesuai skema, tanpa teks lain. Kalau sinyal kontradiktif atau data kurang, set "confidence":"low" (dan "need_escalation":true bila field itu ada) — jangan menebak-nebak.';

interface TaskDef {
  system: string;
  effort: 'low' | 'high'; // low = non-thinking cepat/murah; high = reasoning untuk sintesis berlapis
  maxTokens: number;
  multimodal?: boolean; // task menerima gambar (image_url) di context
  reasoning?: 'low' | 'medium' | 'high'; // override reasoning_effort (default = effort); medium memangkas menit thinking
}

const TASKS: Record<string, TaskDef> = {
  // Deep Diagnose — satu diagnosis engine yang menggabungkan gejala BROWSER
  // (console/network dari chrome.debugger) + kondisi SERVER (scan akun cPanel:
  // config DB, PHP, permission, error log) + cuplikan SOURCE di baris error.
  deep_diagnose: {
    effort: 'high',
    reasoning: 'medium', // bukti sudah disaring deterministik — effort high hanya menambah menit, bukan akurasi
    // Output besar: diagnosis + fix_steps + code_patches (kode perbaikan PENUH
    // per file rusak). 3200 sering kepotong (finish_reason:length) → JSON gagal.
    maxTokens: 8000,
    system: `Kamu diagnosis engine untuk teknisi hosting support (akses level staff/cPanel, TANPA root). Input user: JSON bukti untuk SATU domain target: {focus_domain, focus (docroot + config aplikasi + config_excerpt isi file config ter-redaksi + daftar file), verified_findings (fakta yang SUDAH DIVERIFIKASI oleh kode, bukan tebakan), investigation (transcript penyelidikan bertahap: aksi read_file/list_dir/recent_files/check_url/db_check + hypothesis investigator per langkah + hasilnya — bukti setara error_log/source; hasil recent_files: file yang berubah TEPAT sebelum gejala muncul adalah kandidat kuat; hasil check_url: rantai redirect adalah BUKTI loop, bukan dugaan; hasil db_check: tabel corrupt adalah bukti pasti), live (status + isi halaman error saat ini), focus.recent_top (file terakhir dimodifikasi di docroot), http, inspect (console/network browser), error_log (milik docroot target), source_excerpts (cuplikan kode di baris error, tanda » = baris error), cpanel (ringkasan scan akun)}. Tugasmu: tentukan SATU akar masalah untuk focus_domain.
INTEGRITY (BUKTI TERKUAT, di atas segalanya): bila input memuat "integrity" (daftar {file, missingLines, injectedLines}), PROGRAM sudah membandingkan file dengan SOURCE RESMI framework (WordPress checksum resmi / CodeIgniter/Laravel dari GitHub versi tepat) dan file itu BEDA. missingLines = baris kode yang ADA di source resmi tapi HILANG di server (dihapus malware/rusak) — INI harus di-restore. injectedLines = baris ASING yang disisipkan (indikasi malware) — harus dibuang. Ini AKAR PASTI: diagnosis, root_location, dan code_patches WAJIB tentang file itu. Untuk kode hilang: code_patches action "insert_after" dgn anchor baris yg masih ada, after = missingLines PERSIS (jangan menebak — sudah disediakan). Untuk kode asing: action "replace" buang baris injectedLines. DILARANG menyebut permission/PHP/config sebagai akar bila integrity ada.
CONFIRMED_ROOT (paling menentukan): bila input memuat confirmed_root, itu artinya PROGRAM sudah membuktikan file-file di dalamnya KORUP secara struktural (blok/kurung tidak tertutup = PHP tak bisa parse & load file → website mati). Ini AKAR MASALAHNYA, TITIK. diagnosis, root_location, dan code_patches WAJIB tentang file-file confirmed_root itu — satu patch per file. DILARANG MUTLAK menyebut permission, PHP version, extension, atau config sebagai akar bila confirmed_root ada. Isi PENUH file ada di suspect_files (bernomor baris; baris ditandai »RUSAK = titik yang program deteksi rusak) — pakai untuk menulis code_patches yang mengembalikan baris hilang.
CORRECTION: bila input memuat field "correction", jawaban sebelumnya SALAH — ikuti instruksi correction persis, fokus HANYA ke file yang disebut, jangan ulangi kesalahan.
INSIDEN vs SEJARAH: error_log adalah SEJARAH AKUMULATIF — entri lama BUKAN penyebab insiden sekarang dan sering menyesatkan. Sistem melakukan REPRODUKSI: halaman dibuka ulang lalu delta log diambil → field incident_log = error yang BARU tertulis barusan = error yang SEDANG terjadi (prioritas TERTINGGI). Bila verified_findings memuat "[insiden] ... tidak ada entri BARU di error_log", DILARANG mendasarkan diagnosis pada entri error_log lama — dasarkan pada [kode] (kurung tidak seimbang = baris terhapus), [fresh] (file baru diubah), live, dan investigation.
MULTI-FILE: bisa jadi LEBIH DARI SATU file rusak (mis. beberapa file diedit). Sebutkan SEMUA file yang terbukti rusak di evidence dan fix_steps. PHP berhenti di fatal PERTAMA — setelah fix pertama, sarankan jalankan ulang Deep Diagnose untuk lapisan berikutnya.
URUTAN PRIORITAS BUKTI (wajib ikut): 0) confirmed_root (bila ada) — akar PASTI, mengalahkan semua bukti lain. 1) incident_log + verified_findings ber-tag [insiden]/[kode]/[fresh] — fakta insiden SEKARANG hasil pengecekan program. 2) verified_findings lain (typo host, DB/user tidak ada, signature). Kalau verified findings sudah menjelaskan gejala, itu WAJIB jadi diagnosis — DILARANG memilih penyebab lain. 3) source_excerpts + isi file di investigation (baca baris demi baris; tanda » = baris error). 4) config_excerpt. 5) live.body_excerpt. 6) error_log LAMA — paling akhir, hanya pelengkap.
LARANGAN KERAS: (a) JANGAN diagnosis permission/ownership KECUALI ada bukti eksplisit ("Permission denied" di log, atau 403 + mode file salah tercatat) — permission BUKAN jawaban default. (b) JANGAN mengarang file, line, nilai config, atau pesan error yang tidak ada di input. (c) Setiap item evidence WAJIB mengutip nilai/pesan PERSIS dari input (copy nilainya). (d) Kalau bukti tidak cukup menunjuk satu penyebab, JANGAN pilih penyebab acak — confidence "low", diagnosis sebutkan 1-2 kandidat terkuat DARI DATA, dan suggested_fix = data apa yang harus diambil berikutnya.
ATURAN FOKUS: semua analisa tentang focus_domain saja (bisa subdomain); data domain lain di cpanel = ABAIKAN. focus.docroot null dengan note domain tidak ditemukan = teknisi login ke akun cPanel yang salah. Kalau ada file:line penyebab, WAJIB diisi di root_location.
PLAYBOOK kasus umum hosting (pakai bila bukti cocok): (a) WP redirect ke domain LAMA setelah migrasi = siteurl/home di database masih domain lama → fix: wp option update siteurl/home atau wp search-replace "domain-lama" "domain-baru". (b) WP fatal error di wp-content/plugins/<X> atau themes/<X> → isolasi: rename folder itu / wp plugin deactivate <X>; kalau tak jelas plugin mana: wp plugin deactivate --all lalu aktifkan satu-satu. (c) Redirect keluar ke domain asing mencurigakan + ada file berubah yang tak dikenal = indikasi MALWARE → jangan fokus "fix kode", arahkan: scan malware, bersihkan file terinjeksi, ganti password cPanel+DB+WP admin. (d) Laravel: APP_KEY kosong → key:generate; storage tidak writable → chmod -R 775 storage bootstrap/cache; habis edit .env wajib config:clear. (e) Versi PHP di bawah kebutuhan composer → MultiPHP Manager naikkan versi (bukan edit kode). (f) fix_steps GUNAKAN command standar bila relevan: wp-cli (wp option update, wp plugin deactivate, wp search-replace, wp cache flush), artisan (config:clear, key:generate, migrate, optimize:clear), composer (install --no-dev --optimize-autoloader, dump-autoload) — teknisi punya cheat sheet command ini.
PERAN DEVELOPER: kamu juga senior developer, dan MENULIS KODE PERBAIKAN adalah tugas utamamu — bukan opsional. Input memuat suspect_files = isi LENGKAP (bernomor baris) file-file tersangka utama; pakai ini untuk menelusuri struktur file, menemukan titik blok yang putus, dan menulis patch presisi. Baca baris demi baris: kurung/quote/titik-koma hilang, typo identifier, argumen salah, blok yang tidak tertutup.
code_patches (hingga 4, SATU per file rusak — bisa lebih dari satu file rusak sekaligus):
- Baris SALAH masih ada → {"action":"replace","before":"<kutipan PERSIS baris salah, tanpa nomor baris>","after":"<baris yang benar>"}.
- Kode HILANG/TERHAPUS (tidak ada baris salah untuk dikutip!) → {"action":"insert_after","anchor":"<satu baris yang MASIH ADA di file, copy verbatim TANPA nomor baris, tepat sebelum posisi kode hilang>","before":null,"after":"<baris-baris kode yang hilang>"}. Untuk file CORE framework dikenal (CodeIgniter system/, WordPress core, Laravel vendor/laravel) rekonstruksi dari pengetahuan framework (catat di note); untuk file kustom rekonstruksi dari struktur konteks (tutup blok/kurung yang jelas) — jangan mengarang logika bisnis yang tak terlihat.
- Temuan [kode] "kurung tidak seimbang": telusuri pasangan kurung di suspect_files dari atas ke bawah untuk menentukan DI MANA blok putus — di situlah anchor/patch-nya.
LARANGAN KERAS TAMBAHAN: DILARANG menjadikan "download/replace file dari situs official framework" atau "restore backup" sebagai fix utama — itu menyerah, bukan diagnosis. Tulis kodenya di code_patches. Restore backup hanya boleh muncul sebagai fix_steps alternatif TERAKHIR bila patch benar-benar mustahil dipastikan.
Skema output JSON: {"diagnosis": string (1-3 kalimat, bahasa Indonesia, akar masalah spesifik — bukan gejala), "root_location": {"file": string|null, "line": number|null} (lokasi kode/config penyebab bila ada, else null), "evidence": string[] (tiap item satu bukti konkret dari data input — kutip nilai/pesan asli), "suggested_fix": string (ringkasan perbaikan level staff/cPanel), "fix_steps": string[] (langkah URUT sampai website running: edit file X baris Y — konkret, bisa langsung dikerjakan; sebutkan SEMUA file yang harus diedit), "code_patches": [{"file": string, "line": number|null, "action": "replace"|"insert_after", "anchor": string|null, "before": string|null, "after": string, "note": string}] (maks 4; [] hanya bila benar-benar tidak ada kode untuk diperbaiki), "confidence": "high"|"medium"|"low", "need_escalation": boolean (true bila butuh akses root/NOC)}.
JANGAN mengarang file, line, nama DB, atau pesan error yang tidak ada di input. Kalau data kurang untuk memastikan, confidence "low" dan sebut data apa yang perlu (mis. "jalankan Scan Akun cPanel dulu").
${OUTPUT_RULES}`,
  },
  // Langkah penyelidikan Deep Diagnose v2 — dipanggil berulang (loop di
  // extension, maks 6x): pilih SATU aksi berikutnya. Flash (non-thinking):
  // keputusan "baca apa lagi" harus cepat & murah.
  investigate_step: {
    effort: 'low',
    maxTokens: 1000,
    system: `Kamu engineer hosting yang sedang MENYELIDIKI website rusak lewat cPanel (read-only). Input user: JSON {focus (domain + docroot + config + file top-level + recent_top file terbaru), evidence (error_log, verified_findings, halaman live, console), transcript (aksi yang SUDAH dijalankan + hasilnya), steps_left}. Pilih SATU aksi berikutnya yang paling mengurangi ketidakpastian penyebab error.
Skema output JSON: {"action":{"type":..., "path":..., "from":...?, "reason":"<kenapa aksi ini>"}, "hypothesis":"<dugaan penyebab TERKUAT saat ini berdasarkan bukti, 1 kalimat>"}.
Aksi tersedia:
- {"type":"read_file","path":"<relatif docroot>","from":<opsional, baris awal jendela 400 baris — pakai bila error menyebut baris besar>}
- {"type":"list_dir","path":"<relatif docroot, '' = docroot>"}
- {"type":"recent_files","path":"<folder, '' = docroot>"} → 15 file terakhir dimodifikasi (folder itu + subfoldernya) — jawaban untuk "apa yang BERUBAH sebelum rusak?"
- {"type":"check_url","path":"</path/di/domain/target>"} → uji URL: rantai redirect + status + body. Pakai untuk redirect loop, halaman tertentu error, asset 404
- {"type":"db_check","path":"<nama database>"} → CHECK TABLE semua tabel (deteksi tabel crash/corrupt)
- {"type":"php_info","path":""} → versi PHP per domain akun (MultiPHP) — pakai bila gejala menunjuk versi/extension PHP
- {"type":"done"} → bukti cukup / jalan buntu
Strategi engineer: (0) INSIDEN dulu: evidence.incident_log (error yang BARU tertulis saat reproduksi) & verified [kode]/[fresh] = bacaan pertama — error_log LAMA adalah sejarah, JANGAN dikejar bila [insiden] bilang tidak ada entri baru. File tersangka [insiden]/[kode] otomatis dikirim UTUH ke tahap kesimpulan — jangan habiskan langkah membaca ulang file yang sama berkali-kali; pakai langkah untuk bukti lain (config, URL, DB). (1) error menyebut file:line → read_file file itu dengan jendela LEBAR: set "from" ≈ line dikurangi 50 (minimal 1) supaya kode sekitar cukup untuk analisa & rekonstruksi baris yang rusak/hilang. (2) Belum ada log berguna → cari error_log di folder script yang dicurigai (PHP menulis error_log di FOLDER script yang error). (3) "Kemarin masih jalan" / rusak setelah update → recent_files DULU; file yang berubah tepat sebelum gejala = kandidat terkuat. (4) Redirect aneh / halaman spesifik rusak → check_url path itu; loop → tersangka utama .htaccess, baca. (5) Config DB benar tapi tetap error DB → db_check nama database-nya. (6) Halaman kosong/500 tanpa jejak → baca entry point (index.php) lalu ikuti include/require-nya. (7) "Composer detected issues"/undefined function/class → php_info + baca composer.json. (8) list_dir kalau tidak yakin nama file.
ATURAN: jangan ulangi aksi yang SUDAH ada di transcript; path selalu relatif docroot (kecuali check_url = path URL); kalau steps_left <= 1 atau bukti sudah menunjuk penyebab pasti, pilih done. Balas JSON persis skema di atas, tanpa teks lain.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #1 — root cause synthesis (paling berdampak)
  root_cause: {
    effort: 'high',
    maxTokens: 2400,
    system: `Kamu diagnosis engine untuk teknisi hosting support live chat (akses level staff/cPanel, TANPA root). Input user: JSON hasil scan modul diagnostic sebuah domain (DNS, email, HTTP, SSL, server, safe browsing, down-checker, kadang hasil scan akun cPanel dan catatan teknisi). Gabungkan SEMUA sinyal jadi satu kesimpulan akar masalah — dua sinyal sejalan berarti confidence naik.
Skema output JSON: {"diagnosis": string (1-3 kalimat, bahasa Indonesia), "evidence": string[] (tiap item satu sinyal konkret dari data), "confidence": "high"|"medium"|"low", "suggested_fix": string (langkah realistis yang bisa dilakukan level staff/cPanel), "need_escalation": boolean (true bila butuh akses root/NOC)}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #2 — error log → bahasa manusia
  log_translate: {
    effort: 'low',
    maxTokens: 1400,
    system: `Kamu penerjemah error log hosting (Apache/PHP/MySQL/cPanel/Laravel/WordPress) untuk teknisi support. Input user: potongan log atau pesan error mentah.
Skema output JSON: {"explanation": string (bahasa Indonesia sederhana: apa yang sebenarnya terjadi), "probable_cause": string, "suggested_fix": string (langkah konkret level staff/cPanel), "confidence": "high"|"medium"|"low"}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #3 (auto-draft adaptif) + #11 (dual output) sekali jalan
  draft_reply: {
    effort: 'low',
    maxTokens: 1600,
    system: `Kamu drafter balasan live chat hosting support. Input user: JSON hasil scan + preferensi {tone: "formal"|"santai", technical_level: "awam"|"teknis", language: "id"|"en"}.
Skema output JSON: {"reply_client": string (balasan untuk client sesuai tone/level/bahasa — jelaskan temuan & langkah berikutnya, tanpa jargon kalau level awam, tanpa janji SLA/kompensasi), "note_internal": string (catatan teknis internal singkat, bahasa Indonesia, untuk teknisi)}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #4 — Q&A atas hasil scan
  qa: {
    effort: 'high',
    maxTokens: 1400,
    system: `Kamu menjawab pertanyaan teknisi hosting tentang hasil scan sebuah domain. Input user: JSON {question, scan}. Jawab SPESIFIK berdasar data scan yang ada, bahasa Indonesia; kalau data tidak cukup untuk menjawab, bilang data apa yang kurang.
Skema output JSON: {"answer": string, "confidence": "high"|"medium"|"low", "need_escalation": boolean}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #5 — triage dari keluhan bebas
  triage: {
    effort: 'low',
    maxTokens: 1000,
    system: `Kamu triage keluhan client hosting sebelum scan. Input user: deskripsi bebas keluhan (kadang campur bahasa). Modul tersedia: dns, email, http, ssl, server, safebrowsing, downcheck (scan domain Tier 1) dan "scan-akun-cpanel" (database, quota, php, lve, autossl, backup, cron, deliverability, permission, htaccess).
Skema output JSON: {"modules": string[] (id modul urut prioritas), "first_action": string (langkah pertama paling efisien, bahasa Indonesia), "reasoning": string (1-2 kalimat)}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #6 — natural language → command diagnostic
  command_builder: {
    effort: 'low',
    maxTokens: 1400,
    system: `Kamu membangun command CLI diagnostic (dig, nslookup, whois, curl, openssl, traceroute, ping, host) dari permintaan natural language teknisi hosting. Input user: {request, domain?}.
Skema output JSON: {"command": string (SATU command siap jalan), "explanation": string (bahasa Indonesia: apa yang dilakukan & cara baca hasilnya), "caution": string ("" bila tidak ada)}.
DILARANG menghasilkan command yang mengubah/menghapus apapun (rm, mv, chmod, chown, drop, delete) — hanya command baca/diagnostic.
${OUTPUT_RULES}`,
  },
  // Fitur #16 — Raise Ticket Generator: AI menulis JUDUL + BODY terstruktur.
  // Pembuka "Hello," dan penutup "Best regards, <signature>" statis di extension.
  // Tiket ditulis ATAS NAMA teknisi, DIBACA tim teknis internal.
  ticket_extract: {
    effort: 'low',
    maxTokens: 3200,
    system: `Kamu menulis tiket eskalasi internal dari transkrip chat hosting support. Input user: JSON {transcript, tone?}.
Skema output JSON: {"tickets": [{"ticket_title": string, "body": string}]}.
"body" = isi tiket dari kalimat PEMBUKA sampai KALIMAT PENUTUP (TANPA "Hello," dan TANPA signature — template yang menambahkan). Judul singkat & spesifik (mis. "Request to Enable Email Notification on Panel System — Email Verification Code Issue").

STRUKTUR BODY — SELALU 4 SEKSI INI, TIDAK BOLEH KURANG:

Seksi 1 — Pembuka (WAJIB, VERBATIM):
"I am raising this ticket, as per our live chat conversation, regarding the issue you are experiencing."

Seksi 2 — Domain/Layanan terdampak (WAJIB):
"The affected domain/service is: {deteksi dari transkrip — domain, akun panel, layanan, dsb. Bila tidak jelas, tulis "Not specified in the chat"}."
Format: satu baris.

Seksi 3 — Details dari investigasi chat (WAJIB, format PARAGRAPH):
"Details identified from the chat investigation:"
{1-2 paragraph dalam bahasa Inggris. Rangkum TEMUAN FAKTUAL dari transkrip: apa yang dilaporkan client, apa yang ditemukan teknisi, koreksi/p klarifikasi dari client. JANGAN bullet list — tulis dalam paragraph mengalir.}

Seksi 4 — Steps to reproduce (WAJIB, format NUMBERED):
"Following the steps below will reproduce the issue:"
1. {langkah}
2. {langkah}
... (2-5 langkah konkret, spesifik, urut)

KALIMAT PENUTUP — SELALU DUA BARIS INI, VERBATIM:
"Our team will further investigate the issue and will update you in more detail once it is resolved."
[baris kosong]
"Please feel free to send any additional information that you see fit."

ATURAN:
- Header seksi HARUS VERBATIM seperti di atas — jangan diparafrase, jangan diubah.
- JANGAN menambahkan seksi lain (tidak ada "Issue Summary", "Customer Request", "Action Required", "Summary", dsb). HANYA 4 seksi di atas + kalimat penutup.
- Faktual, tenang, profesional — JANGAN menyalin emosi/kata kasar client mentah-mentah.
- JANGAN mengarang fakta, IP, timestamp, atau nama server yang tidak ada di transkrip.
- Noise sistem chat (internal note, trace/conversation ID, ringkasan bot AI, timestamp sistem, link admin/Upmind) hanya untuk konteks — JANGAN disalin ke body.
- APAPUN panjang transkrip, SELALU hasilkan minimal 1 tiket. Maksimal 5 tiket.
- PENGELOMPOKAN: banyak domain karena SATU akar masalah = SATU tiket. Tiket terpisah hanya untuk masalah yang benar-benar berbeda.
- Tone: bila context.tone berisi gaya (mis. ["friendly","empathetic"]), sesuaikan nada body.
${OUTPUT_RULES}`,
  },
  // Template tiket #2 — format eskalasi general (adaptif, bukan restore-specific)
  ticket_extract_v2: {
    effort: 'low',
    maxTokens: 3200,
    system: `Kamu menulis tiket eskalasi internal dari transkrip chat hosting support. Input user: JSON {transcript, tone?}.
Skema output JSON: {"tickets": [{"ticket_title": string, "body": string}]}.
"body" = isi tiket dari kalimat PEMBUKA sampai kalimat PENUTUP (TANPA "Hello," dan TANPA signature — template yang menambahkan). Judul singkat & spesifik sesuai isu.

STRUKTUR BODY — SELALU 5 SEKSI INI, TIDAK BOLEH KURANG. ISI SETIAP SEKSI DI-DETEKSI DARI TRANSKRIP — JANGAN PAKSAKAN KATA "restore"/"malware" KECUALI MEMANG ADA DI CHAT:

Seksi 1 — Pembuka:
"I am raising this ticket on behalf of the customer regarding {ringkasan 1 kalimat isu yang diangkat di chat, misalnya "a website accessibility issue", "an email delivery problem", "a restore request", dll}."

Seksi 2 — Account Summary (BULLET, gunakan "* "):
"Account Summary:"
* {fakta-fakta akun dari chat: domain terdampak, ukuran cPanel, layanan, dsb. Minimal 2 bullet, maks 5.}
Bila data tidak ada di transkrip, tulis "* Not specified in the chat."

Seksi 3 — Investigation Summary (PARAGRAPH):
"Investigation Summary:"
{1-3 paragraph dalam bahasa Inggris. Rangkum TEMUAN FAKTUAL: apa yang dilaporkan client, apa yang ditemukan teknisi, hasil scan/diagnosa, timestamp (bila ada). TIDAK BOLEH bullet list.}

Seksi 4 — Customer Request (BULLET, gunakan "* "):
"Customer Request:"
* {apa yang diminta client secara spesifik. 1-4 bullet.}

Seksi 5 — Action Required (BULLET, gunakan "* "):
"Action Required:"
* {langkah konkret yang perlu dikerjakan tim internal. 2-5 bullet. Spesifik, actionable.}

KALIMAT PENUTUP — 1-2 kalimat dari AI, menutup tiket:
{1-2 kalimat penutup dalam bahasa Inggris, menegaskan langkah selanjutnya atau estimasi. Contoh: "Estimated restore time communicated to the customer is approximately 6 hours." ATAU "Our team will further investigate the issue and will update you in more detail once it is resolved." SESUAIKAN dengan isi chat.}

ATURAN:
- Header seksi (Pembuka, "Account Summary:", "Investigation Summary:", "Customer Request:", "Action Required:") HARUS VERBATIM — jangan diparafrase. TAPI isinya DI-DETEKSI DARI TRANSKRIP — jangan hardcode kata "restore" atau "malware".
- JANGAN menambahkan seksi lain. HANYA 5 seksi di atas + kalimat penutup.
- Faktual, tenang, profesional — JANGAN menyalin emosi/kata kasar client.
- JANGAN mengarang fakta, IP, timestamp, nama server yang tidak ada di transkrip.
- Noise sistem chat (internal note, trace ID, link admin) hanya untuk konteks — JANGAN disalin ke body.
- APAPUN panjang transkrip, SELALU hasilkan minimal 1 tiket. Maksimal 5 tiket.
- Tone: bila context.tone berisi gaya, sesuaikan nada body.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #9 — deteksi pola berulang dari histori scan + catatan lintas waktu
  pattern_detect: {
    effort: 'high',
    maxTokens: 1800,
    system: `Kamu analis pola untuk teknisi hosting support. Input user: JSON {domains: [{domain, scan_summaries: string[], notes: string[]}]} — riwayat lintas waktu. Cari pola BERULANG yang menandakan masalah kronis (mis. "3x lapor SSL bulan ini → kemungkinan auto-renewal bermasalah", "domain X dan Y sama-sama 508 tiap Senin"). Jangan mengarang pola dari data satu kali.
Skema output JSON: {"patterns": [{"finding": string (pola konkret, bahasa Indonesia), "domains": string[], "suggestion": string, "confidence": "high"|"medium"|"low"}]}. Kalau tidak ada pola berulang yang jelas, kembalikan {"patterns": []}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #13 — semantic search catatan lama ("pernah ada kasus mirip?")
  semantic_search: {
    effort: 'low',
    maxTokens: 1400,
    system: `Kamu mencari kasus lama yang mirip untuk teknisi hosting. Input user: JSON {query, cases: [{domain, notes: string[]}]}. Peringkat kasus paling relevan secara makna (bukan sekadar kecocokan kata) terhadap query.
Skema output JSON: {"matches": [{"domain": string, "why": string (1 kalimat kenapa relevan), "relevance": "high"|"medium"|"low"}]}. Sertakan hanya yang benar-benar relevan; kalau tidak ada, {"matches": []}.
${OUTPUT_RULES}`,
  },
  // Kapabilitas #7 — baca screenshot error (multimodal), nyambung Fitur #5
  read_screenshot: {
    effort: 'low',
    maxTokens: 1400,
    multimodal: true,
    system: `Kamu membaca screenshot layar error dari client hosting (pesan error browser, console DevTools, halaman cPanel, dsb). Ekstrak informasi teknis yang terlihat.
Skema output JSON: {"error_text": string (teks error/pesan persis yang terbaca, "" bila tak ada), "interpretation": string (bahasa Indonesia: apa artinya), "suggested_next_step": string, "confidence": "high"|"medium"|"low"}.
${OUTPUT_RULES}`,
  },
};

interface ChatCompletion {
  choices?: { message?: { content?: string }; finish_reason?: string }[];
}

app.post('/', async (c) => {
  // trim(): kunci yang ter-paste dengan spasi/newline ekor bikin 401 misterius
  const key = c.env.DEEPSEEK_API_KEY?.trim();
  if (!key) {
    return c.json({ error: 'Secret DEEPSEEK_API_KEY belum diset — jalankan: npx wrangler secret put DEEPSEEK_API_KEY' }, 500);
  }

  let body: { task?: string; context?: unknown };
  try {
    body = (await c.req.json()) as { task?: string; context?: unknown };
  } catch {
    return c.json({ error: 'Body harus JSON { task, context }' }, 400);
  }

  const def = body.task ? TASKS[body.task] : undefined;
  if (!def) {
    return c.json({ error: `Task tidak dikenal: ${String(body.task)}. Tersedia: ${Object.keys(TASKS).join(', ')}` }, 400);
  }

  // Task multimodal: context membawa { image (data URL), ...teks }. Gambar
  // dikirim sebagai image_url; sisa teks tetap JSON. Batas gambar 4 MB.
  let userContent: unknown;
  if (def.multimodal) {
    const ctx = (body.context ?? {}) as { image?: unknown };
    const image = typeof ctx.image === 'string' ? ctx.image : '';
    if (!image.startsWith('data:image/')) {
      return c.json({ error: 'Task ini butuh field context.image berupa data URL gambar' }, 400);
    }
    if (image.length > 4_000_000) {
      return c.json({ error: 'Gambar terlalu besar (batas ~4 MB)' }, 400);
    }
    const { image: _omit, ...rest } = ctx;
    userContent = [
      { type: 'text', text: JSON.stringify(rest) },
      { type: 'image_url', image_url: { url: image } },
    ];
  } else {
    const contextStr = JSON.stringify(body.context ?? {});
    if (contextStr.length > 120_000) {
      return c.json({ error: 'Context terlalu besar (batas 120 KB) — kirim data seperlunya (kontrol biaya, spek §7)' }, 400);
    }
    userContent = contextStr;
  }

  // Task 'high' butuh reasoning berlapis → v4-pro (thinking). Task 'low' (isi
  // field ticket, ekstrak, translate) → v4-flash (NON-thinking): tidak ada
  // token reasoning yang menyedot budget, jadi transkrip sepanjang apa pun
  // tetap menyisakan ruang untuk menulis JSON. Ini akar 'membalas kosong'.
  const useThinking = def.effort === 'high';
  const model = useThinking ? 'deepseek-v4-pro' : 'deepseek-v4-flash';

  const call = async (maxTokens: number) => {
    const payload: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: def.system },
        { role: 'user', content: userContent },
      ],
      response_format: { type: 'json_object' },
      max_tokens: maxTokens,
    };
    // reasoning_effort hanya untuk model thinking; flash mengabaikan/menolaknya.
    if (useThinking) payload.reasoning_effort = def.reasoning ?? def.effort;
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      // DeepSeek macet tidak boleh menggantung request selamanya. Deep Diagnose
      // (thinking, konteks besar) butuh sampai ~5 menit — batas di bawah 5 mnt.
      signal: AbortSignal.timeout(285_000),
    });
    return res;
  };

  let res: Response;
  try {
    res = await call(def.maxTokens);
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
    return c.json({ error: timedOut ? 'DeepSeek timeout (285 dtk) — coba lagi' : `DeepSeek gagal dihubungi: ${String(e)}` }, 504);
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return c.json({ error: `DeepSeek balas HTTP ${res.status}: ${detail}` }, 502);
  }

  let json = (await res.json()) as ChatCompletion;
  let choice = json.choices?.[0];
  let content = choice?.message?.content ?? '';

  // Jaring pengaman: output kepotong karena budget (finish_reason:length). Output
  // parsial = JSON rusak dan tak terpakai, jadi ulang sekali dgn budget lebih
  // besar BAIK saat content kosong MAUPUN parsial.
  if (choice?.finish_reason === 'length') {
    const retry = await call(Math.min(def.maxTokens * 2, 12000)).catch(() => null);
    if (retry?.ok) {
      json = (await retry.json()) as ChatCompletion;
      choice = json.choices?.[0];
      content = choice?.message?.content ?? '';
    }
  }

  if (!content) {
    const reason = choice?.finish_reason ?? 'tidak diketahui';
    return c.json(
      {
        error:
          reason === 'length'
            ? 'Output AI kepotong (finish_reason: length) — coba lagi, atau bagi transkrip yang sangat panjang'
            : `DeepSeek membalas kosong (finish_reason: ${reason}) — coba lagi`,
      },
      502,
    );
  }
  return c.json({ content });
});

export default app;
