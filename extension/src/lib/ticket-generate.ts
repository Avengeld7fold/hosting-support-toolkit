import { askAi, vTickets, type AiResult, type ExtractedTicket } from './ai';
import { sanitizeText } from './sanitize';
import { storageSet } from './storage';

export const TICKET_GENERATE_KEY = 'ticket-generate:latest';

export interface TicketGenerateState {
  status: 'running' | 'done' | 'error';
  startedAt: number;
  updatedAt?: number;
  result?: { title: string; body: string; draftText?: string }[];
  error?: string;
  raw?: string;
}

export async function runTicketGeneration(transcript: string): Promise<void> {
  const startedAt = Date.now();
  const state: TicketGenerateState = { status: 'running', startedAt, updatedAt: startedAt };

  await storageSet(TICKET_GENERATE_KEY, state);

  // Jaga worker tetap hidup — sync updatedAt setiap 30s via interval
  const keepTicking = setInterval(() => {
    void storageSet(TICKET_GENERATE_KEY, { ...state, updatedAt: Date.now() });
  }, 30_000);

  try {
    const context: { transcript: string } = {
      transcript: sanitizeText(transcript).slice(0, 60_000),
    };

    const res: AiResult<ExtractedTicket[]> = await askAi('ticket_extract', context, vTickets);

    clearInterval(keepTicking);

    if (res.ok) {
      const result = res.data.map((t) => ({ title: t.ticket_title, body: t.body }));
      await storageSet(TICKET_GENERATE_KEY, { status: 'done', startedAt, updatedAt: Date.now(), result });
    } else {
      await storageSet(TICKET_GENERATE_KEY, { status: 'error', startedAt, updatedAt: Date.now(), error: res.error, raw: res.raw });
    }
  } catch (e) {
    clearInterval(keepTicking);
    await storageSet(TICKET_GENERATE_KEY, { status: 'error', startedAt, updatedAt: Date.now(), error: e instanceof Error ? e.message : String(e) });
  } finally {
    clearInterval(keepTicking);
  }
}

export function skeletonTemplate(name: string, role: string): string {
  return `Hello,

As we discussed on Livechat, I've raised this ticket regarding [your request].

[Conversation summary, relevant checks or offers, and their outcomes]

[Reason for escalation and the next update]

Kind regards,

${name || '[Nama — isi di Tools → Settings]'}
${role || 'Live Chat Representative'}`;
}
