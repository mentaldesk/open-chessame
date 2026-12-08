export type Tier = 'sonnet' | 'opus';

export const TIERS: { id: Tier; name: string }[] = [
  { id: 'sonnet', name: 'Writing' },
  { id: 'opus', name: 'Fact-checking' },
];

export const AGENT_PRESETS = [
  { id: 'claude', name: 'Claude Code', command: 'npx -y @agentclientprotocol/claude-agent-acp' },
  { id: 'codex', name: 'Codex', command: 'npx -y @agentclientprotocol/codex-acp' },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini --acp' },
  { id: 'copilot', name: 'Copilot CLI', command: 'copilot --acp' },
  { id: 'custom', name: 'Custom command', command: '' },
] as const;

export type AgentPreset = (typeof AGENT_PRESETS)[number]['id'];

export interface ModelChoice {
  value: string;
  name: string;
}

export type AiSetup =
  | { kind: 'none' }
  | {
      kind: 'agent';
      preset: AgentPreset;
      command: string;
      models: Partial<Record<Tier, string>>;
      choices: ModelChoice[];
    }
  | { kind: 'local'; url: string; model: string };

export const OLLAMA_URL = 'http://localhost:11434';

export const isAgentPreset = (id: unknown): id is AgentPreset => AGENT_PRESETS.some((p) => p.id === id);

export const isReady = (setup: AiSetup) =>
  setup.kind === 'agent' ? !!setup.command.trim() : setup.kind === 'local' ? !!(setup.url.trim() && setup.model.trim()) : false;

/** The model chosen for a tier; unchosen, the agent's model named after the tier if it offers one. Empty means the agent's default. */
export const agentModel = (setup: Extract<AiSetup, { kind: 'agent' }>, tier: string) =>
  setup.models[tier as Tier] ?? (setup.choices.some((c) => c.value === tier) ? tier : '');
