import assert from 'node:assert/strict';
import { ticketCases } from './ticket-cases.mjs';

const endpoint = process.env.TICKET_TEST_ENDPOINT || 'https://hosting-support-toolkit-backend.erwinzainal95.workers.dev/api/ai';
const cases = [...ticketCases.map((input) => ({ ...input, task: 'ticket_extract' })), { ...ticketCases[1], task: 'ticket_extract_v2' }];
const results = await Promise.allSettled(cases.map(async (input) => {
  const start = Date.now();
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ task: input.task, context: { transcript: input.transcript } }),
    signal: AbortSignal.timeout(145_000),
  });
  const envelope = await response.json();
  assert.equal(response.status, 200, `${input.name}: ${envelope.error || response.status}`);
  const output = JSON.parse(envelope.content);
  assert.equal(output.tickets.length, 1, input.name);
  const ticket = output.tickets[0];
  const text = ticket.ticket_title + '\n' + ticket.body;
  for (const pattern of input.required) assert.match(text, pattern, `${input.name}: missing ${pattern}\n${text}`);
  for (const pattern of input.forbidden || []) assert.doesNotMatch(text, pattern, `${input.name}: forbidden ${pattern}\n${text}`);
  assert.doesNotMatch(text, /\b(?:Orbi|AI Agent|the customer|the client|Customer reported)\b|rest assured|our dedicated team|test-trace|test-conversation/i);
  assert.match(ticket.body, /^As we discussed on Livechat,/);
  const words = ticket.body.trim().split(/\s+/).length;
  assert.ok(words <= 200, input.name);
  return { case: input.name, task: input.task, words, seconds: Math.round((Date.now() - start) / 1000), ...ticket };
}));
for (const result of results) {
  console.log(result.status === 'fulfilled' ? JSON.stringify(result.value, null, 2) : String(result.reason));
}
if (results.some((result) => result.status === 'rejected')) process.exitCode = 1;
