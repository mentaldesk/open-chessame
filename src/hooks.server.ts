import { aiSetup, backendFor } from '#lib/server/ai.ts';
import { routeAi } from '#lib/server/claude.ts';
import { explainAhead } from '#lib/server/slips.ts';
import { warmSpeech } from '#lib/server/speech.ts';
import { syncer } from '#lib/server/syncer.ts';
import { appDb } from '#lib/server/tree.ts';

export function init() {
  routeAi(() => backendFor(aiSetup(appDb())), () => aiSetup(appDb()).kind !== 'local');
  warmSpeech();
  explainAhead(appDb());
  void syncer.sync();
}
