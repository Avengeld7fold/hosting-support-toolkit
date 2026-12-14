export type ModuleId = 'dns' | 'email' | 'http' | 'ssl' | 'server' | 'safebrowsing' | 'downcheck';

export type ModuleStatus = 'running' | 'ok' | 'warn' | 'error';

export interface ModuleResult<T = unknown> {
  moduleId: ModuleId;
  status: ModuleStatus;
  summary: string;
  detail?: T;
  error?: string;
  finishedAt?: number;
}

export type Updater<T> = T | ((prev: T) => T);

// ---- Sesi scan (multi-tab ala Terminal, persist di chrome.storage.local) ----
// Hasil scan TIDAK disimpan di sesi: sesi milik popup, hasil milik service worker
// (key terpisah `scan-results:{sessionId}`) supaya keduanya tidak saling timpa.

export interface ScanSession {
  id: string;
  input: string;
  scannedDomain: string;
  startedAt?: number;
}

export interface ScanSessionsState {
  sessions: ScanSession[];
  activeId: string;
}

export type ScanResults = Partial<Record<ModuleId, ModuleResult>>;

// ---- Detail per modul ----

export interface DnsRecordView {
  type: string;
  data: string;
  ttl: number;
}

export interface WhoisDetail {
  registered: boolean | null; // null = tak bisa dipastikan
  available: boolean; // true = belum didaftarkan
  registrar?: string;
  createdAt?: string;
  expiresAt?: string;
  daysToExpiry?: number;
  nameservers?: string[];
  status?: string[]; // token status EPP / registry
  source?: 'RDAP' | 'WHOIS'; // asal data otoritatif
  whoisServer?: string;
  raw?: string; // whois mentah (dipangkas) — untuk TLD yang parsing-nya kurang
  registrant?: { name?: string; org?: string; email?: string; city?: string; state?: string; country?: string };
}

export interface DnsDetail {
  records: DnsRecordView[];
  propagation: { google: string[]; cloudflare: string[]; consistent: boolean } | null;
  minTtl: number | null;
  whois: WhoisDetail | null;
  whoisError?: string;
  cloudflare: boolean;
  // Verdik registrasi gabungan DNS + WHOIS (Fitur WHOIS powerful)
  registration?: 'available' | 'registered-inactive' | 'active' | 'hold' | 'expiring' | 'unknown';
}

export interface HttpDetail {
  url: string;
  status: number;
  statusText: string;
  finalUrl: string;
  redirected: boolean;
  timeMs: number;
  headers: Record<string, string>;
  cms: string | null;
  robotsTxt: boolean | null;
  sitemap: boolean | null;
  // Redirect chain hop-per-hop via backend /api/trace (null = backend tak diset)
  trace?: RedirectTrace | null;
  // Halaman khas hosting terdeteksi dari body (suspended/maintenance/dll)
  pageSignature?: string | null;
  securityHeaders?: { name: string; value: string | null }[];
  contentEncoding?: string | null;
  cacheControl?: string | null;
  bodyBytes?: number | null;
  cmsVersion?: string | null;
  wpTheme?: string | null;
  mixedContentCount?: number | null;
  // Technology checker ala Wappalyzer (CMS/framework/JS/CSS/server/bahasa)
  technologies?: { name: string; version?: string; category: string }[];
}

export interface SslDetail {
  reachable: boolean;
  daysLeft?: number;
  expiresAt?: string;
  issuedAt?: string; // not_before — awal masa berlaku
  issuer?: string;
  certSource?: string;
  certError?: string;
  sanNames?: string[]; // domain yang dicakup cert (SAN)
  coversHost?: boolean; // cert mencakup host yang di-scan
  coversWww?: boolean; // cert mencakup pasangan www⇄apex
  httpToHttps: boolean | null;
  hsts?: string | null; // nilai Strict-Transport-Security; null = tak ada; undefined = tak dicek
  cloudflare: boolean;
  port443Open?: boolean | null; // hasil TCP 443 via backend; null = tak dicek
  failureCause?: 'unreachable' | 'cert-untrusted'; // saat !reachable: sebab dibedakan
  live?: boolean; // true = cert dari TLS handshake live (backend), bukan CT log
}

export interface EmailDetail {
  provider: string | null;
  mx: { pref: number; host: string }[];
  spf: string | null;
  dkim: { selector: string; found: boolean }[];
  dmarc: string | null;
  dmarcPolicy: string | null;
  ptr: { ip: string | null; host: string | null } | null;
  autodiscoverHost: boolean | null;
  autodiscoverSrv: boolean | null;
  blacklists: BlacklistEntry[];
  ports?: PortStatus[];
}

