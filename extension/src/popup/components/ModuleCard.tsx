import { useEffect, useRef, useState, type ReactNode } from 'react';
import { pagespeedKey } from '../../lib/pagespeed';
import { getBackendUrl } from '../../lib/backend';
import { checkDnsMulti } from '../../lib/dns-multi';
import {
  checkDnsPropagation,
  propagationKey,
  type DnsRecordType,
  type PropagationResult,
  type StoredPropagation,
} from '../../lib/dns-propagation';
import { lookupIp, type IpGeo } from '../../lib/ip-geo';
import { useStoredState } from '../../lib/hooks';
import { storageGet, storageSet } from '../../lib/storage';
import CardBoundary from './CardBoundary';
import Icon, { type IconName } from './Icon';
import { sslLabsAnalyze, type SslLabsStatus } from '../../modules/ssl';
import type {
  DnsDetail,
  DownDetail,
  EmailDetail,
  HttpDetail,
  ModuleResult,
  ModuleStatus,
  SafeBrowsingDetail,
  ServerDetail,
  Settings,
  SslDetail,
  WhoisDetail,
} from '../../types';

const STATUS_STYLE: Record<ModuleStatus, { label: string; cls: string }> = {
  running: { label: 'Memeriksa', cls: 'animate-pulse bg-slate-700/60 text-slate-300' },
  ok: { label: 'OK', cls: 'bg-emerald-500/15 text-emerald-400' },
  warn: { label: 'Perhatian', cls: 'bg-amber-500/15 text-amber-400' },
  error: { label: 'Masalah', cls: 'bg-rose-500/15 text-rose-400' },
};

interface Props {
  title: string;
  note?: string;
  tooltip?: string;
  result: ModuleResult;
  domain: string;
  sessionId: string;
  className?: string;
}

