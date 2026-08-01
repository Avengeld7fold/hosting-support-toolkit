// Middleware error handler — tangkap unhandled exception & return JSON envelope
// yang seragam. Hono punya onError hook built-in; kita wrap jadi middleware
// reusable. Tiap route tinggal throw — middleware ini yang format response-nya.
import type { Context, Next } from 'hono';

export async function errorHandler(c: Context, next: Next): Promise<Response | void> {
  try {
    await next();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return c.json({ error: message }, 500);
  }
}
