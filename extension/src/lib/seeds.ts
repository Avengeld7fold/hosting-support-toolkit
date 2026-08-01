import type { CheatSheetItem, GlossaryItem, MacroItem, Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  signatureName: '',
  signatureRole: 'Customer Service - Live Chat',
  lastDomain: '',
  pagespeedApiKey: '',
};

// Sengaja kosong — user mengisi cheat sheet-nya sendiri lewat tombol "+ Tambah".
export const CHEATSHEET_SEEDS: CheatSheetItem[] = [];

export const GLOSSARY_SEEDS: GlossaryItem[] = [
  { id: 'gl-403', category: 'HTTP', term: '403 Forbidden', explanation: 'Server menolak akses. Penyebab umum: permission file/folder salah, IP client diblok (mod_security / IP Blocker), atau rule .htaccess.' },
  { id: 'gl-404', category: 'HTTP', term: '404 Not Found', explanation: 'Halaman/file tidak ada di path itu. Cek document root, file index, atau permalink CMS (.htaccess hilang).' },
  { id: 'gl-500', category: 'HTTP', term: '500 Internal Server Error', explanation: 'Error di sisi aplikasi/server. Tersangka utama: .htaccess salah syntax, versi PHP tidak cocok, atau fatal error di script. Langkah pertama: cek error log.' },
  { id: 'gl-502', category: 'HTTP', term: '502 Bad Gateway', explanation: 'Proxy/gateway (mis. Cloudflare atau LiteSpeed) tidak mendapat balasan valid dari server di belakangnya.' },
  { id: 'gl-503', category: 'HTTP', term: '503 Service Unavailable', explanation: 'Server/aplikasi tidak siap melayani. Di shared hosting sering berarti kena resource limit (LVE) atau maintenance mode CMS.' },
  { id: 'gl-508', category: 'HTTP', term: '508 Resource Limit Reached', explanation: 'Khas CloudLinux: akun mentok limit CPU/RAM/entry process (LVE). Bukan server down — akun lain di server yang sama aman.' },
  { id: 'gl-429', category: 'HTTP', term: '429 Too Many Requests', explanation: 'Terlalu banyak request dalam waktu singkat — rate limit dari server/WAF/CDN.' },
  { id: 'gl-err-redirect', category: 'Browser/Client', term: 'ERR_TOO_MANY_REDIRECTS', explanation: 'Redirect berputar tanpa akhir. Penyebab klasik: Cloudflare SSL mode Flexible + force HTTPS di origin, atau rule redirect ganda di .htaccess/plugin.' },
  { id: 'gl-err-name', category: 'Browser/Client', term: 'ERR_NAME_NOT_RESOLVED', explanation: 'Domain tidak resolve ke IP: DNS belum propagasi, record A hilang, domain expired/suspended (clientHold), atau salah ketik.' },
  { id: 'gl-err-refused', category: 'Browser/Client', term: 'ERR_CONNECTION_REFUSED', explanation: 'IP ketemu tapi port menolak koneksi: service web down, port salah, atau firewall menolak.' },
  { id: 'gl-err-timeout', category: 'Browser/Client', term: 'ERR_CONNECTION_TIMED_OUT', explanation: 'Tidak ada balasan sama sekali: server down, IP client diblok firewall (CSF/cPHulk), atau isu routing/ISP.' },
  { id: 'gl-cert-date', category: 'Browser/Client', term: 'NET::ERR_CERT_DATE_INVALID', explanation: 'Cert SSL expired — atau jam perangkat client salah. Cek expiry cert dan status AutoSSL.' },
  { id: 'gl-cert-cn', category: 'Browser/Client', term: 'NET::ERR_CERT_COMMON_NAME_INVALID', explanation: 'Cert yang disajikan bukan untuk domain itu (sering cert default hostname server) — AutoSSL belum terbit untuk domain tsb.' },
  { id: 'gl-suspended', category: 'cPanel/Server', term: 'Account Suspended', explanation: 'Halaman default saat akun disuspend (tagihan/abuse/resource). Sesuai alur: cek status akun di WHMCS/Upmind dulu (Tier 3) sebelum diagnosa teknis.' },
  { id: 'gl-quota', category: 'cPanel/Server', term: 'Disk Quota Exceeded', explanation: 'Kuota disk/inode penuh — upload, email masuk, dan sesi bisa gagal. Usage kecil tapi quota exceeded = curiga inode (jumlah file).' },
  { id: 'gl-indexof', category: 'cPanel/Server', term: 'Index of / (directory listing)', explanation: 'Tidak ada file index di document root — aplikasi belum terpasang di path itu, atau file index terhapus/salah nama.' },
  { id: 'gl-propagation', category: 'cPanel/Server', term: 'Propagasi DNS', explanation: 'Jeda penyebaran perubahan DNS ke resolver seluruh dunia, dibatasi TTL record. Selama propagasi sebagian pengunjung masih diarahkan ke nilai lama.' },
];

// Sengaja kosong — user mengisi macro-nya sendiri lewat tombol "+ Tambah".
export const MACRO_SEEDS: MacroItem[] = [];
