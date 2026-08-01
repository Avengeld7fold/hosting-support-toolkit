import type { ModuleResult, SafeBrowsingDetail } from '../types';

// Modul 9 bagian Safe Browsing (Tier 1) — jawab pertanyaan "kenapa Chrome
// menampilkan warning merah?". Memakai endpoint Transparency Report Google
// karena API resmi Safe Browsing butuh API key (tidak boleh ditanam di
// extension). Endpoint tidak resmi — parsing dibuat defensif.
// Format respons: )]}'\n[["sb.ssr", <status>, f1..f5, <timestamp>, "<site>"]]
// f1..f5 = flag kategori (malware/phishing/unwanted software/…); true = kena.

export async function runSafeBrowsing(domain: string): Promise<ModuleResult<SafeBrowsingDetail>> {
  const reportUrl = `https://transparencyreport.google.com/safe-browsing/search?url=${encodeURIComponent(domain)}`;
  try {
    const res = await fetch(
      `https://transparencyreport.google.com/transparencyreport/api/v3/safebrowsing/status?site=${encodeURIComponent(domain)}`,
      { cache: 'no-store' },
    );
    if (!res.ok) throw new Error(`Transparency Report balas HTTP ${res.status}`);
    const text = await res.text();
    const json = JSON.parse(text.replace(/^\)\]\}'\n?/, '')) as unknown[][];
    const row = json?.[0];
    if (!Array.isArray(row) || row[0] !== 'sb.ssr') throw new Error('Format respons tidak dikenali');

    const flagCount = row.slice(2, 7).filter((v) => v === true).length;
    const detail: SafeBrowsingDetail = { flagged: flagCount > 0, flagCount, reportUrl };

    if (detail.flagged) {
      return {
        moduleId: 'safebrowsing',
        status: 'error',
        detail,
        summary: 'Terdaftar BERBAHAYA di Google Safe Browsing — pengunjung melihat warning merah di Chrome',
      };
    }
    return {
      moduleId: 'safebrowsing',
      status: 'ok',
      detail,
      summary: 'Tidak terdaftar berbahaya di Google Safe Browsing',
    };
  } catch (e) {
    return {
      moduleId: 'safebrowsing',
      status: 'warn',
      detail: { flagged: false, flagCount: 0, reportUrl },
      summary: 'Safe Browsing tidak bisa dicek — verifikasi manual lewat link di bawah',
      error: String(e),
    };
  }
}
