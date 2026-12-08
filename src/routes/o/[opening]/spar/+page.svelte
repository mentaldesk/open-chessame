<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Board from '#lib/components/Board.svelte';
	import CampaignHead from '#lib/components/CampaignHead.svelte';
	import CampaignNext from '#lib/components/CampaignNext.svelte';
	import CoachCard from '#lib/components/CoachCard.svelte';
	import CourseHead from '#lib/components/CourseHead.svelte';
	import EvalBar from '#lib/components/EvalBar.svelte';
	import Explanation from '#lib/components/Explanation.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import { type Step, courseLine, courseMoves, endOf, findMove, lineText, nameOf, offCourseText, post, sparredMoves, stepsAlong, stepsTo } from '#lib/line.ts';
	import { Coach } from '#lib/coach.svelte.ts';
	import { type Help, counts, moreHelp } from '#lib/coaching.ts';
	import { type Target, guardianMove, pickTarget, reaching, within } from '#lib/fight.ts';
	import { Overlays } from '#lib/overlays.svelte.ts';
	import { playUci } from '#lib/play.ts';
	import { type BoardPosition, type TreeMove, isError } from '#lib/types.ts';

	interface MaiaReply { uci: string; san: string; position: BoardPosition; cp: number | null; over: string | null }
	/** `engine` is undefined while the engine is still judging the move, null when it won't. */
	interface Slip { from: string; uci: string; san: string; position: BoardPosition; move?: TreeMove; text: string; engine?: string | null }

	let { data } = $props();
	const tree = $derived(data.tree);
	const fight = $derived(data.fight);
	const startSteps = $derived(fight ? stepsAlong(data.tree, fight.path) : stepsTo(data.tree, data.at && data.tree.positions[data.at] ? data.at : data.tree.root));
	const start = $derived(endOf(data.tree, startSteps));
	/** The mistakes the guardian is steering for: a boss picks one at random, and another if you play around it. */
	let aim = $state<Target[]>(untrack(() => (data.fight?.boss ? [] : (data.fight?.targets ?? []))));
	const toward = $derived(fight && reaching(tree.moves, aim, fight.maxLevel));
	const optionsAt = (epd: string) => (fight ? within(tree.moves, epd, fight.maxLevel) : (tree.moves[epd] ?? []));
	let steps = $state<Step[]>(untrack(() => startSteps));
	let outcome = $state<{ good: boolean; text: string; move?: TreeMove; played?: string; note?: string | null } | undefined>();
	let rating = $state(untrack(() => data.maia.rating));
	let free = $state<{ position: BoardPosition; sans: string[]; last?: string; before?: string; cp: number; over?: string | null; busy: boolean; error?: string } | undefined>();
	let slip = $state<Slip | undefined>();
	let slipped = $state<string[]>([]);
	let won = $state(false);

	const overlays = new Overlays();
	const at = $derived(endOf(tree, steps));
	const position = $derived(tree.positions[at]);
	const myTurn = $derived(position.turn === tree.side);
	const blunder = $derived([...steps].reverse().find((s) => isError(s.move.kind)));
	const expected = $derived(optionsAt(at).find((m) => ['main', 'trunk', 'punish'].includes(m.kind)));
	const suggested = $derived(expected ?? courseMoves(tree, at)[0]);

	/** The most help the coach gave before each of your course moves, by the position it was played from. */
	let helped: Record<string, Help> = {};
	const coach = new Coach({
		level: untrack(() => data.coaching.level),
		player: () => tree.side,
		rating: () => rating,
		offerAfter: () => data.coaching.offerAfter,
		took: (help) => void (free || (helped[at] = moreHelp(helped[at], help))),
		suggest: () => (free ? undefined : suggested?.uci),
		course: () => (free || !suggested ? undefined : { name: tree.opening.name, line: courseLine(tree, at, suggested.uci) }),
	});

	function setLevel(level: number) {
		coach.setLevel(level);
		post('/api/coach', { action: 'spar-level', level }).catch(() => undefined);
	}

	$effect(() => {
		if (free) {
			const mine = free.position.turn === tree.side && !free.busy && !free.over;
			coach.watch(mine ? { fen: free.position.fen, before: free.before, last: free.last } : undefined);
		} else {
			const last = steps.at(-1);
			coach.watch(myTurn && !outcome && !slip ? { fen: position.fen, before: last && tree.positions[last.from].fen, last: last?.move.uci } : undefined);
		}
	});

	$effect(() => {
		const last = steps.at(-1);
		if (free?.before && free.last) coach.moved(free.before, free.last);
		else if (!free && last && tree.positions[last.from].turn !== tree.side) coach.moved(tree.positions[last.from].fen, last.move.uci);
	});

	$effect(() => () => coach.stop());

	/** The opponent replies the way club players do, mistakes included. A guardian steers for its mistakes instead. */
	function opponentMove(): TreeMove | undefined {
		if (fight) {
			if (fight.boss && !toward?.has(at)) {
				const target = pickTarget(tree.moves, fight.targets, at, fight.maxLevel);
				aim = target ? [target] : [];
			}
			return guardianMove(tree.moves, at, aim, toward ?? new Set(), fight.maxLevel);
		}
		const options = tree.moves[at] ?? [];
		const total = options.reduce((sum, m) => sum + (m.share ?? 0.05), 0);
		let roll = Math.random() * total;
		for (const m of options) if ((roll -= m.share ?? 0.05) <= 0) return m;
		return options[0];
	}

	async function record(result: 'completed' | 'off', end: string, played?: string) {
		await post('/api/progress', { action: 'spar-game', game: { opening: tree.opening.id, side: tree.side, start, result, end, played, variation: nameOf(tree, steps) } });
		await invalidateAll();
	}

	function finish(good: boolean, text: string, move?: TreeMove, played?: string, note?: string | null) {
		const yours = sparredMoves(tree, steps, start);
		const verdict = fight && good ? verdictOf(text, yours) : undefined;
		if (verdict?.won && fight?.state === 'awake') {
			post('/api/campaign', { action: 'guardian', opening: tree.opening.id, side: tree.side, guardian: fight.key }).then(() => {
				won = true;
				return invalidateAll();
			});
		}
		outcome = { good, text: verdict?.text ?? text, move, played, note };
		if (good && !slipped.length) record('completed', at);
		const mine = yours.filter((s) => !slipped.includes(s.from) && counts(helped[s.from]).sparred);
		if (mine.length) post('/api/progress', { action: 'spar', keys: mine.map((s) => ({ opening: tree.opening.id, from: s.from, uci: s.move.uci })) });
	}

	/** You beat a guardian by reaching the end of its line with no slip and no move shown, having punished its mistake if it has one. */
	function verdictOf(text: string, yours: Step[]): { won: boolean; text: string } {
		const { name, targets, state } = fight!;
		const played = !targets.length || steps.some((s) => targets.some((t) => t.from === s.from && t.uci === s.move.uci));
		if (slipped.length) return { won: false, text: `${text} ${name} isn't beaten until you get there without a slip.` };
		if (!played) return { won: false, text: `${name} never got to play its trick. Fight it again to face it.` };
		if (!yours.every((s) => counts(helped[s.from]).sparred)) return { won: false, text: `You got there, but the coach showed you a move, so ${name} isn't beaten yet.` };
		return { won: true, text: state === 'asleep' ? `You beat ${name}, but it's still asleep, so the win doesn't count yet.` : `You beat ${name}!` };
	}

	$effect(() => {
		if (outcome) return;
		const options = optionsAt(at);
		if (!options.length) {
			const took = slipped.length === 1 ? 'a move' : `${slipped.length} moves`;
			return void finish(true, slipped.length ? `You reached the end of the course line, after taking back ${took}.` : blunder ? 'You punished the mistake.' : 'You reached the end of the course line without a slip.');
		}
		if (myTurn) return;
		const timer = setTimeout(() => {
			const move = opponentMove();
			if (move) steps = [...steps, { from: at, move }];
		}, 700);
		return () => clearTimeout(timer);
	});

	function onmove(uci: string) {
		if (outcome || slip || !myTurn) return;
		const move = findMove(tree, at, uci);
		if (move && !isError(move.kind)) return void (steps = [...steps, { from: at, move }]);
		const played = move ? { san: move.san, uci: move.uci, position: tree.positions[move.to] } : playUci(position.fen, uci);
		if (!played) return;
		slip = { from: at, ...played, move, text: offCourseText(tree, steps, played.san, !!move), engine: move ? null : undefined };
		if (!slipped.length) record('off', at, played.uci);
		slipped = [...slipped, at];
		if (move) post('/api/progress', { action: 'review', mode: 'spar', rating: 1, key: { opening: tree.opening.id, from: at, uci: expected?.uci ?? move.uci } });
		else judge(slip, position.fen);
	}

	async function judge(s: Slip, fen: string) {
		const sign = tree.side === 'white' ? 1 : -1;
		const best = courseMoves(tree, s.from).reduce<TreeMove | undefined>((a, m) => (!a || sign * m.eval > sign * a.eval ? m : a), undefined);
		try {
			const r = await post<{ lines: { cp: number }[] }>('/api/analyse', { fen, uci: s.uci });
			if (!best || !r.lines.length) return void (s.engine = null);
			const loss = sign * best.eval - sign * r.lines[0].cp;
			s.engine = loss <= 30 ? `Not part of this course, but a reasonable move: the engine rates it within 0.3 pawns of ${best.san}.`
				: `The engine rates it ${(loss / 100).toFixed(1)} pawns worse than ${best.san}.`;
		} catch {
			s.engine = null;
		}
	}

	function endGame() {
		if (slip) finish(false, slip.text, slip.move ?? expected, slip.uci, slip.engine);
	}

	const freeText = $derived(
		(free?.sans ?? []).map((san, i) => {
			const ply = steps.length + i + 1;
			return (ply % 2 === 1 ? `${(ply + 1) / 2}. ` : i === 0 ? `${ply / 2}... ` : '') + san;
		}).join(' ')
	);

	async function step(uci?: string) {
		if (!free) return;
		free.busy = true;
		try {
			const r = await post<MaiaReply>('/api/maia', { fen: free.position.fen, uci, rating });
			free = { position: r.position, sans: [...free.sans, r.san], last: r.uci, before: free.position.fen, cp: r.cp ?? free.cp, over: r.over, busy: false };
			if (!r.over && r.position.turn !== tree.side) await step();
		} catch (e) {
			free.busy = false;
			free.error = e instanceof Error ? e.message : String(e);
		}
	}

	function playOn() {
		free = { position, sans: [], cp: steps.at(-1)?.move.eval ?? 20, busy: false };
		if (outcome?.played) step(outcome.played);
		else if (!myTurn) step();
	}

	function again() {
		won = false;
		steps = startSteps;
		aim = fight?.boss ? [] : (fight?.targets ?? []);
		outcome = undefined;
		free = undefined;
		slip = undefined;
		slipped = [];
		helped = {};
		coach.reset();
	}

	$effect(() => {
		void start;
		untrack(again);
	});

	const sanAt = (epd: string, uci: string) => playUci(tree.positions[epd].fen, uci)?.san ?? uci;
	const summary = (t: { games: number; completed: number }) =>
		`${t.games} ${t.games === 1 ? 'game' : 'games'}, ${t.completed} completed (${Math.round((100 * t.completed) / t.games)}%)`;
