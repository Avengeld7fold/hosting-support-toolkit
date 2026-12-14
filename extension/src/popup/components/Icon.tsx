// Set ikon bergaya SF Symbols (stroke tipis, ujung membulat, monokrom
// currentColor) — pengganti emoji supaya terasa aplikasi native macOS, bukan
// "AI slop". Semua inline SVG (CSP-safe). Stroke di grid 24, width 1.6.

import type { SVGProps } from 'react';

export type IconName =
  | 'doc'
  | 'folder'
  | 'clock'
  | 'globe'
  | 'database'
  | 'link'
  | 'scope'
  | 'magnifier'
  | 'sparkles'
  | 'target'
  | 'tray'
  | 'refresh'
  | 'sealCheck'
  | 'check'
  | 'xmark'
  | 'minus'
  | 'fullscreen'
  | 'moon'
  | 'warning'
  | 'code'
  | 'bulb'
  | 'pip'
  | 'copy'
  | 'dot'
  | 'chevron'
  | 'arrowUpRight'
  | 'lock'
  | 'gauge'
  | 'settings'
  | 'pin'
  | 'building'
  | 'person'
  | 'personGear'
  | 'mail'
  | 'phone'
  | 'inspect'
  | 'chat'
  | 'translate'
  | 'book'
  | 'wrench'
  | 'sun'
  | 'diagnose';

// Sebagian ikon memakai fill (currentColor) alih-alih stroke.
const FILLED = new Set<IconName>(['sparkles', 'dot']);

