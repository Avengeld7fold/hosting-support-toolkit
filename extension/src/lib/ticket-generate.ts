import { askAi, vTickets, type AiResult, type ExtractedTicket } from './ai';
import { sanitizeText } from './sanitize';
import { storageSet } from './storage';

export const TICKET_GENERATE_KEY = 'ticket-generate:latest';

export type TicketTemplateId = 'v1' | 'v2';

export interface TicketGenerateState {
  status: 'running' | 'done' | 'error';
  startedAt: number;
  updatedAt?: number;
  tones: string[];
  template: TicketTemplateId;
  result?: { title: string; body: string }[];
  error?: string;
  raw?: string;
}

const TASK_MAP: Record<TicketTemplateId, string> = {
  v1: 'ticket_extract',
  v2: 'ticket_extract_v2',
};

export async function runTicketGeneration(transcript: string, tones: string[], template: TicketTemplateId = 'v1'): Promise<void> {
  const startedAt = Date.now();
  const state: TicketGenerateState = { status: 'running', startedAt, updatedAt: startedAt, tones, template };

  await storageSet(TICKET_GENERATE_KEY, state);

  // Jaga worker tetap hidup — sync updatedAt setiap 30s via interval
  const keepTicking = setInterval(() => {
    void storageSet(TICKET_GENERATE_KEY, { ...state, updatedAt: Date.now() });
  }, 30_000);

  try {
    const context: { transcript: string; tone?: string[] } = {
      transcript: sanitizeText(transcript).slice(0, 60_000),
    };
    if (tones.length > 0) context.tone = tones;

    const res: AiResult<ExtractedTicket[]> = await askAi(TASK_MAP[template], context, vTickets);

    if (res.ok) {
      const result = res.data.map((t) => ({ title: t.ticket_title, body: t.body }));
      await storageSet(TICKET_GENERATE_KEY, { status: 'done', startedAt, updatedAt: Date.now(), tones, template, result });
    } else {
      await storageSet(TICKET_GENERATE_KEY, { status: 'error', startedAt, updatedAt: Date.now(), tones, template, error: res.error, raw: res.raw });
    }
  } finally {
    clearInterval(keepTicking);
  }
}

export function skeletonTemplate(name: string, role: string, template: TicketTemplateId = 'v1'): string {
  if (template === 'v2') return skeletonTemplateV2(name, role);
  return skeletonTemplateV1(name, role);
}

function skeletonTemplateV1(name: string, role: string): string {
  return `Hello,

I am raising this ticket, as per our live chat conversation, regarding the issue you are experiencing.

The affected domain/service is: [detected by AI]

Details identified from the chat investigation:
[detected by AI]

Following the steps below will reproduce the issue:
[detected by AI]

Our team will further investigate the issue and will update you in more detail once it is resolved.

Please feel free to send any additional information that you see fit.

Kind regards,

${name || '[Nama — isi di Tools → Settings]'}
${role || 'Live Chat Representative'}`;
}

function skeletonTemplateV2(name: string, role: string): string {
  return `Hello,

I am raising this ticket on behalf of the customer regarding [detected by AI].

Account Summary:
* [detected by AI]
* [detected by AI]

Investigation Summary:
[detected by AI]

Customer Request:
* [detected by AI]

Action Required:
* [detected by AI]

[detected by AI]

Best regards,

${name || '[Nama — isi di Tools → Settings]'}
${role || 'Live Chat Representative'}`;
}
