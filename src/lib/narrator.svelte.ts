import { page } from '$app/state';
import { post } from './line.ts';
import { VOICES, isVoice } from './voices.ts';

const read = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch {
    // Narration still works for this visit without storage.
  }
};

const stored = read('narrator:voice');
const state = $state({ on: read('narrator:on') === '1', speaking: '', loading: '' });
const heard = new Set<string>();
let audio: HTMLAudioElement | undefined;

export const narrator = {
  get on() {
    return state.on;
  },
  set on(value: boolean) {
    state.on = value;
    write('narrator:on', value ? '1' : '0');
    if (!value) narrator.stop();
  },
  get voice() {
    return [page.data.voice, stored].find(isVoice) ?? VOICES[0].id;
  },
  /** Voices used to be kept in the browser; one chosen there moves to the server once. */
  async carryOverVoice() {
    if (stored === null) return;
    if (!page.data.voice && isVoice(stored)) await post('/api/profile', { voice: stored });
    write('narrator:voice', null);
  },
  /** The key of what is being spoken or prepared, or an empty string. */
  get speaking() {
    return state.speaking || state.loading;
  },
  get loading() {
    return !!state.loading;
  },

  stop() {
    audio?.pause();
    audio = undefined;
    state.speaking = '';
    state.loading = '';
  },

  /** Speaks something once per visit; `again` replays it on request. */
  async say(key: string, query: string, again = false) {
    if (!again && (!state.on || heard.has(key))) return;
    narrator.stop();
    const mine = new Audio(`/api/speech?${query}&voice=${narrator.voice}`);
    audio = mine;
    state.loading = key;
    mine.onplaying = () => {
      heard.add(key);
      if (audio === mine) [state.loading, state.speaking] = ['', key];
    };
    mine.onended = mine.onerror = () => {
      if (audio === mine) narrator.stop();
    };
    try {
      await mine.play();
    } catch {
      if (audio === mine) narrator.stop();
    }
  },
};