const PATHS: Record<IconName, JSX.Element> = {
  doc: (
    <>
      <path d="M6.75 4.5h5.4l3.6 3.6v10.15a1.25 1.25 0 0 1-1.25 1.25H6.75A1.25 1.25 0 0 1 5.5 18.25V5.75A1.25 1.25 0 0 1 6.75 4.5Z" />
      <path d="M12 4.75V8.1h3.35" />
    </>
  ),
  folder: (
    <path d="M4.25 7.6a1.35 1.35 0 0 1 1.35-1.35h2.7l1.55 1.75h6.4A1.35 1.35 0 0 1 17.6 9.35v6.9a1.35 1.35 0 0 1-1.35 1.35H5.6a1.35 1.35 0 0 1-1.35-1.35Z" />
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="7.4" />
      <path d="M12 7.9v4.35l2.7 1.7" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="7.4" />
      <path d="M4.7 12h14.6" />
      <path d="M12 4.6c2.5 2.3 2.5 12.5 0 14.8-2.5-2.3-2.5-12.5 0-14.8Z" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="6.6" rx="5.8" ry="2.4" />
      <path d="M6.2 6.6v10.8c0 1.3 2.6 2.4 5.8 2.4s5.8-1.1 5.8-2.4V6.6" />
      <path d="M6.2 12c0 1.3 2.6 2.4 5.8 2.4s5.8-1.1 5.8-2.4" />
    </>
  ),
  link: (
    <>
      <path d="m9.6 14.4 4.8-4.8" />
      <path d="M8.3 12.4 6.9 13.8a3 3 0 0 0 4.25 4.25l1.5-1.5" />
      <path d="M15.7 11.6 17.1 10.2a3 3 0 0 0-4.25-4.25l-1.5 1.5" />
    </>
  ),
  scope: (
    <>
      <circle cx="12" cy="12" r="6.6" />
      <circle cx="12" cy="12" r="1.5" />
      <path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6" />
    </>
  ),
  magnifier: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m19.6 19.6-4.2-4.2" />
    </>
  ),
  sparkles: (
    <>
      <path d="M12 4.2c.5 2.9 1.6 4 4.5 4.5-2.9.5-4 1.6-4.5 4.5-.5-2.9-1.6-4-4.5-4.5 2.9-.5 4-1.6 4.5-4.5Z" />
      <path d="M17.6 14.2c.28 1.5.85 2.07 2.35 2.35-1.5.28-2.07.85-2.35 2.35-.28-1.5-.85-2.07-2.35-2.35 1.5-.28 2.07-.85 2.35-2.35Z" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7.3" />
      <circle cx="12" cy="12" r="3.9" />
      <circle cx="12" cy="12" r="0.6" />
    </>
  ),
  tray: (
    <>
      <path d="M4.6 14.4v2a2 2 0 0 0 2 2h10.8a2 2 0 0 0 2-2v-2" />
      <path d="M8.4 11 12 14.6 15.6 11" />
      <path d="M12 4.6v9.6" />
    </>
  ),
  refresh: (
    <>
      <path d="M19 12a7 7 0 1 1-2.05-4.95" />
      <path d="M19.1 4.7v3.75h-3.75" />
    </>
  ),
  sealCheck: (
    <>
      <circle cx="12" cy="12" r="7.4" />
      <path d="m8.6 12.2 2.4 2.4 4.4-4.9" />
    </>
  ),
  check: <path d="m5.2 12.6 4.1 4.1L18.8 6.9" />,
  xmark: <path d="M6.4 6.4 17.6 17.6M17.6 6.4 6.4 17.6" />,
  minus: <path d="M5.5 12h13" />,
  fullscreen: <path d="M8.5 4.5H4.5v4M15.5 4.5h4v4M8.5 19.5H4.5v-4M15.5 19.5h4v-4" />,
  moon: <path d="M19.3 15.4A7.5 7.5 0 0 1 8.6 4.7 7.5 7.5 0 1 0 19.3 15.4Z" />,
  warning: (
    <>
      <path d="M12 4.7 20.6 19.4a.7.7 0 0 1-.6 1.05H4a.7.7 0 0 1-.6-1.05Z" />
      <path d="M12 10v4.1" />
      <circle cx="12" cy="17.1" r="0.55" fill="currentColor" stroke="none" />
    </>
  ),
  code: <path d="M9.2 8 5.4 12l3.8 4M14.8 8l3.8 4-3.8 4" />,
  bulb: (
    <>
      <path d="M9.2 15.2a4.9 4.9 0 1 1 5.6 0c-.7.55-1 1.15-1 1.95v.35h-3.6v-.35c0-.8-.3-1.4-1-1.95Z" />
      <path d="M10.2 20.4h3.6" />
    </>
  ),
  pip: (
    <>
      <rect x="4.2" y="6.2" width="15.6" height="11.6" rx="2.2" />
      <rect x="11.6" y="11.6" width="6.4" height="4.6" rx="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  copy: (
    <>
      <rect x="8.2" y="8.2" width="10.8" height="11.6" rx="2" />
      <path d="M5.8 15.4h-.6A1.4 1.4 0 0 1 3.8 14V5.6A1.4 1.4 0 0 1 5.2 4.2h8.4a1.4 1.4 0 0 1 1.4 1.4v.6" />
    </>
  ),
  dot: <circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none" />,
  chevron: <path d="m8.5 10.5 3.5 3.5 3.5-3.5" />, // default menghadap bawah; putar via className
  arrowUpRight: <path d="M8 16 16 8m0 0h-5.5M16 8v5.5" />,
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9" rx="2.2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  gauge: (
    <>
      <path d="M4.5 15.5a7.5 7.5 0 1 1 15 0" />
      <path d="m12 12.5 3.2-2.4" />
      <circle cx="12" cy="12.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="2.7" />
      <path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.55 1.55M7.55 16.45 6 18M18 18l-1.55-1.55M7.55 7.55 6 6" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21c4.2-4.1 6.3-7.5 6.3-10.4A6.3 6.3 0 0 0 5.7 10.6C5.7 13.5 7.8 16.9 12 21Z" />
      <circle cx="12" cy="10.4" r="2.3" />
    </>
  ),
  building: (
    <>
      <rect x="5.5" y="4.5" width="13" height="15" rx="1.6" />
      <path d="M9 8.2h1.6M13.4 8.2H15M9 11.4h1.6M13.4 11.4H15M9 14.6h1.6M13.4 14.6H15M10.4 19.5v-2.3h3.2v2.3" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8.2" r="3.5" />
      <path d="M5.6 19a6.4 6.4 0 0 1 12.8 0" />
    </>
  ),
  personGear: (
    <>
      <circle cx="10.3" cy="8" r="3.2" />
      <path d="M4.4 18.8a5.9 5.9 0 0 1 9.7-3.3" />
      <circle cx="17.4" cy="16.9" r="2" />
      <path d="M17.4 14.4v-1M17.4 20.4v-1M20.4 16.9h-1M14.4 16.9h-1" />
    </>
  ),
  mail: (
    <>
      <rect x="4.2" y="6.2" width="15.6" height="11.6" rx="2.1" />
      <path d="m5.2 8 6.8 5 6.8-5" />
    </>
  ),
  phone: (
    <path d="M7.4 4.7c.5 0 .95.32 1.1.8l.9 2.7a1.2 1.2 0 0 1-.3 1.24l-1.15 1.1a11 11 0 0 0 4.4 4.4l1.1-1.15a1.2 1.2 0 0 1 1.24-.3l2.7.9c.48.15.8.6.8 1.1v2.6a1.6 1.6 0 0 1-1.75 1.6C10.6 19.3 4.7 13.4 4.05 6.45A1.6 1.6 0 0 1 5.65 4.7Z" />
  ),
  inspect: (
    <>
      <path d="M6.2 4.5h8.5a1.4 1.4 0 0 1 1.4 1.4v8.5" />
      <path d="M5 7.2v10.6a1.4 1.4 0 0 0 1.4 1.4h7" />
      <path d="M8.2 9h5M8.2 12h4" />
      <circle cx="16.2" cy="16.2" r="3" />
      <path d="m18.4 18.4 2 2" />
    </>
  ),
  chat: (
    <>
      <path d="M5.3 5.2h13.4a1.6 1.6 0 0 1 1.6 1.6v8.1a1.6 1.6 0 0 1-1.6 1.6H10l-4.4 3v-3H5.3a1.6 1.6 0 0 1-1.6-1.6V6.8a1.6 1.6 0 0 1 1.6-1.6Z" />
      <path d="M8 9h8M8 12.4h5.8" />
    </>
  ),
  translate: (
    <>
      <path d="M4.2 6.8h8.6M8.5 4.2v2.6M6.2 6.8c.8 3 2.5 5.1 5.2 6.5M11.5 6.8c-.8 3-2.5 5.1-5.2 6.5" />
      <path d="m13.2 19.8 3.2-8 3.2 8M14.4 17h4" />
    </>
  ),
  book: (
    <>
      <path d="M4.4 5.5A2.5 2.5 0 0 1 6.9 3h4.6v16H6.9a2.5 2.5 0 0 0-2.5 2Z" />
      <path d="M19.6 5.5A2.5 2.5 0 0 0 17.1 3h-4.6v16h4.6a2.5 2.5 0 0 1 2.5 2Z" />
    </>
  ),
  wrench: <path d="M14.2 5.1a4.3 4.3 0 0 0-5.3 5.3L4 15.3a2.2 2.2 0 1 0 3.1 3.1l4.9-4.9a4.3 4.3 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4Z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 2.7v2M12 19.3v2M2.7 12h2M19.3 12h2M5.4 5.4l1.4 1.4M17.2 17.2l1.4 1.4M18.6 5.4l-1.4 1.4M6.8 17.2l-1.4 1.4" />
    </>
  ),
  // App-mark: denyut sinyal di dalam lup — "mendiagnosa website"
  diagnose: (
    <>
      <circle cx="10.5" cy="10.5" r="6.4" />
      <path d="m19.4 19.4-3.9-3.9" />
      <path d="M7.4 10.7h1.7l1.1-2.4 1.6 4.2 1-1.8h1.4" />
    </>
  ),
};

