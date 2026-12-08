import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { agentFor, refusal, stopAgents } from '../src/lib/server/acp.ts';
import { backendFor, readSetup } from '../src/lib/server/ai.ts';
import { callClaude, factChecks, routeAi } from '../src/lib/server/claude.ts';
import { lastJsonObject, schemaProblems } from '../src/lib/server/llm-json.ts';
import { callLocal, localModels } from '../src/lib/server/local-llm.ts';

const SCHEMA = { type: 'object', properties: { understood: { type: 'boolean' }, feedback: { type: 'string' } }, required: ['understood', 'feedback'], additionalProperties: false };

after(() => stopAgents());

test('the last JSON object in a reply is found among prose and code fences', () => {
  assert.deepEqual(lastJsonObject('Sure! {"a": 1} and then ```json\n{"b": {"c": "}{"}}\n```'), { b: { c: '}{' } });
  assert.deepEqual(lastJsonObject('{ not json } {"ok": true} trailing {'), { ok: true });
  assert.throws(() => lastJsonObject('no object here'), /no JSON object/);
});

test('a reply is checked against its schema', () => {
  assert.deepEqual(schemaProblems({ understood: true, feedback: 'Good.' }, SCHEMA), []);
  assert.deepEqual(schemaProblems({ understood: 'yes' }, SCHEMA), ['the reply has no "feedback"', '"understood" must be true or false']);
  const theme = { type: 'object', properties: { theme: { type: 'string', enum: ['fork', 'pin'] } }, required: ['theme'] };
  assert.deepEqual(schemaProblems({ theme: 'skewer' }, theme), ['"theme" must be one of "fork", "pin"']);
  const wrong = { type: 'object', properties: { wrong: { type: 'array', items: { type: 'string' }, minItems: 2 } }, required: ['wrong'] };
  assert.deepEqual(schemaProblems({ wrong: [3] }, wrong), ['"wrong" needs at least 2 items', '"wrong"[0] must be a string']);
});

test('an agent with no setup is never called', async () => {
  await assert.rejects(backendFor({ kind: 'none' })('sonnet', 'system', 'prompt'), /No AI coach is set up/);
  await assert.rejects(backendFor({ kind: 'local', url: 'http://localhost:1', model: '' })('sonnet', 'system', 'prompt'), /No AI coach is set up/);
});

test('a saved setup is read defensively', () => {
  assert.deepEqual(readSetup({ kind: 'agent', preset: 'gemini' }), { kind: 'agent', preset: 'gemini', command: 'gemini --acp', models: {}, choices: [] });
  assert.deepEqual(readSetup({ kind: 'agent', preset: 'nope', command: ' my-agent --acp ', models: { sonnet: 'fast', opus: 3 } }),
    { kind: 'agent', preset: 'custom', command: 'my-agent --acp', models: { sonnet: 'fast' }, choices: [] });
  assert.deepEqual(readSetup({ kind: 'local', model: 'qwen3.6:35b' }), { kind: 'local', url: 'http://localhost:11434', model: 'qwen3.6:35b' });
  assert.equal(readSetup({ kind: 'api-key' }), undefined);
});

test('requests go to the routed coach, or to the claude CLI when CHESSAME_AI says so', async () => {
  const seen: string[] = [];
  const path = process.env.PATH;
  routeAi(() => async (model, system, prompt) => (seen.push(`${model}|${system}|${prompt}`), 'routed'), () => false);
  try {
    assert.equal(await callClaude('opus', 'sys', 'hi'), 'routed');
    assert.deepEqual(seen, ['opus|sys|hi']);
    assert.equal(factChecks(), false);
    process.env.CHESSAME_AI = 'claude-cli';
    process.env.PATH = '/nonexistent';
    await assert.rejects(callClaude('sonnet', 'sys', 'hi'), /ENOENT/);
  } finally {
    delete process.env.CHESSAME_AI;
    process.env.PATH = path;
    delete (globalThis as { chessameAi?: unknown }).chessameAi;
  }
});

