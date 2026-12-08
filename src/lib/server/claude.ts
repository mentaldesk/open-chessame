import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export type Call = (model: string, system: string, prompt: string, schema?: object) => Promise<unknown>;

const route = globalThis as { chessameAi?: { pick: () => Call; checks: () => boolean } };

/** Sends the app's requests to the AI coach the player chose. Without it, as in the pipeline scripts, they go to the claude CLI. */
export function routeAi(pick: () => Call, checks: () => boolean) {
  route.chessameAi = { pick, checks };
}

export const usesClaudeCli = () => process.env.CHESSAME_AI === 'claude-cli' || !route.chessameAi;

export const factChecks = () => usesClaudeCli() || route.chessameAi!.checks();

/** Asks the AI coach. `model` is the claude CLI's model name, which an agent's setup maps to its own models. With a schema the reply is parsed JSON, otherwise text. */
export function callClaude<T = string>(model: string, system: string, prompt: string, schema?: object): Promise<T> {
  const call = usesClaudeCli() ? claudeCli : route.chessameAi!.pick();
  return call(model, system, prompt, schema) as Promise<T>;
}

function claudeCli(model: string, system: string, prompt: string, schema?: object): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const args = ['-p', '--model', model, '--output-format', 'json', '--tools', '', '--strict-mcp-config',
      '--no-session-persistence', '--system-prompt', system];
    if (schema) args.push('--json-schema', JSON.stringify(schema));
    const proc = spawn('claude', args, { cwd: tmpdir() });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => (out += d));
    proc.stderr.on('data', (d) => (err += d));
    proc.on('error', reject);
    proc.on('close', (code) => {
      try {
        const reply = JSON.parse(out);
        if (reply.is_error) throw new Error(reply.result);
        resolve(schema ? (reply.structured_output ?? JSON.parse(reply.result)) : reply.result);
      } catch (error) {
        reject(new Error(`claude exited ${code}: ${err || (error as Error).message || out.slice(0, 300)}`));
      }
    });
    proc.stdin.end(prompt);
  });
}

export function stringSchema(...keys: string[]) {
  return {
    type: 'object',
    properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])),
    required: keys,
    additionalProperties: false,
  };
}
