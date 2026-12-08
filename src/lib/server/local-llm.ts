import http from 'node:http';
import https from 'node:https';
import { parseReply } from './llm-json.ts';

const TIMEOUT_MS = 15 * 60_000;
/** Stops a model that keeps writing inside its JSON. Real replies are under 1,000 tokens. */
const MAX_TOKENS = 2048;

interface Reply {
  status: number;
  body: any;
}

/** A JSON request without fetch's five-minute wait for headers, which a large local model can exceed while it loads or queues. */
function send(method: 'GET' | 'POST', url: string, body?: object, timeout = TIMEOUT_MS): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const data = body && JSON.stringify(body);
    const req = (url.startsWith('https:') ? https : http).request(url, {
      method,
      timeout,
      headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (text += d));
      res.on('end', () => {
        let parsed: unknown = text;
        try {
          parsed = JSON.parse(text);
        } catch {}
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
    });
    req.on('timeout', () => req.destroy(new Error(`${url} took longer than ${timeout / 60_000} minutes`)));
    req.on('error', (error) => reject(new Error(`Could not reach ${url}: ${error.message}`)));
    req.end(data);
  });
}

const failure = (r: Reply) => (typeof r.body === 'object' && r.body ? (r.body.error?.message ?? r.body.error ?? JSON.stringify(r.body)) : String(r.body || r.status));

export const baseUrl = (url: string) => url.trim().replace(/\/+$/, '').replace(/\/v1$/, '');

const ollamaAt = new Map<string, Promise<boolean>>();

/** Ollama's own API can hold a reply to a schema and turn thinking off. */
function isOllama(base: string): Promise<boolean> {
  if (!ollamaAt.has(base)) {
    const check = send('GET', `${base}/api/version`, undefined, 5000).then((r) => r.status === 200 && typeof r.body?.version === 'string', () => false);
    ollamaAt.set(base, check);
    check.then((yes) => yes || ollamaAt.delete(base));
  }
  return ollamaAt.get(base)!;
}

export async function localModels(url: string): Promise<string[]> {
  const base = baseUrl(url);
  const ollama = await isOllama(base);
  const r = await send('GET', ollama ? `${base}/api/tags` : `${base}/v1/models`, undefined, 5000);
  if (r.status !== 200) throw new Error(`${base} would not list its models: ${failure(r)}`);
  return ollama ? r.body.models.map((m: { name: string }) => m.name) : r.body.data.map((m: { id: string }) => m.id);
}

type Chat = { role: 'system' | 'user' | 'assistant'; content: string }[];

const thinkless = new Set<string>();

async function ollamaChat(base: string, model: string, messages: Chat, schema?: object): Promise<string> {
  const think = !thinkless.has(model);
  const r = await send('POST', `${base}/api/chat`, {
    model, messages, stream: false, ...(think && { think: false }), ...(schema && { format: schema }),
    options: { num_ctx: 16384, temperature: 0.2, num_predict: MAX_TOKENS },
  });
  if (r.status !== 200 && think && /think/i.test(failure(r))) {
    thinkless.add(model);
    return ollamaChat(base, model, messages, schema);
  }
  if (r.status !== 200) throw new Error(`Ollama could not answer with ${model}: ${failure(r)}`);
  return r.body.message.content;
}

const reasoning = new Set<string>();

async function openAiChat(base: string, model: string, messages: Chat, schema?: object): Promise<string> {
  const quiet = !reasoning.has(`${base} ${model}`);
  const r = await send('POST', `${base}/v1/chat/completions`, {
    model, messages, temperature: 0.2, max_tokens: MAX_TOKENS, ...(quiet && { reasoning_effort: 'none' }),
    ...(schema && { response_format: { type: 'json_schema', json_schema: { name: 'reply', schema, strict: true } } }),
  });
  if (r.status !== 200 && quiet && /reasoning/i.test(failure(r))) {
    reasoning.add(`${base} ${model}`);
    return openAiChat(base, model, messages, schema);
  }
  if (r.status !== 200) throw new Error(`${base} could not answer with ${model}: ${failure(r)}`);
  return r.body.choices[0].message.content;
}

export async function callLocal(setup: { url: string; model: string }, system: string, prompt: string, schema?: object): Promise<unknown> {
  const base = baseUrl(setup.url);
  const chat = (await isOllama(base)) ? ollamaChat : openAiChat;
  const messages: Chat = [{ role: 'system', content: system }, { role: 'user', content: prompt }];
  const reply = await chat(base, setup.model, messages, schema);
  if (!schema) return reply.trim();
  return parseReply(reply, schema, (again) => chat(base, setup.model, [...messages, { role: 'assistant', content: reply }, { role: 'user', content: again }], schema));
}
