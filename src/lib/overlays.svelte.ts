type Layer = 'power' | 'tactics';

/** Which board overlays are on. Pass a storage key to remember the choice in this browser. */
export class Overlays {
  power = $state(false);
  tactics = $state(false);
  #key: string | undefined;

  constructor(key?: string) {
    this.#key = key;
    if (!key) return;
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem(key) ?? '{}');
      this.power = saved.power === true;
      this.tactics = saved.tactics === true;
    } catch {}
  }

  toggle(layer: Layer) {
    this[layer] = !this[layer];
    if (!this.#key) return;
    try {
      globalThis.localStorage?.setItem(this.#key, JSON.stringify({ power: this.power, tactics: this.tactics }));
    } catch {}
  }
}

/** Shared by every page where you study a position; Spar and live play make their own, off each visit. */
export const studyOverlays = new Overlays('board-overlays');