test('the agent is turned down whenever it asks permission', () => {
  const options = [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'always', kind: 'allow_always' }, { optionId: 'no', kind: 'reject_once' }];
  assert.deepEqual(refusal(options), { outcome: { outcome: 'selected', optionId: 'no' } });
  assert.deepEqual(refusal([{ optionId: 'yes', kind: 'allow_once' }]), { outcome: { outcome: 'cancelled' } });
});

/** An ACP agent that logs what it is sent, asks permission once per prompt, and answers badly on the first try. */
const FAKE_AGENT = `
const fs = require('node:fs');
const readline = require('node:readline');
const log = process.argv[2];
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
const pending = new Map();
let asked = 0;
let prompts = 0;
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  fs.appendFileSync(log, line + '\\n');
  if (!m.method) return pending.get(m.id)?.(m.result);
  const reply = (result) => send({ id: m.id, result });
  if (m.method === 'initialize') return reply({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { close: {}, systemPrompt: { mode: { override: {} } } } } });
  if (m.method === 'session/new') {
    const empty = fs.readdirSync(m.params.cwd).length === 0;
    return reply({ sessionId: 's' + empty, configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'default',
      options: [{ value: 'default', name: 'Default' }, { group: 'claude', name: 'Claude', options: [{ value: 'sonnet', name: 'Sonnet' }] }] }] });
  }
  if (m.method === 'session/set_config_option' || m.method === 'session/close') return reply({});
  if (m.method === 'session/prompt') {
    const sessionId = m.params.sessionId;
    const id = 'p' + asked++;
    pending.set(id, (result) => {
      const say = (text) => send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
      if (prompts++ === 0) say('Here you go: {"understood": "maybe"}');
      else { say('{"understood": true, '); say('"feedback": "' + result.outcome.optionId + '"}'); }
      reply({ stopReason: 'end_turn' });
    });
    send({ id, method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: 't' }, options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'reject', kind: 'reject_once' }] } });
  }
});
`;

test('an ACP agent gets a fresh empty folder, no tools, the chosen model, and a second try at the JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-acp-'));
  const log = join(dir, 'log');
  writeFileSync(join(dir, 'agent.cjs'), FAKE_AGENT);
  const agent = agentFor(`node ${JSON.stringify(join(dir, 'agent.cjs'))} ${JSON.stringify(log)}`);
  const reply = await agent.ask('You grade answers.', 'Grade this.', 'sonnet', SCHEMA);
  assert.deepEqual(reply, { understood: true, feedback: 'reject' });
  assert.deepEqual(agent.choices, [{ value: 'default', name: 'Default' }, { value: 'sonnet', name: 'Sonnet' }]);

  const read = () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (let i = 0; i < 100 && !read().some((m) => m.method === 'session/close'); i++) await new Promise((r) => setTimeout(r, 20));
  const sent = read();
  const call = (method: string) => sent.filter((m) => m.method === method).map((m) => m.params);
  assert.deepEqual(call('initialize')[0].clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
  const [session] = call('session/new');
  assert.deepEqual(session.mcpServers, []);
  assert.deepEqual(session.systemPrompt, { mode: 'override', content: [{ type: 'text', text: 'You grade answers.' }] });
  assert.deepEqual(session._meta.claudeCode.options.tools, []);
  assert.deepEqual(call('session/set_config_option'), [{ sessionId: 'strue', configId: 'model', value: 'sonnet' }]);
  const prompts = call('session/prompt').map((p) => p.prompt[0].text);
  assert.match(prompts[0], /^Grade this\.\n\nReply with only a JSON object/);
  assert.match(prompts[1], /could not be used: the reply has no "feedback"; "understood" must be true or false/);
  assert.deepEqual(sent.filter((m) => !m.method && m.result?.outcome).map((m) => m.result.outcome.optionId), ['reject', 'reject']);
  assert.deepEqual(call('session/close'), [{ sessionId: 'strue' }]);
});