// Langkah Deep Diagnose disimpan sebagai string ber-emoji di service worker
// (channel semantik yang stabil). Di UI, emoji ditukar jadi ikon + dibersihkan.
const STEP_EMOJI: [string, IconName][] = [
  ['📄', 'doc'],
  ['📂', 'folder'],
  ['🕒', 'clock'],
  ['🌐', 'globe'],
  ['🗄', 'database'],
  ['🐘', 'code'],
  ['🔎', 'magnifier'],
  ['📥', 'tray'],
  ['🎯', 'target'],
  ['🧬', 'link'],
  ['🧭', 'scope'],
  ['🧠', 'sparkles'],
  ['🤔', 'sparkles'],
  ['🔁', 'refresh'],
  ['✅', 'sealCheck'],
  ['✔', 'check'],
  ['⚠', 'warning'],
  ['⏱', 'clock'],
];

/** Pisahkan emoji pemimpin dari teks langkah → {icon, text bersih}. */
export function splitStep(raw: string): { icon: IconName | null; text: string } {
  for (const [emoji, icon] of STEP_EMOJI) {
    if (raw.startsWith(emoji)) {
      return { icon, text: raw.slice(emoji.length).replace(/^️?\s*/, '').trim() };
    }
  }
  return { icon: null, text: raw };
}

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
}

export default function Icon({ name, size = 16, className, ...rest }: IconProps) {
  const filled = FILLED.has(name);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