</script>

<div class="split">
	<section>
		<div class="boardwrap">
			{#if free}
				<EvalBar cp={free.cp} orientation={tree.side} />
				<Board position={free.position} lastMove={free.last} orientation={tree.side} interactive={!free.busy && !free.over && free.position.turn === tree.side} onmove={step}
					arrows={coach.arrow ? [coach.arrow] : []} {overlays} />
			{:else}
				<Board position={slip?.position ?? position} lastMove={slip?.uci ?? steps.at(-1)?.move.uci} orientation={tree.side} interactive={myTurn && !outcome && !slip} {onmove}
					arrows={coach.arrow && !slip ? [coach.arrow] : []} {overlays} />
			{/if}
		</div>
		<div class="bar"><OverlayToggles {overlays} /></div>
	</section>
	<section>
		{#if data.campaign}
			<CampaignHead side={tree.side} place={data.campaign} title="Fight: {tree.opening.name}" />
		{:else}
			<CourseHead title="Spar: {tree.opening.name}" id={tree.opening.id} side={tree.side} here="spar" />
		{/if}
		<div class="line">{lineText(steps)} {freeText}</div>
		{#if fight}
			<div class="card guardian">
				<img src={fight.portrait} alt="" />
				<div>
					<h2>{fight.name}</h2>
					<p class="muted">
						{fight.boss ? `The boss of the ${tree.opening.name}` : `A guardian of level ${fight.level}`} ·
						{#if fight.state === 'beaten'}beaten{:else if fight.state === 'awake'}awake{:else if fight.boss}asleep until every level is cleared{:else}asleep until every line in level {fight.level} is grown{/if}
					</p>
				</div>
			</div>
		{:else if start !== tree.root}<p class="muted">You started from a position you were studying. <a href="/o/{tree.opening.id}/spar">Start from move 1</a></p>{/if}
		{#if free}
			<div class="card">
				<h2>Playing on against Maia {rating}</h2>
				<p>You have left the course. Maia plays the move a {rating}-rated player would most likely play. These moves do not count towards mastery.</p>
				{#if free.over}<p class="good">{free.over}</p>
				{:else if free.error}<p class="bad">{free.error}</p>
				{:else}<p class="muted">{free.busy ? 'Maia is thinking…' : 'Your move.'}</p>{/if}
			</div>
			<div class="bar"><button class="primary" onclick={again}>Play another</button></div>
		{:else if outcome}
			<p class={outcome.good ? 'good' : 'bad'}>{outcome.text}</p>
			{#if outcome.note}<p>{outcome.note}</p>{/if}
			{#if outcome.move}<Explanation move={outcome.move} punishText={blunder?.move.explanation?.punish} />{/if}
			<div class="bar">
				{#if won}
					<CampaignNext side={tree.side} />
				{:else}
					<button class="primary" onclick={again}>{fight ? 'Fight again' : 'Play another'}</button>
					{#if fight}<a class="button" href="/campaign?side={tree.side}&opening={tree.opening.id}">Back to the campaign</a>{/if}
				{/if}
				{#if data.maia.ratings.length}
					<button onclick={playOn}>Play on against Maia</button>
					<select bind:value={rating} aria-label="Maia rating">
						{#each data.maia.ratings as r (r)}<option value={r}>{r}</option>{/each}
					</select>
				{/if}
				<a class="button" href="/o/{tree.opening.id}?at={encodeURIComponent(at)}">Study this position</a>
				{#if !outcome.good}<a class="button" href="/o/{tree.opening.id}/learn?side={tree.side}&at={encodeURIComponent(at)}">Learn this line</a>{/if}
			</div>
		{:else if slip}
			<div class="card">
				<p class="bad">{slip.text}</p>
				{#if slip.engine}<p>{slip.engine}</p>{:else if slip.engine === undefined}<p class="muted">Asking the engine about it…</p>{/if}
				<div class="bar">
					<button class="primary" onclick={() => (slip = undefined)}>Take it back</button>
					<button onclick={endGame}>End the game</button>
				</div>
				<p class="muted">Taking it back lets you carry on, but this game still counts as going off track.</p>
			</div>
		{:else}
			<div class="card">
				<h2>You are {tree.side === 'white' ? 'White' : 'Black'}</h2>
				{#if fight?.boss}
					<p>
						{fight.name} plays any of the opening's lines, as often as club players do{fight.targets.length ? ', and steers for one of its mistakes' : ''}.
						Reach the end of a line with no slip, no take-back and no move shown by the coach to beat it.
					</p>
				{:else if fight}
					<p>
						{fight.name} plays the course's replies and lies in wait with one of its mistakes. Punish it and reach the end of the line with no slip,
						no take-back and no move shown by the coach to beat it.
					</p>
				{:else}
					<p>Your opponent picks replies as often as club players do, including the common mistakes. Play your moves on the board.</p>
				{/if}
				<p class="muted">{myTurn ? 'Your move.' : 'Opponent is thinking…'}</p>
				<div class="bar"><a class="button" href="/o/{tree.opening.id}?at={encodeURIComponent(at)}">Study this position</a></div>
			</div>
		{/if}
		{#if !outcome || free}<CoachCard {coach} orientation={tree.side} onlevel={setLevel} />{/if}
		<div class="card">
			<h2>Your Spar games as {tree.side === 'white' ? 'White' : 'Black'}</h2>
			{#if data.stats.all.games}
				<p>{summary(data.stats.all)}{#if data.stats.recent}<span class="muted"> · last {data.stats.recent.games}: {Math.round((100 * data.stats.recent.completed) / data.stats.recent.games)}%</span>{/if}</p>
				<p class="muted">A game is completed when it reaches the end of a course line without leaving the course.</p>
				{#if data.stats.slips.length}
					<p style="margin-top:12px"><b>Where you leave the course</b></p>
					<table><tbody>
						{#each data.stats.slips.filter((s) => tree.positions[s.epd]).slice(0, 8) as s (s.epd)}
							<tr>
								<td>{lineText(stepsTo(tree, s.epd)) || 'Starting position'}</td>
								<td>you played {s.played.map((p) => sanAt(s.epd, p.uci) + (p.count > 1 ? ` ×${p.count}` : '')).join(', ')}</td>
								<td><a href="/o/{tree.opening.id}?at={encodeURIComponent(s.epd)}">Study</a></td>
							</tr>
						{/each}
					</tbody></table>
				{/if}
				{#if data.stats.variations.length}
					<p style="margin-top:12px"><b>By variation</b></p>
					<table><tbody>
						{#each data.stats.variations as v (v.name)}
							<tr><td>{v.name}</td><td>{v.completed} of {v.games} completed</td></tr>
						{/each}
					</tbody></table>
				{/if}
			{:else}
				<p class="muted">No games yet. Each game you play here is recorded.</p>
			{/if}
		</div>
	</section>
</div>

<style>
	.guardian {
		display: flex;
		gap: 12px;
		align-items: center;
	}
	.guardian img {
		width: 64px;
		height: 64px;
		border-radius: 50%;
		border: 2px solid var(--m5);
	}
	.guardian h2 {
		margin: 0;
	}
	.guardian p {
		margin: 2px 0 0;
	}
</style>