export default function ModuleCard({ title, note, tooltip, result, domain, sessionId, className = '' }: Props) {
  const s = STATUS_STYLE[result.status];
  return (
    <section className={`glass-card ${className}`}>
      <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <span className="panel-icon"><Icon name="scope" size={13} /></span>
        <h2 className="panel-title">{title}</h2>
        {tooltip && (
          <span title={tooltip} className="cursor-help text-[10px] leading-none text-slate-600 transition-colors hover:text-slate-400">
            ⓘ
          </span>
        )}
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold ${s.cls}`}>{s.label}</span>
      </header>
      <div className="space-y-2 px-3 py-2.5">
        <p
          className={`text-sm ${
            result.status === 'error' ? 'text-rose-300' : result.status === 'warn' ? 'text-amber-300' : 'text-slate-200'
          }`}
        >
          {result.summary}
        </p>
        {result.error && <p className="break-all text-xs text-slate-500">{result.error}</p>}
        <CardBoundary>{renderDetail(result, domain, sessionId)}</CardBoundary>
        {note && <p className="text-[10px] text-slate-600">{note}</p>}
      </div>
    </section>
  );
}

function renderDetail(result: ModuleResult, domain: string, sessionId: string): ReactNode {
  if (!result.detail) return null;
  switch (result.moduleId) {
    case 'dns':
      return <DnsView d={result.detail as DnsDetail} domain={domain} sessionId={sessionId} />;
    case 'email':
      return <EmailView d={result.detail as EmailDetail} />;
    case 'http':
      return <HttpView d={result.detail as HttpDetail} domain={domain} />;
    case 'ssl':
      return <SslView d={result.detail as SslDetail} domain={domain} />;
    case 'server':
      return <ServerView d={result.detail as ServerDetail} />;
    case 'safebrowsing':
      return <SafeBrowsingView d={result.detail as SafeBrowsingDetail} />;
    case 'downcheck':
      return <DownView d={result.detail as DownDetail} />;
  }
}

/** Format durasi detik jadi teks ringkas untuk ETA propagasi. */
function fmtDur(sec: number): string {
  if (sec < 90) return `${sec} detik`;
  if (sec < 5400) return `${Math.round(sec / 60)} menit`;
  return `${(sec / 3600).toFixed(1)} jam`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2 text-xs">
      <span className="w-28 shrink-0 font-semibold text-slate-500">{label}</span>
      <span className="min-w-0 break-words text-slate-200">{children}</span>
    </div>
  );
}

// ---------------- DNS ----------------

// Penjelasan awam untuk kode status EPP registry (klik-tahu-arti).
const STATUS_EXPLAIN: Record<string, string> = {
  clienthold: 'Domain ditahan registrar → DNS dimatikan (sering karena belum bayar / verifikasi)',
  serverhold: 'Domain ditahan registry → DNS dimatikan',
  pendingdelete: 'Domain dalam antrian penghapusan',
  redemptionperiod: 'Domain expired, dalam masa tebus (redemption)',
  clienttransferprohibited: 'Transfer antar-registrar dikunci (proteksi normal)',
  servertransferprohibited: 'Transfer dikunci di level registry',
  clientupdateprohibited: 'Perubahan data dikunci (proteksi normal)',
  clientdeleteprohibited: 'Penghapusan dikunci (proteksi normal)',
  serverrenewprohibited: 'Perpanjangan dikunci di level registry',
  autorenewperiod: 'Baru diperpanjang otomatis',
  inactive: 'Tidak ada nameserver terdaftar',
  ok: 'Normal',
  active: 'Aktif',
};

function explainStatus(s: string): string | undefined {
  return STATUS_EXPLAIN[s.toLowerCase().replace(/[^a-z]/g, '')];
}

// RDAP mengembalikan status ber-spasi ("client delete prohibited"); ubah ke
// token EPP camelCase ("clientDeleteProhibited") spt whois.com. Token EPP yg
// sudah rapi (+URL) tetap dipakai apa adanya.
function eppToken(s: string): string {
  const noUrl = s.replace(/\s*https?:\/\/\S+.*/i, '').trim();
  if (!/\s/.test(noUrl)) return noUrl;
  const w = noUrl.split(/\s+/);
  return w[0].toLowerCase() + w.slice(1).map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join('');
}

// Verdik status domain yang nyata (fokus permintaan user) — dari token EPP + masa expiry.
function whoisVerdict(w: WhoisDetail): { label: string; tone: 'ok' | 'warn' | 'bad' } {
  const status = (w.status ?? []).join(' ').toLowerCase();
  const days = w.daysToExpiry;
  if (/pendingdelete|redemption/.test(status)) return { label: 'Redemption / akan dihapus', tone: 'bad' };
  if (/hold/.test(status)) return { label: 'Ditahan (Hold)', tone: 'bad' };
  if (days !== undefined && days < 0) return { label: 'Expired', tone: 'bad' };
  if (/inactive/.test(status)) return { label: 'Inactive (tanpa NS)', tone: 'warn' };
  if (days !== undefined && days <= 30) return { label: `Segera expired · ${days} hari`, tone: 'warn' };
  return { label: 'Aktif', tone: 'ok' };
}

// Registrant contact dari WHOIS mentah (best-effort). Nilai TETAP ditampilkan
// apa adanya, termasuk proxy privasi (spt whois.com) — tidak disembunyikan.
// Ambil nilai baris "Key: Value" pertama yang cocok (case-insensitive, per-baris).
function grabWhois(raw: string, keys: string[]): string {
  for (const k of keys) {
    const m = new RegExp(`^[ \\t]*${k}[ \\t]*:[ \\t]*(.+)$`, 'im').exec(raw);
    const v = m?.[1]?.trim();
    if (v) return v;
  }
  return '';
}

interface WhoisContact {
  name: string;
  org: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  country: string;
}
interface WhoisContacts {
  registrarUrl: string;
  abuseEmail: string;
  abusePhone: string;
  registrant: WhoisContact;
  tech: WhoisContact;
  admin: WhoisContact;
}

const hasContact = (c?: WhoisContact | null): boolean =>
  !!c && !!(c.name || c.org || c.email || c.phone || c.city || c.state || c.country);

// Parse kontak lengkap dari WHOIS mentah (backend port-43) — selengkap whois.com:
// info registrar (URL/abuse), registrant, technical, admin. Mendukung format
// gTLD ("Registrant Name/Organization") maupun .au ("Registrant Contact Name" +
// baris "Registrant:" utk organisasi).
function parseWhoisContacts(raw?: string): WhoisContacts | null {
  if (!raw) return null;
  const g = (keys: string[]) => grabWhois(raw, keys);
  const contact = (name: string[], org: string[], email: string[], phone: string[], city: string[] = [], state: string[] = [], country: string[] = []): WhoisContact => ({
    name: g(name),
    org: g(org),
    email: g(email),
    phone: g(phone),
    city: g(city),
    state: g(state),
    country: g(country),
  });

  const registrant = contact(
    ['Registrant Contact Name', 'Registrant Name'],
    ['Registrant Organi[sz]ation', 'Registrant'], // .au: baris "Registrant:" = organisasi
    ['Registrant Contact Email', 'Registrant Email'],
    ['Registrant Contact Phone', 'Registrant Phone'],
    ['Registrant City'],
    ['Registrant State/?Province', 'Registrant State'],
    ['Registrant Country'],
  );
  const tech = contact(
    ['Tech Contact Name', 'Technical Contact Name', 'Tech Name'],
    ['Tech Organi[sz]ation', 'Technical Organi[sz]ation'],
    ['Tech Contact Email', 'Technical Contact Email', 'Tech Email'],
    ['Tech Contact Phone', 'Technical Contact Phone', 'Tech Phone'],
  );
  const admin = contact(
    ['Admin Contact Name', 'Administrative Contact Name', 'Admin Name'],
    ['Admin Organi[sz]ation', 'Administrative Organi[sz]ation'],
    ['Admin Contact Email', 'Administrative Contact Email', 'Admin Email'],
    ['Admin Contact Phone', 'Administrative Contact Phone', 'Admin Phone'],
  );
  return {
    registrarUrl: g(['Registrar URL', 'Registrar Web']),
    abuseEmail: g(['Registrar Abuse Contact Email', 'Abuse Contact Email', 'Abuse Email']),
    abusePhone: g(['Registrar Abuse Contact Phone', 'Abuse Contact Phone', 'Abuse Phone']),
    registrant,
    tech,
    admin,
  };
}

// Deteksi kontak = layanan proteksi privasi (biar diberi label, spt kenyataan).
const PRIVACY_RE = /redacted|privacy|not disclosed|data protected|gdpr|statutory|withheld|masked|whoisguard|contact privacy|perfect privacy|domains by proxy/i;
const isPrivacyProtected = (r: { name?: string; org?: string; email?: string } | null | undefined) =>
  !!r && PRIVACY_RE.test(`${r.name ?? ''} ${r.org ?? ''} ${r.email ?? ''}`);

const VERDICT_CLS = {
  ok: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300',
  warn: 'border-amber-500/30 bg-amber-500/12 text-amber-300',
  bad: 'border-rose-500/30 bg-rose-500/12 text-rose-300',
} as const;

function RegistrationBanner({ d }: { d: DnsDetail }) {
  const reg = d.registration;
  if (reg === 'available') {
    return (
      <div className="rounded-md border border-emerald-800 bg-emerald-950/40 p-2 leading-relaxed text-emerald-300">
        <b>Domain BELUM DIDAFTARKAN</b> — available untuk registrasi. Tidak ada pemilik terdaftar.
      </div>
    );
  }
  if (reg === 'registered-inactive') {
    return (
      <div className="rounded-md border border-amber-800 bg-amber-950/40 p-2 leading-relaxed text-amber-300">
        <b>Terdaftar tapi belum aktif</b> — domain punya pemilik, tapi belum ada record A/AAAA (belum diarahkan ke
        server hosting).
      </div>
    );
  }
  if (reg === 'hold') {
    return (
      <div className="rounded-md border border-rose-800 bg-rose-950/40 p-2 leading-relaxed text-rose-300">
        <b>Domain ditahan (hold)</b> — status registry menonaktifkan DNS. Cek pembayaran/verifikasi domain di
        registrar.
      </div>
    );
  }
  return null;
}


// Cek propagasi DNS multi-negara ala whatsmydns.net — terbuka default, SEMUA
// tipe record. Toolbar (host + tipe + nilai diharapkan) → baris per lokasi
// (bendera · lokasi/provider · nilai · centang/silang). A/AAAA lewat
// check-host.net (~20 negara); CNAME/MX/TXT/NS lewat multi-resolver DoH global.
const REC_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'] as const;
type RecType = (typeof REC_TYPES)[number];

function DnsPropagationChecker({ domain, d, sessionId }: { domain: string; d: DnsDetail; sessionId: string }) {
  const [host, setHost] = useState('');
  const [type, setType] = useState<RecType>('A');
  const [expected, setExpected] = useState('');
  const [showExpected, setShowExpected] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<PropagationResult | null>(null);
  const [error, setError] = useState('');

  // Input domain-penuh: kosong secara default; Cek pakai yang diketik, atau
  // domain hasil scan (ditampilkan sbg placeholder) bila dibiarkan kosong.
  const fqdn = host.trim() || domain;

  // Muat hasil propagasi tersimpan (per sesi+domain) saat popup dibuka lagi.
  useEffect(() => {
    let alive = true;
    setState('idle');
    setResult(null);
    void storageGet<StoredPropagation>(propagationKey(sessionId)).then((saved) => {
      if (!alive || !saved || saved.domain !== domain) return;
      setResult(saved.result);
      setType(saved.result.recordType as RecType);
      setState('done');
    });
    return () => {
      alive = false;
    };
  }, [sessionId, domain]);

  const run = async () => {
    setState('busy');
    setError('');
    setResult(null);
    const exp = expected
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      // Default nilai diharapkan = record hasil scan (tipe sama) bila kosong
      const fallback = (d.records ?? []).filter((r) => r.type === type).map((r) => r.data);
      const want = exp.length ? exp : fallback;
      // A/AAAA → check-host.net (20 negara nyata). Tipe lain → multi-resolver DoH.
      const res =
        type === 'A' || type === 'AAAA'
          ? await checkDnsPropagation(fqdn, want, type)
          : await checkDnsMulti(fqdn, type, want);
      setResult(res);
      setState('done');
      void storageSet(propagationKey(sessionId), { domain, result: res } satisfies StoredPropagation);
    } catch (e) {
      setError(String(e));
      setState('error');
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <Icon name="globe" size={13} className="text-slate-400" />
        <span className="text-[11px] font-semibold text-slate-300">Propagasi DNS Global</span>
        <span className="text-[10px] text-slate-500">cek dari banyak lokasi (ala whatsmydns)</span>
      </div>

      {/* Toolbar kueri — input domain penuh (kosong default) + tipe + Cek */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1.5">
        <input
          value={host}
          onChange={(e) => setHost(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run();
          }}
          placeholder={domain || 'namadomain.com'}
          spellCheck={false}
          className="min-w-0 flex-1 basis-40 rounded-xl bg-black/25 px-2.5 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as RecType)}
          className="shrink-0 cursor-pointer rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2 text-xs font-medium text-slate-200 outline-none"
        >
          {REC_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <button
          onClick={() => setShowExpected((s) => !s)}
          title="Nilai yang diharapkan"
          className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl border ${
            showExpected || expected
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
              : 'border-white/[0.06] bg-black/25 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Icon name="settings" size={15} />
        </button>
        <button
          onClick={() => void run()}
          disabled={state === 'busy'}
          className="btn-primary inline-flex shrink-0 items-center gap-1.5"
        >
          <Icon name="magnifier" size={13} />
          {state === 'busy' ? 'Cek…' : 'Cek'}
        </button>
      </div>

      {showExpected && (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2">
          <span className="shrink-0 text-[11px] text-slate-400">Nilai diharapkan:</span>
          <input
            value={expected}
            onChange={(e) => setExpected(e.target.value)}
            placeholder="mis. 1.2.3.4 / target.example.com (kosong = ikuti hasil scan)"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-slate-100 outline-none placeholder:text-slate-600"
          />
        </div>
      )}

      {state === 'error' && <p className="text-[11px] text-rose-400">Gagal: {error}</p>}

      {state === 'done' && result && result.total === 0 && (
        <p className="rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2 text-[11px] text-slate-500">
          Tidak ada resolver yang menjawab {type} untuk {fqdn} — kemungkinan record kosong, atau (di mode preview)
          resolver diblokir CORS. Coba di extension terpasang.
        </p>
      )}

      {/* Baris propagasi per lokasi (semua tipe record) */}
      {state === 'done' && result && result.total > 0 && (
        <>
          <div className="flex items-center justify-between px-0.5 text-[11px]">
            <span>
              <b className={result.propagated === result.total ? 'text-emerald-400' : 'text-amber-400'}>
                {result.propagated}/{result.total}
              </b>{' '}
              <span className="text-slate-400">lokasi cocok</span>
            </span>
            <span className="font-mono text-[10px] text-slate-500">{result.recordType} · {fqdn}</span>
          </div>
          <div className="max-h-[340px] overflow-y-auto rounded-2xl border border-white/[0.06] divide-y divide-white/[0.05]">
            {result.nodes.map((n, i) => (
              <div key={i} className="flex items-center gap-2.5 px-3 py-2 hover:bg-white/[0.02]">
                <span className="text-[15px] leading-none">{n.flag}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] text-slate-200">
                    {n.city ? `${n.city}, ` : ''}
                    {n.country}
                  </p>
                  {n.provider && <p className="truncate text-[10px] text-slate-500">{n.provider}</p>}
                </div>
                <div className="max-w-[58%] shrink-0 break-all text-right font-mono text-[11px] leading-tight text-sky-300">
                  {n.ips.length ? (
                    n.ips.map((ip) => <div key={ip}>{ip}</div>)
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </div>
                <Icon
                  name={n.matches ? 'check' : 'xmark'}
                  size={16}
                  className={`shrink-0 ${n.matches ? 'text-emerald-400' : 'text-rose-400'}`}
                />
              </div>
            ))}
          </div>
          <p className="px-0.5 text-[10px] leading-relaxed text-slate-500">
            Silang = jawaban beda dari nilai diharapkan (belum propagasi, atau wajar bila pakai CDN/GeoDNS). Sumber:{' '}
            {result.source}.
          </p>
        </>
      )}

      {/* Referensi eksternal */}
      <div className="flex flex-wrap gap-2 px-0.5">
        <a href={`https://www.whatsmydns.net/#${type}/${fqdn}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 hover:text-sky-300">
          whatsmydns <Icon name="arrowUpRight" size={10} />
        </a>
        <a href={`https://dnschecker.org/#${type}/${fqdn}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 hover:text-sky-300">
          dnschecker <Icon name="arrowUpRight" size={10} />
        </a>
      </div>
    </div>
  );
}

// Detail IP (lokasi, ISP, ASN, geo) ala whatismyipaddress.com — via ipwho.is.
function IpChecker({ defaultIp }: { defaultIp: string }) {
  const [ip, setIp] = useState(defaultIp);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [geo, setGeo] = useState<IpGeo | null>(null);
  const [error, setError] = useState('');

  const run = async () => {
    if (!ip.trim()) return;
    setState('busy');
    setError('');
    setGeo(null);
    try {
      setGeo(await lookupIp(ip));
      setState('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <Icon name="pin" size={13} className="text-slate-400" />
        <span className="text-[11px] font-semibold text-slate-300">IP Checker</span>
        <span className="text-[10px] text-slate-500">lokasi &amp; ISP</span>
      </div>

      <div className="flex items-center gap-1.5 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1.5">
        <input
          value={ip}
          onChange={(e) => setIp(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run();
          }}
          placeholder="mis. 8.8.8.8"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-xl bg-black/25 px-2.5 py-2 font-mono text-xs text-slate-100 outline-none placeholder:text-slate-600"
        />
        <button onClick={() => void run()} disabled={state === 'busy'} className="btn-primary inline-flex items-center gap-1.5">
          <Icon name="magnifier" size={13} />
          {state === 'busy' ? 'Cek…' : 'Cek IP'}
        </button>
      </div>

      {state === 'error' && <p className="text-[11px] text-rose-400">{error}</p>}

      {state === 'done' && geo && (
        <div className="space-y-2 glass-inset p-3">
          <div className="flex items-start gap-2.5">
            <span className="text-2xl leading-none">{geo.flag || '🌐'}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-100">
                {[geo.city, geo.region, geo.country].filter(Boolean).join(', ') || 'Lokasi tidak diketahui'}
              </p>
              <p className="font-mono text-[11px] text-sky-300">{geo.ip}</p>
            </div>
            {geo.type && (
              <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                {geo.type}
              </span>
            )}
          </div>

          {/* Peta OSM (keyless, sesuai koordinat akurat) */}
          {geo.lat !== null && geo.lon !== null && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${geo.lat}&mlon=${geo.lon}#map=12/${geo.lat}/${geo.lon}`}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-xl border border-white/[0.08]"
              title="Buka peta lebih besar"
            >
              <iframe
                title="Peta lokasi IP"
                loading="lazy"
                className="pointer-events-none block h-32 w-full"
                src={`https://www.openstreetmap.org/export/embed.html?bbox=${geo.lon - 0.08}%2C${geo.lat - 0.06}%2C${geo.lon + 0.08}%2C${geo.lat + 0.06}&layer=mapnik&marker=${geo.lat}%2C${geo.lon}`}
              />
            </a>
          )}

          <div className="space-y-1 border-t border-white/[0.05] pt-2">
            {geo.hostname && (
              <Row label="Hostname">
                <span className="break-all font-mono text-[11px]">{geo.hostname}</span>
              </Row>
            )}
            {geo.isp && (
              <Row label="ISP">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="building" size={12} className="text-slate-500" />
                  {geo.isp}
                </span>
              </Row>
            )}
            {geo.org && geo.org !== geo.isp && <Row label="Organisasi">{geo.org}</Row>}
            {geo.asn && (
              <Row label="ASN">
                <span className="font-mono">{geo.asn}</span>
                {geo.domain ? <span className="text-slate-500"> · {geo.domain}</span> : null}
              </Row>
            )}
            {geo.postal && <Row label="Kode pos">{geo.postal}</Row>}
            {geo.timezone && (
              <Row label="Zona waktu">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="clock" size={12} className="text-slate-500" />
                  {geo.timezone}
                </span>
              </Row>
            )}
            {geo.lat !== null && geo.lon !== null && (
              <Row label="Koordinat">
                <span className="font-mono">
                  {geo.lat.toFixed(4)}, {geo.lon.toFixed(4)}
                </span>
                <a
                  href={`https://www.google.com/maps?q=${geo.lat},${geo.lon}`}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-2 inline-flex items-center gap-0.5 text-sky-400 hover:text-sky-300"
                >
                  Lihat di peta <Icon name="arrowUpRight" size={10} />
                </a>
              </Row>
            )}
          </div>
          {geo.source && <p className="px-0.5 text-[10px] text-slate-600">sumber: {geo.source}</p>}
        </div>
      )}

      {state === 'idle' && (
        <p className="px-0.5 text-[10px] leading-relaxed text-slate-500">
          Masukkan IP untuk melihat lokasi, ISP/provider, ASN, dan zona waktu. Prefill = IP server situs ini.
        </p>
      )}
    </div>
  );
}

