import type { Step } from './line.ts';
import { narrator } from './narrator.svelte.ts';
import type { Show } from './server/slips.ts';
import type { Beat } from './types.ts';

type Spoken = Omit<Show, 'beats'> & { beats: (Beat & { clip: string })[] };

const BETWEEN_BEATS = 350;
const BETWEEN_MOVES = 700;
const CATCH_UP = 350;

/** The coach walking a lesson line: each move is played, then its beats are spoken while the board follows. */
export class Tour {
  active = $state(false);
  paused = $state(false);
  loading = $state(false);
  error = $state('');
  /** The step of the line being explained. */
  at = $state(0);
  show = $state<Spoken>();
  beat = $state(0);
  private line = $state<Beat['line']>('played');
  private step = $state(0);
  private run = 0;
  private audio: HTMLAudioElement | undefined;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private ready = new Map<string, Promise<Spoken>>();

  constructor(private opening: () => string, private onstep: (index: number) => void) {}

  /** What the board should show in place of the lesson position, while a beat has it somewhere else. */
  get frame() {
    return this.active && this.show ? this.show.lines[this.line][this.step] : undefined;
  }

  get shapes() {
    const beat = this.show?.beats[this.beat];
    return this.active && beat && beat.line === this.line && beat.step === this.step ? beat.shapes : [];
  }

  private fetch(step: Step): Promise<Spoken> {
    const key = step.from + step.move.uci;
    if (!this.ready.has(key)) {
      const url = `/api/speech/show?opening=${this.opening()}&from=${encodeURIComponent(step.from)}&uci=${step.move.uci}&voice=${narrator.voice}`;
      const job = fetch(url).then(async (res) => {
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        return (await res.json()) as Spoken;
      });
      job.catch(() => this.ready.delete(key));
      this.ready.set(key, job);
    }
    return this.ready.get(key)!;
  }

  /** Has the audio for these moves made ahead of time, one move after another. */
  async prepare(steps: Step[]) {
    for (const step of steps.filter((s) => s.move.narrated)) await this.fetch(step).catch(() => undefined);
  }

  private wait(ms: number, then: () => void) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.paused) then();
      else this.resume = then;
    }, ms);
    this.timers.add(timer);
  }

  private resume: (() => void) | undefined;

  private halt() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.audio?.pause();
    this.audio = undefined;
    this.resume = undefined;
  }

  start(steps: Step[], from: number) {
    narrator.stop();
    this.halt();
    this.active = true;
    this.paused = false;
    this.error = '';
    void this.prepare(steps.slice(from));
    void this.explain(steps, from, ++this.run);
  }

  stop() {
    this.run++;
    this.halt();
    this.active = false;
    this.loading = false;
    this.show = undefined;
  }

  toggle() {
    if (!this.active) return;
    this.paused = !this.paused;
    if (this.paused) return void this.audio?.pause();
    if (this.audio) void this.audio.play();
    else if (this.resume) {
      const then = this.resume;
      this.resume = undefined;
      then();
    }
  }

  /** Moves on to the next move of the line without finishing this one. */
  skip(steps: Step[]) {
    if (!this.active) return;
    this.halt();
    this.paused = false;
    void this.explain(steps, this.at + 1, ++this.run);
  }

  private async explain(steps: Step[], index: number, run: number) {
    this.show = undefined;
    if (index >= steps.length) return this.stop();
    this.at = index;
    this.onstep(index);
    const step = steps[index];
    if (!step.move.narrated || step.move.kind === 'punish') return this.wait(BETWEEN_MOVES, () => this.explain(steps, index + 1, run));
    this.loading = true;
    try {
      const show = await this.fetch(step);
      if (run !== this.run) return;
      this.loading = false;
      // The walk reaches the next moves itself, so a sound move's look ahead is left for the last move of the line.
      const here = show.beats.filter((b) => b.line === 'played' && b.step <= 0);
      const brief = index < steps.length - 1 && step.move.kind !== 'blunder' && step.move.kind !== 'mistake' && here.length > 0;
      [this.show, this.line, this.step] = [brief ? { ...show, beats: here } : show, 'played', 0];
      this.say(steps, index, 0, run);
    } catch (e) {
      if (run !== this.run) return;
      this.error = (e as Error).message;
      this.stop();
    }
  }

  private say(steps: Step[], index: number, beat: number, run: number) {
    const show = this.show;
    if (run !== this.run || !show) return;
    if (beat >= show.beats.length) return this.wait(BETWEEN_MOVES, () => this.explain(steps, index + 1, run));
    this.beat = beat;
    this.moveTo(show.beats[beat], run);
    const audio = new Audio(`/api/speech?clip=${show.beats[beat].clip}`);
    this.audio = audio;
    audio.onended = () => {
      if (this.audio !== audio) return;
      this.audio = undefined;
      this.wait(BETWEEN_BEATS, () => this.say(steps, index, beat + 1, run));
    };
    audio.play().catch(() => (this.paused = true));
  }

  private moveTo(to: Beat, run: number) {
    const target = Math.max(0, to.step);
    if (to.line !== this.line) [this.line, this.step] = [to.line, 0];
    if (target <= this.step + 1) return void (this.step = target);
    const tick = () => {
      if (run !== this.run || this.step >= target) return;
      this.step++;
      const timer = setTimeout(tick, CATCH_UP);
      this.timers.add(timer);
    };
    tick();
  }
}
