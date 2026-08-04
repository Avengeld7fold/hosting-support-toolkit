import { sanitizeText } from './sanitize';

// Probe config aplikasi untuk Deep Diagnose: redaksi rahasia yang lolos
// sanitizeText, parse kredensial DB dari config custom (config.php dkk),
// deteksi typo host deterministik, dan tabel signature error_log → makna.
// Prinsip: fakta diverifikasi KODE dulu, AI tinggal merangkai — bukan menebak.

// ---- Redaksi ----

const EXTRA_REDACT: [RegExp, string][] = [
  // $db_password = '...'; $pass = "..."; (sanitizeText miss kalau ada prefix ber-underscore)
  [/(\$\w*(?:pass|pwd|secret|token|key|salt)\w*\s*=\s*)(['"]).*?\2/gi, "$1'[REDACTED]'"],
  // 'password' => '...', "secret" => "..."
  [/((['"])\w*(?:pass|pwd|secret|token|key|salt)\w*\2\s*=>\s*)(['"]).*?\3/gi, "$1'[REDACTED]'"],
  // Argumen ke-3 mysqli/mysqli_connect (posisi password): new mysqli('h','u','PASS'...
  [/((?:new\s+mysqli|mysqli_connect|mysql_connect)\s*\(\s*[^,)]*,\s*[^,)]*,\s*)(['"]).*?\2/gi, "$1'[REDACTED]'"],
];

export function redactConfig(text: string): string {
  return sanitizeText(EXTRA_REDACT.reduce((acc, [re, rep]) => acc.replace(re, rep), text));
}

// ---- Parse generik config custom ----

export interface GenericDbConfig {
  host?: string;
  user?: string;
  name?: string;
}

const grab = (re: RegExp, text: string): string | undefined => re.exec(text)?.[1];

export function parseGenericDbConfig(text: string): GenericDbConfig {
  const varVal = (names: string) =>
    grab(new RegExp(`\\$(?:${names})\\s*=\\s*['"]([^'"]+)['"]`, 'i'), text);
  const arrVal = (names: string) =>
    grab(new RegExp(`['"](?:${names})['"]\\s*=>\\s*['"]([^'"]+)['"]`, 'i'), text);
  const defVal = (names: string) =>
    grab(new RegExp(`define\\(\\s*['"](?:${names})['"]\\s*,\\s*['"]([^'"]*)['"]`, 'i'), text);

  // mysqli_connect('host','user','pass','db') / new mysqli(...)
  const conn = /(?:new\s+mysqli|mysqli_connect|mysql_connect)\s*\(\s*['"]([^'"]*)['"]\s*,\s*['"]([^'"]*)['"]\s*(?:,\s*['"][^'"]*['"]\s*(?:,\s*['"]([^'"]*)['"])?)?/i.exec(text);
  // PDO('mysql:host=X;dbname=Y'
  const pdo = /['"]mysql:[^'"]*host=([^;'"]+)[^'"]*?(?:dbname=([^;'"]+))?['"]/i.exec(text);

  return {
    host:
      conn?.[1] ||
      pdo?.[1] ||
      varVal('db_?host|host(?:name)?|servername|server') ||
      arrVal('db_?host|host(?:name)?') ||
      defVal('DB_?HOST(?:NAME)?|HOST'),
    user:
      conn?.[2] ||
      varVal('db_?user(?:name)?|user(?:name)?') ||
      arrVal('db_?user(?:name)?|user(?:name)?') ||
      defVal('DB_?USER(?:NAME)?'),
    name:
      conn?.[3] ||
      pdo?.[2] ||
      varVal('db_?name|database|dbname|db') ||
      arrVal('db_?name|database|dbname') ||
      defVal('DB_?NAME|DATABASE'),
  };
}

// ---- Cek host deterministik ----

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** null = host wajar; string = temuan pasti (typo/invalid). */
export function hostProblem(host: string): string | null {
  const h = host.trim().toLowerCase().replace(/:\d+$/, '');
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return null;
  const dLocal = levenshtein(h, 'localhost');
  if (dLocal > 0 && dLocal <= 2) {
    return `DB host "${host}" hampir pasti TYPO dari "localhost" (beda ${dLocal} huruf)`;
  }
  if (/[^a-z0-9.:_-]/.test(h)) return `DB host "${host}" mengandung karakter tidak valid untuk hostname`;
  if (!h.includes('.')) return `DB host "${host}" bukan localhost dan bukan hostname valid (tanpa titik) — kemungkinan typo`;
  return null; // hostname remote yang tampak sah — biar AI menimbang
}

// ---- Signature error_log → makna pasti ----

const LOG_SIGNATURES: [RegExp, string][] = [
  [/php_network_getaddresses: getaddrinfo/i, 'DB host di config TIDAK BISA di-resolve (nama host salah/typo) — cek nilai host di file config'],
  [/Access denied for user/i, 'Kredensial DB DITOLAK MySQL — user/password di config salah, atau user belum di-assign ke database'],
  [/Unknown database/i, 'Nama database di config TIDAK ADA di MySQL — cek nama (termasuk prefix user cPanel)'],
  [/Connection refused/i, 'Koneksi ke DB host ditolak — host/port salah atau service MySQL tidak jalan di host itu'],
  [/(?:PHP )?Parse error|syntax error, unexpected/i, 'SYNTAX ERROR PHP — file:line di pesan ini adalah lokasi pasti masalahnya'],
  [/Call to undefined function/i, 'Fungsi tidak dikenal — extension PHP belum aktif atau file dependency tidak ter-load'],
  [/Class ['"][^'"]+['"] not found/i, 'Class tidak ditemukan — autoload/vendor hilang (composer install) atau file tidak ter-upload'],
  [/Allowed memory size .* exhausted/i, 'Memory limit PHP habis — naikkan memory_limit atau cari script boros'],
  [/Maximum execution time/i, 'Script melewati max_execution_time'],
  [/Permission denied/i, 'ADA bukti permission denied di log — baru boleh diagnosis permission kalau sinyal ini ada'],
  [/No such file or directory/i, 'File/socket yang dirujuk tidak ada — cek path di config (mis. socket MySQL / include path)'],
  [/Error establishing a database connection/i, 'WordPress gagal konek DB — cek kredensial & host di wp-config.php'],
  // --- Composer & dependency ---
  [/Composer detected issues in your platform|Composer dependencies require a PHP version/i, 'Versi PHP domain LEBIH RENDAH dari kebutuhan composer — naikkan versi PHP di MultiPHP Manager (atau sesuaikan dependency)'],
  [/Failed opening required '[^']*vendor\/autoload\.php/i, 'Folder vendor/ TIDAK ADA — aplikasi di-upload tanpa dependency: jalankan composer install --no-dev'],
  [/lock file does not contain a compatible set/i, 'composer.lock tidak kompatibel dengan environment — composer update/install ulang di versi PHP yang benar'],
  // --- Laravel ---
  [/No application encryption key/i, 'APP_KEY Laravel kosong — php artisan key:generate lalu php artisan config:clear'],
  [/laravel\.log" could not be opened|could not be opened in append mode/i, 'storage/ Laravel tidak writable — chmod -R 775 storage bootstrap/cache'],
  [/Base table or view not found/i, 'Tabel belum ada di database — migration belum jalan: php artisan migrate'],
  // --- WordPress ---
  [/Briefly unavailable for scheduled maintenance/i, 'WordPress terjebak maintenance mode — hapus file .maintenance di docroot'],
  [/(?:Fatal error|PHP Fatal).*wp-content\/(?:plugins|themes)\/([a-z0-9_-]+)/i, 'Fatal error berasal dari plugin/tema WordPress — isolasi: rename folder plugin/tema itu (wp plugin deactivate bila wp-cli ada)'],
  // --- Server/resource ---
  [/Disk quota exceeded/i, 'DISK QUOTA PENUH — file gagal ditulis; bersihkan disk atau naikkan quota'],
  [/508 Resource Limit|Resource Limit (?:Is )?Reached/i, 'HTTP 508 — LVE resource limit akun tercapai (BUKAN error kode); cek Resource Usage, naikkan limit / cari proses boros'],
  [/Index of \//, 'Directory listing tampil — tidak ada index.php/index.html di docroot (aplikasi belum di-upload atau nama index salah)'],
];

export function matchLogSignatures(log: string): string[] {
  return LOG_SIGNATURES.filter(([re]) => re.test(log)).map(([, meaning]) => meaning);
}

// ---- Extension PHP hilang: pesan error → nama extension (fix selalu sama) ----

const EXT_HINTS: [RegExp, string][] = [
  [/Class ["']?Imagick/i, 'imagick'],
  [/undefined function curl_/i, 'curl'],
  [/undefined function mb_/i, 'mbstring'],
  [/undefined function (?:imagecreate|imagejpeg|imagepng)/i, 'gd'],
  [/Class ["']?(?:NumberFormatter|IntlDateFormatter|Collator|MessageFormatter)/i, 'intl'],
  [/undefined function idn_to/i, 'intl'],
  [/Class ["']?ZipArchive/i, 'zip'],
  [/Class ["']?SoapClient/i, 'soap'],
  [/undefined function bc(?:add|sub|mul|div|pow|mod|comp)/i, 'bcmath'],
  [/undefined function openssl_/i, 'openssl'],
  [/undefined function (?:mysqli_|mysql_connect)/i, 'mysqli'],
  [/undefined function exif_/i, 'exif'],
  [/undefined function sodium_/i, 'sodium'],
  [/undefined function (?:pcntl_|posix_)/i, 'pcntl/posix (sering sengaja dimatikan di shared hosting)'],
];

export function phpExtensionHints(text: string): string[] {
  const found = new Set<string>();
  for (const [re, ext] of EXT_HINTS) if (re.test(text)) found.add(ext);
  return [...found].map((ext) => `Extension PHP "${ext}" belum aktif — enable di cPanel "Select PHP Extensions" untuk versi PHP domain ini`);
}

// ---- .htaccess lint ringan (penyebab 500 klasik) ----

export function htaccessProblems(content: string): string[] {
  const out: string[] = [];
  if (/^\s*php_(?:value|flag)\b/m.test(content)) {
    out.push('.htaccess berisi php_value/php_flag — di PHP-FPM/suPHP ini menyebabkan 500 INSTAN; pindahkan ke MultiPHP INI Editor lalu hapus barisnya');
  }
  const open = (content.match(/<IfModule\b/gi) ?? []).length;
  const close = (content.match(/<\/IfModule>/gi) ?? []).length;
  if (open !== close) out.push(`.htaccess: <IfModule> tidak seimbang (${open} buka vs ${close} tutup) — blok rusak menyebabkan 500`);
  return out;
}

// ---- Insiden SEKARANG vs sejarah: delta error_log setelah reproduksi ----

/**
 * Baris yang muncul di `after` tapi tidak ada di `before` = error yang BARU
 * tertulis (insiden sekarang). Membandingkan isi baris, bukan jam — kebal
 * perbedaan timezone server vs client.
 */
export function diffLogLines(before: string, after: string): string[] {
  const base = new Set(
    before
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
  );
  return after
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !base.has(l));
}

// ---- Balance check kode PHP: kode terhapus hampir selalu merusak pasangan kurung ----

/** Buang komentar & string PHP secara aproksimatif supaya kurung di dalamnya tidak ikut terhitung. */
function stripPhpNoise(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
    .replace(/(^|\s)#[^\n]*/g, '$1')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

export function codeBalanceProblems(content: string): string[] {
  // Hanya bermakna untuk file PHP/skrip — pemanggil yang memfilter ekstensi
  const clean = stripPhpNoise(content);
  const out: string[] = [];
  const pairs: [string, string, string][] = [
    ['{', '}', 'kurung kurawal {}'],
    ['(', ')', 'kurung biasa ()'],
  ];
  for (const [open, close, label] of pairs) {
    const o = clean.split(open).length - 1;
    const c = clean.split(close).length - 1;
    if (o !== c) {
      out.push(`${label} TIDAK SEIMBANG (${o} buka vs ${c} tutup) — indikasi kuat ada baris kode terhapus/terpotong`);
    }
  }
  return out;
}

// ---- Titik rusak per-baris: tokenizer PHP ringan yang melacak nomor baris ----

export interface DamagePoint {
  line: number;
  message: string;
}

/**
 * Cari LOKASI (nomor baris) blok/kurung yang rusak — jawaban "line berapa
 * yang rusak" datang dari PROGRAM, bukan tebakan AI. Berjalan char demi char
 * sambil melewati string, komentar, heredoc, dan blok HTML di luar tag PHP,
 * lalu mencocokkan kurung dengan STACK. Kode yang dihapus hampir selalu
 * meninggalkan pembuka tak tertutup / penutup tanpa pasangan.
 */
export function codeDamageReport(content: string): DamagePoint[] {
  const stack: { ch: string; line: number }[] = [];
  const out: DamagePoint[] = [];
  const wantFor: Record<string, string> = { '}': '{', ')': '(', ']': '[' };
  let line = 1;
  let inPhp = false;
  const n = content.length;
  let i = 0;

  while (i < n) {
    const c = content[i];
    const d = content[i + 1];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }

    if (!inPhp) {
      if (c === '<' && d === '?') {
        inPhp = true;
        const head = content.slice(i, i + 5).toLowerCase();
        i += head === '<?php' ? 5 : content.slice(i, i + 3) === '<?=' ? 3 : 2;
      } else {
        i++;
      }
      continue;
    }

    // Dalam PHP —
    if (c === '?' && d === '>') {
      inPhp = false;
      i += 2;
      continue;
    }
    if (c === '/' && d === '/') {
      while (i < n && content[i] !== '\n') i++;
      continue;
    }
    if (c === '#' && d !== '[') {
      while (i < n && content[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(content[i] === '*' && content[i + 1] === '/')) {
        if (content[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const q = c;
      i++;
      while (i < n && content[i] !== q) {
        if (content[i] === '\\') {
          i += 2;
          continue;
        }
        if (content[i] === '\n') line++;
        i++;
      }
      i++;
      continue;
    }
    // heredoc / nowdoc: <<<LABEL ... LABEL
    if (c === '<' && d === '<' && content[i + 2] === '<') {
      const m = /^<<<(['"]?)([A-Za-z_]\w*)\1[ \t]*\r?\n/.exec(content.slice(i));
      if (m) {
        const label = m[2];
        i += m[0].length;
        line++;
        const closeRe = new RegExp(`^[ \\t]*${label}\\b`);
        while (i < n) {
          let end = content.indexOf('\n', i);
          if (end === -1) end = n;
          const lineStr = content.slice(i, end);
          const cm = closeRe.exec(lineStr);
          if (cm) {
            i += cm[0].length;
            break;
          }
          i = end + 1;
          line++;
        }
        continue;
      }
    }

    if (c === '{' || c === '(' || c === '[') {
      stack.push({ ch: c, line });
      i++;
      continue;
    }
    if (c === '}' || c === ')' || c === ']') {
      if (stack.length === 0) {
        out.push({ line, message: `penutup '${c}' di baris ${line} tanpa pembuka — kode di atasnya kemungkinan terhapus` });
      } else if (stack[stack.length - 1].ch !== wantFor[c]) {
        const top = stack.pop()!;
        out.push({
          line,
          message: `'${c}' di baris ${line} tidak cocok dengan '${top.ch}' yang dibuka di baris ${top.line} — struktur blok rusak`,
        });
      } else {
        stack.pop();
      }
      i++;
      continue;
    }
    i++;
  }

  for (const s of stack.slice(0, 3)) {
    out.push({
      line: s.line,
      message: `blok '${s.ch}' dibuka di baris ${s.line} TIDAK PERNAH ditutup — indikasi baris kode terhapus di sekitar/di bawahnya`,
    });
  }
  return out.slice(0, 4);
}

// ---- Pelacak rantai eksekusi: include/require yang di-follow ----

/** Path yang di-include/require (string literal + __DIR__). Path dinamis ($var) dilewati. */
export function extractIncludes(content: string): string[] {
  const out = new Set<string>();
  let m: RegExpExecArray | null;
  const reLit = /\b(?:require|include)(?:_once)?\s*\(?\s*(['"])([^'"$]+)\1/gi;
  while ((m = reLit.exec(content)) !== null) out.add(m[2]);
  const reDir = /(?:__DIR__|dirname\s*\(\s*__FILE__\s*\))\s*\.\s*(['"])([^'"$]+)\1/gi;
  while ((m = reDir.exec(content)) !== null) out.add(m[2].replace(/^\/+/, ''));
  return [...out].filter((p) => /\.php$/i.test(p)).slice(0, 8);
}

// ---- Heuristik malware (pola injeksi umum) ----

const MALWARE_PATTERNS: [RegExp, string][] = [
  [/eval\s*\(\s*(?:base64_decode|gzinflate|gzuncompress|str_rot13|strrev)\s*\(/i, 'eval + encode (obfuscated payload)'],
  [/(?:base64_decode\s*\(\s*['"][A-Za-z0-9+/=]{200,})/i, 'blob base64 sangat panjang di-decode'],
  [/\$\w+\s*=\s*['"][A-Za-z0-9+/=]{300,}['"]\s*;.*(?:eval|assert|create_function)/is, 'string terenkode besar + eval/assert'],
  [/preg_replace\s*\(\s*['"][^'"]*\/e['"]/i, 'preg_replace modifier /e (eksekusi kode — teknik lama malware)'],
  // --- Backdoor PHP: input user langsung dieksekusi ---
  [/(?:eval|assert|system|exec|shell_exec|passthru|popen|proc_open)\s*\(\s*\$_(?:POST|GET|REQUEST|COOKIE|SERVER)/i, 'input user ($_POST/$_GET) langsung dieksekusi — BACKDOOR'],
  [/\$_(?:POST|GET|REQUEST|COOKIE)\s*\[[^\]]*\]\s*\)\s*\)?\s*;?\s*(?:eval|assert)\s*\(/i, 'parameter request diumpankan ke eval — BACKDOOR'],
  [/(?:create_function|assert)\s*\(\s*(?:null|['"]\s*['"])?\s*,?\s*(?:base64_decode|\$)/i, 'create_function/assert dinamis (pengganti eval)'],
  [/\$\{\s*['"]_?(?:POST|GET|REQUEST)['"]\s*\}|\$\$[a-z_]\w*\s*\(/i, 'variable-variable / nama variabel dinamis — obfuskasi backdoor'],
  [/(?:FilesMan|b374k|IndoXploit|WSO\s*\d|by\s+Orb|priv8|c99shell|r57shell)/i, 'signature WEBSHELL dikenal (FilesMan/b374k/WSO/c99/r57)'],
  [/file_put_contents\s*\([^)]*,\s*(?:base64_decode|gzinflate|\$_(?:POST|GET|REQUEST))/i, 'dropper: menulis file dari data terenkode/input user'],
  [/(?:chr\s*\(\s*\d+\s*\)\s*\.\s*){6,}/i, 'string dirakit dari chr() berantai — obfuskasi'],
  [/\\x[0-9a-f]{2}(?:\\x[0-9a-f]{2}){15,}/i, 'string hex panjang berantai — obfuskasi'],
  [/@?(?:include|require)(?:_once)?\s*\(\s*['"][^'"]*\.(?:jpg|jpeg|png|gif|ico|txt)['"]/i, 'include file GAMBAR/teks sebagai kode — teknik sembunyi payload'],
  // --- Skimmer kartu / Magecart (khas e-commerce: Magento, WooCommerce, OpenCart) ---
  [/atob\s*\(\s*['"][A-Za-z0-9+/=]{100,}/i, 'JS: blob base64 besar di-atob() — indikasi skimmer'],
  [/(?:onestepcheckout|checkout|payment|billing|cc_number|cardnumber|cvv|cvc)[^\n]{0,80}(?:XMLHttpRequest|fetch\s*\(|\.send\s*\(|new\s+Image)/i, 'JS: data checkout/kartu dikirim keluar — SKIMMER (Magecart)'],
  [/document\.(?:forms|querySelector)[^\n]{0,100}(?:addEventListener\s*\(\s*['"](?:submit|keyup|change)|\.value)[^\n]{0,120}(?:https?:\/\/|atob|btoa)/i, 'JS: menyadap input form lalu kirim ke domain luar — SKIMMER'],
  [/(?:eval|Function)\s*\(\s*(?:atob|unescape|decodeURIComponent)\s*\(/i, 'JS: eval atas string ter-decode — payload tersembunyi'],
];

export function malwareHints(content: string): string[] {
  return MALWARE_PATTERNS.filter(([re]) => re.test(content)).map(
    ([, what]) => `POLA MALWARE terdeteksi: ${what} — indikasi file terinjeksi; scan akun, bersihkan, ganti semua password`,
  );
}
