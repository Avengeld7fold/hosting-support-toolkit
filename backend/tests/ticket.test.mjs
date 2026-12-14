import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';

const temp = mkdtempSync(resolve(tmpdir(), 'hst-ticket-test-'));
const bundle = (source, name) => {
  const output = resolve(temp, name + '.mjs');
  execFileSync(resolve('node_modules/.bin/esbuild'), [source, '--bundle', '--platform=node', '--format=esm', '--outfile=' + output], { stdio: 'pipe' });
  return import(pathToFileURL(output).href);
};
const { validateTicketContent, ticketPrompt } = await bundle('src/lib/ticket.ts', 'ticket');
const { default: app } = await bundle('src/routes/ai.ts', 'route');
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(temp, { recursive: true, force: true }); });

const transcript = "Client: example.com returns 503. Agent: I reproduced it and restarted Node.js, but it still returns 503. Client: Please escalate.";
const valid = {
  tickets: [{
    department: 'technical', ticket_title: '503 error on example.com',
    evidence: ['example.com returns 503.', 'I reproduced it and restarted Node.js, but it still returns 503.', 'Please escalate.'],
    body: "As we discussed on Livechat, I've raised this ticket regarding the 503 error on your website. I reproduced the issue and restarted Node.js, but it still returns 503. We'll update you here once we have more information.",
  }],
};

test('reject fabricated evidence, bot POV, filler, internal instructions, and excessive length', () => {
  assert.deepEqual(validateTicketContent(JSON.stringify(valid), transcript), []);
  for (const change of [
    { evidence: ['I checked Apache logs.'] },
    { body: valid.tickets[0].body + ' Orbi confirmed it.' },
    { body: valid.tickets[0].body + ' Rest assured our dedicated team is working on it.' },
    { body: valid.tickets[0].body + ' Please investigate the logs.' },
    { body: valid.tickets[0].body + ' word'.repeat(220) },
  ]) {
    assert.ok(validateTicketContent(JSON.stringify({ tickets: [{ ...valid.tickets[0], ...change }] }), transcript).length > 0);
  }
  assert.ok(validateTicketContent('{}', transcript).length > 0);
  assert.ok(ticketPrompt().includes('Orbi messages'));
  assert.ok(ticketPrompt().includes('hard maximum of 200 words'));
});

test('route rewrites invalid output once and preserves the installed extension contract', async () => {
  const calls = [];
  globalThis.fetch = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content: calls.length === 1 ? '{}' : JSON.stringify(valid) }, finish_reason: 'stop' }] });
  };
  const response = await app.request('/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'ticket_extract', context: { transcript } }) }, { DEEPSEEK_API_KEY: 'test' });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, 'deepseek-flash');
  assert.deepEqual(calls[0].thinking, { type: 'disabled' });
  assert.equal(calls[0].reasoning_effort, 'none');
  assert.equal(calls[1].messages.length, 4);
  const output = JSON.parse((await response.json()).content);
  assert.deepEqual(output, { tickets: [{ ticket_title: valid.tickets[0].ticket_title, body: valid.tickets[0].body }] });
});

test('route enables thinking for high-effort tasks', async () => {
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return Response.json({ choices: [{ message: { content: '{"diagnosis":"test"}' }, finish_reason: 'stop' }] });
  };
  const response = await app.request('/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'root_cause', context: {} }) }, { DEEPSEEK_API_KEY: 'test' });
  assert.equal(response.status, 200);
  assert.equal(requestBody.model, 'deepseek-flash');
  assert.deepEqual(requestBody.thinking, { type: 'enabled' });
  assert.equal(requestBody.reasoning_effort, 'high');
});

test('route falls back to V4 Pro when Flash is unavailable', async () => {
  const models = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    models.push(body.model);
    if (models.length === 1) throw new DOMException('timed out', 'TimeoutError');
    return Response.json({ choices: [{ message: { content: JSON.stringify(valid) }, finish_reason: 'stop' }] });
  };
  const response = await app.request('/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'ticket_extract', context: { transcript } }) }, { DEEPSEEK_API_KEY: 'test' });
  assert.equal(response.status, 200);
  assert.deepEqual(models, ['deepseek-flash', 'deepseek-v4-pro']);
});

test('route fails closed after one retry and rejects empty transcript before upstream request', async () => {
  let count = 0;
  globalThis.fetch = async () => { count++; return Response.json({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }); };
  const request = (transcript) => app.request('/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'ticket_extract_v2', context: { transcript } }) }, { DEEPSEEK_API_KEY: 'test' });
  assert.equal((await request(transcript)).status, 502);
  assert.equal(count, 2);
  assert.equal((await request(' ')).status, 400);
  assert.equal(count, 2);
});