test('an agent that cannot start says why', async () => {
  await assert.rejects(agentFor('exit 3').ask('s', 'p'), /The agent stopped \(exit code 3\)/);
});

function serve(handle: (req: IncomingMessage, body: any, res: ServerResponse) => void): Promise<{ url: string; close: () => void }> {
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => handle(req, text ? JSON.parse(text) : undefined, res));
  });
  return new Promise((resolve) => server.listen(0, () => resolve({ url: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => server.close() })));
}

const reply = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

test('Ollama is asked for JSON matching the schema, without thinking, and asked again without the think flag if the model refuses it', async () => {
  const bodies: any[] = [];
  const ollama = await serve((req, body, res) => {
    if (req.url === '/api/version') return reply(res, 200, { version: '0.35.1' });
    if (req.url === '/api/tags') return reply(res, 200, { models: [{ name: 'gemma4:26b' }, { name: 'qwen3.6:35b' }] });
    bodies.push(body);
    if ('think' in body && body.model === 'old') return reply(res, 400, { error: '"old" does not support thinking' });
    reply(res, 200, { message: { content: body.format ? '{"understood": true, "feedback": "Right."}' : ' Because. ' } });
  });
  try {
    assert.deepEqual(await localModels(`${ollama.url}/`), ['gemma4:26b', 'qwen3.6:35b']);
    assert.deepEqual(await callLocal({ url: ollama.url, model: 'qwen3.6:35b' }, 'sys', 'Grade this.', SCHEMA), { understood: true, feedback: 'Right.' });
    assert.equal(bodies[0].think, false);
    assert.equal(bodies[0].stream, false);
    assert.deepEqual(bodies[0].format, SCHEMA);
    assert.deepEqual(bodies[0].options, { num_ctx: 16384, temperature: 0.2, num_predict: 2048 });
    assert.deepEqual(bodies[0].messages, [{ role: 'system', content: 'sys' }, { role: 'user', content: 'Grade this.' }]);
    assert.equal(await callLocal({ url: ollama.url, model: 'old' }, 'sys', 'Why?'), 'Because.');
    assert.equal('think' in bodies.at(-1), false);
  } finally {
    ollama.close();
  }
});

test('another server is spoken to through its OpenAI-compatible API, with a strict JSON schema and no reasoning', async () => {
  const bodies: any[] = [];
  const server = await serve((req, body, res) => {
    if (req.url === '/v1/models') return reply(res, 200, { data: [{ id: 'local-model' }] });
    if (req.url !== '/v1/chat/completions') return reply(res, 404, { error: 'not found' });
    if (body.model === 'plain' && 'reasoning_effort' in body) return reply(res, 400, { error: { message: 'Unrecognized request argument: reasoning_effort' } });
    if (body.model === 'plain') return reply(res, 200, { choices: [{ message: { content: 'Plainly.' } }] });
    bodies.push(body);
    reply(res, 200, { choices: [{ message: { content: bodies.length === 1 ? 'oops' : '{"understood": false, "feedback": "Not quite."}' } }] });
  });
  try {
    assert.deepEqual(await localModels(`${server.url}/v1`), ['local-model']);
    assert.deepEqual(await callLocal({ url: `${server.url}/v1`, model: 'local-model' }, 'sys', 'Grade this.', SCHEMA), { understood: false, feedback: 'Not quite.' });
    assert.deepEqual(bodies[0].response_format, { type: 'json_schema', json_schema: { name: 'reply', schema: SCHEMA, strict: true } });
    assert.equal(bodies[0].reasoning_effort, 'none');
    assert.equal(await callLocal({ url: server.url, model: 'plain' }, 'sys', 'Why?'), 'Plainly.');
    assert.deepEqual(bodies[1].messages.slice(2).map((m: { role: string }) => m.role), ['assistant', 'user']);
    assert.match(bodies[1].messages[3].content, /no JSON object/);
  } finally {
    server.close();
  }
});