export interface SafeBrowsingDetail {
  flagged: boolean;
  flagCount: number;
  reportUrl: string;
}

export interface BlacklistEntry {
  zone: string;
  listed: boolean | null;
  note?: string;
}

// ---- Backend (Cloudflare Workers, kontrak PRD §7) ----

export interface PortCheckResult {
  open: boolean;
  latency_ms: number | null;
  error?: string;
}

export interface PortStatus {
  port: number;
  label: string;
  result: PortCheckResult | null; // null = backend belum diset
}

// ---- cPanel / Tier 2 ----

export interface CpanelSession {
  origin: string;
  token: string;
  capturedAt: number;
}

export interface T2Row {
  label: string;
  value: string;
  tone?: 'ok' | 'warn' | 'error' | 'muted';
}

export interface T2Result {
  id: string;
  status: ModuleStatus;
  summary: string;
  rows: T2Row[];
  error?: string;
  needRelogin?: boolean;
  finishedAt?: number;
}

export interface AccountScanState {
  origin: string;
  startedAt: number;
  results: Record<string, T2Result>;
}

export interface ServerDetail {
  ip: string | null;
  timings: { label: string; ms: number | null; error?: string }[];
  blacklists: BlacklistEntry[];
  ports?: PortStatus[];
}

export interface DownNodeResult {
  node: string;
  location: string;
  ok: boolean;
  info: string;
}

export interface DownDetail {
  verdict: 'up' | 'down' | 'partial' | 'unknown';
  nodes: DownNodeResult[];
  source: string;
}

// ---- Data referensi (chrome.storage.local) ----

export interface CheatSheetItem {
  id: string;
  title: string;
  command: string;
  description: string;
  category: string;
  group?: string; // framework/kelompok (Laravel, WordPress, …) untuk switcher tab
}

export interface GlossaryItem {
  id: string;
  term: string;
  explanation: string;
  category: string;
}

export interface MacroItem {
  id: string;
  title: string;
  body: string;
  category: string;
}

export interface CustomShortcutSpec {
  key: string;
  code?: string;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  label: string;
}

export interface Settings {
  signatureName: string;
  signatureRole: string;
  lastDomain: string;
  pagespeedApiKey?: string;
  reduceTransparency?: boolean;
  ticketTones?: string[]; // tone/style AI untuk generate ticket (multi-select, persist)
  // Translator CS. Arah ditentukan otomatis dari bahasa sumber:
  // sumber = bahasa kerja → keluar ke bahasa asing; selain itu → masuk ke bahasa kerja.
  translateWorkLang?: string; // bahasa teknisi, default 'id'
  translateForeignLang?: string; // bahasa client, default 'en'
  translateTone?: string; // 'none' (default) | 'sopan' | 'friendly' | 'empati' | 'teknis'
  translateCustomInstruction?: string; // Custom System Instruction / Persona prompt
  translatePreset?: 'hosting' | 'professional' | 'casual' | 'custom'; // Preset mode
  translateShortcut?: CustomShortcutSpec; // Custom Keyboard Shortcut
}

// ---- Modul 19 — Console & Network Inspector (chrome.debugger, Fase 5) ----

export interface ConsoleEntry {
  level: 'error' | 'warning' | 'info' | 'log';
  text: string;
  url?: string;
  line?: number;
}

export interface NetworkFailure {
  url: string;
  status?: number;
  statusText?: string;
  errorText?: string;
  type?: string; // mixed-content | cors | blocked | http-error
}

export interface PerformanceTimings {
  loadTime: number | null;
  domReady: number | null;
  ttfb: number | null;
  fp: number | null;
  fcp: number | null;
  domNodes?: number | null;
  jsHeapSizeMB?: number | null;
  scriptDuration?: number | null;
}

export interface InspectResult {
  tabUrl: string;
  capturedAt: number;
  reloaded: boolean;
  console: ConsoleEntry[];
  network: NetworkFailure[];
  note?: string;
  error?: string;
  tabId?: number;
  performance?: PerformanceTimings;
}

// ---- Redirect chain viewer ----

export interface RedirectHop {
  url: string;
  status: number;
}

export interface RedirectTrace {
  startUrl: string;
  hops: RedirectHop[];
  finalUrl?: string;
  finalStatus?: number;
  error?: string;
  loop?: boolean;
}
