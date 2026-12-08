import { untrack } from 'svelte';
import { page } from '$app/state';
import { ADVICE, ADVICE_EVERY, HELP_STEPS, type Help, type Phase, goneWith } from './coaching.ts';
import { post } from './line.ts';
import { narrator } from './narrator.svelte.ts';
import type { Course, Judgement, Look, Note } from './server/coach.ts';

export type Step = (typeof HELP_STEPS)[number];

export interface Turn {
  fen: string;
  /** The position before the opponent's last move. */
  before?: string | null;
  last?: string | null;
}

export interface Remark {
  key: string;
  kind: 'advice' | 'mistake' | 'blunder' | 'comment' | 'course' | 'warning';
  text: string;
  /** The player's own move, which they may take back. */
  mine?: boolean;
}

type Written = Note & { uci: string; san: string };

export const STEP_NAME: Record<Step, string> = { hint: 'Hint', idea: 'The idea', move: 'The move' };

const OFFER: Record<Step, string> = {
  hint: "You've been thinking for a while. Would you like a hint?",
  idea: 'Would you like to hear the idea?',
  move: 'Would you like me to show you the move?',
};

const REMARKS_KEPT = 4;

interface CoachOptions {
  level: number;
  player: () => 'white' | 'black';
  rating: () => number | undefined;
  offerAfter: () => number;
  took: (help: Help) => void;
  /** The move help should lead to, when it isn't the engine's best. */
  suggest?: () => string | undefined;
  /** The course being sparred, whose line the explanation keeps to. */
  course?: () => Course | undefined;
}

export class Coach {
  level = $state(0);
  turn = $state<Turn>();
  look = $state<Look>();
  note = $state<Written>();
  /** Steps of help given in this position. */
  given = $state(0);
  waiting = $state(false);
  error = $state('');
  offer = $state<Step>();
  remarks = $state<Remark[]>([]);
  /** The key of the remark about the player's latest move. */
  latestMine = $state('');

  #fen: string | undefined;
  #looking: Promise<Look> | undefined;
  #noting: Promise<Written> | undefined;
  #since = 0;
  #declined = false;
  #offerTimer: ReturnType<typeof setTimeout> | undefined;
  #phase: Phase | undefined;
  #inPhase = 0;
  #advised = { opening: 0, middlegame: 0, endgame: 0 };
  #advisedAt: string | undefined;
  #adviceDue = false;
  #judged = new Set<string>();
  #options: CoachOptions;

  constructor(options: CoachOptions) {
    this.level = options.level;
    this.#options = options;
  }

