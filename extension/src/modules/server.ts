import { checkPorts, getBackendUrl } from '../lib/backend';
import { answers, dohQuery, RECORD_TYPES } from '../lib/doh';
import type { BlacklistEntry, ModuleResult, ServerDetail } from '../types';

// Port 21/22 dicek raw TCP via backend /api/port-check (Fase 3).
const DNSBL_ZONES = [
  { zone: 'zen.spamhaus.org', label: 'Spamhaus ZEN' },
  { zone: 'bl.spamcop.net', label: 'SpamCop' },
  { zone: 'b.barracudacentral.org', label: 'Barracuda' },
  { zone: 'psbl.surriel.com', label: 'PSBL' },
  { zone: 'all.s5h.net', label: 's5h.net' },
];

async function timeProbe(url: string): Promise<{ ms: number | null; error?: string }> {
  const t0 = performance.now();
  try {
    await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'follow' });
    return { ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ms: null, error: String(e) };
  }
}

async function dnsblLookup(reversedIp: string, zone: string): Promise<boolean | null> {
  const r = await dohQuery('google', `${reversedIp}.${zone}`, 'A');
  if (r.Status === 3) return false; // NXDOMAIN = tidak terdaftar
  if (r.Status === 0) {
    const data = answers(r, RECORD_TYPES.A).map((a) => a.data);
    // 127.255.255.x = kode "resolver publik ditolak" (khas Spamhaus), bukan berarti listed
    if (data.length > 0 && data.every((d) => d.startsWith('127.255.'))) return null;
    return data.length > 0;
  }
  return null;
}

// Diekspor karena juga dipakai Modul Email (cek IP mail server).
export async function checkBlacklists(ip: string): Promise<BlacklistEntry[]> {
  const reversed = ip.split('.').reverse().join('.');
  return Promise.all(
    DNSBL_ZONES.map(async ({ zone, label }): Promise<BlacklistEntry> => {
      try {
        // Control query: test-IP 127.0.0.2 seharusnya selalu "listed". Kalau tidak,
        // zona ini tidak menjawab jujur lewat resolver publik (hasil verifikasi:
        // Spamhaus balas NXDOMAIN via Google DoH) → tandai "tidak bisa dicek",
        // jangan ditampilkan "bersih" palsu.
        const [control, actual] = await Promise.all([
          dnsblLookup('2.0.0.127', zone),
          dnsblLookup(reversed, zone),
        ]);
        if (control !== true) {
          return { zone: label, listed: null, note: 'Tidak bisa dicek via resolver publik' };
        }
        return { zone: label, listed: actual };
      } catch {
        return { zone: label, listed: null, note: 'Query gagal' };
      }
    }),
  );
}

export async function runServer(domain: string): Promise<ModuleResult<ServerDetail>> {
  let ip: string | null = null;
  try {
    const a = await dohQuery('google', domain, 'A');
    ip = answers(a, RECORD_TYPES.A)[0]?.data ?? null;
  } catch {
    // ip tetap null — ditangani di bawah
  }

  const [http80, https443, blacklists, ports] = await Promise.all([
    timeProbe(`http://${domain}/`),
    timeProbe(`https://${domain}/`),
    ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? checkBlacklists(ip) : Promise.resolve([] as BlacklistEntry[]),
    checkPorts(getBackendUrl(), domain, [
        { port: 21, label: 'FTP (port 21)' },
        { port: 22, label: 'SSH (port 22)' },
      ]),
  ]);

  const detail: ServerDetail = {
    ip,
    timings: [
      { label: 'HTTP (port 80)', ms: http80.ms, error: http80.error },
      { label: 'HTTPS (port 443)', ms: https443.ms, error: https443.error },
    ],
    blacklists,
    ports,
  };

  if (!ip) {
    return { moduleId: 'server', status: 'error', detail, summary: 'Tidak ada A record — tidak ada IP yang bisa dicek' };
  }
  const listedCount = blacklists.filter((b) => b.listed === true).length;
  if (listedCount > 0) {
    return { moduleId: 'server', status: 'warn', detail, summary: `IP ${ip} terdaftar di ${listedCount} blacklist` };
  }
  if (http80.ms === null && https443.ms === null) {
    return { moduleId: 'server', status: 'error', detail, summary: 'Port 80 & 443 sama-sama tidak merespon' };
  }
  return {
    moduleId: 'server',
    status: 'ok',
    detail,
    summary: `IP ${ip} • HTTPS ${https443.ms !== null ? `${https443.ms} ms` : 'gagal'} • blacklist bersih`,
  };
}
