import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { ModelChoice } from '../ai.ts';
import { jsonInstruction, parseReply } from './llm-json.ts';

const TIMEOUT_MS = 5 * 60_000;

/** Asks the Claude adapter for a session without tools, settings, hooks or MCP servers; other agents ignore it. */
const NO_TOOLS_META = { disableBuiltInTools: true, claudeCode: { options: { tools: [], settingSources: [], strictMcpConfig: true } } };

interface Message {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: any;
  result?: any;
  error?: { code: number; message: string; data?: unknown };
}

interface SelectValue {
  value: string;
  name: string;
}

interface ConfigOption {
  id: string;
  category?: string;
  type: string;
  currentValue: string;
  options: (SelectValue | { group: string; options: SelectValue[] })[];
}

interface PermissionOption {
  optionId: string;
  kind: string;
}

class AgentError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const modelOption = (options: ConfigOption[] | undefined) => options?.find((o) => o.category === 'model' && o.type === 'select');

const flatten = (option: ConfigOption): ModelChoice[] =>
  option.options.flatMap((o) => ('group' in o ? o.options : [o])).map((o) => ({ value: o.value, name: o.name }));

export function refusal(options: PermissionOption[]) {
  const reject = options.find((o) => o.kind === 'reject_once') ?? options.find((o) => o.kind === 'reject_always');
  return { outcome: reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } };
}

/**
 * Removes a finished session's working directory. On Windows a directory can't be deleted while a
 * process still holds it as its cwd, and the agent may not have let go the moment the request ends,
 * so retry to catch it once it does. Never throws: a failed cleanup must not discard the reply, and a
 * directory left behind is an empty temp folder the OS will reclaim.
 */
function removeDir(cwd: string): void {
  void rm(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => undefined);
}

/** One agent process spoken to over the Agent Client Protocol, with a new session for each request. */
export class Agent {
  readonly #proc: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
  readonly #replies = new Map<string, string[]>();
  readonly #started: Promise<any>;
  #next = 0;
  #stderr = '';
  exited = false;
  choices: ModelChoice[] = [];

  constructor(command: string) {
    this.#proc = spawn(command, { shell: true, stdio: 'pipe', env: process.env });
    createInterface({ input: this.#proc.stdout }).on('line', (line) => this.#receive(line));
    this.#proc.stderr.on('data', (d) => (this.#stderr = (this.#stderr + d).slice(-4000)));
    this.#proc.stdin.on('error', () => undefined);
    this.#proc.on('error', (error) => this.#stop(error));
    this.#proc.on('exit', (code, signal) => {
      const last = this.#stderr.trim().split('\n').at(-1);
      this.#stop(new Error(`The agent stopped (${signal ?? `exit code ${code}`})${last ? `: ${last}` : ''}`));
    });
    this.#started = this.#request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'open-chessame', version: '1' },
    });
    this.#started.catch(() => undefined);
  }

  async ask(system: string, prompt: string, model?: string, schema?: object): Promise<unknown> {
    const { agentCapabilities: caps } = await this.#started;
    const systemPrompt = !!caps?.sessionCapabilities?.systemPrompt?.mode?.override;
    const cwd = mkdtempSync(join(tmpdir(), 'chessame-agent-'));
    try {
      const session = await this.#request('session/new', {
        cwd,
        mcpServers: [],
        ...(systemPrompt && { systemPrompt: { mode: 'override', content: [{ type: 'text', text: system }] } }),
        _meta: NO_TOOLS_META,
      });
      const id: string = session.sessionId;
      try {
        const option = modelOption(session.configOptions);
        this.choices = option ? flatten(option) : [];
        if (option && model && option.currentValue !== model && this.choices.some((c) => c.value === model)) {
          await this.#request('session/set_config_option', { sessionId: id, configId: option.id, value: model });
        }
        const text = [systemPrompt ? '' : system, prompt, schema ? jsonInstruction(schema) : ''].filter(Boolean).join('\n\n');
        const reply = await this.#prompt(id, text);
        return schema ? await parseReply(reply, schema, (again) => this.#prompt(id, again)) : reply.trim();
      } finally {
        if (caps?.sessionCapabilities?.close) this.#request('session/close', { sessionId: id }).catch(() => undefined);
      }
    } catch (error) {
      if (error instanceof AgentError && error.code === -32000) throw new Error(`Sign in to the agent in its own app or terminal first. It said: ${error.message}`);
      throw error;
    } finally {
      removeDir(cwd);
    }
  }

  stop() {
    this.#proc.stdin.end();
    this.#proc.kill();
  }

  async #prompt(sessionId: string, text: string): Promise<string> {
    this.#replies.set(sessionId, []);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.#send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } });
        reject(new Error(`The agent took longer than ${TIMEOUT_MS / 60_000} minutes`));
      }, TIMEOUT_MS);
    });
    try {
      const { stopReason } = await Promise.race([this.#request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] }), timeout]);
      const reply = this.#replies.get(sessionId)!.join('');
      if (stopReason === 'refusal') throw new Error('The agent refused to answer');
      if (!reply.trim()) throw new Error(`The agent stopped without answering (${stopReason})`);
      return reply;
    } finally {
      clearTimeout(timer);
      this.#replies.delete(sessionId);
    }
  }

  #request(method: string, params: object): Promise<any> {
    if (this.exited) return Promise.reject(new Error('The agent has stopped'));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#send({ jsonrpc: '2.0', id, method, params });
    });
  }

  #send(message: Message) {
    if (!this.exited) this.#proc.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #receive(line: string) {
    let message: Message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.method && message.id !== undefined) return this.#answer(message);
    if (message.method === 'session/update') {
      const { sessionId, update } = message.params ?? {};
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') this.#replies.get(sessionId)?.push(update.content.text);
      return;
    }
    const pending = typeof message.id === 'number' ? this.#pending.get(message.id) : undefined;
    if (!pending) return;
    this.#pending.delete(message.id as number);
    if (message.error) pending.reject(new AgentError(message.error.code, message.error.message));
    else pending.resolve(message.result ?? {});
  }

  #answer(request: Message) {
    if (request.method === 'session/request_permission') {
      this.#send({ jsonrpc: '2.0', id: request.id, result: refusal(request.params?.options ?? []) });
    } else {
      this.#send({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: `${request.method} is not supported` } });
    }
  }

  #stop(error: Error) {
    if (this.exited) return;
    this.exited = true;
    for (const { reject } of this.#pending.values()) reject(error);
    this.#pending.clear();
  }
}

const running: Map<string, Agent> = ((globalThis as { chessameAgents?: Map<string, Agent> }).chessameAgents ??= new Map());

export function agentFor(command: string): Agent {
  let agent = running.get(command);
  if (!agent || agent.exited) running.set(command, (agent = new Agent(command)));
  return agent;
}

export function stopAgents(keep?: string) {
  for (const [command, agent] of running) {
    if (command === keep) continue;
    agent.stop();
    running.delete(command);
  }
}