  /** The player's position while it is their move, or nothing while it isn't. */
  watch(turn: Turn | undefined) {
    untrack(() => {
      if (turn?.fen === this.#fen) return;
      clearTimeout(this.#offerTimer);
      this.#fen = turn?.fen;
      this.turn = turn;
      this.look = this.note = this.offer = undefined;
      this.#looking = this.#noting = undefined;
      this.given = 0;
      this.waiting = false;
      this.error = '';
      this.#since = Date.now();
      this.#declined = false;
      if (this.level > 0) this.#startLooking();
    });
  }

  setLevel(level: number) {
    this.level = level;
    if (level < 2) {
      clearTimeout(this.#offerTimer);
      this.offer = undefined;
    }
    if (level > 0) this.#startLooking();
    if (this.look) this.#arrived(this.look);
  }

  stop() {
    clearTimeout(this.#offerTimer);
  }

  /** Starts afresh for a new game. */
  reset() {
    this.watch(undefined);
    this.remarks = [];
    this.latestMine = '';
    this.#judged.clear();
    this.#phase = undefined;
    this.#advisedAt = undefined;
  }

  get next(): Step | undefined {
    return this.turn && this.level > 0 ? HELP_STEPS[this.given] : undefined;
  }

  get said(): { step: Step; text: string }[] {
    const out: { step: Step; text: string }[] = [];
    if (this.given >= 1 && this.look) out.push({ step: 'hint', text: this.look.hint });
    if (this.given >= 2) out.push({ step: 'idea', text: this.note?.idea ?? 'The coach could not put the idea into words this time.' });
    if (this.given >= 3 && this.move) out.push({ step: 'move', text: this.move.san });
    return out;
  }

  get offerText(): string | undefined {
    return this.offer && OFFER[this.offer];
  }

  get move(): { uci: string; san: string } | undefined {
    return this.note ?? this.look?.move ?? this.look?.best;
  }

  get arrow(): { uci: string; brush: 'green' } | undefined {
    return this.given >= 3 && this.move ? { uci: this.move.uci, brush: 'green' } : undefined;
  }

  get show(): string | undefined {
    if (this.given < 3 || !this.note || !this.turn) return;
    const line = this.#options.course?.()?.line.join(',');
    return `coach=${encodeURIComponent(this.turn.fen)}&uci=${this.note.uci}${this.turn.last ? `&last=${this.turn.last}` : ''}${line ? `&line=${line}` : ''}`;
  }

  #ask<T>(action: string): Promise<T> {
    const turn = this.turn!;
    return post<T>('/api/coach', { action, fen: turn.fen, before: turn.before, rating: this.#options.rating(), uci: this.#options.suggest?.(), course: this.#options.course?.() });
  }

  #startLooking() {
    if (!this.turn || this.#looking) return;
    const fen = this.#fen;
    this.#looking = this.#ask<Look>('look');
    this.#looking.then((look) => {
      if (fen !== this.#fen) return;
      this.look = look;
      this.#arrived(look);
    }).catch(() => undefined);
  }

  #startNoting() {
    if (!this.turn || this.#noting || !page.data.ai) return;
    const fen = this.#fen;
    this.#noting = this.#ask<Written>('note');
    this.#noting.then((note) => fen === this.#fen && (this.note = note)).catch(() => undefined);
  }

  #arrived(look: Look) {
    if (this.level < 2) return;
    this.#advise(look);
    if (this.level >= 3 && look.comment) this.#remark({ key: `comment:${look.fen}`, kind: 'comment', text: look.comment });
    if (this.level >= 3 && look.danger && !look.comment && !this.remarks.some((r) => r.key === `danger:${look.fen}`)) {
      this.#remark({ key: `danger:${look.fen}`, kind: 'warning', text: look.danger });
      this.#options.took('warning');
    }
    this.#armOffer();
  }

  /** Advice falls due when a phase starts and every few moves after, and waits for a quiet position where it's sound. */
  #advise(look: Look) {
    if (look.fen === this.#advisedAt) return;
    this.#advisedAt = look.fen;
    if (look.phase !== this.#phase) [this.#phase, this.#inPhase, this.#adviceDue] = [look.phase, 0, true];
    else if (++this.#inPhase % ADVICE_EVERY === 0) this.#adviceDue = true;
    if (!this.#adviceDue || look.stakes.length) return;
    const fen = this.#fen;
    post<number[]>('/api/coach', { action: 'advice', fen: look.fen }).then((sound) => {
      if (fen !== this.#fen || !this.#adviceDue || this.level < 2) return;
      const list = ADVICE[look.phase];
      const from = this.#advised[look.phase];
      const i = list.map((_, k) => (from + k) % list.length).find((k) => sound.includes(k));
      if (i === undefined) return;
      this.#advised[look.phase] = i + 1;
      this.#adviceDue = false;
      this.#remark({ key: `advice:${look.phase}:${i}:${look.fen}`, kind: 'advice', text: list[i].text });
    }).catch(() => undefined);
  }

  #armOffer() {
    clearTimeout(this.#offerTimer);
    const look = this.look;
    if (this.level < 2 || !look || look.at === 'quiet' || this.#declined || !this.next || this.offer) return;
    const wait = this.#options.offerAfter() * (look.at === 'high' ? 500 : 1000);
    const fen = this.#fen;
    this.#offerTimer = setTimeout(() => {
      if (fen !== this.#fen || this.waiting || !this.next || this.level < 2) return;
      this.offer = this.next;
      narrator.say(`coach:${fen}:offer:${this.offer}`, `text=${encodeURIComponent(OFFER[this.offer])}`);
    }, Math.max(0, this.#since + wait - Date.now()));
  }

  accept() {
    this.offer = undefined;
    return this.help();
  }

  decline() {
    this.offer = undefined;
    this.#declined = true;
  }

  async help() {
    const step = this.next;
    if (!step || this.waiting) return;
    const fen = this.#fen;
    clearTimeout(this.#offerTimer);
    this.offer = undefined;
    this.waiting = true;
    this.error = '';
    try {
      this.#startLooking();
      const look = await this.#looking!;
      if (fen !== this.#fen) return;
      this.look = look;
      this.#startNoting();
      if (step === 'idea') {
        try {
          this.note = await this.#noting!;
        } catch {}
        if (fen !== this.#fen) return;
      }
      this.given++;
      this.#options.took(step);
      this.#say(step);
    } catch (e) {
      if (fen === this.#fen) this.error = `The coach could not look at this position: ${(e as Error).message}`;
    } finally {
      if (fen === this.#fen) {
        this.waiting = false;
        this.#since = Date.now();
        this.#armOffer();
      }
    }
  }

  /** Calls out a move by either side if it was bad enough for the level. */
  async moved(before: string, uci: string) {
    if (this.level < 2) return;
    const key = `${before}|${uci}`;
    if (this.#judged.has(key)) return;
    this.#judged.add(key);
    const player = this.#options.player();
    const mine = before.split(' ')[1] === player[0];
    if (mine) this.latestMine = key;
    try {
      const judged = await post<Judgement>('/api/coach', { action: 'judge', fen: before, uci, player });
      const called = judged.mark === 'blunder' || (judged.mark === 'mistake' && this.level >= 3) ? judged.mark : undefined;
      const course = this.level >= 3 ? judged.course : '';
      if (called && judged.text) this.#remark({ key, kind: called, text: [judged.text, course].filter(Boolean).join(' '), mine });
      else if (course) this.#remark({ key, kind: 'course', text: course });
    } catch {}
  }

  tookBack(remark: Remark) {
    this.remarks = this.remarks.filter((r) => !goneWith(r.key, remark.key));
    for (const key of this.#judged) if (goneWith(key, remark.key)) this.#judged.delete(key);
    this.latestMine = '';
  }

  #remark(remark: Remark) {
    if (this.remarks.some((r) => r.key === remark.key)) return;
    this.remarks = [...this.remarks, remark].slice(-REMARKS_KEPT);
    narrator.say(`coach:${remark.key}`, `text=${encodeURIComponent(remark.text)}`);
  }

  #say(step: Step) {
    const text = step === 'move' ? `Try ${this.move?.san}.` : this.said.find((s) => s.step === step)?.text;
    if (text) narrator.say(`coach:${this.#fen}:${step}`, `text=${encodeURIComponent(text)}`);
  }
}
