import { getBackendUrl } from './backend';

export type AiResult<T> = { ok: true; data: T } | { ok: false; raw: string; error: string };

export interface AiDeps {
  getBackendUrl: () => string;
  fetch?: typeof fetch;
}

/** Ambil objek JSON terluar dari teks yang mungkin ber-fence / berteks ekor. */
function salvageJson(raw: string): unknown {
  const noFence = raw.replace(/^[\s\S]*?```(?:json)?\s*/i, '').replace(/```[\s\S]*$/, '');
  for (const candidate of [noFence, raw]) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start === -1 || end <= start) continue;
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      /* coba kandidat berikutnya */
    }
  }
  return null;
}

export class AIClient {
  constructor(private deps: AiDeps) {}

  async ask<T>(
    task: string,
    context: unknown,
    validate: (x: unknown) => T | null,
    timeoutMs = 150_000,
  ): Promise<AiResult<T>> {
    const base = this.deps.getBackendUrl();
    const fetchFn = this.deps.fetch ?? fetch;
    let res: Response;
    try {
      res = await fetchFn(`${base}/api/ai`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ task, context }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const msg =
        e instanceof DOMException && e.name === 'TimeoutError'
          ? `AI timeout (${Math.round(timeoutMs / 1000)} dtk) — coba lagi`
          : `Backend tidak terjangkau: ${String(e)}`;
      return { ok: false, raw: '', error: msg };
    }
    const payload = (await res.json().catch(() => null)) as { content?: string; error?: string } | null;
    if (!res.ok || !payload) {
      return { ok: false, raw: '', error: payload?.error ?? `Backend balas HTTP ${res.status}` };
    }
    const raw = payload.content ?? '';
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Model kadang membungkus JSON dalam ```json … ``` atau menambah teks
      // pengantar/ekor. Membuang hasil analisa yang sudah benar hanya karena
      // pembungkusnya = pemborosan; selamatkan objek terluarnya dulu.
      const salvaged = salvageJson(raw);
      if (salvaged === null) return { ok: false, raw, error: 'Output AI bukan JSON valid' };
      parsed = salvaged;
    }
    const data = validate(parsed);
    if (data === null) return { ok: false, raw, error: 'JSON AI tidak sesuai skema yang diharapkan' };
    return { ok: true, data };
  }
}

const defaultClient = new AIClient({ getBackendUrl });

/** Backward-compat: default singleton. Gunakan AIClient langsung bila ingin inject deps (test). */
export async function askAi<T>(
  task: string,
  context: unknown,
  validate: (x: unknown) => T | null,
  timeoutMs?: number,
): Promise<AiResult<T>> {
  return defaultClient.ask(task, context, validate, timeoutMs);
}
