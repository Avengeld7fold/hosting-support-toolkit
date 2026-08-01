/** Normalisasi input user jadi hostname polos, atau null bila formatnya bukan domain. */
export function normalizeDomain(input: string): string | null {
  let v = input.trim().toLowerCase();
  if (!v) return null;
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); // buang skema (https://, ftp://, dst)
  v = v.split('/')[0].split('?')[0].split('#')[0];
  v = v.replace(/:\d+$/, ''); // buang port
  v = v.replace(/\.+$/, ''); // buang trailing dot
  const re = /^(?=.{1,253}$)([a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]{1,62}$/;
  return re.test(v) ? v : null;
}

/** Ganti {placeholder} dengan nilainya; placeholder tanpa nilai dibiarkan apa adanya. */
export function replacePlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(/\{([a-z_]+)\}/gi, (match, key: string) => {
    const v = values[key.toLowerCase()];
    return v !== undefined && v !== '' ? v : match;
  });
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}
