import type { ModuleId, ModuleResult } from '../types';
import { runDns } from './dns';
import { runDowncheck } from './downcheck';
import { runEmail } from './email';
import { runHttp } from './http';
import { runSafeBrowsing } from './safebrowsing';
import { runServer } from './server';
import { runSsl } from './ssl';

export interface ModuleDef {
  id: ModuleId;
  title: string;
  note?: string;
  tooltip?: string;
  run: (domain: string) => Promise<ModuleResult>;
}

export const MODULES: ModuleDef[] = [
  { id: 'dns', title: 'DNS & WHOIS', tooltip: 'Record DNS (A/AAAA/CNAME/MX/TXT/NS), propagasi global, WHOIS (registrar, expiry, kontak), deteksi Cloudflare', run: runDns },
  { id: 'email', title: 'Email (DNS + Port)', tooltip: 'MX, SPF, DKIM, DMARC, PTR, autodiscover, blacklist IP mail server, deteksi provider', run: runEmail },
  { id: 'http', title: 'HTTP & Script', tooltip: 'Status code + arti error, redirect chain, teknologi/CMS, kompresi, security header, PageSpeed, robots.txt/sitemap', run: runHttp },
  { id: 'ssl', title: 'SSL / HTTPS', tooltip: 'Validitas & expiry cert, cakupan SAN, redirect HTTP→HTTPS, HSTS, deep scan SSL Labs (opsional)', run: runSsl },
  { id: 'server', title: 'Server & Network', tooltip: 'IP server, response time, blacklist IP (DNSBL), cek port via backend', run: runServer },
  { id: 'downcheck', title: 'Down for Everyone?', tooltip: 'Cek multi-lokasi global — down di semua tempat atau cuma sisi client', run: runDowncheck },
  {
    id: 'safebrowsing',
    title: 'Safe Browsing',
    note: 'Sumber: endpoint Transparency Report (tidak resmi) — bisa berubah sewaktu-waktu.',
    tooltip: 'Cek flag malware/phishing via Google Safe Browsing — warning merah di Chrome',
    run: runSafeBrowsing,
  },
];