// Raw WHOIS rapi & terbaca manusia: tiap baris "Key: Value" → label redup +
// nilai terang; baris tanpa key (disclaimer registry) diberi warna redup; baris
// kosong jadi jarak. Header seksi (=== ... ===) dibedakan.
function RawWhoisView({ raw }: { raw: string }) {
  const lines = raw.replace(/\r/g, '').split('\n');
  return (
    <div className="mt-1.5 max-h-64 space-y-px overflow-auto rounded-lg border border-white/[0.06] bg-black/30 p-3 font-mono text-[11px] leading-relaxed">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-2" aria-hidden />;
        const sec = /^[<>=%#*~-]{2,}.*$|^={3}.+={0,}$/.test(line.trim());
        if (sec) {
          return (
            <div key={i} className="mt-1 break-words font-semibold text-slate-400">
              {line.replace(/[<>=%#*~-]{2,}/g, '').trim()}
            </div>
          );
        }
        const m = /^([A-Za-z][\w .&/()'-]*?):\s+(.+)$/.exec(line);
        if (m) {
          return (
            <div key={i} className="break-words">
              <span className="text-slate-500">{m[1]}: </span>
              <span className="text-slate-100">{m[2]}</span>
            </div>
          );
        }
        return (
          <div key={i} className="break-words text-slate-500">
            {line}
          </div>
        );
      })}
    </div>
  );
}

// Seksi WHOIS yang bisa dibuka (ikon + judul) — konsisten spt whois.com.
function WhoisSection({ icon, title, defaultOpen, children }: { icon: IconName; title: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="border-t border-white/[0.05] pt-2">
      <summary className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] font-semibold text-slate-300 marker:content-none hover:text-slate-100">
        <Icon name={icon} size={13} className="text-slate-500" />
        {title}
      </summary>
      <div className="mt-1.5 space-y-1">{children}</div>
    </details>
  );
}

// Baris-baris satu kontak (registrant/technical/admin) — nilai proxy privasi
// tetap ditampilkan apa adanya + badge (Option B, spt whois.com).
function ContactRows({ c }: { c: WhoisContact }) {
  return (
    <>
      {isPrivacyProtected(c) && (
        <span className="mb-1 inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
          <Icon name="lock" size={10} /> Dilindungi layanan privasi
        </span>
      )}
      {c.name && <Row label="Nama">{c.name}</Row>}
      {c.org && <Row label="Organisasi">{c.org}</Row>}
      {c.email && <Row label="Email">{c.email}</Row>}
      {c.phone && <Row label="Telepon">{c.phone}</Row>}
      {c.city && <Row label="Kota">{c.city}</Row>}
      {c.state && <Row label="Provinsi">{c.state}</Row>}
      {c.country && <Row label="Negara">{c.country}</Row>}
    </>
  );
}

// Kartu WHOIS detail: verdik status (fokus), field default lengkap, nameserver
// vertikal (label ke tengah), status token + arti, expand Registrar/Registrant/
// Technical/Admin & Raw — selengkap whois.com.
function WhoisCard({ w }: { w: WhoisDetail }) {
  const verdict = whoisVerdict(w);
  const ns = w.nameservers ?? [];
  // Kontak lengkap dari WHOIS mentah (backend port-43) — selengkap whois.com
  const c = parseWhoisContacts(w.raw);
  // Registrant: RDAP terstruktur diutamakan, dilengkapi hasil parse raw
  const registrant: WhoisContact = {
    name: w.registrant?.name || c?.registrant.name || '',
    org: w.registrant?.org || c?.registrant.org || '',
    email: w.registrant?.email || c?.registrant.email || '',
    phone: c?.registrant.phone || '',
    city: w.registrant?.city || c?.registrant.city || '',
    state: w.registrant?.state || c?.registrant.state || '',
    country: w.registrant?.country || c?.registrant.country || '',
  };
  const tech = c?.tech;
  const admin = c?.admin;
  const hasRegInfo = !!(c && (c.registrarUrl || c.abuseEmail || c.abusePhone));
  const expTone =
    w.daysToExpiry !== undefined && w.daysToExpiry <= 30
      ? 'text-rose-300'
      : w.daysToExpiry !== undefined && w.daysToExpiry <= 90
        ? 'text-amber-300'
        : 'text-slate-200';

  return (
    <div className="space-y-2.5 glass-inset p-3">
      {/* Header + verdik status */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <Icon name="doc" size={12} /> WHOIS
          <span className="text-[10px] font-normal normal-case text-slate-600">
            {w.source ?? 'RDAP'}
            {w.whoisServer ? ` · ${w.whoisServer}` : ''}
          </span>
        </span>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${VERDICT_CLS[verdict.tone]}`}>
          {verdict.label}
        </span>
      </div>

      <div className="space-y-1.5">
        {w.registrar && (
          <Row label="Registrar">
            <span className="inline-flex items-center gap-1.5">
              <Icon name="building" size={12} className="text-slate-500" />
              {w.registrar}
            </span>
          </Row>
        )}
        {w.createdAt && <Row label="Terdaftar sejak">{fmtDate(w.createdAt)}</Row>}
        {w.expiresAt && (
          <Row label="Expired domain">
            <span className={`font-medium ${expTone}`}>
              {fmtDate(w.expiresAt)}
              {w.daysToExpiry !== undefined && (
                <span className="text-slate-500"> · {w.daysToExpiry < 0 ? `lewat ${-w.daysToExpiry} hari` : `${w.daysToExpiry} hari lagi`}</span>
              )}
            </span>
          </Row>
        )}

        {/* Nameserver vertikal — label ke tengah bila >1 */}
        {ns.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 self-center font-semibold text-slate-500">Nameserver</span>
            <div className="min-w-0 flex-1 space-y-0.5">
              {ns.map((n) => (
                <p key={n} className="break-all font-mono text-[11px] text-slate-200">
                  {n}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Status token + arti (informasi status nyata) */}
        {!!w.status?.length && (
          <div className="flex gap-2 text-xs">
            <span className="w-28 shrink-0 self-center font-semibold text-slate-500">Status</span>
            <div className="min-w-0 flex-1 space-y-1">
              {w.status.map((s) => {
                const token = eppToken(s);
                const explain = explainStatus(s);
                const bad = /hold|pendingdelete|redemption|inactive/i.test(s);
                return (
                  <div key={s} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none ${
                        bad ? 'border-rose-500/30 bg-rose-500/10 text-rose-300' : 'border-white/[0.08] bg-white/[0.04] text-slate-300'
                      }`}
                    >
                      {token}
                    </span>
                    {explain && <span className="min-w-0 text-[10px] leading-snug text-slate-500">{explain}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Expand: Info Registrar (URL + abuse) — spt whois.com */}
      {hasRegInfo && (
        <WhoisSection icon="building" title="Info Registrar">
          {w.registrar && <Row label="Registrar">{w.registrar}</Row>}
          {c!.registrarUrl && (
            <Row label="URL">
              <span className="break-all">{c!.registrarUrl}</span>
            </Row>
          )}
          {c!.abuseEmail && (
            <Row label="Email abuse">
              <span className="break-all">{c!.abuseEmail}</span>
            </Row>
          )}
          {c!.abusePhone && <Row label="Telepon abuse">{c!.abusePhone}</Row>}
        </WhoisSection>
      )}

      {/* Expand: Registrant Contact (terbuka default — data paling penting) */}
      <WhoisSection icon="person" title="Registrant Contact" defaultOpen>
        {hasContact(registrant) ? (
          <ContactRows c={registrant} />
        ) : (
          <p className="text-[10px] leading-relaxed text-slate-500">
            Registry TLD ini tidak menyediakan data registrant di WHOIS/RDAP (mis. .com tanpa backend WHOIS aktif).
            Aktifkan backend di Tools → Settings untuk WHOIS registrar penuh.
          </p>
        )}
      </WhoisSection>

      {/* Expand: Technical Contact */}
      {hasContact(tech) && (
        <WhoisSection icon="personGear" title="Technical Contact">
          <ContactRows c={tech!} />
        </WhoisSection>
      )}

      {/* Expand: Admin Contact */}
      {hasContact(admin) && (
        <WhoisSection icon="person" title="Admin Contact">
          <ContactRows c={admin!} />
        </WhoisSection>
      )}

      {/* Expand: Raw WHOIS Data */}
      {w.raw && (
        <WhoisSection icon="code" title="Raw WHOIS Data">
          <RawWhoisView raw={w.raw} />
        </WhoisSection>
      )}
    </div>
  );
}

const DNS_SUB = ['records', 'whois', 'propagation', 'ip'] as const;
type DnsSubTab = (typeof DNS_SUB)[number];

function DnsView({ d, domain, sessionId }: { d: DnsDetail; domain: string; sessionId: string }) {
  const [storedSubTab, setSubTab, subTabLoaded] = useStoredState<DnsSubTab>('ui:dns-sub-tab', 'records');
  const [copied, setCopied] = useState(false);
  const subTab = DNS_SUB.includes(storedSubTab) ? storedSubTab : 'records';

  if (!subTabLoaded) return null;

  const copySummary = () => {
    let text = `=== DNS & WHOIS SUMMARY FOR: ${domain} ===\n`;
    if (d.whois && d.whois.registered !== false) {
      text += `Registrar: ${d.whois.registrar ?? '-'}\n`;
      if (d.whois.createdAt) text += `Registered Since: ${fmtDate(d.whois.createdAt)}\n`;
      if (d.whois.expiresAt) {
        const days = d.whois.daysToExpiry !== undefined ? `${d.whois.daysToExpiry} days remaining` : '';
        text += `Expiry Date: ${fmtDate(d.whois.expiresAt)} (${days})\n`;
      }
      if (d.whois.nameservers) text += `Nameservers: ${d.whois.nameservers.join(', ')}\n`;
      if (d.whois.status) text += `Registry Status: ${d.whois.status.join(', ')}\n`;
    }
    if (d.records && d.records.length > 0) {
      text += `\nDNS Records:\n`;
      d.records.forEach((r) => {
        text += `- ${r.type}: ${r.data} (TTL ${r.ttl})\n`;
      });
    }
    if (d.cloudflare) text += `\nCDN: Cloudflare Detected\n`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const SUB_LABELS: Record<DnsSubTab, string> = {
    records: 'Records',
    whois: 'WHOIS',
    propagation: 'Propagasi',
    ip: 'IP Checker',
  };

  return (
    <div className="space-y-2 text-xs">
      {/* Mini-tab bar */}
      <nav className="flex gap-1 border-b border-white/[0.06] pb-1.5">
        {DNS_SUB.map((st) => (
          <button
            key={st}
            onClick={() => setSubTab(st)}
            className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
              subTab === st
                ? 'border border-white/[0.12] bg-white/[0.1] text-white'
                : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
            }`}
          >
            {SUB_LABELS[st]}
          </button>
        ))}
        <button
          onClick={copySummary}
          title="Salin ringkasan DNS & WHOIS"
          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-300 outline-none hover:border-sky-600/50 hover:text-sky-300"
        >
          <Icon name={copied ? 'check' : 'copy'} size={11} />
          {copied ? 'Disalin' : 'Salin'}
        </button>
      </nav>

      {/* Tab content */}
      <div className="min-h-[60px]">
        {subTab === 'records' && (
          <div className="space-y-2">
            <RegistrationBanner d={d} />
            {(d.records?.length ?? 0) > 0 && (
              <table className="w-full text-left">
                <tbody>
                  {(d.records ?? []).map((r, i) => (
                    <tr key={i} className="border-t border-white/[0.06] first:border-t-0">
                      <td className="w-14 py-1 pr-2 font-semibold text-slate-400">{r.type}</td>
                      <td className="break-all py-1 pr-2 font-mono text-slate-200">{r.data}</td>
                      <td className="w-24 py-1 text-right text-slate-500">TTL {r.ttl}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {d.propagation && (
              <Row label="Propagasi">
                {d.propagation.consistent ? (
                  <span className="text-emerald-400">Konsisten — Google &amp; Cloudflare menjawab sama</span>
                ) : (
                  <span className="text-amber-400">
                    Beda — Google: [{d.propagation.google.join(', ') || 'kosong'}] vs Cloudflare: [
                    {d.propagation.cloudflare.join(', ') || 'kosong'}]
                  </span>
                )}
              </Row>
            )}
            {d.minTtl !== null && <Row label="TTL A record">{d.minTtl} detik</Row>}
            {d.minTtl !== null && (
              <Row label="Propagasi ETA">
                {d.propagation && !d.propagation.consistent ? (
                  <span className="text-amber-400">belum konsisten — cek ulang ±{fmtDur(d.minTtl)} lagi (sesuai TTL)</span>
                ) : (
                  <span className="text-slate-400">
                    perubahan DNS berikutnya tersebar penuh ≤ {fmtDur(d.minTtl)} setelah update (TTL saat ini)
                  </span>
                )}
              </Row>
            )}
            {d.cloudflare && (
              <Row label="CDN">
                <span className="text-sky-400">Terdeteksi Cloudflare</span>
              </Row>
            )}

            {/* Tautan Pintas Alat Eksternal */}
            <div className="flex flex-wrap gap-1 pt-2 border-t border-white/[0.06] mt-2">
              <span className="text-[10px] text-slate-500 w-full mb-0.5">Analisis Eksternal:</span>
              <a
                href={`https://intodns.com/${domain}`}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-white/[0.06] px-2 py-0.5 text-[10px] text-slate-400 hover:text-sky-300 hover:border-sky-600/50 transition-colors"
              >
                intoDNS ↗
              </a>
              <a
                href={`https://mxtoolbox.com/SuperTool.aspx?action=mx%3a${domain}`}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-white/[0.06] px-2 py-0.5 text-[10px] text-slate-400 hover:text-sky-300 hover:border-sky-600/50 transition-colors"
              >
                MXToolbox ↗
              </a>
              <a
                href={`https://securitytrails.com/domain/${domain}/dns`}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-white/[0.06] px-2 py-0.5 text-[10px] text-slate-400 hover:text-sky-300 hover:border-sky-600/50 transition-colors"
              >
                SecurityTrails ↗
              </a>
              <a
                href={`https://dnsviz.net/d/${domain}/dnssec/`}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-white/[0.06] px-2 py-0.5 text-[10px] text-slate-400 hover:text-sky-300 hover:border-sky-600/50 transition-colors"
              >
                DNSViz ↗
              </a>
            </div>
          </div>
        )}

        {subTab === 'whois' && (
          d.whois && d.whois.registered !== false ? (
            <WhoisCard w={d.whois} />
          ) : d.whoisError ? (
            <Row label="WHOIS">
              <span className="text-slate-500">gagal: {d.whoisError}</span>
            </Row>
          ) : (
            <p className="py-4 text-center text-[11px] text-slate-500">WHOIS tidak tersedia untuk domain ini</p>
          )
        )}

        {subTab === 'propagation' && (
          <DnsPropagationChecker domain={domain} d={d} sessionId={sessionId} />
        )}

        {subTab === 'ip' && (
          <IpChecker defaultIp={d.records.find((r) => r.type === 'A')?.data ?? ''} />
        )}
      </div>
    </div>
  );
}

function fmtDate(iso: string): string {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? iso : new Date(iso).toLocaleDateString('id-ID');
}


// ---------------- HTTP ----------------

const presence = (v: boolean | null) => (v === null ? 'tidak bisa dicek' : v ? 'ada' : 'tidak ada');

// Baris hasil cek port via backend (Fase 3)
function PortRows({ ports }: { ports?: import('../../types').PortStatus[] }) {
  if (!ports || ports.length === 0) return null;
  return (
    <>
      {ports.map((p) => (
        <Row key={p.port} label={p.label}>
          {p.result === null ? (
            <span className="text-slate-500">backend belum diset</span>
          ) : p.result.open ? (
            <span className="text-emerald-400">terbuka • {p.result.latency_ms} ms</span>
          ) : (
            <span className="text-amber-400">tertutup/gagal{p.result.error ? ` — ${p.result.error}` : ''}</span>
          )}
        </Row>
      ))}
    </>
  );
}

// Arti status error yang sering ditemui teknisi hosting (Cloudflare 52x, LiteSpeed 508, dst).
const STATUS_MEANING: Record<number, string> = {
  403: 'Forbidden — sering: mod_security kena, IP diblokir, atau permission file salah.',
  406: 'Not Acceptable — hampir selalu mod_security memblokir request. Cek/whitelist rule.',
  500: 'Internal Server Error — cek error log (cPanel → Errors), .htaccess, versi PHP.',
  502: 'Bad Gateway — proxy/LiteSpeed tak dapat respons dari backend (PHP mati/crash).',
  503: 'Service Unavailable — server sibuk, maintenance, atau limit proses.',
  508: 'Resource Limit Is Reached — akun kena limit LVE (CPU/RAM/proses). Cek Resource Usage di cPanel.',
  509: 'Bandwidth Limit Exceeded — kuota bandwidth akun habis.',
  520: 'Cloudflare: origin balas respons tak terduga — cek error log origin.',
  521: 'Cloudflare: web server origin DOWN / menolak koneksi (port 443 origin mati / IP CF diblokir firewall).',
  522: 'Cloudflare: connection timed out — origin overload atau firewall drop (cek load server).',
  523: 'Cloudflare: origin unreachable — IP origin di DNS Cloudflare salah.',
  524: 'Cloudflare: timeout — origin merespon > 100 detik (proses berat/hang).',
  525: 'Cloudflare: SSL handshake gagal di origin — cert origin rusak/tak ada (mode Full).',
  526: 'Cloudflare: cert origin INVALID — mode Full (strict) tapi cert origin self-signed/expired.',
  530: 'Cloudflare: origin DNS error / situs frozen — cek error 1xxx di body.',
};

function httpVerdict(d: HttpDetail): { label: string; tone: 'ok' | 'warn' | 'bad' } {
  if (d.trace?.loop) return { label: 'Redirect loop', tone: 'bad' };
  if (d.status >= 500) return { label: `HTTP ${d.status}`, tone: 'bad' };
  if (d.status >= 400) return { label: `HTTP ${d.status}`, tone: 'warn' };
  if (d.pageSignature) return { label: 'Halaman khusus', tone: 'warn' };
  return { label: `HTTP ${d.status}`, tone: 'ok' };
}

function HttpView({ d, domain }: { d: HttpDetail; domain: string }) {
  const verdict = httpVerdict(d);
  const meaning = STATUS_MEANING[d.status];
  const hops = d.trace?.hops ?? [];
  const secOk = (d.securityHeaders ?? []).filter((h) => h.value).length;
  const kb = d.bodyBytes != null ? (d.bodyBytes / 1024).toFixed(d.bodyBytes > 102400 ? 0 : 1) : null;

  return (
    <div className="space-y-2.5 glass-inset p-3 text-xs">
      {/* Header + verdict */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <Icon name="globe" size={12} /> HTTP
          <span className="text-[10px] font-normal normal-case text-slate-600">{d.timeMs} ms</span>
        </span>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${VERDICT_CLS[verdict.tone]}`}>
          {verdict.label}
        </span>
      </div>

      {/* Arti error + halaman khusus — insight paling actionable, taruh atas */}
      {meaning && (
        <p className="rounded-md border border-amber-800 bg-amber-950/40 p-2 leading-relaxed text-amber-300">{meaning}</p>
      )}
      {d.pageSignature && (
        <p className="rounded-md border border-rose-900 bg-rose-950/40 p-2 leading-relaxed text-rose-300">{d.pageSignature}</p>
      )}
      {d.trace?.loop && (
        <p className="rounded-md border border-rose-900 bg-rose-950/40 p-2 leading-relaxed text-rose-300">
          <b>Redirect LOOP</b> — rantai redirect kembali ke URL sebelumnya. Penyebab klasik: force-HTTPS di
          .htaccess + Cloudflare SSL mode <b>Flexible</b>, atau aturan www yang saling lempar.
        </p>
      )}

      <div className="space-y-1.5">
        {/* Redirect chain hop-per-hop */}
        {hops.length > 1 ? (
          <div className="flex gap-2">
            <span className="w-28 shrink-0 self-center font-semibold text-slate-500">Redirect chain</span>
            <div className="min-w-0 flex-1 space-y-0.5">
              {hops.map((h, i) => (
                <p key={i} className="flex items-center gap-1.5 font-mono text-[11px]">
                  <span
                    className={`shrink-0 rounded border px-1 py-px text-[10px] leading-none ${
                      h.status >= 400
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                        : h.status >= 300
                          ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    }`}
                  >
                    {h.status}
                  </span>
                  <span className="min-w-0 break-all text-slate-300">{h.url}</span>
                </p>
              ))}
            </div>
          </div>
        ) : (
          d.redirected && (
            <Row label="Redirect ke">
              <span className="break-all font-mono">{d.finalUrl}</span>
            </Row>
          )
        )}

        {/* Technology checker — chip per teknologi, urut kategori */}
        {d.technologies && d.technologies.length > 0 ? (
          <div className="flex gap-2">
            <span className="w-28 shrink-0 self-center font-semibold text-slate-500">Teknologi</span>
            <div className="flex min-w-0 flex-1 flex-wrap gap-1">
              {d.technologies.map((tech) => (
                <span
                  key={tech.name}
                  title={tech.category}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] leading-none"
                >
                  <span className="text-slate-200">{tech.name}</span>
                  {tech.version && <span className="font-mono text-slate-500">{tech.version}</span>}
                </span>
              ))}
              {d.wpTheme && (
                <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] leading-none">
                  <span className="text-slate-500">tema:</span>
                  <span className="text-slate-200">{d.wpTheme}</span>
                </span>
              )}
            </div>
          </div>
        ) : (
          d.cms && (
            <Row label="CMS">
              {d.cms}
              {d.cmsVersion ? ` ${d.cmsVersion}` : ''}
              {d.wpTheme ? <span className="text-slate-500"> · tema: {d.wpTheme}</span> : null}
            </Row>
          )
        )}
        {d.mixedContentCount != null && d.mixedContentCount > 0 && (
          <Row label="Mixed content">
            <span className="text-amber-400">{d.mixedContentCount} resource http:// di halaman HTTPS</span>
          </Row>
        )}

        {/* Kompresi & cache */}
        <Row label="Kompresi">
          {d.contentEncoding ? (
            <span className="text-emerald-300">{d.contentEncoding}</span>
          ) : (
            <span className="text-amber-400">tidak aktif (gzip/brotli off)</span>
          )}
          {kb && <span className="text-slate-500"> · {kb} KB</span>}
        </Row>
        {d.cacheControl && (
          <Row label="Cache-Control">
            <span className="break-all font-mono text-[11px]">{d.cacheControl}</span>
          </Row>
        )}

        {/* Security headers pass/fail */}
        {!!d.securityHeaders?.length && (
          <div className="flex gap-2">
            <span className="w-28 shrink-0 self-center font-semibold text-slate-500">
              Security header
              <span className="block text-[10px] font-normal text-slate-600">
                {secOk}/{d.securityHeaders.length} aktif
              </span>
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              {d.securityHeaders.map((h) => (
                <p key={h.name} className="flex items-center gap-1.5 text-[11px]">
                  <Icon
                    name={h.value ? 'check' : 'xmark'}
                    size={11}
                    className={h.value ? 'shrink-0 text-emerald-400' : 'shrink-0 text-slate-600'}
                  />
                  <span className={`font-mono ${h.value ? 'text-slate-300' : 'text-slate-500'}`}>{h.name}</span>
                </p>
              ))}
            </div>
          </div>
        )}

        <Row label="robots.txt">{presence(d.robotsTxt)}</Row>
        <Row label="sitemap.xml">{presence(d.sitemap)}</Row>
      </div>

      {/* Header lain — pindah ke expand biar kartu tak penuh */}
      {Object.keys(d.headers).length > 0 && (
        <details className="border-t border-white/[0.05] pt-2">
          <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-400 hover:text-slate-200">
            Response headers ({Object.keys(d.headers).length})
          </summary>
          <div className="mt-1.5 space-y-1">
            {Object.entries(d.headers).map(([k, v]) => (
              <Row key={k} label={k}>
                <span className="break-all font-mono">{v}</span>
              </Row>
            ))}
          </div>
        </details>
      )}

      <PageSpeedPanel domain={domain} />
    </div>
  );
}

// Fitur #12 — site speed snapshot via PageSpeed Insights (manual trigger, lambat).

// Google-style device SVG icons (mirip PageSpeed Insights asli)
const MobileIcon = ({ active }: { active?: boolean }) => (
  <svg width="14" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#1a73e8' : '#9aa0a6'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
    <line x1="12" y1="18" x2="12" y2="18" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

const DesktopIcon = ({ active }: { active?: boolean }) => (
  <svg width="18" height="16" viewBox="0 0 24 24" fill="none" stroke={active ? '#1a73e8' : '#9aa0a6'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
);

function ScoreGauge({ label, score }: { label: string; score: number | null }) {
  if (score === null) return null;
  const colorClass = score >= 90 
    ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' 
    : score >= 50 
      ? 'text-amber-400 border-amber-500/30 bg-amber-500/10' 
      : 'text-rose-400 border-rose-500/30 bg-rose-500/10';
  
  return (
    <div className="flex flex-col items-center gap-1 flex-1 min-w-[64px]">
      <div className={`flex h-11 w-11 items-center justify-center rounded-full border-2 font-bold text-xs ${colorClass}`}>
        {score}
      </div>
      <span className="text-[10px] font-medium text-slate-400 text-center leading-tight">{label}</span>
    </div>
  );
}

const inExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

function PageSpeedPanel({ domain }: { domain: string }) {
  const [storedActiveTab, setActiveTab, activeTabLoaded] = useStoredState<'mobile' | 'desktop'>('ui:pagespeed-strategy', 'mobile');
  const activeTab = storedActiveTab === 'desktop' ? 'desktop' : 'mobile';
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [scores, setScores] = useState<{
    performance: number | null;
    accessibility: number | null;
    bestPractices: number | null;
    seo: number | null;
  }>({ performance: null, accessibility: null, bestPractices: null, seo: null });
  const [metrics, setMetrics] = useState<{ label: string; value: string }[]>([]);
  const [error, setError] = useState('');

  const abortControllerRef = useRef<AbortController | null>(null);
  const storageKey = pagespeedKey(domain, activeTab);

  // Sinkronkan state dari storage local
  useEffect(() => {
    let alive = true;
    void storageGet<any>(storageKey).then((val) => {
      if (!alive) return;
      if (val) {
        setState(val.state);
        setScores(val.scores);
        setMetrics(val.metrics);
        setError(val.error || '');
      } else {
        setState('idle');
        setScores({ performance: null, accessibility: null, bestPractices: null, seo: null });
        setMetrics([]);
        setError('');
      }
    });
    return () => {
      alive = false;
    };
  }, [storageKey]);

  // Pantau perubahan dari background worker
  useEffect(() => {
    if (!inExtension) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName === 'local' && changes[storageKey]) {
        const newVal = changes[storageKey].newValue;
        if (newVal) {
          setState(newVal.state);
          setScores(newVal.scores);
          setMetrics(newVal.metrics);
          setError(newVal.error || '');
        } else {
          setState('idle');
          setScores({ performance: null, accessibility: null, bestPractices: null, seo: null });
          setMetrics([]);
          setError('');
        }
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [storageKey]);

  // Bersihkan request inline (dev mode) jika unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const run = async (strat: 'mobile' | 'desktop') => {
    setActiveTab(strat);
    const targetKey = pagespeedKey(domain, strat);

    setState('busy');
    setError('');
    setScores({ performance: null, accessibility: null, bestPractices: null, seo: null });
    setMetrics([]);

    // Kirim langsung sebelum popup sempat ditutup. Background worker memiliki
    // lifecycle request dan menulis status busy/final ke storage.
    if (inExtension) {
      void chrome.runtime.sendMessage({ type: 'start-pagespeed-scan', domain, strategy: strat });
      return;
    }

    // Mode dev:ui tidak memiliki background worker.
    const initialBusyState = {
      state: 'busy',
      scores: { performance: null, accessibility: null, bestPractices: null, seo: null },
      metrics: [],
      error: '',
    };
    await storageSet(targetKey, initialBusyState);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const backendUrl = getBackendUrl();
      let json: Record<string, unknown>;

      const res = await fetch(
        `${backendUrl}/api/pagespeed?domain=${encodeURIComponent(domain)}&strategy=${strat}`,
        { signal: controller.signal }
      );
      if (res.status === 429) throw new Error('Kuota habis');
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      json = (await res.json()) as Record<string, unknown>;

      if (controller.signal.aborted) return;
      abortControllerRef.current = null;

      const j = json as any;
      const lr = j.lighthouseResult;
      const cats = lr?.categories ?? {};
      const audits = lr?.audits ?? {};

      const finalScores = {
        performance: cats.performance?.score != null ? Math.round(cats.performance.score * 100) : null,
        accessibility: cats.accessibility?.score != null ? Math.round(cats.accessibility.score * 100) : null,
        bestPractices: cats['best-practices']?.score != null ? Math.round(cats['best-practices'].score * 100) : null,
        seo: cats.seo?.score != null ? Math.round(cats.seo.score * 100) : null,
      };

      const finalMetrics = [
        { label: 'First Contentful Paint (FCP)', value: audits['first-contentful-paint']?.displayValue ?? '—' },
        { label: 'Largest Contentful Paint (LCP)', value: audits['largest-contentful-paint']?.displayValue ?? '—' },
        { label: 'Cumulative Layout Shift (CLS)', value: audits['cumulative-layout-shift']?.displayValue ?? '—' },
        { label: 'Total Blocking Time (TBT)', value: audits['total-blocking-time']?.displayValue ?? '—' },
        { label: 'Speed Index', value: audits['speed-index']?.displayValue ?? '—' },
        { label: 'Time to First Byte (TTFB)', value: audits['server-response-time']?.displayValue ?? '—' },
      ];

      await storageSet(targetKey, {
        state: 'done',
        scores: finalScores,
        metrics: finalMetrics,
      });

      // Update state lokal untuk sinkronisasi instan di mode dev
      setState('done');
      setScores(finalScores);
      setMetrics(finalMetrics);
    } catch (e) {
      if (controller.signal.aborted) return;
      const errStr = String(e);
      await storageSet(targetKey, {
        state: 'error',
        scores: { performance: null, accessibility: null, bestPractices: null, seo: null },
        metrics: [],
        error: errStr,
      });
      setState('error');
      setError(errStr);
    }
  };

  if (!activeTabLoaded) return null;

  if (state === 'idle') {
    return (
      <button
        onClick={() => void run('mobile')}
        className="mt-1 rounded-md border border-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-sky-600 hover:text-sky-300"
      >
        Scan performa PageSpeed Insights
      </button>
    );
  }

  const isMobile = activeTab === 'mobile';
  return (
    <div className="mt-1 glass-inset overflow-hidden rounded-lg">
      {/* Tab bar — bergaya Google PageSpeed Insights */}
      <div className="flex border-b border-white/[0.05]">
        <button
          onClick={() => void run('mobile')}
          disabled={state === 'busy'}
          className="relative flex flex-1 items-center justify-center gap-1.5 py-2 text-[11px] font-medium transition-colors disabled:opacity-60"
          style={{ color: isMobile ? '#1a73e8' : '#9aa0a6' }}
        >
          <MobileIcon active={isMobile} />
          Mobile
          {isMobile && (
            <span className="absolute bottom-0 left-1/2 h-[2.5px] w-12 -translate-x-1/2 rounded-t bg-[#1a73e8]" />
          )}
        </button>
        <button
          onClick={() => void run('desktop')}
          disabled={state === 'busy'}
          className="relative flex flex-1 items-center justify-center gap-1.5 py-2 text-[11px] font-medium transition-colors disabled:opacity-60"
          style={{ color: !isMobile ? '#1a73e8' : '#9aa0a6' }}
        >
          <DesktopIcon active={!isMobile} />
          Desktop
          {!isMobile && (
            <span className="absolute bottom-0 left-1/2 h-[2.5px] w-12 -translate-x-1/2 rounded-t bg-[#1a73e8]" />
          )}
        </button>
      </div>

      {/* Konten hasil */}
      <div className="p-2.5 space-y-3">
        {state === 'busy' && (
          <p className="animate-pulse text-[11px] text-slate-400 py-4 text-center">
            Menganalisis {activeTab}… (~30–60 detik)
          </p>
        )}

        {state === 'done' && (
          <div className="space-y-3">
            {/* Row indicator skor */}
            <div className="flex justify-around items-start gap-1 py-1">
              <ScoreGauge label="Performance" score={scores.performance} />
              <ScoreGauge label="Accessibility" score={scores.accessibility} />
              <ScoreGauge label="Best Practices" score={scores.bestPractices} />
              <ScoreGauge label="SEO" score={scores.seo} />
            </div>

            {/* Grid detail metrics */}
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-white/[0.05] pt-2.5 text-[10px]">
              {metrics.map((m) => (
                <div key={m.label} className="flex justify-between border-b border-white/[0.05] pb-0.5">
                  <span className="text-slate-500 truncate mr-1" title={m.label}>{m.label}</span>
                  <span className="font-mono text-slate-200 shrink-0">{m.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {state === 'error' && <p className="text-[11px] text-rose-400">{error}</p>}
      </div>
    </div>
  );
}

// ---------------- Email (DNS) ----------------

function EmailView({ d }: { d: EmailDetail }) {
  return (
    <div className="space-y-1 text-xs">
      <Row label="Provider">{d.provider ?? <span className="text-slate-500">tidak dikenali dari MX</span>}</Row>
      {(d.mx?.length ?? 0) > 0 && (
        <Row label="MX">
          <span className="break-all font-mono">{(d.mx ?? []).map((m) => `${m.pref} ${m.host}`).join(' • ')}</span>
        </Row>
      )}
      <Row label="SPF">
        {d.spf ? <span className="break-all font-mono">{d.spf}</span> : <span className="text-amber-400">tidak ada</span>}
      </Row>
      <Row label="DKIM">
        {(d.dkim ?? []).map((k) => (
          <span key={k.selector} className={`mr-2 inline-flex items-center gap-1 ${k.found ? 'text-emerald-400' : 'text-slate-500'}`}>
            {k.selector} <Icon name={k.found ? 'check' : 'xmark'} size={11} />
          </span>
        ))}
      </Row>
      <Row label="DMARC">
        {d.dmarc ? (
          <span>
            <span className="break-all font-mono">{d.dmarc}</span>{' '}
            {d.dmarcPolicy && (
              <b className={d.dmarcPolicy === 'none' ? 'text-amber-400' : 'text-emerald-400'}>p={d.dmarcPolicy}</b>
            )}
          </span>
        ) : (
          <span className="text-amber-400">tidak ada</span>
        )}
      </Row>
      {d.ptr && (
        <Row label="PTR (IP mail)">
          <span className="font-mono">{d.ptr.ip ?? '—'}</span>
          {' → '}
          {d.ptr.host ? (
            <span className="font-mono">{d.ptr.host}</span>
          ) : (
            <span className="text-amber-400">tidak ada PTR</span>
          )}
        </Row>
      )}
      <Row label="Autodiscover">
        host {presence(d.autodiscoverHost)} • SRV {presence(d.autodiscoverSrv)}
      </Row>
      <PortRows ports={d.ports} />
      {(d.blacklists?.length ?? 0) > 0 && (
        <div className="space-y-1 glass-inset p-2">
          <p className="font-semibold text-slate-400">Blacklist IP mail server (DNSBL)</p>
          {(d.blacklists ?? []).map((b) => (
            <p key={b.zone} className="flex items-center gap-2">
              <span
                className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                  b.listed === true ? 'bg-rose-500' : b.listed === false ? 'bg-emerald-500' : 'bg-slate-600'
                }`}
              />
              <span className="w-32 shrink-0">{b.zone}</span>
              <span className={b.listed === true ? 'font-semibold text-rose-400' : 'text-slate-400'}>
                {b.listed === true ? 'TERDAFTAR' : b.listed === false ? 'bersih' : (b.note ?? 'tidak diketahui')}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Safe Browsing ----------------

function SafeBrowsingView({ d }: { d: SafeBrowsingDetail }) {
  return (
    <div className="space-y-1 text-xs">
      {d.flagged && <Row label="Kategori kena">{d.flagCount} flag aktif</Row>}
      <a
        href={d.reportUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-sky-400 underline-offset-2 hover:underline"
      >
        Buka laporan lengkap di Google Transparency Report ↗
      </a>
    </div>
  );
}

// ---------------- SSL ----------------

function sslVerdict(d: SslDetail): { label: string; tone: 'ok' | 'warn' | 'bad' } {
  if (!d.reachable) return { label: d.failureCause === 'cert-untrusted' ? 'Cert bermasalah' : 'Tidak diakses', tone: 'bad' };
  if (d.daysLeft !== undefined && d.daysLeft <= 0) return { label: 'Expired', tone: 'bad' };
  if (d.daysLeft !== undefined && d.daysLeft <= 14) return { label: 'Segera expired', tone: 'warn' };
  if (d.coversHost === false) return { label: 'Cakupan kurang', tone: 'warn' };
  if (d.httpToHttps === false) return { label: 'Tak redirect', tone: 'warn' };
  return { label: 'Valid', tone: 'ok' };
}

// Satu baris cakupan SAN: nama domain + centang/silang tercover-tidaknya.
function CoverPill({ name, covered }: { name: string; covered?: boolean }) {
  return (
    <p className="flex items-center gap-1.5 font-mono text-[11px]">
      <Icon name={covered ? 'check' : 'xmark'} size={12} className={covered ? 'text-emerald-400' : 'text-rose-400'} />
      <span className={covered ? 'text-slate-300' : 'text-rose-300'}>{name}</span>
    </p>
  );
}

function SslView({ d, domain }: { d: SslDetail; domain: string }) {
  const verdict = sslVerdict(d);
  const counterpart = domain.startsWith('www.') ? domain.slice(4) : `www.${domain}`;
  const fmt = (iso: string) => new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  const hstsDays = d.hsts ? Number(/max-age=(\d+)/i.exec(d.hsts)?.[1] ?? 0) : 0;

  return (
    <div className="space-y-2.5 glass-inset p-3 text-xs">
      {/* Header + verdict */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <Icon name="lock" size={12} /> SSL / HTTPS
          <span className="text-[10px] font-normal normal-case text-slate-600">{d.live ? 'cert live' : 'CT log'}</span>
        </span>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${VERDICT_CLS[verdict.tone]}`}>
          {verdict.label}
        </span>
      </div>

      <div className="space-y-1.5">
        {/* HTTPS status — sebab gagal dibedakan (443 mati vs cert untrusted) */}
        {d.reachable ? (
          <Row label="HTTPS">Bisa diakses, cert dipercaya browser</Row>
        ) : d.failureCause === 'cert-untrusted' ? (
          <Row label="HTTPS">
            <span className="text-rose-400">Port 443 terbuka, tapi cert TIDAK dipercaya (self-signed / expired / salah host)</span>
          </Row>
        ) : d.failureCause === 'unreachable' ? (
          <Row label="HTTPS">
            <span className="text-rose-400">Port 443 tidak merespon — server/HTTPS down</span>
          </Row>
        ) : (
          <Row label="HTTPS">
            <span className="text-rose-400">Gagal diakses — cert bermasalah atau port 443 mati (set backend untuk deteksi pasti)</span>
          </Row>
        )}

        {d.daysLeft !== undefined && d.expiresAt && (
          <Row label="Masa berlaku">
            <span className={d.daysLeft <= 0 ? 'text-rose-400' : d.daysLeft <= 14 ? 'text-amber-400' : 'text-slate-200'}>
              {d.issuedAt ? `${fmt(d.issuedAt)} – ` : ''}
              {fmt(d.expiresAt)}
              <span className="text-slate-500"> · {d.daysLeft < 0 ? `expired ${-d.daysLeft} hari lalu` : `${d.daysLeft} hari lagi`}</span>
            </span>
          </Row>
        )}
        {d.issuer && <Row label="Issuer">{d.issuer}</Row>}

        {/* Cakupan SAN — www + apep dua-duanya tercover? */}
        {d.sanNames && d.sanNames.length > 0 && (
          <div className="flex gap-2">
            <span className="w-28 shrink-0 self-center font-semibold text-slate-500">Cakupan</span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <CoverPill name={domain} covered={d.coversHost} />
              <CoverPill name={counterpart} covered={d.coversWww} />
              <details className="pt-0.5">
                <summary className="cursor-pointer select-none text-[10px] text-slate-500 hover:text-slate-300">
                  Semua SAN ({d.sanNames.length})
                </summary>
                <div className="mt-1 space-y-0.5">
                  {d.sanNames.map((n) => (
                    <p key={n} className="break-all font-mono text-[10px] text-slate-400">
                      {n}
                    </p>
                  ))}
                </div>
              </details>
            </div>
          </div>
        )}

        {/* HSTS */}
        <Row label="HSTS">
          {d.hsts === undefined ? (
            <span className="text-slate-500">tidak dicek</span>
          ) : d.hsts === null ? (
            <span className="text-amber-400">tidak aktif</span>
          ) : (
            <span className="text-emerald-300">
              aktif{hstsDays > 0 ? ` · max-age ${hstsDays} hari` : ''}
              {/includeSubDomains/i.test(d.hsts) ? ' · subdomain' : ''}
              {/preload/i.test(d.hsts) ? ' · preload' : ''}
            </span>
          )}
        </Row>

        <Row label="HTTP→HTTPS">
          {d.httpToHttps === null ? (
            'tidak bisa dicek'
          ) : d.httpToHttps ? (
            'redirect aktif'
          ) : (
            <span className="text-amber-400">tidak redirect</span>
          )}
        </Row>

        {d.certSource && !d.live && (
          <Row label="Sumber cert">
            <span className="text-slate-500">{d.certSource} — cert terbaru diterbitkan (riwayat CT), bukan cert live server</span>
          </Row>
        )}
        {d.certError && (
          <Row label="Info cert">
            <span className="text-slate-500">gagal: {d.certError}</span>
          </Row>
        )}
      </div>

      {d.cloudflare && (
        <p className="rounded-md border border-sky-900 bg-sky-950/40 p-2 leading-relaxed text-sky-300">
          Domain memakai Cloudflare. Kalau ada redirect loop atau error SSL padahal cert origin valid, cek{' '}
          <b>SSL/TLS mode</b> di dashboard Cloudflare — mode <b>Flexible</b> + force HTTPS di origin adalah penyebab
          klasik.
        </p>
      )}
      <SslLabsPanel domain={domain} />
    </div>
  );
}

function SslLabsPanel({ domain }: { domain: string }) {
  const [state, setState] = useState<'idle' | 'polling' | 'done' | 'error'>('idle');
  const [info, setInfo] = useState<SslLabsStatus | null>(null);
  const [error, setError] = useState('');
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const poll = async () => {
    try {
      const res = await sslLabsAnalyze(domain);
      setInfo(res);
      if (res.status === 'READY') {
        setState('done');
        return;
      }
      if (res.status === 'ERROR') {
        setState('error');
        setError(res.statusMessage ?? 'SSL Labs mengembalikan error');
        return;
      }
      setState('polling');
      timerRef.current = window.setTimeout(() => void poll(), 10_000);
    } catch (e) {
      setState('error');
      setError(String(e));
    }
  };

  if (state === 'idle') {
    return (
      <button
        onClick={() => {
          setState('polling');
          void poll();
        }}
        className="mt-1 rounded-md border border-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-sky-600 hover:text-sky-300"
      >
        Deep Scan (SSL Labs) — lambat, opsional
      </button>
    );
  }
  return (
    <div className="mt-1 space-y-0.5 glass-inset p-2">
      <p className="font-semibold text-slate-400">SSL Labs</p>
      {state === 'polling' && (
        <p className="animate-pulse text-slate-400">
          Status: {info?.status ?? 'menghubungi…'}
          {info?.endpoints?.[0]?.statusMessage ? ` — ${info.endpoints[0].statusMessage}` : ''} (dipoll tiap 10 detik,
          bisa 1–3 menit)
        </p>
      )}
      {state === 'done' &&
        info?.endpoints?.map((ep) => (
          <p key={ep.ipAddress}>
            Grade <b className="text-emerald-400">{ep.grade ?? '—'}</b> • {ep.ipAddress}
          </p>
        ))}
      {state === 'error' && <p className="text-rose-400">{error}</p>}
    </div>
  );
}

// ---------------- Server ----------------

function ServerView({ d }: { d: ServerDetail }) {
  return (
    <div className="space-y-1 text-xs">
      {d.ip && (
        <Row label="IP (A record)">
          <span className="font-mono">{d.ip}</span>
        </Row>
      )}
      {(d.timings ?? []).map((t) => (
        <Row key={t.label} label={t.label}>
          {t.ms !== null ? `${t.ms} ms` : <span className="text-rose-400">gagal</span>}
        </Row>
      ))}
      <PortRows ports={d.ports} />
      {(d.blacklists?.length ?? 0) > 0 && (
        <div className="space-y-1 glass-inset p-2">
          <p className="font-semibold text-slate-400">Blacklist IP (DNSBL)</p>
          {(d.blacklists ?? []).map((b) => (
            <p key={b.zone} className="flex items-center gap-2">
              <span
                className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                  b.listed === true ? 'bg-rose-500' : b.listed === false ? 'bg-emerald-500' : 'bg-slate-600'
                }`}
              />
              <span className="w-32 shrink-0">{b.zone}</span>
              <span className={b.listed === true ? 'font-semibold text-rose-400' : 'text-slate-400'}>
                {b.listed === true ? 'TERDAFTAR' : b.listed === false ? 'bersih' : (b.note ?? 'tidak diketahui')}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Down for Everyone ----------------

function DownView({ d }: { d: DownDetail }) {
  return (
    <div className="space-y-1 text-xs">
      {(d.nodes ?? []).map((n) => (
        <p key={n.node} className="flex items-center gap-2">
          <span
            className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${n.ok ? 'bg-emerald-500' : 'bg-rose-500'}`}
          />
          <span className="w-40 truncate">{n.location}</span>
          <span className="text-slate-400">{n.info}</span>
        </p>
      ))}
      <p className="text-[10px] text-slate-600">Sumber: {d.source}</p>
    </div>
  );
}
