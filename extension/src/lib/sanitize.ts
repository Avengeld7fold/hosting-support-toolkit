// Filter data sensitif SEBELUM keluar dari mesin teknisi (spek §8):
// error log kadang membawa kredensial DB, transkrip chat kadang membawa
// password/kartu yang tidak sengaja di-paste client sendiri.

const PATTERNS: [RegExp, string][] = [
  // define('DB_PASSWORD', '...') dan sejenisnya
  [/define\(\s*(['"])(\w*PASS\w*|\w*SECRET\w*|\w*KEY\w*)\1\s*,\s*(['"]).*?\3\s*\)/gi, "define('$2','[REDACTED]')"],
  // key=value / key: value untuk kata kunci rawan
  [/\b(pass(?:word)?|passwd|pwd|secret|token|api[_-]?key|apikey|auth)\b(\s*[:=]>?\s*)(["']?)[^\s"',;]{3,}\3/gi, '$1$2$3[REDACTED]$3'],
  // Authorization header
  [/\b(authorization\s*:\s*(?:bearer|basic))\s+\S+/gi, '$1 [REDACTED]'],
  // Pola API key umum
  [/\b(sk|rk|pk|ghp|xox[bap])[-_][a-z0-9_-]{16,}\b/gi, '[REDACTED-KEY]'],
  [/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[REDACTED-KEY]'],
  // Deretan digit panjang (kartu/rekening/telepon) — PII, tidak dibutuhkan diagnosa
  [/\b(?:\d[ -]?){13,19}\b/g, '[REDACTED-NUMBER]'],
];

export function sanitizeText(text: string): string {
  return PATTERNS.reduce((acc, [re, replacement]) => acc.replace(re, replacement), text);
}
