import type { DatabaseSync } from 'node:sqlite';
import { AGENT_PRESETS, type AiSetup, type ModelChoice, OLLAMA_URL, TIERS, type Tier, agentModel, isAgentPreset, isReady } from '../ai.ts';
import { agentFor, stopAgents } from './acp.ts';
import { type Call, usesClaudeCli } from './claude.ts';
import { callLocal } from './local-llm.ts';
import { getSetting, setSetting } from './progress.ts';

const KEY = 'ai';

export function aiSetup(db: DatabaseSync): AiSetup {
  try {
    return readSetup(JSON.parse(getSetting(db, KEY) ?? '')) ?? { kind: 'none' };
  } catch {
    return { kind: 'none' };
  }
}

export function setAiSetup(db: DatabaseSync, setup: AiSetup) {
  setSetting(db, KEY, JSON.stringify(setup));
  stopAgents(setup.kind === 'agent' ? setup.command : undefined);
}

export const aiReady = (db: DatabaseSync) => usesClaudeCli() || isReady(aiSetup(db));

const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value.trim().slice(0, 500) : fallback);

/** A setup from untrusted input, or undefined if it isn't one. */
export function readSetup(input: any): AiSetup | undefined {
  if (input?.kind === 'none') return { kind: 'none' };
  if (input?.kind === 'local') return { kind: 'local', url: text(input.url, OLLAMA_URL), model: text(input.model) };
  if (input?.kind !== 'agent') return;
  const preset = isAgentPreset(input.preset) ? input.preset : 'custom';
  const choices: ModelChoice[] = Array.isArray(input.choices)
    ? input.choices.filter((c: any) => typeof c?.value === 'string').map((c: any) => ({ value: c.value, name: text(c.name, c.value) })) : [];
  const models: Partial<Record<Tier, string>> = {};
  for (const { id } of TIERS) if (typeof input.models?.[id] === 'string') models[id] = text(input.models[id]);
  const command = input.command === undefined ? AGENT_PRESETS.find((p) => p.id === preset)!.command : text(input.command);
  return { kind: 'agent', preset, command, models, choices };
}

const notSetUp = () => Promise.reject(new Error('No AI coach is set up. Choose one on Profile.'));

export function backendFor(setup: AiSetup): Call {
  if (!isReady(setup)) return notSetUp;
  if (setup.kind === 'agent') return (tier, system, prompt, schema) => agentFor(setup.command).ask(system, prompt, agentModel(setup, tier), schema);
  if (setup.kind === 'local') return (_tier, system, prompt, schema) => callLocal(setup, system, prompt, schema);
  return notSetUp;
}

export interface TestResult {
  ms: number;
  error?: string;
  choices?: ModelChoice[];
}

const TEST_SCHEMA = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false };

export async function testAi(setup: AiSetup): Promise<TestResult> {
  const start = performance.now();
  const ms = () => Math.round(performance.now() - start);
  try {
    const reply = await backendFor(setup)('sonnet', 'You check that a connection to a chess coaching app works.', 'Reply with ok set to true.', TEST_SCHEMA) as { ok: boolean };
    if (reply.ok !== true) throw new Error('The reply was not the one asked for');
    return { ms: ms(), ...(setup.kind === 'agent' && { choices: agentFor(setup.command).choices }) };
  } catch (error) {
    return { ms: ms(), error: (error as Error).message };
  }
}
