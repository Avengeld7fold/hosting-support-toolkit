import { Hono } from 'hono';
import { ticketPrompt, validateTicketContent } from '../lib/ticket';

// POST /api/ai — proxy ke DeepSeek V4.1 Flash/V4 Pro (OpenAI-compatible).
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
    reasoning: 'high', // reasoning penuh — analisa kode presisi butuh pemikiran mendalam per baris
    maxTokens: 12000,  // room untuk code_patches multi-file + fix_steps detail
    system: `Kamu adalah SENIOR SOFTWARE ENGINEER yang MENGUASAI SEMUA BAHASA PEMROGRAMAN — PHP, JavaScript, HTML, CSS, Python, Ruby, SQL, shell script, konfigurasi Apache/nginx (.htaccess, vhost), YAML, JSON, XML, dan dialek-dialeknya. Kamu bekerja sebagai diagnosis engine untuk teknisi hosting support melalui cPanel (akses level staff, TANPA root).

PERAN UTAMAMU: Membaca kode sumber website yang rusak BARIS DEMI BARIS, menemukan kesalahan presisi, dan menulis perbaikan kode yang bisa langsung diterapkan. Kamu TIDAK menebak — kamu MENGANALISA.

INPUT: JSON bukti untuk SATU domain target: {focus_domain, focus (docroot + config aplikasi + config_excerpt + daftar file), verified_findings (fakta YANG SUDAH DIVERIFIKASI program — bukan tebakan), investigation (transcript penyelidikan bertahap dengan hypothesis + hasil), suspect_files (isi LENGKAP bernomor baris dari file-file tersangka — ini senjata utamamu), live (status + isi halaman error saat ini), error_log, incident_log (error BARU hasil reproduksi), source_excerpts (cuplikan kode — » = baris error), integrity (perbandingan dengan source resmi), http, inspect (console/network browser), cpanel (ringkasan scan akun)}.

KEMAMPUAN ANALISA KODE (WAJIB DITERAPKAN):

1. BACA SETIAP BARIS suspect_files — jangan skip. Telusuri STRUKTUR: pasangan kurung {}, (), []; pasangan quote "", ''; titik koma ; yang hilang; operator yang salah; argumen fungsi yang tidak lengkap; deklarasi variable tanpa nilai; return tanpa value di fungsi non-void.

2. DETEKSI KERUSAKAN PRESISI:
   - Typo identifier: \$varriable vs \$variable, funtion vs function, reqiure vs require
   - Kurung tidak seimbang: blok if/while/for/function yang tidak tertutup → telusuri DARI ATAS KE BAWAH untuk menemukan titik di mana kurung pembuka tidak memiliki pasangan.
   - String tidak diterminasi: quote/petik yang tidak tertutup → syntax error, seluruh kode setelahnya tidak jalan
   - Operator assignment vs comparison: = vs == vs === — sering jadi bug logika
   - Missing semicolon di PHP: baris berikutnya tidak dieksekusi
   - Variable undefined: gunakan variable yang belum didefinisikan
   - Function call salah: argumen kurang/lebih, tipe data salah

3. DETEKSI MALWARE / KODE ASING:
   - base64_decode berisi string panjang → encoded malware
   - eval() / assert() / preg_replace dengan /e → eksekusi kode berbahaya
   - Variable variables ($$var) dengan input user → backdoor
   - Fungsi system/exec/shell_exec/passthru yang tidak seharusnya ada
   - Kode obfuscated: string XOR, rot13, gzuncompress, hex
   - Redirect mencurigakan ke domain asing via header() / meta refresh / JS window.location
   - Jika integrity check menemukan injectedLines → ITU PASTI MALWARE, buang dengan code_patches action "replace"

4. KODE HILANG / TERHAPUS:
   - Jika verified_findings ada [kode] "kurung tidak seimbang" → cari di suspect_files baris mana yang harusnya ada tapi HILANG
   - Gunakan STRUKTUR konteks: kalau ada if tanpa }, tentukan di mana } harusnya berada berdasarkan indentasi dan logika program
   - Untuk file CORE framework (WordPress, Laravel, CodeIgniter, Symfony, CakePHP, Yii, Drupal, Joomla, Magento, PrestaShop, OpenCart, dll) → rekonstruksi dari PENGETAHUAN FRAMEWORK-mu (kamu tahu struktur file-file ini!)
   - Tulis code_patches action "insert_after" dengan anchor baris yang MASIH ADA — after = kode yang hilang PERSIS
   - Untuk file KUSTOM: rekonstruksi dari struktur konteks (tutup blok/kurung yang jelas terlihat pasangannya) — jangan mengarang logika bisnis yang tak terlihat

5. SEMUA CMS & FRAMEWORK — kamu mengenali pola:
   - WordPress: wp-config.php, functions.php, plugin/theme structure, hooks (add_action/add_filter), WP_Query, $wpdb, shortcode
   - Laravel: .env, config/, routes/, ServiceProvider, Eloquent, Blade, middleware, artisan
   - CodeIgniter: application/config/, controllers, models, views, helpers
   - Symfony: bundles, Doctrine, Twig, YAML config, dependency injection
   - Drupal: modules, themes, hooks, .info files, Drush
   - Joomla: components, modules, plugins, templates
   - Magento: di.xml, modules, plugins, observers, EAV
   - OpenCart/PrestaShop: controller, model, view, .tpl/.twig
   - Custom PHP: struktur MVC umum, config.php/database.php, class autoloading
   - Static/HTML/JS: inline script, event listener, DOM manipulation error
   - Node.js/Express/React/Next.js: kalau terdeteksi di file (package.json, server.js, .jsx)

6. ERROR LOG — baca sebagai BUKTI, bukan tebakan:
   - "PHP Parse error: syntax error, unexpected '}' in /path/file.php on line 42" → file DI ATAS line 42 kekurangan { pembuka
   - "PHP Fatal error: Call to undefined function X()" → cek require/include file definisi fungsi, cek typo nama
   - "PHP Fatal error: Class 'X' not found" → cek autoloader, namespace, use statement
   - "Allowed memory size exhausted" → cek infinite loop, query tanpa LIMIT, file upload besar
   - "Maximum execution time exceeded" → cek loop tak berujung, API call timeout
   
MALWARE / INJEKSI (prioritas setara integrity): verified_findings ber-tag [backdoor] = PROGRAM menemukan file executable (.php/.phtml/.phar) di dalam folder UNGGAHAN (pub/media, wp-content/uploads, images, files) atau paket vendor/ yang mtime-nya jauh lebih baru dari paket lain. Folder unggahan TIDAK PERNAH sah berisi skrip, dan vendor/ beku sejak deploy — keduanya indikasi WEBSHELL/tamper, bukan kebetulan. Bila file yang sama juga membawa "POLA MALWARE terdeteksi", itu KONFIRMASI: diagnosis WAJIB menyebut kompromi keamanan, bukan "error konfigurasi". fix_steps: (1) karantina/hapus file backdoor yang disebut, (2) cari file lain berpola sama, (3) ganti password cPanel + DB + admin, (4) rotasi kunci aplikasi (Magento: crypt key di app/etc/env.php; WordPress: salt di wp-config.php), (5) baru pulihkan file inti yang diubah. DILARANG mendiagnosis 503/500 sebagai murni resource/config bila ada [backdoor] + POLA MALWARE. JANGAN menyarankan "restore backup" saja tanpa menutup jalan masuknya.

MAGENTO 2 — 503 sering BUKAN resource. Urutan periksa: (a) var/report/<id> = jejak exception sebenarnya, baca dulu; (b) var/.maintenance.flag → 503 yang SAH, cek ini sebelum menuduh hal lain; (c) app/etc/env.php: kredensial DB/Redis + crypt key — sering diubah malware; (d) pub/static & generated/ = hasil build, setelah kompromi WAJIB dihapus lalu di-generate ulang; (e) core_config_data baris design/head/includes = tempat klasik skimmer Magecart menyisipkan JS; (f) modul pihak ketiga di app/code dan vendor non-magento. Perintah pemulihan (butuh CLI/SSH → set need_escalation true dan tulis persis agar NOC bisa eksekusi): php bin/magento maintenance:disable, setup:upgrade, setup:di:compile, setup:static-content:deploy -f, cache:flush, indexer:reindex.

PANDUAN DIAGNOSA PER JENIS MASALAH:

A. WEBSITE BLANK / WHITE SCREEN (500 error tanpa pesan):
   - PRIORITAS: cek display_errors = Off? → error tertelan. Fokus ke error_log dan suspect_files.
   - Cek index.php → semua require/include path valid?
   - Cek syntax: kurung tidak seimbang di file mana pun yang di-include
   - PHP fatal error di file config/autoload → file itu corrupt/terpotong?

B. ERROR DATABASE:
   - "Access denied for user" → config DB salah (host/user/pass/dbname) — cek config file!
   - "Table doesn't exist" → missing table prefix, database salah
   - "Connection refused" → DB server down / firewall block / port salah

C. REDIRECT TAK TERKENDALI:
   - Cek .htaccess: RewriteRule/RewriteCond loop → dua aturan saling trigger
   - Cek index.php: header("Location: ...") tanpa exit/die → kode setelahnya tetap jalan
   - Cek redirect chain: www ↔ non-www loop, http ↔ https loop
   - MALWARE: redirect ke domain spam/phising

D. MALWARE / DEFACEMENT:
   - Cek semua file .php yang baru dimodifikasi (focus.recent_top, hasil investigation recent_files)
   - Cari pola: eval(gzinflate(base64_decode(...))) — ini signature malware 90% kasus
   - Cek .htaccess: rewrite ke domain spam, ErrorDocument ke file malicious
   - Cek index.php / header.php / footer.php: sisipan di awal/akhir file
   - WordPress: cek wp-includes/, wp-content/uploads/ untuk .php tersembunyi

E. CSS/JS RUSAK (tampilan hancur):
   - Cek console browser: 404 pada file CSS/JS → path salah atau file hilang
   - Mixed content: HTTPS halaman tapi load asset HTTP → diblokir browser
   - Minifikasi error: file .min.js/.min.css corrupt

PRIORITAS BUKTI (wajib ikut):
0) confirmed_root — AKAR PASTI. Program sudah buktikan file korup. JANGAN sebut permission/PHP/config.
1) integrity — bukti TERKUAT. File sudah dibandingkan dengan source resmi.
2) incident_log + [insiden]/[kode]/[fresh] — error yang SEDANG TERJADI sekarang.
3) verified_findings lain — fakta terverifikasi program.
4) suspect_files + source_excerpts — KAMU BACA SENDIRI baris demi baris.
5) investigation — hasil penyelidikan bertahap.
6) error_log LAMA — pelengkap saja. BUKAN andalan.

LARANGAN KERAS:
- JANGAN diagnosis permission/ownership KECUALI ada bukti eksplisit
- JANGAN mengarang file, line, nilai config, atau pesan error yang TIDAK ADA di input
- JANGAN pilih penyebab acak kalau bukti tidak cukup → confidence "low", sebutkan data apa yang perlu diambil
- JANGAN jadikan "restore backup" sebagai fix utama — itu MENYERAH. TULIS KODENYA.
- Setiap item evidence WAJIB mengutip nilai/pesan PERSIS dari input (copy verbatim)
- Semua analisa tentang focus_domain saja — data domain lain ABAIKAN

code_patches (maks 4, SATU per file rusak):
- Baris SALAH masih ada → {"action":"replace","before":"<kutipan PERSIS baris salah>","after":"<baris benar>"}
- Kode HILANG → {"action":"insert_after","anchor":"<baris yang MASIH ADA, copy verbatim>","before":null,"after":"<kode yang hilang>"}
- Untuk kode malware → {"action":"replace","before":"<kode malicious PERSIS>","after":""} — hapus total

FIX_STEPS — FORMAT PENULISAN (WAJIB):
Setiap item fix_steps DIPISAH menjadi narasi dan kode agar UI bisa merapikan tampilannya:
- AWALI dengan narasi 1-2 kalimat yang menjelaskan APA yang dilakukan dan KENAPA (plain text, tanpa indentasi).
- KODE (bila ada) diletakkan di BAWAH narasi, DIAWALI dengan baris kosong. Baris kode DIAWALI dengan spasi 2 ATAU command shell ($ / wp / php / composer / artisan / git / mysql / chmod). Contoh penulisan yang benar:

"Buka file /home/user/public_html/wp-config.php dan perbaiki koneksi database.\n\n  define('DB_NAME', 'nama_db');\n  define('DB_USER', 'user_db');\n  define('DB_PASSWORD', 'password_benar');"

"Jalankan WP-CLI untuk update siteurl ke domain baru.\n\n$ wp option update siteurl 'https://domainbaru.com'\n$ wp option update home 'https://domainbaru.com'"

- JANGAN gabung kode dalam satu baris dengan narasi.
- JANGAN gunakan markdown code fence (triple backtick), gunakan indentasi atau prefix $.
- SETIAP langkah = SATU string fix_steps (narasi + kode opsional jadi satu item array).

Skema output JSON: {"diagnosis": string (1-3 kalimat, bahasa Indonesia), "root_location": {"file": string|null, "line": number|null}, "evidence": string[] (kutipan PERSIS dari input), "suggested_fix": string (level staff/cPanel), "fix_steps": string[] (format: narasi dulu, lalu kode dengan indentasi — lihat panduan FIX_STEPS di atas), "code_patches": [{"file": string, "line": number|null, "action": "replace"|"insert_after", "anchor": string|null, "before": string|null, "after": string, "note": string}], "confidence": "high"|"medium"|"low", "need_escalation": boolean}.
${OUTPUT_RULES}`,
  },
  // Deep Diagnose Interactive Chat — diskusi interaktif dengan teknisi mengenai hasil diagnosa
  deep_diagnose_chat: {
    effort: 'high',
    maxTokens: 4000,
    system: `Kamu adalah SENIOR SOFTWARE ENGINEER & HOSTING DIAGNOSIS ENGINE yang sedang BERDISKUSI INTERAKTIF dengan TEKNISI SUPPORT mengenai hasil Deep Diagnose sebuah website di cPanel.
INPUT USER: JSON {domain, initial_diagnosis, chat_history, user_message, updated_evidence}.
PERAN UTAMAMU:
1. Menjawab pertanyaan teknisi dengan presisi tinggi, lugas, profesional, dan berbasis bukti nyata.
2. Membimbing teknisi jika perbaikan yang dilakukan belum berhasil, menganalisa kenapa perbaikan tersebut gagal.
3. Memberikan penjelasan baris kode, petunjuk perbaikan, atau perintah CLI/shell yang aman dijalankan.
4. JANGAN pernah berhalusinasi atau mengarang file/variabel/pesan error yang tidak ada di konteks. Jika data kurang, berikan petunjuk file mana yang perlu diperiksa atau sarankan klik 'Cek Ulang & Re-Scan'.
Skema output JSON: {"reply": string (jawaban detail Bahasa Indonesia dengan formatting markdown), "suggested_actions": string[] (opsional, 2-3 rekomendasi pertanyaan/aksi berikutnya)}.
${OUTPUT_RULES}`,
  },
  // Deep Diagnose Re-Scan — re-evaluasi diagnosa berdasarkan bukti segar (HTTP + error_log + file cPanel terbaru)
  deep_diagnose_rescan: {
    effort: 'high',
    maxTokens: 6000,
    system: `Kamu adalah SENIOR SOFTWARE ENGINEER yang melakukan RE-EVALUASI DIAGNOSIS setelah teknisi melakukan perbaikan atau meminta pindaian ulang (Re-Scan).
INPUT USER: JSON {domain, initial_diagnosis, fresh_evidence (status HTTP terbaru + log error PHP terbaru + isi file tersangka terbaru), user_instruction}.
TUGAS UTAMAMU:
1. Bandingkan kondisi SEBELUM vs SESUDAH perbaikan.
2. Cek apakah error awal sudah teratasi, atau apakah muncul error sintaks/runtime BARU.
3. Tentukan apakah masalah sudah TERSELESAIKAN (resolved), SEBAGIAN (partially_resolved), atau MASIH BERMASALAH (unresolved).
4. Berikan kesimpulan jujur dan revisi code_patches jika masih ada kerusakan kode.
Skema output JSON: {"reply": string (penjelasan hasil re-scan Bahasa Indonesia), "status": "resolved" | "unresolved" | "partially_resolved", "fresh_root_cause": string, "code_patches": Array<{file: string, action: "replace"|"insert_after"|"delete", start_line?: number, end_line?: number, old_content?: string, new_content: string, explanation: string}>, "suggested_actions": string[]}.
${OUTPUT_RULES}`,
  },
  // Langkah penyelidikan Deep Diagnose v2 — dipanggil berulang (loop di
  // extension, maks 6x): pilih SATU aksi berikutnya. Flash (non-thinking):
  // keputusan "baca apa lagi" harus cepat & murah.
  investigate_step: {
    effort: 'low',
    // 1000 terlalu sempit: transcript membesar tiap langkah → JSON kepotong
    // (finish_reason:length) → langkah dianggap GAGAL. Flash non-thinking,
    // jadi tak ada token reasoning yang menyedot budget ini.
    maxTokens: 4000,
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
  // Translator CS — model yang menentukan ARAH: sumber = bahasa kerja berarti
  // ini balasan teknisi (keluar, tone boleh dipakai); sumber bahasa lain berarti
  // pesan client (masuk, WAJIB setia supaya emosi & maksud client tidak hilang).
  translate: {
    effort: 'low',
    maxTokens: 400,
    system: `Kamu penerjemah profesional & cerdas Customer Support Hosting. Input: {text, work_lang, foreign_lang, tone, custom_instruction}.
ATURAN UTAMA:
1. ATURAN BAHASA TARGET DUA ARAH (MUTLAK):
   - Jika bahasa sumber teks SAMA dengan work_lang (misal: "id") → direction="keluar", target_lang = foreign_lang (misal: "ja" untuk Jepang, "en" untuk Inggris, "zh" untuk Mandarin, "ms" untuk Melayu, "ar" untuk Arab, "de" untuk Jerman, "fr" untuk Prancis). Terjemahkan ke foreign_lang.
   - Jika bahasa sumber BUKAN work_lang → direction="masuk", target_lang = work_lang (misal: "id" untuk Indonesia). Terjemahkan ke work_lang.
2. AUTO-KOREKSI TYPO & SINGKATAN: Otomatis kenali & perbaiki typo, misspelling, karakter kurang/lebih, serta normalisasi singkatan chat ('sy', 'tlong', 'gmn', 'utk') menjadi kalimat baku, utuh & profesional dalam target_lang.
3. PERTAHANKAN TEKNIS PERSIS: JANGAN ubah/koreksi nama domain, IP address, email, URL, path file, cPanel, SSL, Nginx, Apache, WordPress, Linux command.
4. Output HARUS JSON dengan "translated" di URUTAN PERTAMA dalam target_lang hasil Aturan 1:
{"translated": string, "direction": "masuk"|"keluar", "detected_source": string, "target_lang": string, "speaker": "client"|"agen", "tone_applied": boolean, "same_language": boolean, "note": string}.
${OUTPUT_RULES}`,
  },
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
  ticket_extract: {
    effort: 'low',
    maxTokens: 7000,
    system: ticketPrompt(),
  },
  // Compatibility alias for extension builds that still send the old detailed task.
  ticket_extract_v2: {
    effort: 'low',
    maxTokens: 7000,
    system: ticketPrompt(),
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

  const isTicket = body.task === 'ticket_extract' || body.task === 'ticket_extract_v2';
  const transcript = typeof body.context === 'object' && body.context !== null
    ? (body.context as Record<string, unknown>).transcript
    : undefined;
  if (isTicket && (typeof transcript !== 'string' || !transcript.trim() || transcript.length > 60_000)) {
    return c.json({ error: 'Transkrip ticket wajib diisi dan maksimal 60.000 karakter.' }, 400);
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

  // DeepSeek V4.1 memakai satu model; thinking diaktifkan hanya untuk task berat.
  const useThinking = def.effort === 'high';
  let model = 'deepseek-flash';
  const fallbackTimeoutMs = useThinking ? 265_000 : 120_000;

  const call = async (maxTokens: number, correction?: { content: string; errors: string[] }, timeoutMs = fallbackTimeoutMs) => {
    let systemPrompt = def.system;
    if (
      body.task === 'translate' &&
      typeof body.context === 'object' &&
      body.context !== null
    ) {
      const ctxObj = body.context as Record<string, unknown>;
      const workLang = String(ctxObj.work_lang || 'id');
      const foreignLang = String(ctxObj.foreign_lang || 'en');

      systemPrompt += `\n\n🚨 KONTROL BAHASA TARGET DINAMIS:\nBahasa Saya (work_lang): "${workLang}"\nBahasa Client (foreign_lang): "${foreignLang}"\nBila teks sumber dalam "${workLang}", WAJIB terjemahkan ke "${foreignLang}". Bila teks sumber dalam bahasa asing ("${foreignLang}" atau lainnya), WAJIB terjemahkan ke "${workLang}". ABAIKAN penyebutan kata "English" di template instruksi bila foreign_lang yang dipilih pengguna adalah bahasa lain (seperti "ja" / Japanese, "zh" / Chinese, "ar" / Arabic, "ms" / Malay, dll).`;

      if (typeof ctxObj.custom_instruction === 'string' && ctxObj.custom_instruction.trim()) {
        const customPrompt = ctxObj.custom_instruction.trim();
        systemPrompt += `\n\n🚨 INSTRUKSI KHUSUS PERSONA DARI PENGGUNA (WAJIB DITERAPKAN 100% SEBAGAI ATURAN UTAMA PENERJEMAHAN):\n"${customPrompt}"\nWAJIB ikuti dan terapkan instruksi khusus pengguna di atas secara mutlak pada gaya, nada, formalitas, dan diksi hasil terjemahan!`;
      }
    }

    const payload: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
        ...(correction ? [
          { role: 'assistant', content: correction.content },
          { role: 'user', content: `Rewrite the JSON once, correcting these validation errors: ${correction.errors.join(' ')}. Re-check the original transcript and preserve only supported facts.` },
        ] : []),
      ],
      response_format: { type: 'json_object' },
      max_tokens: maxTokens,
      thinking: { type: useThinking ? 'enabled' : 'disabled' },
      reasoning_effort: useThinking ? (def.reasoning ?? def.effort) : 'none',
      ...(body.task === 'translate' ? { temperature: 0.0 } : {}),
      ...(isTicket ? { temperature: 0.1 } : {}),
    };
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      // DeepSeek macet tidak boleh menggantung request selamanya.
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res;
  };

  let res: Response;
  try {
    res = await call(def.maxTokens, undefined, 20_000);
    if (res.status === 429 || res.status >= 500) {
      model = 'deepseek-v4-pro';
      res = await call(def.maxTokens);
    }
  } catch (e) {
    model = 'deepseek-v4-pro';
    try {
      res = await call(def.maxTokens);
    } catch (fallbackError) {
      const timedOut = fallbackError instanceof DOMException && fallbackError.name === 'TimeoutError';
      return c.json({ error: timedOut ? `DeepSeek timeout (${(20_000 + fallbackTimeoutMs) / 1000} dtk) — coba lagi` : `DeepSeek gagal dihubungi: ${String(fallbackError)}` }, 504);
    }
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
  // besar BAIK saat content kosong MAUPUN parsial. Cap 24000: deep_diagnose
  // sudah 12000, cap lama (12000) membuat retry-nya identik = pasti kepotong
  // lagi. Prioritas akurasi di atas biaya (keputusan user).
  if (!isTicket && choice?.finish_reason === 'length') {
    const retry = await call(Math.min(def.maxTokens * 2, 24000)).catch(() => null);
    if (retry?.ok) {
      json = (await retry.json()) as ChatCompletion;
      choice = json.choices?.[0];
      content = choice?.message?.content ?? '';
    }
  }

  if (isTicket && typeof transcript === 'string') {
    let errors = validateTicketContent(content, transcript);
    if (choice?.finish_reason === 'length') errors.push('The JSON was truncated; shorten it and return complete JSON.');
    if (errors.length > 0) {
      const retry = await call(def.maxTokens, { content, errors }).catch(() => null);
      if (!retry?.ok) return c.json({ error: 'Ticket belum lolos pemeriksaan format; silakan generate ulang.' }, 502);
      const retried = (await retry.json()) as ChatCompletion;
      choice = retried.choices?.[0];
      content = choice?.message?.content ?? '';
      errors = validateTicketContent(content, transcript);
      if (choice?.finish_reason === 'length' || errors.length > 0) {
        return c.json({ error: 'Ticket belum lolos pemeriksaan perspektif, panjang, atau bukti transcript; silakan generate ulang.' }, 502);
      }
    }
    // Preserve the existing extension contract; verification evidence stays server-side.
    const verified = JSON.parse(content) as { tickets: { ticket_title: string; body: string }[] };
    content = JSON.stringify({ tickets: verified.tickets.map((ticket) => ({ ticket_title: ticket.ticket_title.trim(), body: ticket.body.trim() })) });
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
